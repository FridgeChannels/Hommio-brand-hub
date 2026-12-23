import { fillShopifyQuikr } from "../services/shopify-quikr.js";
import { readBrandDisplayName } from "../repositories/brand-identity.repo.js";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { deleteSecret, shopifyAccessTokenRef } from "../clients/secrets.client.js";
import { env } from "../config/env.js";
import { getShopifyOAuthApp } from "../lib/shopify-oauth-app.js";
import { appendSetCookies, readCookie, serializeCookie } from "../lib/supabase/cookies.js";
import * as configs from "../repositories/customer-shopify-config.repo.js";
import { requestShopifyOfflineToken, saveShopifyOfflineToken } from "../shopify/admin-token.js";
import { fetchShopInfo } from "../shopify/shop.api.js";
import { brandChannelCookie } from "./brand-channel.js";
import { requireCurrentCustomer } from "./tenant-context.js";
import { AuthError } from "../lib/auth/errors.js";
import { syncAuthorizedShopifyCatalog } from "./admin-products.js";
import { createShopWorkspace, findShopWorkspace, signInShopWorkspace, type ShopWorkspace } from "./shopify-workspace.js";

const installTtl = 10 * 60 * 1000;
const maxPending = 256;
const scopes = ["read_products", "read_discounts"];
const apiVersion = "2026-10";
const route = "/api/shopify/oauth/public";
const confirmPath = route + "/confirm";
const cookieName = "__Secure-hommio_shopify_public_install";
const cookieOptions = { path: route, httpOnly: true, secure: true, sameSite: "lax" } as const;
const validShop = /^[a-z0-9][a-z0-9-]{0,62}\.myshopify\.com$/;
const validNonce = /^[a-zA-Z0-9_-]{43}$/;
type App = { origin: string; clientId: string; clientSecret: string; brandByShop?: ReadonlyMap<string, number>; reviewAuthOnly?: boolean; storeWorkspaces?: boolean };
type Install = { shop: string; clientId: string; expiresAt: number };
type Grant = Awaited<ReturnType<typeof requestShopifyOfflineToken>>;
type VerifiedGrant = { grant: Grant; shopInfo: Awaited<ReturnType<typeof fetchShopInfo>> };
type KnownStore = NonNullable<Awaited<ReturnType<typeof configs.getShopifyConfigByShopDomain>>>;
type Claim = Install & {
  phase: "claim";
  storeWorkspace?: "new" | ShopWorkspace;
  confirmation?: { token: string; userId?: string; brandId?: number };
} & ({ access: VerifiedGrant } | { owner: KnownStore; code: string });
const pending = new Map<string, (Install & { phase: "oauth" | "callback" | "saving" | "enrollment" }) | Claim>();
const launchSignatures = new Map<string, number>();

function readApp(): App | null {
  if (process.env.SHOPIFY_PUBLIC_INSTALL_ENABLED !== "1") return null;
  try {
    const host = new URL(env.shopifyAppHost);
    if (host.protocol !== "https:" || host.href !== host.origin + "/" || host.port) return null;
    const brand = process.env.SHOPIFY_PUBLIC_INSTALL_REQUIRED_BRAND_ID;
    const shop = process.env.SHOPIFY_PUBLIC_INSTALL_REQUIRED_SHOP;
    const additionalWorkspaces = [
      [process.env.SHOPIFY_REVIEW_BRAND_ID, process.env.SHOPIFY_REVIEW_SHOP_DOMAIN],
      [process.env.SHOPIFY_MERCHANT_QA_BRAND_ID, process.env.SHOPIFY_MERCHANT_QA_SHOP_DOMAIN],
    ].filter(([id, domain]) => id || domain);
    if (brand || shop || additionalWorkspaces.length > 0) {
      const requiredBrand = Number(brand);
      if (!Number.isSafeInteger(requiredBrand) || requiredBrand <= 0 || !shop || !validShop.test(shop)) return null;
      const pilot = getShopifyOAuthApp(requiredBrand);
      if (!pilot || pilot.requiredShop !== shop || new URL(pilot.redirectUri).origin !== host.origin) return null;
      const brandByShop = new Map([[shop, requiredBrand]]);
      const allowedBrands = new Set([requiredBrand]);
      for (const [id, domain] of additionalWorkspaces) {
        const brandId = Number(id);
        if (!Number.isSafeInteger(brandId) || brandId <= 0 || allowedBrands.has(brandId) || !domain
            || !validShop.test(domain) || brandByShop.has(domain)) return null;
        const app = getShopifyOAuthApp(brandId);
        if (!app || app.clientId !== pilot.clientId || app.clientSecret !== pilot.clientSecret || app.requiredShop !== domain) return null;
        brandByShop.set(domain, brandId);
        allowedBrands.add(brandId);
      }
      return {
        origin: host.origin, clientId: pilot.clientId, clientSecret: pilot.clientSecret, brandByShop,
        reviewAuthOnly: process.env.SHOPIFY_PUBLIC_INSTALL_REVIEW_AUTH_ONLY === "1",
        storeWorkspaces: process.env.SHOPIFY_PUBLIC_INSTALL_WORKSPACES === "1",
      };
    }
    const { shopifyClientId: clientId, shopifyClientSecret: clientSecret } = env;
    return clientId && clientSecret ? { origin: host.origin, clientId, clientSecret } : null;
  } catch {
    return null;
  }
}

