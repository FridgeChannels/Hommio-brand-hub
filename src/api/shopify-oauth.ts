import { fillShopifyQuikr } from "../services/shopify-quikr.js";
import { isProviderSetupReturn, redirectToProviderPage } from "./brand-oauth-return.js";
import { brandChannelCookie } from "./brand-channel.js";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { env } from "../config/env.js";
import { appendSetCookies, readCookie, serializeCookie } from "../lib/supabase/cookies.js";
import { readJsonBody, json, errorJson } from "./http.js";
import { assertRequestCanWriteConfig, getRequestCustomerId, requireCurrentCustomer } from "./tenant-context.js";
import { consumeGuidedShopifyState, markSetupReturn, readSetupReturn, saveGuidedShopifyState, startSetupAttempt, type SetupReturnContext } from "../repositories/setup-progress.repo.js";
import { setupPath, setupSource } from "../hommio/setup-checklist.js";
import { syncAuthorizedShopifyCatalog } from "./admin-products.js";
import { AuthError } from "../lib/auth/errors.js";
import {
  hasSecret,
  resolveSecret,
  storeSecret,
  shopifyAccessTokenRef,
  shopifyWebhookSecretRef,
} from "../clients/secrets.client.js";
import { requestShopifyOfflineToken, saveShopifyOfflineToken } from "../shopify/admin-token.js";
import { fetchShopInfo } from "../shopify/shop.api.js";
import * as shopifyConfigRepo from "../repositories/customer-shopify-config.repo.js";
import { canReadShopifyDiscounts, canReconnectShopifyCoupons, getShopifyMerchantOAuthApp, getShopifyOAuthApp, shopifyCouponImportPath } from "../lib/shopify-oauth-app.js";
import { disconnectShopifyAuthorization } from "../services/brand-config.service.js";
import { handleShopifyPublicLaunch } from "./shopify-public-install.js";

const oauthTtl = 10 * 60 * 1000;
const selectionCookie = "hommio_shopify_install";
const couponRecoveryCookie = "hommio_shopify_coupon_recovery";
const couponRecoveryTtl = 2 * 60 * 1000;
const defaultScopes = ["write_discounts", "read_discounts", "read_orders", "read_customers"];
type OAuthApp = NonNullable<ReturnType<typeof getShopifyOAuthApp>>;
type OAuthState = { customerId: number; shop: string | null; createdAt: number; setup: boolean; checklist?: SetupReturnContext; couponImport?: "connect" | "reconnect" };
const oauthStates = new Map<string, OAuthState>();
const couponRecoveries = new Map<string, { customerId: number; expiresAt: number }>();
const completingBrands = new Set<number>();

function issueShopifyCouponRecovery(customerId: number, secure: boolean) {
  const now = Date.now();
  for (const [token, recovery] of couponRecoveries) {
    if (recovery.expiresAt <= now) couponRecoveries.delete(token);
  }
  const token = randomBytes(24).toString("hex");
  couponRecoveries.set(token, { customerId, expiresAt: now + couponRecoveryTtl });
  return serializeCookie(couponRecoveryCookie, token, {
    path: "/api/admin/coupons/imports", sameSite: "lax", httpOnly: true, secure, maxAge: couponRecoveryTtl / 1000,
  });
}

export function consumeShopifyCouponRecovery(req: IncomingMessage, customerId: number): boolean {
  const token = readCookie(req, couponRecoveryCookie);
  const recovery = token && couponRecoveries.get(token);
  return Boolean(recovery && recovery.customerId === customerId && recovery.expiresAt > Date.now() && couponRecoveries.delete(token));
}

function issueState(customerId: number, shop: string | null, setup: boolean, options: Pick<OAuthState, "checklist" | "couponImport"> = {}) {
  const createdAt = Date.now();
  for (const [state, entry] of oauthStates) {
    if (createdAt - entry.createdAt > oauthTtl) oauthStates.delete(state);
  }
  const state = randomBytes(24).toString("hex");
  oauthStates.set(state, { customerId, shop, createdAt, setup, ...options });
  return state;
}

