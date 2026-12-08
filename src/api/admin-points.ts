import { requestTokiRuleSync } from "../integrations/toki-activity-delivery.js";
import { bindMembershipPremises, shopifyIsBound } from "./membership-premises.js";
import { getSupabase } from "../clients/supabase.client.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  configureBrandAction,
  pointsAdminView,
  setActionEnabled,
} from "../brand-console/admin-rewards.js";
import type { Channel } from "../hommio/brand-console.js";
import { AuthError } from "../lib/auth/errors.js";
import { loadActions, freshWorkspace } from "./brand-store.js";
import { saveBrandActionRow } from "../repositories/hommio-brand.repo.js";
import { listCouponCatalog, listShopifyCouponDisplays } from "../repositories/hommio-coupon.repo.js";
import { listCouponDisplayCampaigns } from "../repositories/coupon-campaign.repo.js";
import { savedDiscountDisplay } from "../shopify/coupon-display.js";
import { errorJson, json, readJsonBody, toErrorMessage } from "./http.js";
import { assertRequestCanWriteConfig, getRequestCustomerId } from "./tenant-context.js";

const additionalEarningActions = new Set([
  "open_card", "click_recommended_product", "claim_coupon",
  "purchase_cta_click", "purchase_completed", "complete_recipe", "connect_shopify", "first_nfc_tap", "monthly_nfc_goal",
]);
const supportedActions = new Set([...additionalEarningActions, "add_shopping_item"]);
const newActionLabels = new Map([
  ["first_nfc_tap", "First NFC Tap"], ["monthly_nfc_goal", "Tap at least 4 times per month"],
  ["purchase_cta_click", "Purchase CTA Click"], ["complete_recipe", "Content Completion"], ["connect_shopify", "Shopify Integration"],
]);

function channelOf(value: unknown): Channel {
  return value === "amazon" ? "amazon" : "dtc";
}

export async function handleAdminPointsApi(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  url: URL,
): Promise<boolean> {
  if (!pathname.startsWith("/api/admin/points")) return false;
  const live = pathname === "/api/admin/points" && url.searchParams.get("view") === "live";
  if (live) res.setHeader("Cache-Control", "private, no-store");

  let customerId = 0;
  try {
    customerId = await getRequestCustomerId(req, res);
  } catch (error) {
    const status = error instanceof AuthError ? error.statusCode : 401;
    errorJson(res, status, toErrorMessage(error, "Unauthorized"));
    return true;
  }

  try {
    if (live) {
      const channel = channelOf(url.searchParams.get("channel"));
      if (req.method === "GET") {
        json(res, 200, channel === "amazon" ? { channel, available: false } : await readLivePoints(customerId, url.searchParams.get("scope")));
      } else if (req.method === "POST" && channel === "dtc") {
        await assertRequestCanWriteConfig(req, res);
        const body = await readJsonBody<Record<string, unknown>>(req, 32_000);
        const actions = body.action === "publish-thresholds" ? [] : body.actions;
        if (!["publish", "publish-toki", "publish-thresholds"].includes(String(body.action)) ||
            !Array.isArray(actions) || !Array.isArray(body.thresholds) ||
            (!actions.length && !body.thresholds.length) ||
            actions.some(rule => !rule || typeof rule.key !== "string" || !supportedActions.has(rule.key))) {
          errorJson(res, 400, "Choose points rules or coupon thresholds to publish.");
          return true;
        }
        const db = getSupabase();
        const { data, error } = body.action === "publish-toki"
          ? await db.rpc("hommio_publish_program_points",{p_customer:customerId,p_actions:actions,p_thresholds:body.thresholds,p_toki:true})
          : actions.length
          ? await db.rpc("hommio_publish_points", { p_customer: customerId, p_actions: actions, p_thresholds: body.thresholds })
          : await db.rpc("hommio_publish_point_thresholds", { p_customer: customerId, p_changes: body.thresholds });
        if (error) throw error;
        if (body.action === "publish-toki") requestTokiRuleSync(customerId);
        json(res, 200, { updated: data, ...(body.action === "publish-toki" ? {tokiSync:"pending"} : {}) });
      } else errorJson(res, 405, "Method not allowed");
      return true;
    }
    const workspace = await freshWorkspace(customerId, loadActions, bindMembershipPremises);
    if (req.method === "GET" && pathname === "/api/admin/points") {
      const channel = channelOf(url.searchParams.get("channel"));
      const view = pointsAdminView(workspace, channel);
      if (!view) {
        json(res, 200, { channel: "amazon", available: false });
        return true;
      }
      json(res, 200, view);
      return true;
    }

    if (req.method === "POST" && pathname === "/api/admin/points") {
      const body = await readJsonBody<Record<string, unknown>>(req);
      const channel = channelOf(body.channel);
      if (channel === "amazon") throw new Error("Actions are not available for Amazon");
      const action = typeof body.action === "string" ? body.action : "";
      const key = typeof body.key === "string" ? body.key.trim() : "";
      if (!key) throw new Error("Action key is required");

      if (action === "enable" || action === "disable") {
        setActionEnabled(workspace, key, action === "enable");
        await storeAction(customerId, workspace, key);
        json(res, 200, pointsAdminView(workspace, channel));
        return true;
      }

      if (action === "configure") {
        if (typeof body.points !== "number" || typeof body.maxPoints !== "number") {
          throw new Error("Points and the most one card can earn are required");
        }
        const tiers = Array.isArray(body.tiers)
          ? body.tiers.flatMap((row) => {
            if (!row || typeof row !== "object") return [];
            const record = row as Record<string, unknown>;
            if (typeof record.tier !== "string" || typeof record.points !== "number" || typeof record.maxPoints !== "number") {
              return [];
            }
            return [{ tier: record.tier, points: record.points, maxPoints: record.maxPoints }];
          })
          : [];
        configureBrandAction(workspace, key, { points: body.points, maxPoints: body.maxPoints, tiers });
        await storeAction(customerId, workspace, key);
        json(res, 200, pointsAdminView(workspace, channel));
        return true;
      }

      throw new Error("Unknown points action");
    }

    errorJson(res, 404, "Not found");
    return true;
  } catch (error) {
    if (live) {
      const code = error && typeof error === "object" && "code" in error ? error.code : null;
      if (error instanceof AuthError) errorJson(res, error.statusCode, error.message);
      else if (code === "55000") errorJson(res, 409, toErrorMessage(error, "The points rules changed."));
      else if (code === "22023" || code === "22P02" || code === "22003") errorJson(res, 400, "Check the points rules and coupon thresholds and try again.");
      else if (code === "PGRST202") errorJson(res, 503, "Points publishing is unavailable until the database update is installed.");
      else errorJson(res, 503, "Could not load or save Points.");
    }
    else errorJson(res, 400, toErrorMessage(error, "Request failed"));
    return true;
  }
}