function digest(secret: string, message: string) {
  return createHmac("sha256", secret).update(message).digest();
}

function hasMatchingDigest(expected: Buffer, hex: string | undefined | null) {
  return Boolean(hex && /^[a-f0-9]{64}$/i.test(hex) && timingSafeEqual(expected, Buffer.from(hex, "hex")));
}

function verifiedShop(url: URL, app: App): { shop: string; hmac: string; signedAt: number } | null {
  const query = new URLSearchParams(url.search);
  const shop = query.get("shop");
  const hmac = query.get("hmac");
  const timestamp = query.get("timestamp");
  const signedAt = Number(timestamp) * 1000;
  if (url.search.length > 8192 || !shop || !validShop.test(shop)
      || (app.brandByShop && !app.brandByShop.has(shop) && !app.reviewAuthOnly && !app.storeWorkspaces)
      || !timestamp || !/^\d{10,12}$/.test(timestamp) || Math.abs(Date.now() - signedAt) >= installTtl
      || [...query].some(([key, value]) => query.getAll(key).length !== 1 || /[&=]/.test(key) || value.includes("&"))) return null;
  query.delete("hmac");
  query.sort();
  const message = [...query].map(([key, value]) => `${key}=${value}`).join("&");
  return hmac && hasMatchingDigest(digest(app.clientSecret, message), hmac) ? { shop, hmac: hmac.toLowerCase(), signedAt } : null;
}

function browserProof(app: App, state: string) {
  return digest(app.clientSecret, `hommio-shopify-install:${state}`);
}

function browserState(req: IncomingMessage, app: App): string | null {
  try {
    const [state, signature, extra] = (readCookie(req, cookieName) ?? "").split(".");
    return !extra && validNonce.test(state) && hasMatchingDigest(browserProof(app, state), signature) ? state : null;
  } catch {
    return null;
  }
}

function expire() {
  const now = Date.now();
  for (const [state, ticket] of pending) if (ticket.expiresAt <= now) pending.delete(state);
  for (const [signature, end] of launchSignatures) if (end <= now) launchSignatures.delete(signature);
}

function send(res: ServerResponse, status: number, message: string) {
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" });
  res.end(message);
}

function redirect(res: ServerResponse, location: string, status = 303) {
  res.writeHead(status, { Location: location, "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer" });
  res.end();
}

function missingInstall(res: ServerResponse) {
  send(res, 401, "The Shopify installation could not be verified. Start again from Shopify.");
}

function connectionConflict(res: ServerResponse) {
  send(res, 409, "The Shopify store or workspace already has a different connection.");
}

function matchesConnection(existing: KnownStore, app: App, shop: string) {
  return existing.shop_domain === shop && existing.auth_type === "oauth" &&
    (existing.shopify_app_client_id === app.clientId ||
      (existing.status === "revoked" && existing.shopify_app_client_id === null && !existing.shopify_shop_id));
}

async function exchangeReadOnlyGrant(res: ServerResponse, app: App, shop: string, code: string): Promise<Grant | null> {
  const grant = await requestShopifyOfflineToken(shop, app, { code, expiring: "1" });
  if (grant.scopes.length !== scopes.length || !scopes.every((scope) => grant.scopes.includes(scope))) {
    send(res, 403, "Shopify did not grant the expected read-only permissions.");
    return null;
  }
  return grant;
}

