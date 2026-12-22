import { canOperate } from "../lib/auth/types.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { CouponCatalogRow } from "../brand-console/workflows.js";
import { isTokiBound } from "../integrations/toki-binding.js";
import { getSupabase } from "../clients/supabase.client.js";
import { importCouponWorkbookRows, parseCouponWorkbookRows } from "../coupons/import-workbook.js";
import { setupAttempt } from "./setup-checklist-live.js";
import { importSelectedShopifyCodeDiscounts, previewShopifyCodeDiscounts, readShopifyCodeDiscountsByIds, ShopifyCouponAuthorizationError } from "../coupons/sync-campaigns-from-shopify.js";
import { AuthError } from "../lib/auth/errors.js";
import { canReconnectShopifyCoupons, getShopifyMerchantOAuthApp } from "../lib/shopify-oauth-app.js";
import { listCampaignsByCustomerId, listCouponDisplayCampaigns } from "../repositories/coupon-campaign.repo.js";
import { readCouponPages } from "../repositories/coupon-pages.js";
import { isHistoricalCouponSample, listCouponCatalog, listShopifyCouponDisplays, readShopifyImportSnapshot,
  type ShopifyImportSnapshotRow } from "../repositories/hommio-coupon.repo.js";
import { savedDiscountDisplay, type ShopifyCouponDisplay } from "../shopify/coupon-display.js";
import { errorJson, json, readJsonBody, toErrorMessage } from "./http.js";
import { syncTokiCatalog } from "./admin-toki-catalog.js";
import { consumeShopifyCouponRecovery } from "./shopify-oauth.js";
import { requireCurrentCustomer } from "./tenant-context.js";
import { isUuid } from "../repositories/hommio-brand.repo.js";

const endpoint = "/api/admin/coupons";
const shopifyDiscountId = /^gid:\/\/shopify\/Discount(?:Code)?Node\/\d+$/;

function realCatalog(rows: CouponCatalogRow[]) {
  return rows.filter(row => !isHistoricalCouponSample(row));
}

async function saveMissingDisplays(customerId: number, missing: CouponCatalogRow[],
  snapshots: ReadonlyMap<string, {shopifyDisplay?: ShopifyCouponDisplay}>) {
  const changed = missing.flatMap(row => {
    const display = snapshots.get(row.externalId)?.shopifyDisplay;
    return row.source === "shopify" && display
      ? [{coupon_id:row.id,customer_id:customerId,display}] : [];
  });
  if (!changed.length) return;
  const {error} = await getSupabase().from("hommio_shopify_coupon_display").upsert(changed,{onConflict:"coupon_id",ignoreDuplicates:true});
  if (error) throw error;
}

type ClaimIssue = "missing" | "expired" | "spent" | "disabled" | "mode" | "unavailable" | "inactive" | "unlinked" | "limit" | "shopify_limit" | "unknown";