async function readLiveActionRules(customerId: number) {
  const fields = "action_key,points,max_points,enabled";
  const db = getSupabase();
  const dailyFields = `${fields},max_completions_per_day`;
  const full = await db.from("hommio_brand_action").select(`${dailyFields},earning_points_published_at`).eq("customer_id", customerId);
  if (full.error?.code !== "42703") return { ...full, shoppingWritable: !full.error, additionalWritable: !full.error };
  const settings = await db.from("hommio_brand_action").select(dailyFields).eq("customer_id", customerId);
  if (settings.error?.code !== "42703") return { ...settings, shoppingWritable: !settings.error, additionalWritable: false };
  const previous = await db.from("hommio_brand_action").select(fields).eq("customer_id", customerId);
  return { ...previous, data: previous.data?.map(row => ({ ...row, max_completions_per_day: null })), shoppingWritable: false, additionalWritable: false };
}

async function readActionDefinitions() {
  const db = getSupabase();
  const definitions = await db.from("hommio_action_def").select("key,label,active,toki_only").order("key");
  if (definitions.error?.code !== "42703") return definitions;
  const legacy = await db.from("hommio_action_def").select("key,label,active").order("key");
  return { ...legacy, data: legacy.data?.map(row => ({...row,toki_only:false})) };
}

async function readPointsCoupons(customerId: number) {
  const [coupons, displays] = await Promise.all([
    listCouponCatalog(customerId, "dtc"),
    listShopifyCouponDisplays(customerId).catch(() => null),
  ]);
  const shopifyCoupons = coupons.filter(coupon => coupon.channel === "dtc" && coupon.source === "shopify" && coupon.externalId !== "shopify-welcome");
  const missingDisplays = [...new Set(shopifyCoupons.flatMap(coupon =>
    coupon.campaignId && !displays?.has(coupon.id) ? [coupon.campaignId] : []))];
  const campaigns = missingDisplays.length ? await listCouponDisplayCampaigns(customerId, missingDisplays).catch(() => []) : [];
  const displaysByCampaign = new Map(campaigns.map(campaign => [campaign.campaign_id, savedDiscountDisplay(campaign)]));
  return shopifyCoupons.map(coupon => ({ ...coupon,
    shopifyDisplay: displays?.get(coupon.id) ?? displaysByCampaign.get(coupon.campaignId ?? ""),
  }));
}