async function verifyGrant(res: ServerResponse, app: App, shop: string, code: string): Promise<VerifiedGrant | null> {
  const grant = await exchangeReadOnlyGrant(res, app, shop, code);
  if (!grant) return null;
  const shopInfo = await fetchShopInfo(shop, grant.bundle.accessToken, apiVersion);
  if (!shopInfo.id || shopInfo.myshopifyDomain.toLowerCase() !== shop) {
    send(res, 403, "Shopify returned a different store.");
    return null;
  }
  return { grant, shopInfo };
}

export function handleShopifyPublicLaunch(res: ServerResponse, url: URL): boolean {
  if (process.env.SHOPIFY_PUBLIC_INSTALL_ENABLED !== "1") return false;
  const app = readApp();
  if (!app) {
    send(res, 503, "Shopify installation is temporarily unavailable.");
    return true;
  }
  expire();
  const verified = verifiedShop(url, app);
  if (!verified) missingInstall(res);
  else if (launchSignatures.has(verified.hmac)) send(res, 409, "This Shopify installation has already started.");
  else if (pending.size >= maxPending || launchSignatures.size >= maxPending) send(res, 503, "Please try again shortly.");
  else {
    const state = randomBytes(32).toString("base64url");
    launchSignatures.set(verified.hmac, verified.signedAt + installTtl);
    pending.set(state, { phase: "oauth", shop: verified.shop, clientId: app.clientId, expiresAt: Date.now() + installTtl });
    setTimeout(() => pending.delete(state), installTtl).unref();
    const proof = `${state}.${browserProof(app, state).toString("hex")}`;
    appendSetCookies(res, [serializeCookie(cookieName, proof, { ...cookieOptions, maxAge: installTtl / 1000 })]);
    const query = new URLSearchParams({ client_id: app.clientId, scope: scopes.join(","), redirect_uri: app.origin + route + "/callback", state });
    redirect(res, `https://${verified.shop}/admin/oauth/authorize?${query}`, 302);
  }
  return true;
}

export async function handleShopifyPublicCallback(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  const app = readApp();
  if (!app) return send(res, 404, "Shopify installation is unavailable.");
  expire();
  const state = browserState(req, app);
  const ticket = state ? pending.get(state) : undefined;
  const verified = verifiedShop(url, app);
  const code = url.searchParams.get("code");
  if (!state || state !== url.searchParams.get("state") || ticket?.phase !== "oauth"
      || ticket.clientId !== app.clientId || ticket.shop !== verified?.shop || !code) return missingInstall(res);

  if ([...pending.values()].some((entry) => entry.phase !== "oauth" && entry.clientId === app.clientId && entry.shop === ticket.shop)) {
    return send(res, 409, "Another connection for this Shopify store is in progress.");
  }
  pending.set(state, { ...ticket, phase: "callback" });
  try {
    const unassigned = app.brandByShop && !app.brandByShop.has(ticket.shop);
    if (unassigned && !app.storeWorkspaces) {
      if (!await exchangeReadOnlyGrant(res, app, ticket.shop, code)) return;
      if (ticket.expiresAt <= Date.now()) return missingInstall(res);
      pending.set(state, { ...ticket, phase: "enrollment" });
      return redirect(res, confirmPath);
    }
    const owner = await configs.getShopifyConfigByShopDomain(ticket.shop);
    if (owner && !matchesConnection(owner, app, ticket.shop)) return connectionConflict(res);
    if (ticket.expiresAt <= Date.now()) return missingInstall(res);
    if (owner) {
      // Exchanging an authorization code replaces the existing offline grant on Shopify.
      const storeWorkspace = unassigned ? await findShopWorkspace(owner.customer_id, app.clientId, ticket.shop) : null;
      pending.set(state, { ...ticket, phase: "claim", owner, code, storeWorkspace: storeWorkspace ?? undefined });
    } else {
      const access = await verifyGrant(res, app, ticket.shop, code);
      if (!access) return;
      if (ticket.expiresAt <= Date.now()) return missingInstall(res);
      pending.set(state, { ...ticket, phase: "claim", access, storeWorkspace: unassigned ? "new" : undefined });
    }
    redirect(res, confirmPath);
  } catch {
    send(res, 502, "Could not verify the Shopify installation. Start again from Shopify.");
  } finally {
    if (pending.get(state)?.phase === "callback") pending.delete(state);
  }
}

