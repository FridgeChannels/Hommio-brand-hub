import type { IncomingMessage, ServerResponse } from "node:http";
import { hasSecret, klaviyoOauthTokenRef } from "../clients/secrets.client.js";
import { isTokiBound, membershipSyncTime } from "../integrations/toki-binding.js";
import { getSupabase } from "../clients/supabase.client.js";
import type { CustomerShopifyConfig } from "../coupons/coupon.types.js";
import { AuthError } from "../lib/auth/errors.js";
import { CUSTOMER_SELECT } from "../lib/auth/getCurrentCustomer.js";
import type { CustomerRecord } from "../lib/auth/types.js";
import { getShopifyMerchantOAuthApp } from "../lib/shopify-oauth-app.js";
import { getKlaviyoOAuthApp } from "../klaviyo/oauth-app.js";
import { getKlaviyoConfigByCustomerId } from "../repositories/customer-klaviyo-config.repo.js";
import { getShopifyConfigByCustomerId } from "../repositories/customer-shopify-config.repo.js";
import { listAmazonCatalogSources } from "../services/amazon-catalog.service.js";
import { errorJson, json } from "./http.js";
import { scheduledCounts } from "../services/campaign-launches.js";
import { publishingStatus } from "./campaign-publishing.js";
import { getRequestCustomerId } from "./tenant-context.js";

interface ConnectionFact {
  status: "connected" | "disconnected" | "refresh_required" | "unknown";
  shop?: string;
  account?: string;
  configured?: boolean;
  canConnect?: boolean;
  syncStatus?: string;
  syncedAt?: string | null;
}

type ShopifyProfile = Pick<CustomerShopifyConfig, "shop_domain" | "status" | "access_token_ref">;
const SHOPIFY_PROFILE_SELECT = "shop_domain,status,access_token_ref";

async function shopifyFact(config: ShopifyProfile | null, verifyToken: boolean): Promise<ConnectionFact> {
  const shop = config?.shop_domain?.trim() ?? "";
  if (config?.status !== "active" || !shop || !config.access_token_ref) return { status: "disconnected", shop };
  if (!verifyToken) return { status: "unknown", shop };
  return { status: await hasSecret(config.access_token_ref) ? "connected" : "disconnected", shop };
}

async function verifiedShopify(customerId: number, config: ShopifyProfile | null): Promise<ConnectionFact> {
  const fact = await shopifyFact(config, true);
  const app = getShopifyMerchantOAuthApp(customerId);
  // The installed-app route needs instructions in Settings before leaving Brand Hub.
  const directInstall = app?.installUrl && app.installUrl !== "https://admin.shopify.com/";
  if (fact.status === "disconnected" && app && (directInstall || app.requiredShop || fact.shop)) fact.canConnect = true;
  return fact;
}

async function shopify(customerId: number): Promise<ConnectionFact> {
  return verifiedShopify(customerId, await getShopifyConfigByCustomerId(customerId));
}

async function readShopifyProfile(customerId: number): Promise<ShopifyProfile | null> {
  const { data, error } = await getSupabase().from("customer_shopify_config").select(SHOPIFY_PROFILE_SELECT)
    .eq("customer_id", customerId).maybeSingle<ShopifyProfile>();
  if (error) throw error;
  return data;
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
  return shopifyFact(await readShopifyProfile(customerId), false);
}

export async function readKlaviyoConnection(customerId: number): Promise<ConnectionFact> {
  const config = await getKlaviyoConfigByCustomerId(customerId);
  const connected = config && await hasSecret(config.oauth_token_ref ?? klaviyoOauthTokenRef(customerId));
  if (!connected) return { status: "disconnected", account: "", ...(getKlaviyoOAuthApp(customerId) ? { canConnect: true } : {}) };
  const expired = config.token_expires_at && Date.parse(config.token_expires_at) <= Date.now();
  const syncStatus = config.segment_sync_status;
  return {
    status: expired || syncStatus === "authorization" ? "refresh_required" : "connected",
    account: config.account_name ?? "",
    ...(syncStatus && { syncStatus, syncedAt: config.segment_synced_at ?? null }),
  };
}

