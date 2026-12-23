import { readStoreActivities, checkActivity, type ActivityRule } from "../integrations/toki-activities.js";
import { TOKI_API_ORIGIN } from "../integrations/toki-client.js";
import { resolveTokiSecret } from "../integrations/toki-credentials.js";
import { getShopifyConfigByCustomerId } from "../repositories/customer-shopify-config.repo.js";
import { requestTokiRuleSync } from "../integrations/toki-activity-delivery.js";
import { bindMembershipPremises, shopifyIsBound } from "./membership-premises.js";
import { isTokiBound } from "../integrations/toki-binding.js";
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
import { isUuid, saveBrandActionRow } from "../repositories/hommio-brand.repo.js";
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
const firstMagnetTapLabel = "First magnet tap";
const newActionLabels = new Map([
  ["first_nfc_tap", firstMagnetTapLabel], ["monthly_nfc_goal", "Tap at least 4 times per month"],
  ["purchase_cta_click", "Purchase CTA Click"], ["complete_recipe", "Content Completion"], ["connect_shopify", "Shopify Integration"],
]);

function channelOf(value: unknown): Channel {
  return value === "amazon" ? "amazon" : "dtc";
}

function validSurveyReward(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const { id, revision, points, maxPoints } = value as Record<string, unknown>;
  const whole = (number: unknown): number is number => typeof number === "number" &&
    Number.isInteger(number) && number >= 0 && number <= 2147483647;
  return typeof id === "string" && isUuid(id) && whole(revision) &&
    (points === null ? maxPoints === null : whole(points) && points > 0 && (maxPoints === null || whole(maxPoints)));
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
        const scope = url.searchParams.get("scope");
        if (channel === "amazon") json(res, 200, { channel, available: false });
        else if (scope === "toki-activities") json(res, 200, await storeActivities(customerId));
        else if (scope === "toki-sync") json(res, 200, await checkTokiRules(customerId));
        else if (scope === "survey-rewards") {
          const { data, error } = await getSupabase().rpc("hommio_points_survey_rewards", { p_customer: customerId });
          if (error) throw error;
          json(res, 200, { surveyRewards: data });
        } else json(res, 200, await readLivePoints(customerId, scope, scope === "earning" && url.searchParams.get("visible") === "1"));
      } else if (req.method === "POST" && channel === "dtc") {
        await assertRequestCanWriteConfig(req, res);
        const body = await readJsonBody<Record<string, unknown>>(req, 32_000);
        if (body.action === "retry-toki") {
          if (typeof body.key !== "string" || !supportedActions.has(body.key)) {
            errorJson(res, 400, "Choose an earning rule.");
            return true;
          }
          const connection = await activeTokiStore(customerId);
          if (!connection) {
            errorJson(res, 409, "Reconnect Toki for this store.");
            return true;
          }
          const { data, error } = await getSupabase().from("hommio_toki_activity_rule")
            .update({ next_at: new Date().toISOString(), sync_status: "pending" })
            .eq("customer_id", customerId).eq("shop_domain", connection.shop).eq("rule_key", body.key)
            .eq("sync_status", "retry").is("lease", null).is("attempted_version", null).select("id").maybeSingle();
          if (error) throw error;
          if (data) requestTokiRuleSync(customerId);
          json(res, 200, { queued: Boolean(data) });
          return true;
        }
        const actions = body.action === "publish-thresholds" ? [] : body.actions;
        const surveyRewards = body.surveyRewards === undefined ? [] : body.surveyRewards;
        if (!["publish", "publish-toki", "publish-thresholds"].includes(String(body.action)) ||
            !Array.isArray(actions) || !Array.isArray(body.thresholds) || !Array.isArray(surveyRewards) ||
            (!actions.length && !body.thresholds.length && !surveyRewards.length) ||
            actions.some(rule => !rule || typeof rule.key !== "string" || !supportedActions.has(rule.key))) {
          errorJson(res, 400, "Choose points rules or coupon thresholds to publish.");
          return true;
        }
        const db = getSupabase();
        if (surveyRewards.length) {
          if (body.action === "publish-thresholds" || body.thresholds.length || surveyRewards.some(rule => !validSurveyReward(rule))) {
            errorJson(res, 400, "Check the survey reward points and maximum before saving.");
            return true;
          }
          const toki = body.action === "publish-toki";
          const { data, error } = await db.rpc("hommio_save_points_survey_rewards", {
            p_customer: customerId, p_actions: actions, p_rewards: surveyRewards, p_toki: toki,
          });
          if (error) throw error;
          if (toki) requestTokiRuleSync(customerId);
          json(res, 200, { ...data, ...(toki && actions.length ? { tokiSync: "pending" } : {}) });
          return true;
        }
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
      else if (code === "PGRST202") errorJson(res, 503, req.method === "GET"
        ? "Survey rewards are unavailable until the database update is installed."
        : "Points publishing is unavailable until the database update is installed.");
      else errorJson(res, 503, req.method === "GET" ? "Couldn’t load points rules. Try again." : "Could not publish points rules.");
    }
    else errorJson(res, 400, toErrorMessage(error, "Request failed"));
    return true;
  }
}

