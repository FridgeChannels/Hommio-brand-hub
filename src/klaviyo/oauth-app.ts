import { env } from "../config/env.js";

export function getKlaviyoMultiBrandOAuthApp(customerId: number) {
  const runtime = process.env.NODE_ENV ?? env.nodeEnv;
  const privateBrand = process.env.KLAVIYO_OAUTH_BRAND_ID?.trim();
  if (runtime !== "production" || String(customerId) === privateBrand) return null;

  const clientId = process.env.KLAVIYO_MULTI_BRAND_CLIENT_ID?.trim();
  const clientSecret = process.env.KLAVIYO_MULTI_BRAND_CLIENT_SECRET?.trim();
  const host = env.shopifyAppHost.replace(/\/$/, "");
  if (!clientId || !clientSecret || !host.startsWith("https://")) return null;

  return { clientId, clientSecret, redirectUri: `${host}/api/klaviyo/callback` };
}

export function getKlaviyoOAuthApp(customerId: number) {
  const sharedApp = getKlaviyoMultiBrandOAuthApp(customerId);
  if (sharedApp) return sharedApp;

  const runtime = process.env.NODE_ENV ?? env.nodeEnv;
  const brand = String(customerId);
  const restrictedBrand = process.env.KLAVIYO_OAUTH_BRAND_ID?.trim();
  if (runtime === "production" && restrictedBrand && brand !== restrictedBrand) return null;

  const local = runtime === "development" && brand === process.env.KLAVIYO_LOCAL_BRAND_ID;
  const clientId = local ? process.env.KLAVIYO_LOCAL_CLIENT_ID : env.klaviyoClientId;
  const clientSecret = local ? process.env.KLAVIYO_LOCAL_CLIENT_SECRET : env.klaviyoClientSecret;
  if (!clientId || !clientSecret) return null;

  const redirectUri = local
    ? "http://127.0.0.1:4180/api/klaviyo/callback"
    : env.klaviyoOAuthRedirectUri || `${env.shopifyAppHost.replace(/\/$/, "")}/api/klaviyo/callback`;
  return { clientId, clientSecret, redirectUri };
}
