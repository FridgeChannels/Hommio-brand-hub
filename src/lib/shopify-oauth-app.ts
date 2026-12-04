import { env } from "../config/env.js";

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
  const local = (process.env.NODE_ENV ?? env.nodeEnv) === "development"
    && String(customerId) === process.env.SHOPIFY_LOCAL_BRAND_ID;
  const clientId = local ? process.env.SHOPIFY_LOCAL_CLIENT_ID : env.shopifyClientId;
  const clientSecret = local ? process.env.SHOPIFY_LOCAL_CLIENT_SECRET : env.shopifyClientSecret;
  const requiredShop = local ? process.env.SHOPIFY_LOCAL_SHOP_DOMAIN?.trim().toLowerCase() : null;
  if (!clientId || !clientSecret || (local && !requiredShop)) return null;

  const host = local ? "http://127.0.0.1:4180" : env.shopifyAppHost.replace(/\/$/, "");
  return { clientId, clientSecret, requiredShop, redirectUri: host + "/api/shopify/oauth/callback",
    installUrl: local ? null : shopSelectionUrl() };
}