async function activeTokiStore(customerId: number) {
  const [store, { data, error }] = await Promise.all([
    getShopifyConfigByCustomerId(customerId, { activeOnly: true }),
    getSupabase().from("hommio_integration").select("status,secret_ref,toki_shop_domain,toki_reauthorization_required")
      .eq("customer_id", customerId).eq("provider", "toki").maybeSingle(),
  ]);
  if (error) throw error;
  const shop = store?.shop_domain?.toLowerCase();
  if (!shop || !store?.access_token_ref || !isTokiBound(data) || data?.toki_reauthorization_required ||
      data?.toki_shop_domain !== shop) return null;
  return { shop, ref: data.secret_ref as string };
}

async function storeActivities(customerId:number) {
  const connection = await activeTokiStore(customerId);
  if (!connection) return { activities:null };
  const {shop,ref} = connection;
  const [{ data, error },apiKey] = await Promise.all([
    getSupabase().from("hommio_toki_activity_rule").select("external_id")
      .eq("customer_id",customerId).eq("shop_domain",shop),
    resolveTokiSecret(customerId,ref),
  ]);
  if (error) throw error;
  const config={apiUrl:TOKI_API_ORIGIN,shopDomain:shop,apiKey};
  const activities=await readStoreActivities(config,shop,new Set((data??[]).map(row=>row.external_id)));
  return {activities};
}

async function checkTokiRules(customerId: number) {
  const connection = await activeTokiStore(customerId);
  if (!connection) return { reconnect: true };
  const { shop, ref } = connection;
  const { data, error } = await getSupabase().from("hommio_toki_activity_rule")
    .select("id,rule_key,desired,external_id,sync_status,version,synced_version")
    .eq("customer_id", customerId).eq("shop_domain", shop).in("rule_key", [...supportedActions]);
  if (error) throw error;
  const rows = data ?? [];
  const ready = rows.filter(row => row.sync_status === "ready" && row.external_id && row.version === row.synced_version);
  const rules = Object.fromEntries(rows.map(row => {
    if (row.sync_status !== "ready") return [row.rule_key, row.sync_status];
    if (row.version !== row.synced_version) return [row.rule_key, "pending"];
    return [row.rule_key, !row.external_id && row.desired?.enabled ? "drift" : "ready"];
  }));
  if (!ready.length) return { rules };
  const config = { apiUrl: TOKI_API_ORIGIN, shopDomain: shop, apiKey: await resolveTokiSecret(customerId, ref) };
  await Promise.all(ready.map(async row => {
    const rule: ActivityRule = { ...row.desired, alias: "hommio-" + row.id };
    try {
      rules[row.rule_key] = await checkActivity(config, shop, rule, row.external_id) ? "ready" : "drift";
    } catch {
      rules[row.rule_key] = "unknown";
    }
  }));
  return { rules };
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
  const shopifyCoupons = coupons.filter(coupon => coupon.channel === "dtc" && coupon.source === "shopify" && coupon.externalId !== "shopify-welcome" &&
    !coupon.archivedAt && (coupon.enabled || coupon.publishedOnce) && coupon.unlocks.some(rule => rule.conditionKey === "points" && rule.audience === "everyone" && rule.points > 0));
  const missingDisplays = [...new Set(shopifyCoupons.flatMap(coupon =>
    coupon.campaignId && !displays?.has(coupon.id) ? [coupon.campaignId] : []))];
  const campaigns = missingDisplays.length ? await listCouponDisplayCampaigns(customerId, missingDisplays).catch(() => []) : [];
  const displaysByCampaign = new Map(campaigns.map(campaign => [campaign.campaign_id, savedDiscountDisplay(campaign)]));
  return shopifyCoupons.map(coupon => ({ ...coupon,
    shopifyDisplay: displays?.get(coupon.id) ?? displaysByCampaign.get(coupon.campaignId ?? ""),
  }));
}