async function inventory(customerId: number, coupons: CouponCatalogRow[], campaigns: Awaited<ReturnType<typeof listCampaignsByCustomerId>>) {
  const db = getSupabase();
  const issuers = new Map(campaigns.map(row => [row.campaign_id, row]));
  const ids = [...new Set(coupons.flatMap(row => row.campaignId && issuers.has(row.campaignId) ? [row.campaignId] : []))];
  const counts: Record<string, number> = Object.fromEntries(ids.map(id => [id, 0]));
  const issues: Record<string, ClaimIssue> = {};
  const reasons = new Map<string, ClaimIssue>();
  const issued = new Map<string, number>();
  const assigned = new Map<string,number>();
  const now = Date.now();
  for (let start = 0; start < ids.length; start += 50) {
    const batch = ids.slice(start,start + 50);
    const size = 500;
    // Match wallet eligibility without selecting or returning customer codes.
    for (let offset = 0; ; offset += size) {
      const {data,error} = await db.from("fc_coupon_code").select("campaign_id,usage_mode,status,expires_at,shopify_sync_block")
        .eq("customer_id", customerId).in("campaign_id", batch)
        .order("coupon_code_id").range(offset,offset + size - 1);
      if (error) throw error;
      for (const row of data ?? []) {
        const id = row.campaign_id;
        const shared = issuers.get(id)?.distribution_mode === "shared_code";
        let reason: ClaimIssue;
        if (row.status === "expired" || Date.parse(row.expires_at) <= now) reason = "expired";
        else if (row.shopify_sync_block === "spent") reason = "spent";
        else if (row.shopify_sync_block === "removed") reason = "unavailable";
        else if (row.status === "disabled") reason = "disabled";
        else if (row.usage_mode !== (shared ? "shared" : "unique")) reason = "mode";
        else if (row.status === "available" || (shared && row.status === "assigned")) {
          counts[id]++;
          continue;
        } else if (row.status === "assigned" || row.status === "redeemed") reason = "spent";
        else reason = "unavailable";
        const previous = reasons.get(id);
        reasons.set(id, previous && previous !== reason ? "unavailable" : reason);
      }
      if ((data?.length ?? 0) < size) break;
    }
    // The regular Issued column includes other sources that do not consume the points limit.
    const limited = batch.filter(id => counts[id] && coupons.some(c => c.campaignId === id && (c.claimLimit ?? 0) > 0));
    if (limited.length) {
      const {data,error} = await readCouponPages(db.from("fc_coupon_assignment").select("campaign_id")
        .eq("customer_id", customerId).eq("assignment_reason","hommio_points_unlock")
        .in("campaign_id", limited).order("assignment_id"));
      for (const id of limited) issued.set(id, error ? -1 : 0);
      for (const row of data ?? []) issued.set(row.campaign_id, (issued.get(row.campaign_id) ?? 0) + 1);
    }
    // The shared Shopify limit also covers assignments outside the points program.
    const capped = batch.filter(id => {
      const issuer = issuers.get(id);
      return counts[id] && issuer?.distribution_mode === "shared_code" && issuer.shopify_usage_limit != null;
    });
    if (capped.length) {
      const {data,error} = await readCouponPages(db.from("fc_coupon_assignment").select("campaign_id")
        .eq("customer_id",customerId).in("campaign_id",capped).order("assignment_id"));
      for (const id of capped) assigned.set(id,error ? -1 : 0);
      for (const row of data ?? []) assigned.set(row.campaign_id, (assigned.get(row.campaign_id) ?? 0) + 1);
    }
  }
  for (const coupon of coupons) {
    const id = coupon.campaignId;
    const campaign = id && issuers.get(id);
    if (!id || !campaign) issues[coupon.id] = "unlinked";
    else if (campaign.status !== "active" || (campaign.ends_at && Date.parse(campaign.ends_at) <= now)
      || (campaign.starts_at && Date.parse(campaign.starts_at) > now)) issues[coupon.id] = "inactive";
    else if (counts[id] === 0) issues[coupon.id] = reasons.get(id) ?? "missing";
    else if (assigned.get(id) === -1 || issued.get(id) === -1) issues[coupon.id] = "unknown";
    else if (campaign.shopify_usage_limit != null && (assigned.get(id) ?? 0) >= campaign.shopify_usage_limit)
      issues[coupon.id] = "shopify_limit";
    else if (coupon.claimLimit != null && (issued.get(id) ?? 0) >= coupon.claimLimit) issues[coupon.id] = "limit";
  }
  return {counts,issues};
}

function shopifyCandidate({campaign: c, coupon, display}: ShopifyImportSnapshotRow) {
  const id = c.shopify_discount_node_id;
  if (!id) return [];
  const fallback = display ? undefined : savedDiscountDisplay(c);
  return [{id,title:c.shopify_discount_title||c.name,status:coupon?.status??c.status,
    startsAt:!coupon || coupon.startsAt === undefined ? c.starts_at : coupon.startsAt,
    endsAt:!coupon || coupon.endsAt === undefined ? c.ends_at : coupon.endsAt,
    discountType:c.discount_type,value:c.value,currencyCode:c.currency_code,
    shopifyDisplay:display ?? (fallback?.codes.length ? fallback : undefined),
    imported:Boolean(coupon)}];
}

