import { env } from "../config/env.js";

const pilotHost = "https://brandhub.hommio.ai";
const localHost = "http://127.0.0.1:4180";
const merchantCallback = "/api/shopify/oauth/callback";
export const shopifyCouponImportPath = "/brand/resources/rewards/import/shopify";

export function canReadShopifyDiscounts(scopes: string[]): boolean {
  return scopes.includes("read_discounts") || scopes.includes("write_discounts");
}

export function canReconnectShopifyCoupons(app: ReturnType<typeof getShopifyOAuthApp>, origin: string | undefined, shop: string): boolean {
  return Boolean(app && origin && app.redirectUri === origin + merchantCallback &&
    /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop) && (!app.requiredShop || app.requiredShop === shop) &&
    (!app.requestedScopes || canReadShopifyDiscounts(app.requestedScopes)));
}

function shopSelectionUrl(): string | null {
  try {
    const url = new URL(process.env.SHOPIFY_APP_INSTALL_URL ?? "");
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    if (url.hostname === "apps.shopify.com" && /^\/[a-z0-9-]+\/?$/.test(url.pathname)) return url.href;
    if (url.hostname === "admin.shopify.com" && url.pathname === "/oauth/install_custom_app") return url.href;
  } catch {
    return null;
  }
  return null;
}

export function getShopifyOAuthApp(customerId: number) {
  const runtime = process.env.NODE_ENV ?? env.nodeEnv;
  const brand = String(customerId);
  const publicHost = env.shopifyAppHost.replace(/\/$/, "");

  const testWorkspace = [
    [process.env.SHOPIFY_PILOT_BRAND_ID, process.env.SHOPIFY_PILOT_SHOP_DOMAIN],
    [process.env.SHOPIFY_REVIEW_BRAND_ID, process.env.SHOPIFY_REVIEW_SHOP_DOMAIN],
    [process.env.SHOPIFY_MERCHANT_QA_BRAND_ID, process.env.SHOPIFY_MERCHANT_QA_SHOP_DOMAIN],
  ].find(([id]) => id === brand);
  if (runtime === "production" && testWorkspace) {
    const clientId = process.env.SHOPIFY_PILOT_CLIENT_ID?.trim();
    const clientSecret = process.env.SHOPIFY_PILOT_CLIENT_SECRET?.trim();
    const requiredShop = testWorkspace[1]?.trim().toLowerCase();
    if (publicHost !== pilotHost || !clientId || !clientSecret || !requiredShop ||
        !/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(requiredShop)) return null;

    return { clientId, clientSecret, requiredShop, redirectUri: publicHost + merchantCallback,
      installUrl: null, requestedScopes: ["read_products", "read_discounts"], apiVersion: "2026-10" };
  }

  if (runtime === "production" && process.env.SHOPIFY_PUBLIC_INSTALL_WORKSPACES === "1" &&
      process.env.SHOPIFY_PUBLIC_INSTALL_ENABLED === "1" && publicHost === pilotHost) {
    const clientId = process.env.SHOPIFY_PILOT_CLIENT_ID?.trim();
    const clientSecret = process.env.SHOPIFY_PILOT_CLIENT_SECRET?.trim();
    if (clientId && clientSecret) {
      return { clientId, clientSecret, requiredShop: null, redirectUri: publicHost + merchantCallback,
        // Private review workspaces can open an already installed app in Shopify Admin.
        // Only a signed launch from Shopify can supply the shop.
        installUrl: shopSelectionUrl() ?? "https://admin.shopify.com/",
        requestedScopes: ["read_products", "read_discounts"], apiVersion: "2026-10" };
    }
  }

  const local = runtime === "development" && brand === process.env.SHOPIFY_LOCAL_BRAND_ID;
  const clientId = local ? process.env.SHOPIFY_LOCAL_CLIENT_ID : env.shopifyClientId;
  const clientSecret = local ? process.env.SHOPIFY_LOCAL_CLIENT_SECRET : env.shopifyClientSecret;
  const requiredShop = local ? process.env.SHOPIFY_LOCAL_SHOP_DOMAIN?.trim().toLowerCase() : null;
  if (!clientId || !clientSecret || (local && !requiredShop)) return null;

  const host = local ? localHost : publicHost;
  return { clientId, clientSecret, requiredShop, redirectUri: host + merchantCallback,
    installUrl: local ? null : shopSelectionUrl(),
    requestedScopes: local && process.env.SHOPIFY_LOCAL_CATALOG_ONLY === "1" ? ["read_products"] : null,
    apiVersion: null };
}

export function getShopifyMerchantOAuthApp(customerId: number, shop?: string, authorizedClientId?: string) {
  const regularApp = getShopifyOAuthApp(customerId);
  const runtime = process.env.NODE_ENV ?? env.nodeEnv;
  // This selects credentials only. OAuth and the exclusive store binding still apply.
  const assigned = String(customerId) === process.env.SHOPIFY_SINGLE_STORE_BRAND_ID ||
    process.env.SHOPIFY_SINGLE_STORE_ADDITIONAL_BRAND_IDS?.split(",").some(id => id.trim() === String(customerId));
  if ((runtime !== "production" && runtime !== "development") || !assigned) return regularApp;

  const host = runtime === "development" ? localHost : env.shopifyAppHost.replace(/\/$/, "");
  const requiredShop = process.env.SHOPIFY_SINGLE_STORE_DOMAIN?.trim().toLowerCase();
  const clientId = process.env.SHOPIFY_SINGLE_STORE_CLIENT_ID?.trim();
  const clientSecret = process.env.SHOPIFY_SINGLE_STORE_CLIENT_SECRET?.trim();
  if ((runtime === "production" && host !== pilotHost) ||
      !requiredShop || !/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(requiredShop) ||
      !clientId || !clientSecret || clientId === regularApp?.clientId) return regularApp;
  if ((shop && shop !== requiredShop) || (authorizedClientId && authorizedClientId !== clientId)) return regularApp;

  return { clientId, clientSecret, requiredShop, redirectUri: host + merchantCallback,
    installUrl: null, requestedScopes: ["read_products", "read_discounts"], apiVersion: "2026-10" };
}