async function readLivePoints(customerId: number, scope: string | null) {
  const db = getSupabase();
  const tokiRead = db.from("hommio_integration").select("status,toki_shop_domain").eq("customer_id", customerId).eq("provider", "toki").maybeSingle()
    .then(result => result);
  if (scope === "redemption") {
    const { data, error } = await tokiRead;
    if (error) throw error;
    const tokiConnected = data?.status === "ready";
    return { channel: "dtc", available: true, tokiConnected, coupons: tokiConnected ? [] : await readPointsCoupons(customerId) };
  }
  const [definitions, settings, toki, provider, shopifyConnected, coupons, delivery, purchase] = await Promise.all([
    readActionDefinitions(),
    readLiveActionRules(customerId),
    tokiRead,
    db.from("hommio_points_provider").select("provider").eq("customer_id", customerId).maybeSingle(),
    shopifyIsBound(customerId),
    scope === "earning" ? undefined : tokiRead.then(({ data, error }) => error || data?.status === "ready" ? [] : readPointsCoupons(customerId)),
    db.rpc("hommio_toki_activity_status",{p_customer:customerId}),
    db.rpc("hommio_purchase_ready",{p_customer:customerId}),
  ]);
  if (definitions.error || settings.error || toki.error) throw definitions.error || settings.error || toki.error;
  if (provider.error && !["PGRST205", "42P01"].includes(provider.error.code)) throw provider.error;
  const configured = new Map((settings.data ?? []).map(row => [row.action_key, row]));
  const tokiConnected = toki.data?.status === "ready";
  const tokiProgram = provider.data ? provider.data.provider === "toki" : tokiConnected;
  if(tokiConnected && toki.data?.toki_shop_domain && delivery.error)throw delivery.error;
  const sync=delivery.data as {rules:Record<string,string>;eventsToReview:number}|null;
  const catalog = (definitions.data ?? []).filter(action => tokiProgram || !action.toki_only);
  const catalogKeys = new Set(catalog.map(action => action.key));
  const available = catalog.filter(action => action.active && action.key !== "first_subscription");
  const unavailable = [...newActionLabels].filter(([key]) => !catalogKeys.has(key)).map(([key, label]) => ({
    key, label, unavailableReason: "Requires the new earning rules database update.",
  }));
  return {
    channel: "dtc", available: true, balanceSource: tokiProgram ? "toki" : "hommio", tokiConnected, shopifyConnected,
    ...(tokiConnected?{eventsToReview:sync?.eventsToReview??0}:{}),
    actions: [...available.map(({ key, label }) => ({
      key, label, ...(tokiConnected?{tokiSync:sync?.rules?.[key]??null}:{}), points: configured.get(key)?.points ?? null, maxPoints: configured.get(key)?.max_points ?? null,
      enabled: configured.get(key)?.enabled === true,
      maxCompletionsPerDay: configured.get(key)?.max_completions_per_day ?? null,
      ...(key === "purchase_completed" && { unavailableReason: tokiProgram ? "Purchase rewards are managed in Toki."
        : !purchase.data ? "Waiting for verified Shopify payment and order updates." : undefined }),
      writable: (!tokiProgram || (tokiConnected && !["claim_coupon","purchase_completed"].includes(key))) &&
        (key !== "purchase_completed" || purchase.data === true || configured.get(key)?.enabled === true) && (key === "add_shopping_item"
        ? settings.shoppingWritable
        : additionalEarningActions.has(key) && settings.additionalWritable),
    })), ...unavailable.map(action => ({
      ...action, points: null, maxPoints: null, enabled: false, maxCompletionsPerDay: null, writable: false,
    }))],
    coupons,
  };
}

async function storeAction(customerId: number, workspace: Awaited<ReturnType<typeof freshWorkspace>>, key: string): Promise<void> {
  const action = workspace.console.brandActions.find((item) => item.actionKey === key);
  if (!action) return;
  await saveBrandActionRow(customerId, {
    key,
    points: action.points,
    maxPoints: action.maxPoints,
    enabled: action.enabled,
    tiers: action.tiers,
  });
}