async function readLivePoints(customerId: number, scope: string | null, visibleOnly: boolean) {
  const db = getSupabase();
  const tokiRead = db.from("hommio_integration").select("status,secret_ref,toki_shop_domain,toki_reauthorization_required").eq("customer_id", customerId).eq("provider", "toki").maybeSingle()
    .then(result => result);
  if (scope === "redemption") {
    const { data, error } = await tokiRead;
    if (error) throw error;
    // A ready integration still reserves the program when its credentials need renewal.
    const tokiProgram = data?.status === "ready";
    return { channel: "dtc", available: true, tokiConnected: isTokiBound(data),
      balanceSource: tokiProgram ? "toki" : "hommio", coupons: tokiProgram ? [] : await readPointsCoupons(customerId) };
  }
  const [definitions, settings, toki, provider, shopifyConnected, coupons, delivery, purchase] = await Promise.all([
    readActionDefinitions(),
    readLiveActionRules(customerId),
    tokiRead,
    db.from("hommio_points_provider").select("provider").eq("customer_id", customerId).maybeSingle(),
    shopifyIsBound(customerId),
    scope === "earning" ? undefined : tokiRead.then(({ data, error }) => error || data?.status === "ready" ? [] : readPointsCoupons(customerId)),
    tokiRead.then(({ data, error }) => error || !isTokiBound(data) ? null :
      db.rpc("hommio_toki_activity_status", { p_customer: customerId })),
    visibleOnly ? null : tokiRead.then(({ data, error }) => error || data?.status === "ready" ? null :
      db.rpc("hommio_purchase_ready", { p_customer: customerId })),
  ]);
  if (definitions.error || settings.error || toki.error) throw definitions.error || settings.error || toki.error;
  if (provider.error && !["PGRST205", "42P01"].includes(provider.error.code)) throw provider.error;
  const configured = new Map((settings.data ?? []).map(row => [row.action_key, row]));
  const tokiConnected = isTokiBound(toki.data);
  const tokiProgram = provider.data ? provider.data.provider === "toki" : toki.data?.status === "ready";
  if (toki.data?.toki_shop_domain && delivery?.error) throw delivery.error;
  const sync = delivery?.data as {rules:Record<string,string>;eventsToReview:number}|null|undefined;
  const catalog = (definitions.data ?? []).filter(action => tokiProgram || !action.toki_only);
  const catalogKeys = new Set(catalog.map(action => action.key));
  const available = catalog.filter(action => action.active && action.key !== "first_subscription" &&
    (!visibleOnly || action.key !== "purchase_completed"));
  const unavailable = [...newActionLabels].filter(([key]) => !catalogKeys.has(key)).map(([key, label]) => ({
    key, label, unavailableReason: "Requires the new earning rules database update.",
  }));
  return {
    channel: "dtc", available: true, balanceSource: tokiProgram ? "toki" : "hommio", tokiConnected, shopifyConnected,
    ...(tokiConnected?{needsReconnect:toki.data?.toki_reauthorization_required===true,eventsToReview:sync?.eventsToReview??0}:{}),
    actions: [...available.map(({ key, label }) => ({
      key, label: key === "first_nfc_tap" ? firstMagnetTapLabel : label,
      ...(tokiConnected?{configured:configured.has(key),tokiSync:sync?.rules?.[key]??null}:{}), points: configured.get(key)?.points ?? null, maxPoints: configured.get(key)?.max_points ?? null,
      enabled: configured.get(key)?.enabled === true,
      maxCompletionsPerDay: configured.get(key)?.max_completions_per_day ?? null,
      ...(key === "purchase_completed" && { unavailableReason: tokiProgram ? "Purchase rewards are managed in Toki."
        : !purchase?.data ? "Waiting for verified Shopify payment and order updates." : undefined }),
      writable: (!tokiProgram || (tokiConnected && !["claim_coupon","purchase_completed"].includes(key))) &&
        (key !== "purchase_completed" || purchase?.data === true || configured.get(key)?.enabled === true) && (key === "add_shopping_item"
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