async function legacyShopifyCandidateRows(customerId: number): Promise<ShopifyImportSnapshotRow[]> {
  const [existing,campaigns,displays] = await Promise.all([
    listCouponCatalog(customerId,"dtc","shopify-import"),
    listCouponDisplayCampaigns(customerId,undefined,"shopify-import-metadata"),
    listShopifyCouponDisplays(customerId),
  ]);
  const imported = existing.filter(row => row.source === "shopify");
  const byId = new Map(imported.map(row => [row.externalId,row]));
  const byCampaign = new Map(imported.map(row => [row.campaignId,row]));
  return campaigns.flatMap(c => {
    const id = c.shopify_discount_node_id;
    if (!id) return [];
    const coupon = byId.get(id) ?? byCampaign.get(c.campaign_id);
    return [{campaign:c,coupon:coupon??null,display:(coupon && displays.get(coupon.id))??null}];
  });
}

async function readLegacyShopifyCodes(customerId: number, rows: ShopifyImportSnapshotRow[]) {
  const missing = rows.filter(row=>!row.display && row.campaign.discount_type);
  for (let start=0;start<missing.length;start+=50) {
    const batch = missing.slice(start,start+50);
    const campaigns = await listCouponDisplayCampaigns(customerId,batch.map(row=>row.campaign.campaign_id),"shopify-import");
    const codes = new Map(campaigns.map(campaign=>[campaign.campaign_id,campaign.synced_codes]));
    for (const row of batch) row.campaign = {...row.campaign,synced_codes:codes.get(row.campaign.campaign_id)??[]};
  }
}

