import type { IncomingMessage, ServerResponse } from "node:http";
import { isDeepStrictEqual } from "node:util";
import type { CouponCatalogRow } from "../brand-console/workflows.js";
import { getSupabase } from "../clients/supabase.client.js";
import { importCouponWorkbookRows, parseCouponWorkbookRows } from "../coupons/import-workbook.js";
import { setupAttempt } from "./setup-checklist-live.js";
import { importSelectedShopifyCodeDiscounts, previewShopifyCodeDiscounts, readShopifyCodeDiscountsByIds, ShopifyCouponAuthorizationError } from "../coupons/sync-campaigns-from-shopify.js";
import { AuthError } from "../lib/auth/errors.js";
import { canReconnectShopifyCoupons, getShopifyMerchantOAuthApp } from "../lib/shopify-oauth-app.js";
import { listCampaignsByCustomerId, listCouponDisplayCampaigns, type CouponDisplayCampaign } from "../repositories/coupon-campaign.repo.js";
import { isHistoricalCouponSample, listCouponCatalog, listShopifyCouponDisplays } from "../repositories/hommio-coupon.repo.js";
import { buildShopifyCouponDisplay, type ShopifyCouponDisplay } from "../shopify/coupon-display.js";
import { errorJson, json, readJsonBody, toErrorMessage } from "./http.js";
import { syncTokiCatalog } from "./admin-toki-catalog.js";
import { consumeShopifyCouponRecovery } from "./shopify-oauth.js";
import { requireCurrentCustomer } from "./tenant-context.js";

const endpoint = "/api/admin/coupons";
const shopifyDiscountId = /^gid:\/\/shopify\/Discount(?:Code)?Node\/\d+$/;

function realCatalog(rows: CouponCatalogRow[]) {
  return rows.filter(row => !isHistoricalCouponSample(row));
}

function savedDiscountDisplay(campaign: CouponDisplayCampaign | undefined) {
  if (!campaign?.discount_type) return undefined;
  const display = buildShopifyCouponDisplay({
    discountType: campaign.discount_type, discountTarget: campaign.discount_target,
    value: campaign.value, currencyCode: campaign.currency_code,
    minPurchaseAmount: campaign.min_purchase_amount, minPurchaseQuantity: campaign.min_purchase_quantity,
    usageLimit: campaign.usage_limit, shopifyUsageLimit: campaign.shopify_usage_limit,
    oncePerCustomer: campaign.once_per_customer, combinesWith: campaign.shopify_combines_with,
    freeShippingRules: campaign.shopify_free_shipping_rules, startsAt: campaign.starts_at, endsAt: campaign.ends_at,
  });
  const storedCodes = campaign.shopify_discount_node_id ? campaign.synced_codes : campaign.local_codes;
  const codes = [...new Set((storedCodes ?? []).map(row => row.code))];
  return {...display,codes:codes.slice(0,2),hasMoreCodes:codes.length > 2};
}

async function saveRefreshedDisplay(customerId: number, existing: CouponCatalogRow[],
  snapshots: ReadonlyMap<string, {shopifyDisplay?: ShopifyCouponDisplay}>, saved: ReadonlyMap<string,ShopifyCouponDisplay>, missingOnly = false) {
  const changed = existing.flatMap(row => {
    const display = snapshots.get(row.externalId)?.shopifyDisplay;
    return row.source === "shopify" && display && !isDeepStrictEqual(display,saved.get(row.id))
      ? [{coupon_id:row.id,customer_id:customerId,display}] : [];
  });
  if (!changed.length) return;
  const {error} = await getSupabase().from("hommio_shopify_coupon_display").upsert(changed,{onConflict:"coupon_id",ignoreDuplicates:missingOnly});
  if (error) throw error;
}

