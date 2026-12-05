import { resolveSecret, storeSecret } from "../clients/secrets.client.js";
import { ShopifyAdminAuthorizationError } from "../clients/shopify.client.js";
import type { CustomerShopifyConfig } from "../coupons/coupon.types.js";
import { getShopifyMerchantOAuthApp } from "../lib/shopify-oauth-app.js";

type TokenConfig = Pick<CustomerShopifyConfig, "customer_id" | "shop_domain" | "access_token_ref">;
type TokenBundle = {
  clientId: string;
  shop: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  refreshExpiresAt: number;
};

const bundlePrefix = "shopify-offline-v1:";
const inFlight = new Map<string, Promise<string>>();

export async function requestShopifyOfflineToken(
  shop: string,
  app: { clientId: string; clientSecret: string },
  grant: Record<string, string>,
) {
  if (!/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop)) {
    throw new Error("Invalid Shopify shop for offline authorization.");
  }
  const response = await fetch(`https://${shop}/admin/oauth/access_token`, {
    method: "POST",
    body: new URLSearchParams({ ...grant, client_id: app.clientId, client_secret: app.clientSecret }),
    redirect: "error",
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) {
    const message = `Shopify offline authorization failed (HTTP ${response.status}).`;
    if ([400, 401, 403].includes(response.status)) throw new ShopifyAdminAuthorizationError(message);
    throw new Error(message);
  }
  const data = await response.json() as Record<string, unknown> | null;
  if (typeof data?.access_token !== "string" || !data.access_token
      || typeof data.refresh_token !== "string" || !data.refresh_token
      || typeof data.expires_in !== "number" || !Number.isFinite(data.expires_in) || data.expires_in <= 0
      || typeof data.refresh_token_expires_in !== "number"
      || !Number.isFinite(data.refresh_token_expires_in) || data.refresh_token_expires_in <= 0) {
    throw new Error("Shopify did not return a renewable offline credential.");
  }
  const now = Date.now();
  const bundle: TokenBundle = {
    clientId: app.clientId,
    shop,
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    expiresAt: now + data.expires_in * 1000,
    refreshExpiresAt: now + data.refresh_token_expires_in * 1000,
  };
  const scopes = typeof data.scope === "string" ? data.scope.split(",").map((scope: string) => scope.trim()).filter(Boolean) : [];
  return { bundle, scopes };
}

export async function saveShopifyOfflineToken(ref: string, bundle: TokenBundle) {
  await storeSecret(ref, bundlePrefix + JSON.stringify(bundle));
}

async function readShopifyAdminToken(config: TokenConfig): Promise<string> {
  const ref = config.access_token_ref;
  const stored = await resolveSecret(ref).catch(error => {
    if (error instanceof Error && error.message.startsWith("Secret not found for ref:")) {
      throw new ShopifyAdminAuthorizationError("Reconnect Shopify to restore the store authorization.");
    }
    throw error;
  });
  if (!stored.startsWith(bundlePrefix)) return stored;
  const bundle = JSON.parse(stored.slice(bundlePrefix.length)) as TokenBundle;
  const shop = config.shop_domain.toLowerCase();
  if (bundle.shop !== shop) throw new ShopifyAdminAuthorizationError("Reconnect Shopify for this store.");
  if (Date.now() + 60_000 < bundle.expiresAt) return bundle.accessToken;

  const app = getShopifyMerchantOAuthApp(config.customer_id, shop, bundle.clientId);
  if (!app || app.clientId !== bundle.clientId || Date.now() >= bundle.refreshExpiresAt
      || (app.requiredShop && app.requiredShop !== shop)) {
    throw new ShopifyAdminAuthorizationError("Reconnect Shopify to renew the store authorization.");
  }
  const result = await requestShopifyOfflineToken(shop, app, {
    grant_type: "refresh_token",
    refresh_token: bundle.refreshToken,
  });
  // Avoid replacing a newer grant saved while this request was in progress.
  if (await resolveSecret(ref) !== stored) {
    return readShopifyAdminToken(config);
  }
  await saveShopifyOfflineToken(ref, result.bundle);
  return result.bundle.accessToken;
}

export async function resolveShopifyAdminToken(config: TokenConfig): Promise<string> {
  const key = JSON.stringify([config.customer_id, config.shop_domain, config.access_token_ref]);
  const pending = inFlight.get(key);
  if (pending) return pending;

  const read = readShopifyAdminToken(config);
  inFlight.set(key, read);
  try {
    return await read;
  } finally {
    inFlight.delete(key);
  }
}
