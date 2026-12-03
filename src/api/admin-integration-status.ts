import type { IncomingMessage, ServerResponse } from "node:http";
import { hasSecret, klaviyoOauthTokenRef } from "../clients/secrets.client.js";
import { getSupabase } from "../clients/supabase.client.js";
import { AuthError } from "../lib/auth/errors.js";
import { getKlaviyoConfigByCustomerId } from "../repositories/customer-klaviyo-config.repo.js";
import { getShopifyConfigByCustomerId } from "../repositories/customer-shopify-config.repo.js";
import { listSellingAccounts } from "../repositories/reorder-amazon.repo.js";
import { errorJson, json } from "./http.js";
import { getRequestCustomerId } from "./tenant-context.js";

interface ConnectionFact {
  status: "connected" | "disconnected" | "refresh_required" | "unknown";
  shop?: string;
  account?: string;
  configured?: boolean;
}

async function shopify(customerId: number): Promise<ConnectionFact> {
  const config = await getShopifyConfigByCustomerId(customerId);
  const shop = config?.shop_domain?.trim() ?? "";
  const connected = config?.status === "active" && shop && config.access_token_ref && await hasSecret(config.access_token_ref);
  return { status: connected ? "connected" : "disconnected", shop };
}

async function klaviyo(customerId: number): Promise<ConnectionFact> {
  const config = await getKlaviyoConfigByCustomerId(customerId);
  const connected = config && await hasSecret(config.oauth_token_ref ?? klaviyoOauthTokenRef(customerId));
  if (!connected) return { status: "disconnected", account: "" };
  const expired = config.token_expires_at && Date.parse(config.token_expires_at) <= Date.now();
  return { status: expired ? "refresh_required" : "connected", account: config.account_name ?? "" };
}

async function toki(customerId: number): Promise<ConnectionFact> {
  const { data, error } = await getSupabase().from("hommio_integration").select("status")
    .eq("customer_id", customerId).eq("provider", "toki").maybeSingle();
  if (error) throw error;
  return { status: data?.status === "ready" ? "connected" : "disconnected" };
}

async function amazon(customerId: number): Promise<ConnectionFact> {
  const accounts = await listSellingAccounts(customerId);
  const configured = accounts.some(account => account.status === "active" && Boolean(account.seller_id?.trim()));
  // A saved catalog scope does not verify external Amazon authorization.
  return { status: configured ? "unknown" : "disconnected", configured };
}

const readers = { shopify, klaviyo, toki, amazon };
const channelProviders = { dtc: ["shopify", "klaviyo", "toki"], amazon: ["amazon"] } as const;

export async function handleIntegrationStatus(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "GET") return errorJson(res, 405, "Method not allowed");

  try {
    const customerId = await getRequestCustomerId(req, res);
    const channel = url.searchParams.get("channel");
    if (channel !== "dtc" && channel !== "amazon") return errorJson(res, 400, "Invalid channel");
    const provider = url.searchParams.get("provider");
    const selected = channelProviders[channel].filter(id => !provider || id === provider);
    if (!selected.length) return errorJson(res, 400, "Provider unavailable in this channel");

    const facts = await Promise.all(selected.map(async id => {
      try {
        return [id, await readers[id](customerId)] as const;
      } catch {
        return [id, { status: "unknown" }] as const;
      }
    }));
    json(res, 200, { channel, providers: Object.fromEntries(facts) });
  } catch (error) {
    errorJson(res, error instanceof AuthError ? error.statusCode : 500, "Could not read integration status");
  }
}