async function issueAuthorizationState(customerId: number, shop: string, setup: boolean, checklist?: SetupReturnContext, couponImport?: OAuthState["couponImport"]) {
  if (!checklist) return issueState(customerId, shop, setup, { couponImport });
  const state = "g_" + randomBytes(24).toString("hex");
  await saveGuidedShopifyState(state, customerId, shop, checklist);
  return state;
}

function redirectShopifyCouponResult(res: ServerResponse, status: string, cookies = [brandChannelCookie("dtc")]) {
  const query = new URLSearchParams({ shopify_oauth: status });
  res.writeHead(302, {
    Location: shopifyCouponImportPath + "?" + query, "Set-Cookie": cookies, "Cache-Control": "private, no-store",
  });
  res.end();
}

function couponScopes(scopes: string[]) {
  return canReadShopifyDiscounts(scopes) ? scopes : [...scopes, "read_discounts"];
}

function redirectShopifyResult(res: ServerResponse, setup: boolean, status: string, checklist?: SetupReturnContext) {
  if (!checklist) return redirectToProviderPage(res, "shopify", setup, status);
  const query = new URLSearchParams({ setup_context: checklist.token });
  let path = setupPath;
  if (status !== "success") {
    path = "/brand/settings/integrations/shopify";
    query.set("source", setupSource);
    query.set("task_id", "shopify");
    query.set("shopify_oauth", status);
  }
  res.writeHead(302, {
    Location: path + "?" + query, "Set-Cookie": brandChannelCookie("dtc"), "Cache-Control": "private, no-store",
  });
  res.end();
}

function authorizationUrl(shop: string, app: OAuthApp, scopes: string[], state: string) {
  const params = new URLSearchParams({
    client_id: app.clientId,
    scope: [...new Set([...scopes, "read_products"])].join(","),
    redirect_uri: app.redirectUri,
    state,
  });
  return `https://${shop}/admin/oauth/authorize?${params}`;
}

function normalizeShopDomain(shop: string): string {
  return shop
    .trim()
    .replace(/^https?:\/\//, "")
    .replace(/\/$/, "")
    .toLowerCase();
}

function isValidShopDomain(shop: string): boolean {
  return /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop);
}