async function toki(customerId: number,withShop=false): Promise<ConnectionFact> {
  const read = (columns: string) => getSupabase().from("hommio_integration").select(columns)
    .eq("customer_id", customerId).eq("provider", "toki").maybeSingle<{status:string;secret_ref:string|null;toki_shop_domain:string|null;toki_reauthorization_required?:boolean;checked_at?:string|null;toki_memberships_synced_at?:string|null}>();
  let result = await read("status,secret_ref,toki_shop_domain,toki_reauthorization_required,checked_at,toki_memberships_synced_at");
  if (result.error && ["42703", "PGRST204"].includes(result.error.code)) result = await read("status,secret_ref,toki_shop_domain");
  if (result.error) throw result.error;
  const data = result.data;
  if (!isTokiBound(data)) return { status: "disconnected" };
  const syncedAt = withShop && data && membershipSyncTime(data,customerId);
  return { ...(syncedAt && {syncedAt}), status: data?.toki_reauthorization_required ? "refresh_required" : "connected",
    ...(withShop && data?.toki_shop_domain ? {shop:data.toki_shop_domain} : {}) };
}

async function readTokiSettingsStatus(customerId: number): Promise<ConnectionFact> {
  const [profile, fact] = await Promise.all([readShopifyProfile(customerId), toki(customerId, true)]);
  if (fact.status === "disconnected") return fact;
  if (!fact.shop || profile?.status !== "active" || profile.shop_domain?.trim().toLowerCase() !== fact.shop.toLowerCase()) {
    return { status: "refresh_required" };
  }
  return { status: fact.status, syncedAt: fact.syncedAt ?? null };
}

async function readMembershipStatus(customerId: number) {
  const unknown: ConnectionFact = { status: "unknown" };
  const profileRead = readShopifyProfile(customerId).catch(() => undefined);
  const shopifyCheck = profileRead.then(config => config === undefined ? unknown : verifiedShopify(customerId, config))
    .catch(() => unknown);
  const [profile, tokiStatus] = await Promise.all([profileRead, toki(customerId, true).catch(() => unknown)]);
  if (tokiStatus.status !== "connected") return { providers: { shopify: await shopifyCheck, toki: tokiStatus } };

  const shop = profile?.shop_domain?.trim().toLowerCase();
  if (!shop || shop !== tokiStatus.shop?.toLowerCase()) {
    return { providers: { shopify: await shopifyCheck, toki: unknown }, membershipLevels: null, observedTiers: null };
  }
  if (profile?.status !== "active" || !profile.access_token_ref) {
    return { providers: { shopify: await shopifyCheck, toki: tokiStatus } };
  }
  // The directory and the credential check both depend on the saved profile, and can run in parallel.
  const directory = getSupabase().from("hommio_toki_membership").select("tier_id,name,benefits")
    .eq("customer_id", customerId).eq("shop_domain", shop).eq("is_active", true).order("sort_order").order("name");
  const [shopifyStatus, { data, error }] = await Promise.all([shopifyCheck, directory]);
  const providers = { shopify: shopifyStatus, toki: tokiStatus };
  if (shopifyStatus.status !== "connected") return { providers };
  const membershipLevels = error ? null : (data ?? []);
  return { providers, membershipLevels, observedTiers: membershipLevels?.map(tier => tier.name) ?? null };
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
    if (url.searchParams.get("view") === "publishing") {
      if (channel !== "dtc" || provider !== "klaviyo") return errorJson(res, 400, "DTC Klaviyo is required.");
      if (url.searchParams.get("include") === "scheduled") {
        const scheduled = await scheduledCounts(customerId).catch(()=>null);
        return json(res, 200, {scheduled});
      }
      return json(res, 200, {status: await publishingStatus(customerId)});
    }
    if (shopOnly && provider !== "shopify") return errorJson(res, 400, "Shopify provider required");
    if (membership) {
      if (channel !== "dtc" || provider) return errorJson(res, 400, "Membership is only available for DTC.");
      return json(res, 200, { channel, ...await readMembershipStatus(customerId) });
    }
    const selected = channelProviders[channel].filter(id => !provider || id === provider);
    if (!selected.length) return errorJson(res, 400, "Provider unavailable in this channel");

    const facts = await Promise.all(selected.map(async id => {
      try {
        const reader = id === "toki" && url.searchParams.get("view") === "settings" ? readTokiSettingsStatus : readers[id];
        return [id, await reader(customerId)] as const;
      } catch {
        return [id, { status: "unknown" }] as const;
      }
    }));
    json(res, 200, { channel, providers: Object.fromEntries(facts) });
  } catch (error) {
    errorJson(res, error instanceof AuthError ? error.statusCode : 500, "Could not read integration status");
  }
}