async function inventory(customerId: number, modes: ReadonlyMap<string,string>) {
  const db = getSupabase();
  const ids = [...modes.keys()];
  const counts: Record<string, number> = Object.fromEntries(ids.map(id => [id, 0]));
  const now = new Date().toISOString();
  // Count only the allocatable code states that the registered-card wallet uses.
  for (let start = 0; start < ids.length; start += 50) {
    const batch = ids.slice(start, start + 50);
    const size = 500;
    for (let offset = 0; ; offset += size) {
      const {data, error} = await db.from("fc_coupon_code").select("campaign_id,usage_mode")
        .eq("customer_id", customerId).in("campaign_id", batch)
        .or("and(usage_mode.eq.unique,status.eq.available),and(usage_mode.eq.shared,status.in.(available,assigned))")
        .or(`expires_at.is.null,expires_at.gt.${now}`).order("coupon_code_id").range(offset,offset + size - 1);
      if (error) throw error;
      for (const row of data ?? []) {
        const usageMode = modes.get(row.campaign_id) === "shared_code" ? "shared" : "unique";
        if (row.usage_mode === usageMode) counts[row.campaign_id] = (counts[row.campaign_id] ?? 0) + 1;
      }
      if ((data?.length ?? 0) < size) break;
    }
  }
  return counts;
}

async function shopifyCandidates(customerId: number) {
  const [existing,campaigns,displays] = await Promise.all([
    listCouponCatalog(customerId,"dtc"),listCouponDisplayCampaigns(customerId),listShopifyCouponDisplays(customerId),
  ]);
  const imported = existing.filter(row => row.source === "shopify");
  const byId = new Map(imported.map(row => [row.externalId,row.id]));
  const byCampaign = new Map(imported.map(row => [row.campaignId,row.id]));
  return campaigns.flatMap(c => {
    const id = c.shopify_discount_node_id;
    if (!id) return [];
    const couponId = byCampaign.get(c.campaign_id) ?? byId.get(id);
    const fallback = savedDiscountDisplay(c);
    return [{id,title:c.shopify_discount_title||c.name,status:c.status,startsAt:c.starts_at,endsAt:c.ends_at,
      discountType:c.discount_type,value:c.value,currencyCode:c.currency_code,
      shopifyDisplay:(couponId ? displays.get(couponId) : undefined) ?? (fallback?.codes.length ? fallback : undefined),
      imported:Boolean(couponId)}];
  });
}