function verifyShopifyOAuthHmac(url: URL, clientSecret: string): boolean {
  const hmac = url.searchParams.get("hmac");
  if (!hmac) return false;

  const pairs = [...url.searchParams.entries()]
    .filter(([key]) => key !== "hmac" && key !== "signature")
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`);

  const digest = createHmac("sha256", clientSecret)
    .update(pairs.join("&"))
    .digest("hex");

  const a = Buffer.from(digest, "hex");
  const b = Buffer.from(hmac, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

function appAllowsShop(app: OAuthApp, shop: string) {
  return !app.requiredShop || app.requiredShop === shop;
}

async function conflictsWithActiveShop(
  config: Awaited<ReturnType<typeof shopifyConfigRepo.getShopifyConfigByCustomerId>>,
  shop: string,
) {
  return Boolean(config && config.status !== "revoked" && config.shop_domain !== shop &&
    (config.shopify_shop_id || (config.access_token_ref && await hasSecret(config.access_token_ref))));
}

export async function handleShopifyOAuthStart(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const body = await readJsonBody<{ shop?: string; returnTo?: string }>(req);
    await assertRequestCanWriteConfig(req, res, "admin");
    const customerId = await getRequestCustomerId(req, res);
    if (body.returnTo === shopifyCouponImportPath) {
      const config = await shopifyConfigRepo.getShopifyConfigByCustomerId(customerId);
      const shop = config?.status === "active" ? config.shop_domain : "";
      const app = getShopifyMerchantOAuthApp(customerId, shop, config?.shopify_app_client_id ?? undefined);
      if (!app || !canReconnectShopifyCoupons(app, req.headers.origin, shop)) {
        errorJson(res, 409, "This workspace cannot renew Shopify discount authorization for the saved store.");
        return;
      }
      const scopes = app.requestedScopes ?? config?.scopes ?? defaultScopes;
      const state = issueState(customerId, shop, false, { couponImport: "reconnect" });
      json(res, 200, { authorizeUrl: authorizationUrl(shop, app, couponScopes(scopes), state) });
      return;
    }
    const couponImport = body.returnTo === shopifyCouponImportPath + "?connect=1" ? "connect" : undefined;
    const app = getShopifyMerchantOAuthApp(customerId);
    if (!app) {
      errorJson(res, 400, "Shopify OAuth app is not configured for this brand.");
      return;
    }
    if (couponImport && app.requestedScopes && !canReadShopifyDiscounts(app.requestedScopes)) {
      errorJson(res, 409, "This Shopify app does not have discount access.");
      return;
    }
    const setup = isProviderSetupReturn("shopify", body.returnTo);
    let checklist: SetupReturnContext | undefined;
    const [returnPath, returnQuery] = typeof body.returnTo === "string" ? body.returnTo.split("?", 2) : [];
    const requested = new URLSearchParams(returnQuery);
    if (returnPath === setupPath && requested.get("source") === setupSource && requested.get("task_id") === "shopify") {
      const current = await requireCurrentCustomer(req, res);
      const context = await readSetupReturn(customerId, "dtc", current.authUser.id, requested.get("setup_context"));
      if (context?.task_id !== "shopify") {
        errorJson(res, 400, "Open Shopify Connection from the Setup Checklist again.");
        return;
      }
      checklist = context;
    }
    const requestedShop = typeof body.shop === "string" ? normalizeShopDomain(body.shop) : "";
    const config = await shopifyConfigRepo.getShopifyConfigByCustomerId(customerId);
    const reopenInstalledApp = app.installUrl === "https://admin.shopify.com/";
    if (!requestedShop && app.installUrl && !(reopenInstalledApp && config?.shop_domain)) {
      const state = issueState(customerId, null, setup, { checklist, couponImport });
      appendSetCookies(res, [serializeCookie(selectionCookie, state, {
        path: "/api/shopify/oauth", sameSite: "lax", httpOnly: true,
        secure: app.redirectUri.startsWith("https:"), maxAge: oauthTtl / 1000,
      })]);
      json(res, 200, { mode: "choose_shop", authorizeUrl: app.installUrl });
      return;
    }

    const shop = requestedShop || app.requiredShop || config?.shop_domain || "";
    if (!isValidShopDomain(shop) || !appAllowsShop(app, shop)) {
      errorJson(res, 400, !shop ? "Shopify store selection is not configured for this brand."
        : "Use the registered Shopify store for this brand.");
      return;
    }
    if (await conflictsWithActiveShop(config, shop)) {
      errorJson(res, 409, "Disconnect the current Shopify store before connecting another store.");
      return;
    }
    const state = await issueAuthorizationState(customerId, shop, setup, checklist, couponImport);
    const scopes = app.requestedScopes ?? config?.scopes ?? defaultScopes;
    json(res, 200, { authorizeUrl: authorizationUrl(shop, app, couponImport ? couponScopes(scopes) : scopes, state) });
  } catch (err) {
    errorJson(res, err instanceof AuthError ? 401 : 500, err instanceof Error ? err.message : "Failed to start OAuth");
  }
}

export async function handleShopifyOAuthInstall(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  let setup = false;
  let checklist: SetupReturnContext | undefined;
  let couponImport: OAuthState["couponImport"];
  const respond = (status: string) => couponImport ? redirectShopifyCouponResult(res, status) : redirectShopifyResult(res, setup, status, checklist);
  try {
    const selection = readCookie(req, selectionCookie);
    if (!selection && handleShopifyPublicLaunch(res, url)) return;
    await assertRequestCanWriteConfig(req, res, "admin");
    const customerId = await getRequestCustomerId(req, res);
    const saved = selection ? oauthStates.get(selection) : undefined;
    if (!saved || saved.shop !== null || saved.customerId !== customerId || Date.now() - saved.createdAt > oauthTtl) {
      redirectToProviderPage(res, "shopify", false, "invalid_state");
      return;
    }
    setup = saved.setup;
    checklist = saved.checklist;
    couponImport = saved.couponImport;
    const app = getShopifyOAuthApp(customerId);
    const shop = normalizeShopDomain(url.searchParams.get("shop") ?? "");
    const timestamp = Number(url.searchParams.get("timestamp")) * 1000;
    if (!app?.installUrl || !Number.isSafeInteger(timestamp) || Math.abs(Date.now() - timestamp) > oauthTtl ||
        !isValidShopDomain(shop) || !appAllowsShop(app, shop) || url.searchParams.getAll("shop").length !== 1 ||
        url.searchParams.getAll("timestamp").length !== 1 || url.searchParams.getAll("hmac").length !== 1 ||
        !verifyShopifyOAuthHmac(url, app.clientSecret)) {
      respond("invalid_install");
      return;
    }
    const [config, owner] = await Promise.all([
      shopifyConfigRepo.getShopifyConfigByCustomerId(customerId),
      shopifyConfigRepo.getShopifyConfigByShopDomain(shop),
    ]);
    if ((owner && owner.customer_id !== customerId) || await conflictsWithActiveShop(config, shop)) {
      respond("store_in_use");
      return;
    }
    if (!oauthStates.delete(selection!)) {
      respond("invalid_state");
      return;
    }
    const state = await issueAuthorizationState(customerId, shop, setup, checklist, couponImport);
    const scopes = app.requestedScopes ?? config?.scopes ?? defaultScopes;
    res.writeHead(302, { Location: authorizationUrl(shop, app, couponImport ? couponScopes(scopes) : scopes, state),
      "Cache-Control": "private, no-store" });
    res.end();
  } catch {
    respond("failed");
  }
}

export async function handleShopifyOAuthCallback(
  res: ServerResponse,
  url: URL,
): Promise<void> {
  let setup = false;
  let checklist: SetupReturnContext | undefined;
  let completingBrand: number | undefined;
  let couponImport: OAuthState["couponImport"];
  function respond(status: string, redirectUri?: string) {
    if (!couponImport) return redirectShopifyResult(res, setup, status, checklist);
    const cookies = [brandChannelCookie("dtc")];
    if (status === "success" && completingBrand !== undefined && redirectUri) {
      cookies.push(issueShopifyCouponRecovery(completingBrand, redirectUri.startsWith("https:")));
    }
    redirectShopifyCouponResult(res, status, cookies);
  }
  try {
    const shop = normalizeShopDomain(url.searchParams.get("shop") ?? "");
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");

    const savedState = state ? oauthStates.get(state) ?? await consumeGuidedShopifyState(state) : undefined;
    if (state) oauthStates.delete(state);
    const validState = savedState && Date.now() - savedState.createdAt <= oauthTtl;
    setup = Boolean(validState && savedState.setup);
    checklist = validState ? savedState.checklist : undefined;
    couponImport = validState && "couponImport" in savedState ? savedState.couponImport : undefined;
    const failure = url.searchParams.get("error");
    if (failure) {
      respond(failure === "access_denied" ? "denied" : "failed");
      return;
    }
    if (!isValidShopDomain(shop) || !code || !state) {
      respond("invalid_callback");
      return;
    }

    if (!validState) {
      respond("invalid_state");
      return;
    }

    if (savedState.shop !== shop) {
      respond("invalid_shop");
      return;
    }

    const customerId = savedState.customerId;
    const oauthConfig = getShopifyMerchantOAuthApp(customerId, shop);
    if (!oauthConfig || !appAllowsShop(oauthConfig, shop) || !verifyShopifyOAuthHmac(url, oauthConfig.clientSecret)) {
      respond("invalid_hmac");
      return;
    }

    if (completingBrands.has(customerId)) {
      respond("in_progress");
      return;
    }
    completingBrands.add(customerId);
    completingBrand = customerId;

    const existing = await shopifyConfigRepo.getShopifyConfigByCustomerId(customerId);
    if ((couponImport === "reconnect" && (existing?.status !== "active" || existing.shop_domain !== shop)) ||
        await conflictsWithActiveShop(existing, shop)) {
      respond("store_in_use");
      return;
    }
    const sameShop = existing?.shop_domain === shop ? existing : null;
    const accessTokenRef = existing?.access_token_ref ?? shopifyAccessTokenRef(customerId);
    const webhookSecretRef = shopifyWebhookSecretRef(customerId);
    const apiVersion = oauthConfig.apiVersion ?? existing?.api_version ?? env.shopifyApiVersion;
    const { bundle, scopes } = await requestShopifyOfflineToken(shop, oauthConfig, { code, expiring: "1" });
    if (couponImport && !canReadShopifyDiscounts(scopes)) {
      respond("missing_discount_scope");
      return;
    }
    const requestedScopes = oauthConfig.requestedScopes;
    if (requestedScopes && (requestedScopes.some(scope => !scopes.includes(scope)) ||
        scopes.some(scope => !requestedScopes.includes(scope)))) {
      throw new Error("The granted Shopify permissions do not match the restricted test scope.");
    }
    if (!scopes.includes("read_products") && !scopes.includes("write_products")) {
      throw new Error("Shopify did not grant product catalog access.");
    }
    const shopInfo = await fetchShopInfo(shop, bundle.accessToken, apiVersion);
    if (shopInfo.myshopifyDomain.toLowerCase() !== shop) {
      throw new Error("Shopify returned a different store.");
    }

    const legacyWebhookRef = existing?.webhook_secret_ref;
    if (
      legacyWebhookRef &&
      legacyWebhookRef !== webhookSecretRef &&
      (await hasSecret(legacyWebhookRef)) &&
      !(await hasSecret(webhookSecretRef))
    ) {
      const legacyValue = await resolveSecret(legacyWebhookRef);
      await storeSecret(webhookSecretRef, legacyValue);
    }
    if (!(await hasSecret(webhookSecretRef)) && oauthConfig.clientSecret) {
      await storeSecret(webhookSecretRef, oauthConfig.clientSecret);
    }

    await shopifyConfigRepo.upsertShopifyConfig({
      reauthorized: true,
      customerId,
      shopDomain: shop,
      shopifyShopId: shopInfo.id,
      shopName: shopInfo.name,
      shopEmail: shopInfo.email,
      authType: "oauth",
      shopifyAppClientId: oauthConfig.apiVersion || sameShop?.shopify_app_client_id === oauthConfig.clientId
        ? oauthConfig.clientId : null,
      shopifyAppClientSecretRef: null,
      shopifyCustomerAccountClientId: sameShop?.shopify_customer_account_client_id,
      shopifyCustomerAccountClientSecretRef:
        sameShop?.shopify_customer_account_client_secret_ref,
      accessTokenRef,
      webhookSecretRef,
      scopes,
      apiVersion,
      status: "active",
    });

    await saveShopifyOfflineToken(accessTokenRef, bundle);
    if (checklist) {
      try {
        await markSetupReturn(customerId, checklist, {});
        const finish = await startSetupAttempt(customerId, "dtc", "products", checklist.token);
        void syncAuthorizedShopifyCatalog(customerId, shop)
          .then(count => finish(count > 0 ? "succeeded" : "failed"), () => finish("failed"))
          .catch(error => console.error("Could not record setup catalog progress", error));
      } catch (error) {
        console.error("Could not start the guided catalog sync", error);
      }
    } else if (couponImport !== "reconnect") {
      void Promise.resolve().then(() => syncAuthorizedShopifyCatalog(customerId, shop))
        .catch(() => console.warn("[Shopify] Initial catalog sync will retry on the daily schedule.", customerId));
    }
    if (couponImport !== "reconnect") await fillShopifyQuikr(customerId, shop);
    respond("success", oauthConfig.redirectUri);
  } catch (err) {
    if (err && typeof err === "object" && "code" in err && err.code === "23505") {
      respond("store_in_use");
      return;
    }
    console.error(err);
    respond("failed");
  } finally {
    if (completingBrand !== undefined) completingBrands.delete(completingBrand);
  }
}

export async function handleShopifyOAuthDisconnect(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  try {
    await assertRequestCanWriteConfig(req, res, "admin");
    const customerId = await getRequestCustomerId(req, res);
    const config = await disconnectShopifyAuthorization(customerId);
    json(res, 200, config);
  } catch (err) {
    const status = err instanceof AuthError ? 401 : 400;
    errorJson(res, status, err instanceof Error ? err.message : "Failed to disconnect Shopify");
  }
}
