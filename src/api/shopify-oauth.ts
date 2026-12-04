import { isProviderSetupReturn, redirectToProviderPage } from "./brand-oauth-return.js";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { env } from "../config/env.js";
import { appendSetCookies, readCookie, serializeCookie } from "../lib/supabase/cookies.js";
import { readJsonBody, json, errorJson } from "./http.js";
import { assertRequestCanWriteConfig, getRequestCustomerId } from "./tenant-context.js";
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
import { getShopifyOAuthApp } from "../lib/shopify-oauth-app.js";
import { disconnectShopifyAuthorization } from "../services/brand-config.service.js";
import { handleShopifyPublicLaunch } from "./shopify-public-install.js";

const oauthTtl = 10 * 60 * 1000;
const selectionCookie = "hommio_shopify_install";
const defaultScopes = ["write_discounts", "read_discounts", "read_orders", "read_customers"];
type OAuthApp = NonNullable<ReturnType<typeof getShopifyOAuthApp>>;
type OAuthState = { customerId: number; shop: string | null; createdAt: number; setup: boolean };
const oauthStates = new Map<string, OAuthState>();
const completingBrands = new Set<number>();

function issueState(customerId: number, shop: string | null, setup: boolean) {
  const createdAt = Date.now();
  for (const [state, entry] of oauthStates) {
    if (createdAt - entry.createdAt > oauthTtl) oauthStates.delete(state);
  }
  const state = randomBytes(24).toString("hex");
  oauthStates.set(state, { customerId, shop, createdAt, setup });
  return state;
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
    await assertRequestCanWriteConfig(req, res);
    const customerId = await getRequestCustomerId(req, res);
    const app = getShopifyOAuthApp(customerId);
    if (!app) {
      errorJson(res, 400, "Shopify OAuth app is not configured for this brand.");
      return;
    }
    const setup = isProviderSetupReturn("shopify", body.returnTo);
    const requestedShop = typeof body.shop === "string" ? normalizeShopDomain(body.shop) : "";
    if (!requestedShop && app.installUrl) {
      const state = issueState(customerId, null, setup);
      appendSetCookies(res, [serializeCookie(selectionCookie, state, {
        path: "/api/shopify/oauth", sameSite: "lax", httpOnly: true,
        secure: app.redirectUri.startsWith("https:"), maxAge: oauthTtl / 1000,
      })]);
      json(res, 200, { mode: "choose_shop", authorizeUrl: app.installUrl });
      return;
    }

    const config = await shopifyConfigRepo.getShopifyConfigByCustomerId(customerId);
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
    const state = issueState(customerId, shop, setup);
    const scopes = app.requestedScopes ?? config?.scopes ?? defaultScopes;
    json(res, 200, { authorizeUrl: authorizationUrl(shop, app, scopes, state) });
  } catch (err) {
    errorJson(res, err instanceof AuthError ? 401 : 500, err instanceof Error ? err.message : "Failed to start OAuth");
  }
}

export async function handleShopifyOAuthInstall(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  let setup = false;
  try {
    const selection = readCookie(req, selectionCookie);
    if (!selection && handleShopifyPublicLaunch(res, url)) return;
    await assertRequestCanWriteConfig(req, res);
    const customerId = await getRequestCustomerId(req, res);
    const saved = selection ? oauthStates.get(selection) : undefined;
    if (!saved || saved.shop !== null || saved.customerId !== customerId || Date.now() - saved.createdAt > oauthTtl) {
      redirectToProviderPage(res, "shopify", false, "invalid_state");
      return;
    }
    setup = saved.setup;
    const app = getShopifyOAuthApp(customerId);
    const shop = normalizeShopDomain(url.searchParams.get("shop") ?? "");
    const timestamp = Number(url.searchParams.get("timestamp")) * 1000;
    if (!app?.installUrl || !Number.isSafeInteger(timestamp) || Math.abs(Date.now() - timestamp) > oauthTtl ||
        !isValidShopDomain(shop) || !appAllowsShop(app, shop) || url.searchParams.getAll("shop").length !== 1 ||
        url.searchParams.getAll("timestamp").length !== 1 || url.searchParams.getAll("hmac").length !== 1 ||
        !verifyShopifyOAuthHmac(url, app.clientSecret)) {
      redirectToProviderPage(res, "shopify", setup, "invalid_install");
      return;
    }
    const config = await shopifyConfigRepo.getShopifyConfigByCustomerId(customerId);
    if (await conflictsWithActiveShop(config, shop)) {
      redirectToProviderPage(res, "shopify", setup, "store_in_use");
      return;
    }
    if (!oauthStates.delete(selection!)) {
      redirectToProviderPage(res, "shopify", setup, "invalid_state");
      return;
    }
    const state = issueState(customerId, shop, setup);
    res.writeHead(302, { Location: authorizationUrl(shop, app, config?.scopes ?? defaultScopes, state),
      "Cache-Control": "private, no-store" });
    res.end();
  } catch {
    redirectToProviderPage(res, "shopify", setup, "failed");
  }
}

