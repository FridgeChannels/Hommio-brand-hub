import { env } from "../config/env.js";

export function getShopifyOAuthApp(customerId: number) {
  const local = (process.env.NODE_ENV ?? env.nodeEnv) === "development"
    && String(customerId) === process.env.SHOPIFY_LOCAL_BRAND_ID;
  const clientId = local ? process.env.SHOPIFY_LOCAL_CLIENT_ID : env.shopifyClientId;
  const clientSecret = local ? process.env.SHOPIFY_LOCAL_CLIENT_SECRET : env.shopifyClientSecret;
  const requiredShop = local ? process.env.SHOPIFY_LOCAL_SHOP_DOMAIN?.trim().toLowerCase() : null;
  if (!clientId || !clientSecret || (local && !requiredShop)) return null;

  const host = local ? "http://127.0.0.1:4180" : env.shopifyAppHost.replace(/\/$/, "");
  return { clientId, clientSecret, requiredShop, redirectUri: host + "/api/shopify/oauth/callback" };
}
