import { env } from "../config/env.js";

export function getKlaviyoOAuthApp(customerId: number) {
  const local = (process.env.NODE_ENV ?? env.nodeEnv) === "development"
    && String(customerId) === process.env.KLAVIYO_LOCAL_BRAND_ID;
  const clientId = local ? process.env.KLAVIYO_LOCAL_CLIENT_ID : env.klaviyoClientId;
  const clientSecret = local ? process.env.KLAVIYO_LOCAL_CLIENT_SECRET : env.klaviyoClientSecret;
  if (!clientId || !clientSecret) return null;

  const redirectUri = local
    ? "http://127.0.0.1:4180/api/klaviyo/callback"
    : env.klaviyoOAuthRedirectUri || `${env.shopifyAppHost.replace(/\/$/, "")}/api/klaviyo/callback`;
  return { clientId, clientSecret, redirectUri };
}