function html(s: string) {
  return s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function installPage(res: ServerResponse, heading: string, content: string, headingHtml = html(heading)) {
  res.writeHead(200, {
    "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store", "Referrer-Policy": "same-origin",
    "Content-Security-Policy": "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'; style-src 'self'; img-src 'self'",
  });
  res.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${html(heading)} · Hommio Brand Hub</title><link rel="stylesheet" href="/brand-ui-assets/tokens.css"><link rel="stylesheet" href="/brand-ui-assets/hub.css"><link rel="stylesheet" href="/brand-ui-assets/login.css"></head>
<body><main class="auth-page"><section class="auth-card panel"><div class="auth-brand"><img class="auth-brand-logo" src="/brand-ui-assets/hommio.png" alt="Hommio Brand Hub"><h1>${headingHtml}</h1>
${content}</section></main></body></html>`);
}

function confirmationPage(res: ServerResponse, claim: Claim, workspace: string, token: string) {
  const shopName = "access" in claim ? claim.access.shopInfo.name : claim.owner.shop_name || claim.shop;
  if (claim.storeWorkspace) {
    const action = claim.storeWorkspace === "new" ? "Create workspace" : "Open workspace";
    return installPage(res, "Connect Shopify", `<p>Continue to the dedicated Brand Hub workspace for <strong>${html(shopName)}</strong> (${html(claim.shop)}). Hommio will sync this store’s products and can read its discounts.</p></div>
<form class="auth-form" method="post" action="${confirmPath}"><input type="hidden" name="confirmation" value="${token}"><button class="btn primary" type="submit">${action}</button></form>`);
  }
  installPage(res, "Connect Shopify", `<p>Connect <strong>${html(shopName)}</strong> (${html(claim.shop)}) to <strong>${html(workspace)}</strong>. Hommio can read this store’s products and discounts.</p></div>
<form class="auth-form" method="post" action="${confirmPath}"><input type="hidden" name="confirmation" value="${token}"><button class="btn primary" type="submit">Connect to this workspace</button><a href="/brand/settings/integrations/shopify">Cancel</a></form>`, 'Connect <span class="provider-label"><img src="/brand-ui-assets/shopify-logo.png" alt="" aria-hidden="true">Shopify</span>');
}

async function formToken(req: IncomingMessage): Promise<string | null> {
  if (req.headers["content-type"]?.split(";", 1)[0] !== "application/x-www-form-urlencoded") return null;
  const chunks: Buffer[] = [];
  let received = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    received += buffer.length;
    if (received > 1024) {
      req.resume();
      return null;
    }
    chunks.push(buffer);
  }
  const values = new URLSearchParams(Buffer.concat(chunks).toString("utf8")).getAll("confirmation");
  return values.length === 1 && validNonce.test(values[0]) ? values[0] : null;
}

async function discardStagedCredential(reference: string) {
  try { await deleteSecret(reference); }
  catch { console.error("[shopify-public-install] could not remove an unused credential", { reference }); }
}

export async function handleShopifyPublicConfirm(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const app = readApp();
  if (!app) return send(res, 404, "Shopify installation is unavailable.");
  expire();
  const state = browserState(req, app);
  const claim = state ? pending.get(state) : undefined;
  if (!state || !claim || claim.clientId !== app.clientId) return missingInstall(res);
  if (claim.phase === "enrollment") {
    if (req.method !== "GET") return send(res, 403, "This store is awaiting workspace activation.");
    return installPage(res, "Shopify authorization complete", `<p>Shopify verified <strong>${html(claim.shop)}</strong>. Contact your Hommio account team to activate your Brand Hub workspace for this store.</p></div>
<a class="btn primary" href="/login">Sign in to Brand Hub</a>`);
  }
  if (claim.phase !== "claim") return missingInstall(res);

  let ownsSave = false;
  try {
    const posting = req.method === "POST";
    if (posting && req.headers.origin !== app.origin) return send(res, 403, "Confirm from your Brand Hub tab.");
    if (claim.storeWorkspace) {
      if (!app.storeWorkspaces || app.brandByShop?.has(claim.shop)) return missingInstall(res);
      if (!posting) {
        claim.confirmation ??= { token: randomBytes(32).toString("base64url") };
        return confirmationPage(res, claim, claim.shop, claim.confirmation.token);
      }
    } else {
      const current = await requireCurrentCustomer(req, res).catch(error => {
        if (error instanceof AuthError && error.statusCode === 401) return null;
        throw error;
      });
      if (!current) {
        if (posting) return missingInstall(res);
        return redirect(res, "/login?" + new URLSearchParams({ next: confirmPath }), 302);
      }
      const brand = current.customer;
      const brandApp = getShopifyOAuthApp(brand.id);
      const reserved = app.brandByShop?.get(claim.shop);
      if (Number(brand.status) !== 1 || brand.product_line === "asin_plus" || !brandApp || brandApp.clientId !== claim.clientId
          || brandApp.clientSecret !== app.clientSecret || (reserved && reserved !== brand.id)
          || (brandApp.requiredShop && brandApp.requiredShop !== claim.shop)
          || ("owner" in claim && claim.owner.customer_id !== brand.id)) {
        return send(res, 403, "This workspace cannot connect the Shopify store.");
      }
      if (claim.confirmation && (claim.confirmation.brandId !== brand.id || claim.confirmation.userId !== current.authUser.id)) {
        return send(res, 403, "The workspace changed. Return to the original workspace or restart the Shopify installation.");
      }
      if (!posting) {
        claim.confirmation ??= { token: randomBytes(32).toString("base64url"), brandId: brand.id, userId: current.authUser.id };
        return confirmationPage(res, claim, await readBrandDisplayName(Number(brand.id)), claim.confirmation.token);
      }
    }
    if (!claim.confirmation || (await formToken(req)) !== claim.confirmation.token) return send(res, 403, "Review the connection before confirming.");
    if (claim.expiresAt <= Date.now() || pending.get(state) !== claim) return missingInstall(res);
    pending.set(state, { phase: "saving", shop: claim.shop, clientId: claim.clientId, expiresAt: claim.expiresAt });
    ownsSave = true;

    let workspace = claim.storeWorkspace;
    if (workspace === "new") {
      if (!("access" in claim)) return missingInstall(res);
      const { id, name } = claim.access.shopInfo;
      workspace = await createShopWorkspace(app.clientId, claim.shop, id, name);
    }
    const brandId = workspace?.customerId ?? claim.confirmation.brandId;
    if (!brandId) return missingInstall(res);
    const [existing, owner] = await Promise.all([configs.getShopifyConfigByCustomerId(brandId), configs.getShopifyConfigByShopDomain(claim.shop)]);
    if ((owner && owner.customer_id !== brandId) || (existing && !matchesConnection(existing, app, claim.shop))
        || ("access" in claim && (existing || owner))
        || ("owner" in claim && (!existing || !owner || existing.access_token_ref !== claim.owner.access_token_ref
          || existing.updated_at !== claim.owner.updated_at))) {
      return connectionConflict(res);
    }
    const access = "access" in claim ? claim.access : await verifyGrant(res, app, claim.shop, claim.code);
    if (!access) return;
    if ((existing?.shopify_shop_id && existing.shopify_shop_id !== access.shopInfo.id) ||
        (workspace && workspace.shopId !== access.shopInfo.id)) return connectionConflict(res);
    const prefix = shopifyAccessTokenRef(brandId) + "_";
    const reference = prefix + randomBytes(16).toString("hex");
    await saveShopifyOfflineToken(reference, access.grant.bundle);
    const saved = await configs.bindPublicShopifyConfig({
      customerId: brandId, shopDomain: claim.shop, shopifyShopId: access.shopInfo.id, shopName: access.shopInfo.name,
      shopifyAppClientId: claim.clientId, accessTokenRef: reference, scopes: access.grant.scopes, apiVersion,
    }, existing);
    if (!saved) {
      await discardStagedCredential(reference);
      return send(res, 409, "The connection changed. Start again from Shopify.");
    }
    if (existing?.access_token_ref.startsWith(prefix)) await discardStagedCredential(existing.access_token_ref);
    if (workspace) await signInShopWorkspace(req, res, workspace);
    // Shopify can revoke the old grant while the dedicated workspace still has an active record.
    if (workspace || !existing || existing.status !== "active") {
      void syncAuthorizedShopifyCatalog(brandId, claim.shop)
        .catch(() => console.warn("[shopify-public-install] Catalog sync will retry.", brandId));
    }
    await fillShopifyQuikr(brandId, claim.shop);
    appendSetCookies(res, [serializeCookie(cookieName, "", { ...cookieOptions, maxAge: 0 }), brandChannelCookie("dtc")]);
    redirect(res, "/brand/settings/integrations/shopify?shopify_oauth=success");
  } catch {
    send(res, 503, "Brand Hub could not confirm the connection. Start again from Shopify.");
  } finally {
    if (ownsSave) pending.delete(state);
  }
}
