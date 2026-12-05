import type { IncomingMessage, ServerResponse } from "node:http";
import { hasSecret, klaviyoOauthTokenRef } from "../clients/secrets.client.js";
import { getSupabase } from "../clients/supabase.client.js";
import type { CustomerShopifyConfig } from "../coupons/coupon.types.js";
import { AuthError } from "../lib/auth/errors.js";
import { CUSTOMER_SELECT } from "../lib/auth/getCurrentCustomer.js";
import type { CustomerRecord } from "../lib/auth/types.js";
import { getShopifyOAuthApp } from "../lib/shopify-oauth-app.js";
import { getKlaviyoOAuthApp } from "../klaviyo/oauth-app.js";
import { getKlaviyoConfigByCustomerId } from "../repositories/customer-klaviyo-config.repo.js";
import { getShopifyConfigByCustomerId } from "../repositories/customer-shopify-config.repo.js";
import { listAmazonCatalogSources } from "../services/amazon-catalog.service.js";
import { errorJson, json } from "./http.js";
import { getRequestCustomerId } from "./tenant-context.js";

interface ConnectionFact {
  status: "connected" | "disconnected" | "refresh_required" | "unknown";
  shop?: string;
  account?: string;
  configured?: boolean;
  canConnect?: boolean;
}

type ShopifyProfile = Pick<CustomerShopifyConfig, "shop_domain" | "status" | "access_token_ref">;
const SHOPIFY_PROFILE_SELECT = "shop_domain,status,access_token_ref";

async function shopifyFact(config: ShopifyProfile | null, verifyToken: boolean): Promise<ConnectionFact> {
  const shop = config?.shop_domain?.trim() ?? "";
  if (config?.status !== "active" || !shop || !config.access_token_ref) return { status: "disconnected", shop };
  if (!verifyToken) return { status: "unknown", shop };
  return { status: await hasSecret(config.access_token_ref) ? "connected" : "disconnected", shop };
}

async function shopify(customerId: number, verifyToken = true): Promise<ConnectionFact> {
  const fact = await shopifyFact(await getShopifyConfigByCustomerId(customerId), verifyToken);
  const app = getShopifyOAuthApp(customerId);
  if (fact.status === "disconnected" && app && (app.installUrl || app.requiredShop || fact.shop)) fact.canConnect = true;
  return fact;
}

async function loadShopifyProfile(req: IncomingMessage, res: ServerResponse): Promise<ConnectionFact> {
  let profile: { customerId: number; config: ShopifyProfile | null } | undefined;
  const customerId = await getRequestCustomerId(req, res, async authUserId => {
    const { data, error } = await getSupabase().from("customer")
      .select(`${CUSTOMER_SELECT}, customer_shopify_config(${SHOPIFY_PROFILE_SELECT})`)
      .eq("auth_user_id", authUserId)
      .maybeSingle<CustomerRecord & { customer_shopify_config: ShopifyProfile | null }>();
    if (error) throw error;
    if (!data) return null;
    const { customer_shopify_config, ...customer } = data;
    profile = { customerId: customer.id, config: customer_shopify_config };
    return customer;
  });
  // A session with an already verified brand skips the identity lookup, so read its live settings by ID.
  if (profile?.customerId === customerId) return shopifyFact(profile.config, false);
  const { data, error } = await getSupabase().from("customer_shopify_config").select(SHOPIFY_PROFILE_SELECT)
    .eq("customer_id", customerId).maybeSingle<ShopifyProfile>();
  if (error) throw error;
  return shopifyFact(data, false);
}

export async function readKlaviyoConnection(customerId: number): Promise<ConnectionFact> {
  const config = await getKlaviyoConfigByCustomerId(customerId);
  const connected = config && await hasSecret(config.oauth_token_ref ?? klaviyoOauthTokenRef(customerId));
  if (!connected) return { status: "disconnected", account: "", ...(getKlaviyoOAuthApp(customerId) ? { canConnect: true } : {}) };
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
  const accounts = await listAmazonCatalogSources(customerId);
  const configured = accounts.some(account => Boolean(account.sellerId?.trim()));
  const connected = accounts.some(account => account.connected);
  return { status: connected ? "connected" : configured ? "unknown" : "disconnected", configured };
}

const readers = { shopify, klaviyo: readKlaviyoConnection, toki, amazon };
const channelProviders = { dtc: ["shopify", "klaviyo", "toki"], amazon: ["amazon"] } as const;

export async function handleIntegrationStatus(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  res.setHeader("Cache-Control", "private, no-store");
  if (req.method !== "GET") return errorJson(res, 405, "Method not allowed");

  try {
    const channel = url.searchParams.get("channel");
    const provider = url.searchParams.get("provider");
    const shopOnly = url.searchParams.get("view") === "shop";
    const membership = url.searchParams.get("view") === "membership";
    if (shopOnly && channel === "dtc" && provider === "shopify") {
      const profile = await loadShopifyProfile(req, res);
      return json(res, 200, { channel, providers: { shopify: profile } });
    }
    const customerId = await getRequestCustomerId(req, res);
    if (channel !== "dtc" && channel !== "amazon") return errorJson(res, 400, "Invalid channel");
    if (shopOnly && provider !== "shopify") return errorJson(res, 400, "Shopify provider required");
    if (membership && (channel !== "dtc" || provider)) return errorJson(res, 400, "Membership is only available for DTC.");
    const selected = channelProviders[channel].filter(id => membership ? id === "shopify" || id === "toki" : !provider || id === provider);
    if (!selected.length) return errorJson(res, 400, "Provider unavailable in this channel");

    const facts = await Promise.all(selected.map(async id => {
      try {
        return [id, id === "shopify" ? await shopify(customerId, !membership) : await readers[id](customerId)] as const;
      } catch {
        return [id, { status: "unknown" }] as const;
      }
    }));
    const providers = Object.fromEntries(facts);
    if (membership && providers.toki?.status==="connected") {
      const {data,error} = await getSupabase().from("hommio_toki_tier").select("name").eq("customer_id",customerId).order("name");
      json(res,200,{channel,providers,observedTiers:error ? null : (data??[]).map(row=>row.name)});
      return;
    }
    json(res,200,{channel,providers});
  } catch (error) {
    errorJson(res, error instanceof AuthError ? error.statusCode : 500, "Could not read integration status");
  }
}