export async function handleShopifyOAuthCallback(
  res: ServerResponse,
  url: URL,
): Promise<void> {
  let setup = false;
  let completingBrand: number | undefined;
  try {
    const shop = normalizeShopDomain(url.searchParams.get("shop") ?? "");
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");

    const savedState = state ? oauthStates.get(state) : undefined;
    if (state) oauthStates.delete(state);
    const validState = savedState && Date.now() - savedState.createdAt <= oauthTtl;
    setup = Boolean(validState && savedState.setup);
    const failure = url.searchParams.get("error");
    if (failure) {
      redirectToProviderPage(res, "shopify", setup, failure === "access_denied" ? "denied" : "failed");
      return;
    }
    if (!isValidShopDomain(shop) || !code || !state) {
      redirectToProviderPage(res, "shopify", setup, "invalid_callback");
      return;
    }

    if (!validState) {
      redirectToProviderPage(res, "shopify", setup, "invalid_state");
      return;
    }

    if (savedState.shop !== shop) {
      redirectToProviderPage(res, "shopify", setup, "invalid_shop");
      return;
    }

    const customerId = savedState.customerId;
    const oauthConfig = getShopifyOAuthApp(customerId);
    if (!oauthConfig || !appAllowsShop(oauthConfig, shop) || !verifyShopifyOAuthHmac(url, oauthConfig.clientSecret)) {
      redirectToProviderPage(res, "shopify", setup, "invalid_hmac");
      return;
    }

    if (completingBrands.has(customerId)) {
      redirectToProviderPage(res, "shopify", setup, "in_progress");
      return;
    }
    completingBrands.add(customerId);
    completingBrand = customerId;

    const existing = await shopifyConfigRepo.getShopifyConfigByCustomerId(customerId);
    if (await conflictsWithActiveShop(existing, shop)) {
      redirectToProviderPage(res, "shopify", setup, "store_in_use");
      return;
    }
    const sameShop = existing?.shop_domain === shop ? existing : null;
    const accessTokenRef = existing?.access_token_ref ?? shopifyAccessTokenRef(customerId);
    const webhookSecretRef = shopifyWebhookSecretRef(customerId);
    const apiVersion = oauthConfig.apiVersion ?? existing?.api_version ?? env.shopifyApiVersion;
    const { bundle, scopes } = await requestShopifyOfflineToken(shop, oauthConfig, { code, expiring: "1" });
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
    redirectToProviderPage(res, "shopify", setup, "success");
  } catch (err) {
    console.error(err);
    redirectToProviderPage(res, "shopify", setup, "failed");
  } finally {
    if (completingBrand !== undefined) completingBrands.delete(completingBrand);
  }
}

export async function handleShopifyOAuthDisconnect(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  try {
    await assertRequestCanWriteConfig(req, res);
    const customerId = await getRequestCustomerId(req, res);
    const config = await disconnectShopifyAuthorization(customerId);
    json(res, 200, config);
  } catch (err) {
    const status = err instanceof AuthError ? 401 : 400;
    errorJson(res, status, err instanceof Error ? err.message : "Failed to disconnect Shopify");
  }
}
