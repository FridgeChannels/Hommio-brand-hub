import type { ServerResponse } from "node:http";
import { hasSecret } from "../clients/secrets.client.js";
import { ensureKlaviyoAccessToken } from "../klaviyo/klaviyo-oauth.tokens.js";
import { getKlaviyoConfigByCustomerId } from "../repositories/customer-klaviyo-config.repo.js";
import { json } from "./http.js";

const messages = {
  disconnected: "Connect Klaviyo before publishing or resuming a campaign.",
  refresh_required: "Reconnect Klaviyo to publish campaigns.",
  permissions_required: "Update Klaviyo permissions to share customer activity before publishing.",
  unknown: "Could not verify Klaviyo. Check the connection and try again.",
};
export type PublishingStatus = "connected" | keyof typeof messages;

// Check the actual grant. The provider connection alone does not guarantee write access.
export async function publishingStatus(customerId: number): Promise<PublishingStatus> {
  try {
    let config = await getKlaviyoConfigByCustomerId(customerId);
    if (!config?.oauth_token_ref) return "disconnected";
    if (config.token_expires_at && !Number.isFinite(Date.parse(config.token_expires_at))) return "unknown";
    if (config.token_expires_at && Date.parse(config.token_expires_at) <= Date.now() + 60_000) {
      const refreshed = await ensureKlaviyoAccessToken(customerId, config);
      if (!refreshed || refreshed.config.oauth_token_ref !== config.oauth_token_ref) return "refresh_required";
      config = refreshed.config;
    } else if (!await hasSecret(config.oauth_token_ref)) return "refresh_required";
    const granted = new Set((config.scopes ?? "").split(/\s+/));
    return granted.has("events:write") && granted.has("profiles:write") ? "connected" : "permissions_required";
  } catch {
    return "unknown";
  }
}

export async function allowPublishing(res: ServerResponse, customerId: number) {
  const status = await publishingStatus(customerId);
  if (status === "connected") return true;
  json(res, status === "unknown" ? 503 : 409, {code:"klaviyo_required",status,error:messages[status]});
  return false;
}