export async function handleLiveCoupons(req: IncomingMessage, res: ServerResponse, pathname: string, url: URL) {
  res.setHeader("Cache-Control", "private, no-store");
  let finishAttempt: Awaited<ReturnType<typeof setupAttempt>> = null;
  let shopifyImportCustomer: number | undefined;
  let refreshingShopify = false;
  try {
    const channel = url.searchParams.get("channel");
    if (channel !== "dtc" && channel !== "amazon") {
      errorJson(res,400,"Choose a valid sales channel.");
      return;
    }
    const {customer} = await requireCurrentCustomer(req,res);
    const customerId = Number(customer.id);
    const canWrite = Number(customer.status) === 1;
    const db = getSupabase();
    const readShopifyBinding = () => db.from("customer_shopify_config").select("shop_domain")
      .eq("customer_id",customerId).eq("status","active").not("access_token_ref","is",null).maybeSingle();
    const readProvider = () => db.from("hommio_integration").select("status")
      .eq("customer_id",customerId).eq("provider","toki").maybeSingle();
    if (req.method === "GET" && pathname === endpoint + "/usage" && channel === "dtc") {
      const { data, error } = await db.rpc("hommio_shopify_coupon_usage", { p_customer: customerId });
      if (error && !["PGRST202", "42883"].includes(error.code)) throw error;
      const rows = (data ?? []) as { coupon_id: string; issued: number; used: number }[];
      json(res, 200, { usage: Object.fromEntries(rows.map(({ coupon_id, issued, used }) => [coupon_id, { issued, used }])) });
      return;
    }
    const hydrateCodes = channel === "dtc" && pathname === endpoint + "/shopify-codes";
    if (req.method === "GET" && (pathname === endpoint || hydrateCodes)) {
      const [rows, campaigns, connection, toki, displays] = await Promise.all([
        listCouponCatalog(customerId,channel),
        channel === "dtc" ? listCouponDisplayCampaigns(customerId) : [],
        channel === "dtc" && !hydrateCodes ? readShopifyBinding() : null,
        channel === "dtc" ? readProvider() : null,
        channel === "dtc" ? listShopifyCouponDisplays(customerId) : null,
      ]);
      if (connection?.error || toki?.error) throw connection?.error || toki?.error;
      const tokiBound = toki?.data?.status === "ready";
      const source = channel === "amazon" ? "amazon" : "shopify";
      const byId = new Map(campaigns.map(c => [c.campaign_id,c]));
      const byDiscount = new Map<string, (typeof campaigns)[number] | undefined>();
      for (const campaign of campaigns) {
        const id = campaign.shopify_discount_node_id;
        if (id) byDiscount.set(id, byDiscount.has(id) ? undefined : campaign);
      }
      const coupons = realCatalog(rows).filter(row => row.source === source).map(row => {
        const campaign = row.source === "shopify" ?
          (row.campaignId ? byId.get(row.campaignId) : byDiscount.get(row.externalId)) : undefined;
        return {...row,shopifyDisplay:displays?.get(row.id) ?? savedDiscountDisplay(campaign),
          importSource:row.externalId.startsWith("excel:")?"excel":undefined,campaignId:campaign?.campaign_id??null,
          shopifyLinked:Boolean(campaign?.shopify_discount_node_id),distributionMode:campaign?.distribution_mode,
          campaignStatus:campaign?.status,campaignStartsAt:campaign?.starts_at,campaignEndsAt:campaign?.ends_at};
      });
      const missing = source === "shopify" ? coupons.filter(row => shopifyDiscountId.test(row.externalId) &&
        !displays?.has(row.id) && !row.shopifyDisplay?.codes.length) : [];
      if (hydrateCodes) {
        if (tokiBound || !missing.length) { json(res,200,{displays:{}}); return; }
        shopifyImportCustomer = customerId;
        refreshingShopify = true;
        const snapshots = await readShopifyCodeDiscountsByIds(customerId,[...new Set(missing.map(row=>row.externalId))]);
        await saveRefreshedDisplay(customerId,missing,snapshots,displays ?? new Map(),true);
        json(res,200,{displays:Object.fromEntries(missing.flatMap(row=>{
          const display = snapshots.get(row.externalId)?.shopifyDisplay;
          return display ? [[row.id,display]] : [];
        }))});
        return;
      }
      json(res,200,{channel,source,coupons,canWrite:canWrite&&!tokiBound,tokiBound,
        shop:connection?.data?.shop_domain??null,needsShopifyCodes:!tokiBound&&missing.length>0});
      return;
    }
    if (channel !== "dtc") {
      errorJson(res,405,"Manage Amazon coupons in the Amazon workspace.");
      return;
    }
    if (req.method === "POST" && (!canWrite || req.headers["sec-fetch-site"] === "cross-site" ||
        req.headers["content-type"]?.split(";")[0] !== "application/json")) {
      errorJson(res,403,"Same-origin requests from a brand administrator are required.");
      return;
    }
    if (pathname === endpoint + "/codes" || (req.method === "POST" && pathname === endpoint)) {
      errorJson(res,405,"Coupons and their codes are read-only.");
      return;
    }
    if (req.method === "GET" && pathname === endpoint+"/imports") {
      const [provider,campaigns,connection] = await Promise.all([
        readProvider(),shopifyCandidates(customerId),readShopifyBinding(),
      ]);
      if (provider.error) throw provider.error;
      if (provider.data?.status === "ready") {
        errorJson(res,409,"Toki manages new rewards. Previously issued coupons keep their original terms.");
      } else {
        const shopifyBound = connection.error ? null : Boolean(connection.data?.shop_domain?.trim());
        json(res,200,{campaigns,canWrite,shopifyBound});
      }
      return;
    }
    if (req.method === "POST" && pathname === endpoint + "/toki-sync") {
      await syncTokiCatalog(res, customerId);
      return;
    }
    const provider = await readProvider();
    if (provider.error) throw provider.error;
    if (provider.data?.status==="ready") {
      errorJson(res,409,"Toki manages new rewards. Previously issued coupons keep their original terms.");
      return;
    }
    if (req.method === "POST" && pathname === endpoint + "/imports/excel") {
      finishAttempt = await setupAttempt(req, res, customerId, channel, "coupons");
      const body = await readJsonBody<{ rows?: unknown }>(req, 64_000);
      const imported = await importCouponWorkbookRows(customerId, parseCouponWorkbookRows(body.rows));
      await finishAttempt?.("succeeded");
      json(res, 200, { imported });
      return;
    }
    if (req.method === "GET" && pathname === endpoint+"/inventory") {
      const [catalog, campaigns] = await Promise.all([listCouponCatalog(customerId,channel),listCampaignsByCustomerId(customerId)]);
      const pairs = realCatalog(catalog).filter(row => row.source === "shopify");
      const modes = new Map(campaigns.filter(campaign => pairs.some(row => row.campaignId === campaign.campaign_id ||
        (!row.campaignId && row.externalId === campaign.shopify_discount_node_id)))
        .map(row => [row.campaign_id,row.distribution_mode]));
      json(res,200,{counts:await inventory(customerId,modes)});
      return;
    }
    if (req.method !== "POST") {
      errorJson(res,405,"Method not allowed.");
      return;
    }
    const body = await readJsonBody<Record<string,unknown>>(req,32_000);
    if (pathname === endpoint+"/imports" && body.action === "refresh") {
      if (body.afterReconnect === true && !consumeShopifyCouponRecovery(req, customerId)) {
        errorJson(res,409,"Select Sync coupons to refresh discounts for this workspace.");
        return;
      }
      shopifyImportCustomer = customerId;
      refreshingShopify = true;
      const [snapshots,existing,displays] = await Promise.all([
        previewShopifyCodeDiscounts(customerId),listCouponCatalog(customerId,"dtc"),listShopifyCouponDisplays(customerId),
      ]);
      await saveRefreshedDisplay(customerId,existing,snapshots,displays);
      const imported = new Set(existing.filter(row=>row.source==="shopify").map(row=>row.externalId));
      const campaigns = Array.from(snapshots,([id,snapshot])=>({
        id,title:snapshot.title,status:snapshot.status,startsAt:snapshot.startsAt,endsAt:snapshot.endsAt,
        discountType:snapshot.discountType,value:snapshot.value,currencyCode:snapshot.currencyCode,
        shopifyDisplay:snapshot.shopifyDisplay,imported:imported.has(id),
      }));
      json(res,200,{campaigns,canWrite,shopifyBound:true});
      return;
    }
    if (pathname === endpoint+"/imports" && body.action === "import") {
      shopifyImportCustomer = customerId;
      finishAttempt = await setupAttempt(req, res, customerId, channel, "coupons");
      const ids = body.ids;
      if (!Array.isArray(ids) || !ids.length || ids.length > 100 || !ids.every(id =>
          typeof id === "string" && shopifyDiscountId.test(id))) {
        errorJson(res,400,"Select up to 100 Shopify discounts.");
        return;
      }
      const selected = await importSelectedShopifyCodeDiscounts(customerId,[...new Set(ids as string[])]);
      const inserts = selected.map(({campaign,snapshot}) => ({
        external_id:campaign.shopify_discount_node_id,
        title:snapshot.title,campaign_id:campaign.campaign_id,starts_at:snapshot.startsAt,ends_at:snapshot.endsAt,
        status:snapshot.status,shopify_display:snapshot.shopifyDisplay,
      }));
      if (inserts.length) {
        const {data,error} = await db.rpc("hommio_import_shopify_coupons",{p_customer_id:customerId,p_coupons:inserts});
        if (error) throw error;
        await finishAttempt?.("succeeded");
        json(res,200,{imported:data??0});
        return;
      }
      await finishAttempt?.("succeeded");
      json(res,200,{imported:0});
      return;
    }
    errorJson(res,400,"Check the coupon action.");
  } catch (error) {
    await finishAttempt?.("failed").catch(() => {});
    if (error instanceof ShopifyCouponAuthorizationError && shopifyImportCustomer !== undefined) {
      const {shopDomain} = error;
      const canReconnect = Boolean(shopDomain &&
        canReconnectShopifyCoupons(getShopifyMerchantOAuthApp(shopifyImportCustomer, shopDomain), req.headers.origin, shopDomain));
      const message = !shopDomain ? "Connect Shopify to sync coupons." : canReconnect ? "Reconnect Shopify to sync coupons." :
        "Shopify authorization must be renewed. This workspace is not configured for reconnection.";
      json(res,409,{error:message,code:"shopify_reauthorization_required",canReconnect});
      return;
    }
    if (refreshingShopify && !(error instanceof AuthError)) {
      errorJson(res,503,"Could not sync Shopify coupons. Use Sync coupons to retry.");
      return;
    }
    const message = toErrorMessage(error,"Could not complete the coupon request.");
    errorJson(res,error instanceof AuthError ? error.statusCode : 400,
      /^Vault resolve failed/i.test(message) ? "Could not complete the coupon request." : message);
  }
}