export async function handleLiveCoupons(req: IncomingMessage, res: ServerResponse, pathname: string, url: URL) {
  res.setHeader("Cache-Control", "private, no-store");
  let finishAttempt: Awaited<ReturnType<typeof setupAttempt>> = null;
  let shopifyImportCustomer: number | undefined;
  let refreshingShopify = false;
  let canManageShopify = false;
  try {
    const channel = url.searchParams.get("channel");
    if (channel !== "dtc" && channel !== "amazon") {
      errorJson(res,400,"Choose a valid sales channel.");
      return;
    }
    const {customer} = await requireCurrentCustomer(req,res);
    const customerId = Number(customer.id);
    const canWrite = canOperate(Number(customer.status));
    canManageShopify = Number(customer.status) === 1;
    const db = getSupabase();
    const readShopifyBinding = () => db.from("customer_shopify_config").select("shop_domain")
      .eq("customer_id",customerId).eq("status","active").not("access_token_ref","is",null).maybeSingle();
    const readProvider = () => db.from("hommio_integration").select("status,secret_ref")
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
      const tokiBound = isTokiBound(toki?.data);
      const shopifyClaimsClosed = toki?.data?.status === "ready";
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
        if (shopifyClaimsClosed || !missing.length) { json(res,200,{displays:{}}); return; }
        shopifyImportCustomer = customerId;
        refreshingShopify = true;
        const snapshots = await readShopifyCodeDiscountsByIds(customerId,[...new Set(missing.map(row=>row.externalId))]);
        await saveMissingDisplays(customerId,missing,snapshots);
        json(res,200,{displays:Object.fromEntries(missing.flatMap(row=>{
          const display = snapshots.get(row.externalId)?.shopifyDisplay;
          return display ? [[row.id,display]] : [];
        }))});
        return;
      }
      json(res,200,{channel,source,coupons,canWrite:canWrite&&!tokiBound,tokiBound,shopifyClaimsClosed,
        shop:connection?.data?.shop_domain??null,needsShopifyCodes:!shopifyClaimsClosed&&missing.length>0});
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
      const snapshot = await readShopifyImportSnapshot(customerId);
      if (snapshot) {
        if (snapshot.tokiBound) errorJson(res,409,"Toki manages new rewards. Previously issued coupons keep their original terms.");
        else json(res,200,{campaigns:snapshot.rows.flatMap(shopifyCandidate),canWrite,shopifyBound:snapshot.shopifyBound});
        return;
      }
      const [provider,rows,connection] = await Promise.all([
        readProvider(),legacyShopifyCandidateRows(customerId),readShopifyBinding(),
      ]);
      if (provider.error) throw provider.error;
      if (isTokiBound(provider.data)) {
        errorJson(res,409,"Toki manages new rewards. Previously issued coupons keep their original terms.");
      } else {
        if (connection.error) throw connection.error;
        const shopifyBound = Boolean(connection.data?.shop_domain?.trim());
        await readLegacyShopifyCodes(customerId,rows);
        json(res,200,{campaigns:rows.flatMap(shopifyCandidate),canWrite,shopifyBound});
      }
      return;
    }
    if (req.method === "POST" && pathname === endpoint + "/toki-sync") {
      await syncTokiCatalog(res, customerId);
      return;
    }
    const provider = await readProvider();
    if (provider.error) throw provider.error;
    const shopifyImport = req.method === "POST" && pathname === endpoint + "/imports";
    if (isTokiBound(provider.data) || (!shopifyImport && provider.data?.status === "ready")) {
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
      const stats = inventory(customerId,pairs,campaigns);
      if (url.searchParams.get("campaigns")==="1" && pairs.some(row => row.claimMode === "campaign" || (!row.claimMode && !row.unlocks.length && row.enabled))) {
        const [stock,counts] = await Promise.all([stats,Promise.resolve(db.rpc("hommio_active_coupon_campaigns",{p_customer:customerId})).catch(()=>null)]);
        json(res,200,{...stock,campaignCounts:counts?.error ? null : counts?.data ?? null});
      } else json(res,200,await stats);
      return;
    }
    if (req.method !== "POST") {
      errorJson(res,405,"Method not allowed.");
      return;
    }
    const body = await readJsonBody<Record<string,unknown>>(req,32_000);
    if (pathname === endpoint + "/archive") {
      if (typeof body.id !== "string" || !isUuid(body.id) || typeof body.archived !== "boolean") {
        errorJson(res,400,"Choose a coupon and archive action."); return;
      }
      const {error} = await db.rpc("hommio_archive_coupon",{
        p_customer:customerId,p_coupon:body.id,p_archived:body.archived,
      });
      if(error) errorJson(res,error.code==="55000"?409:503,error.code==="55000"?error.message:"Could not update the coupon. Try again.");
      else json(res,200,{saved:true});
      return;
    }
    if (pathname === endpoint + "/claim-rule") {
      const { id, mode, points, enabled, expected } = body;
      const modes = ["direct", "points"];
      const validPoints = (value: unknown) => typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 2147483647;
      const validExpected = expected && typeof expected === "object" && !Array.isArray(expected) &&
        Object.keys(expected).length === 3 && "mode" in expected && "points" in expected && "enabled" in expected &&
        (expected.mode === null || expected.mode === "campaign" || typeof expected.mode === "string" && modes.includes(expected.mode)) &&
        (expected.points === null || validPoints(expected.points)) && (expected.enabled === null || typeof expected.enabled === "boolean");
      if (typeof id !== "string" || !isUuid(id) || typeof mode !== "string" || !modes.includes(mode) || typeof enabled !== "boolean" || !validExpected ||
        (mode === "points" ? !validPoints(points) || points === 0 : points !== null)) {
        errorJson(res,400,"Choose a valid claim rule."); return;
      }
      const {error} = await db.rpc("hommio_set_coupon_claim_rule", {
        p_customer:customerId,p_coupon:id,p_mode:mode,p_points:points,p_enabled:enabled,p_expected:expected,
      });
      if (error) {
        errorJson(res,error.code === "55000" ? 409 : error.code === "22023" ? 400 : 503,
          error.code === "55000" ? error.message : "Could not save the coupon claim rule. Try again.");
        return;
      }
      json(res,200,{saved:true}); return;
    }
    if (pathname === endpoint+"/imports" && body.action === "refresh") {
      if (body.afterReconnect === true && !consumeShopifyCouponRecovery(req, customerId)) {
        errorJson(res,409,"Select Sync coupons to refresh discounts for this workspace.");
        return;
      }
      shopifyImportCustomer = customerId;
      refreshingShopify = true;
      const existing = await listCouponCatalog(customerId,"dtc");
      const imported = new Map(existing.filter(row=>row.channel==="dtc" && row.source==="shopify" &&
        shopifyDiscountId.test(row.externalId)).map(row=>[row.externalId,row.id]));
      const snapshots = imported.size ? await previewShopifyCodeDiscounts(customerId,new Set(imported.keys()))
        : await previewShopifyCodeDiscounts(customerId);
      const updates = Array.from(imported).flatMap(([external_id,coupon_id])=>{
        const snapshot = snapshots.get(external_id);
        if (!snapshot) return [];
        return [{coupon_id,external_id,starts_at:snapshot.startsAt,ends_at:snapshot.endsAt,
          status:snapshot.shopifyStatus??snapshot.status,display:snapshot.shopifyDisplay,inventory:snapshot.inventory}];
      });
      if (updates.length) {
        const {error} = await db.rpc("hommio_refresh_shopify_coupons",{p_customer_id:customerId,p_coupons:updates});
        if (error) throw error;
      }
      const campaigns = Array.from(snapshots,([id,snapshot])=>({
        id,title:snapshot.title,status:snapshot.shopifyStatus??snapshot.status,startsAt:snapshot.startsAt,endsAt:snapshot.endsAt,
        discountType:snapshot.discountType,value:snapshot.value,currencyCode:snapshot.currencyCode,
        ...(snapshot.noAvailableCodes && {noAvailableCodes:true}),
        shopifyDisplay:snapshot.shopifyDisplay,imported:imported.has(id),
      }));
      json(res,200,{campaigns,canWrite,shopifyBound:true});
      return;
    }
    if (pathname === endpoint+"/imports" && body.action === "import") {
      shopifyImportCustomer = customerId;
      finishAttempt = await setupAttempt(req, res, customerId, channel, "coupons");
      const ids = body.ids;
      if (body.publish !== undefined && typeof body.publish !== "boolean") { errorJson(res,400,"Choose whether to publish the coupons."); return; }
      if (!Array.isArray(ids) || !ids.length || ids.length > 100 || !ids.every(id =>
          typeof id === "string" && shopifyDiscountId.test(id))) {
        errorJson(res,400,"Select up to 100 Shopify discounts.");
        return;
      }
      const selected = await importSelectedShopifyCodeDiscounts(customerId,[...new Set(ids as string[])]);
      const inserts = selected.map(({campaign,snapshot}) => ({
        external_id:campaign.shopify_discount_node_id,
        title:snapshot.title,campaign_id:campaign.campaign_id,starts_at:snapshot.startsAt,ends_at:snapshot.endsAt,
        status:snapshot.shopifyStatus??snapshot.status,shopify_display:snapshot.shopifyDisplay,inventory:snapshot.inventory,
        ...(typeof body.publish === "boolean" && {publish:body.publish}),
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
      const canReconnect = Boolean(canManageShopify && shopDomain &&
        canReconnectShopifyCoupons(getShopifyMerchantOAuthApp(shopifyImportCustomer, shopDomain), req.headers.origin, shopDomain));
      const message = !shopDomain ? "Connect Shopify to sync coupons." : canReconnect ? "Reconnect Shopify to sync coupons." :
        "Shopify authorization must be renewed. Coupons and codes were not updated. Contact Hommio support to restore the connection, then select Sync coupons.";
      json(res,409,{error:message,code:"shopify_reauthorization_required",canReconnect});
      return;
    }
    if (shopifyImportCustomer !== undefined && !(error instanceof AuthError)) {
      const reason = (error as {message?:string})?.message;
      if (reason === "Shopify returned incomplete discount codes.") {
        errorJson(res,503,"Shopify did not return all discount codes. No coupons were changed. Select Sync coupons to try again.");
        return;
      }
      if (reason === "shopify_coupon_code_conflict") {
        errorJson(res,409,"A Shopify code is already linked to another coupon. No coupons were changed. Contact Hommio support to check the code.");
        return;
      }
    }
    if (refreshingShopify && !(error instanceof AuthError)) {
      errorJson(res,503,"Could not sync Shopify coupons. Use Sync coupons to retry.");
      return;
    }
    if (req.method === "GET" && pathname === endpoint + "/imports" && !(error instanceof AuthError)) {
      errorJson(res,503,"Could not read Shopify discounts. Try again.");
      return;
    }
    const message = toErrorMessage(error,"Could not complete the coupon request.");
    errorJson(res,error instanceof AuthError ? error.statusCode : 400,
      /^Vault resolve failed/i.test(message) ? "Could not complete the coupon request." : message);
  }
}
