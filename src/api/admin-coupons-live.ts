import type { IncomingMessage, ServerResponse } from "node:http";
import type { CouponCatalogRow } from "../brand-console/workflows.js";
import { getSupabase } from "../clients/supabase.client.js";
import { importCouponWorkbookRows, parseCouponWorkbookRows } from "../coupons/import-workbook.js";
import { setupAttempt } from "./setup-checklist-live.js";
import { importSelectedShopifyCodeDiscounts, previewShopifyCodeDiscounts } from "../coupons/sync-campaigns-from-shopify.js";
import { AuthError } from "../lib/auth/errors.js";
import { findCampaignById, listCampaignsByCustomerId } from "../repositories/coupon-campaign.repo.js";
import { isUuid } from "../repositories/hommio-brand.repo.js";
import { isHistoricalCouponSample, listCouponCatalog } from "../repositories/hommio-coupon.repo.js";
import { addCampaignCodesToFc, listCampaignCodesForSync, syncCampaignCodesToFc } from "../services/coupon-code-sync.service.js";
import { errorJson, json, readJsonBody, toErrorMessage } from "./http.js";
import { readStoredTokiCatalog, syncTokiCatalog } from "./admin-toki-catalog.js";
import { requireCurrentCustomer } from "./tenant-context.js";

const endpoint = "/api/admin/coupons";

function realCatalog(rows: CouponCatalogRow[]) {
  return rows.filter(row => !isHistoricalCouponSample(row));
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

async function findCardCoupon(customerId: number, id: unknown) {
  if (typeof id !== "string" || !isUuid(id)) return null;
  return realCatalog(await listCouponCatalog(customerId, "dtc")).find(row => row.source === "shopify" && row.id === id) ?? null;
}

async function shopifyCandidates(customerId: number) {
  const [existing,campaigns] = await Promise.all([
    listCouponCatalog(customerId,"dtc"),listCampaignsByCustomerId(customerId),
  ]);
  const holds = new Set(existing.filter(row => row.source === "shopify").flatMap(row => [row.externalId,row.campaignId]));
  return campaigns.filter(c => c.shopify_discount_node_id).map(c => ({
    id:c.shopify_discount_node_id!, title:c.shopify_discount_title||c.name,
    status:c.status, startsAt:c.starts_at, endsAt:c.ends_at,
    imported:holds.has(c.campaign_id)||holds.has(c.shopify_discount_node_id),
  }));
}

export async function handleLiveCoupons(req: IncomingMessage, res: ServerResponse, pathname: string, url: URL) {
  res.setHeader("Cache-Control", "private, no-store");
  let finishAttempt: Awaited<ReturnType<typeof setupAttempt>> = null;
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
    if (req.method === "GET" && pathname === endpoint) {
      const [rows, campaigns, connection, toki] = await Promise.all([
        listCouponCatalog(customerId,channel),
        channel === "dtc" ? listCampaignsByCustomerId(customerId) : [],
        channel === "dtc" ? db.from("customer_shopify_config").select("shop_domain")
          .eq("customer_id",customerId).eq("status","active").not("access_token_ref","is",null).maybeSingle() : null,
        channel === "dtc" ? db.from("hommio_integration").select("status").eq("customer_id",customerId)
          .eq("provider","toki").maybeSingle() : null,
      ]);
      if (connection?.error || toki?.error) throw connection?.error || toki?.error;
      const source = channel === "amazon" ? "amazon" : toki?.data?.status === "ready" ? "toki" : "shopify";
      if (source === "toki") {
        const shop = connection?.data?.shop_domain?.toLowerCase() ?? null;
        const tokiCatalog = await readStoredTokiCatalog(customerId, shop);
        json(res, 200, { channel, source, coupons: [], shop, canWrite: false, canSync: canWrite && Boolean(shop) && !tokiCatalog.needsMigration, tokiCatalog });
        return;
      }
      const byId = new Map(campaigns.map(c => [c.campaign_id,c]));
      const byDiscount = new Map(campaigns.filter(c => c.shopify_discount_node_id).map(c => [c.shopify_discount_node_id,c]));
      const coupons = realCatalog(rows).filter(row => row.source === source).map(row => {
        const campaign = row.source === "shopify" ?
          (row.campaignId ? byId.get(row.campaignId) : byDiscount.get(row.externalId)) : undefined;
        return {...row,importSource:row.externalId.startsWith("excel:")?"excel":undefined,campaignId:campaign?.campaign_id??null,
          shopifyLinked:Boolean(campaign?.shopify_discount_node_id),distributionMode:campaign?.distribution_mode,
          campaignStatus:campaign?.status};
      });
      json(res,200,{channel,source,coupons,canWrite,shop:connection?.data?.shop_domain??null});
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
    if (req.method === "POST" && pathname === endpoint + "/imports/excel") {
      finishAttempt = await setupAttempt(req, res, customerId, channel, "coupons");
      const body = await readJsonBody<{ rows?: unknown }>(req, 64_000);
      const imported = await importCouponWorkbookRows(customerId, parseCouponWorkbookRows(body.rows));
      await finishAttempt?.("succeeded");
      json(res, 200, { imported });
      return;
    }
    const provider = await db.from("hommio_integration").select("status").eq("customer_id",customerId).eq("provider","toki").maybeSingle();
    if (provider.error) throw provider.error;
    if (req.method === "POST" && pathname === endpoint + "/toki-sync") {
      if (provider.data?.status !== "ready") errorJson(res, 409, "Connect Toki before syncing its redemption catalog.");
      else await syncTokiCatalog(res, customerId);
      return;
    }
    if (provider.data?.status==="ready") {
      errorJson(res,409,"Toki manages this brand's redemption options. Manage coupon rules in Toki.");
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
    if (req.method === "GET" && pathname === endpoint+"/imports") {
      json(res,200,{campaigns:await shopifyCandidates(customerId),canWrite});
      return;
    }
    if (req.method === "GET" && pathname === endpoint+"/codes") {
      const row = await findCardCoupon(customerId,url.searchParams.get("id"));
      const campaign = row?.campaignId ? await findCampaignById(customerId,row.campaignId) :
        row ? (await listCampaignsByCustomerId(customerId)).find(item=>item.shopify_discount_node_id===row.externalId) : null;
      if (!campaign || !campaign.shopify_discount_node_id) {
        errorJson(res,404,"This coupon has no linked Shopify discount.");
        return;
      }
      const after = url.searchParams.get("after");
      const resumeAfter = url.searchParams.get("resumeAfter");
      const syncStatus = url.searchParams.get("filter") === "pending" ? "unsynced" : "all";
      const available = await listCampaignCodesForSync(customerId,campaign.campaign_id,{pageSize:25,after,resumeAfter,syncStatus});
      json(res,200,{...available,distributionMode:campaign.distribution_mode});
      return;
    }
    if (req.method !== "POST") {
      errorJson(res,405,"Method not allowed.");
      return;
    }
    const body = await readJsonBody<Record<string,unknown>>(req,32_000);
    if (pathname === endpoint && body.action === "save") {
      const row = await findCardCoupon(customerId,body.id);
      if (!row) {
        errorJson(res,404,"Coupon unavailable on this channel.");
        return;
      }
      const limit = body.claimLimit;
      if (typeof body.enabled !== "boolean" || (limit !== null &&
          (typeof limit !== "number" || !Number.isSafeInteger(limit) || limit < 0 || limit > 2_147_483_647))) {
        errorJson(res,400,"Enter a valid Hommio claim limit.");
        return;
      }
      const {data,error} = await db.from("hommio_coupon").update({enabled:body.enabled,claim_limit:limit})
        .eq("id",row.id).eq("customer_id",customerId).eq("channel",channel).eq("source","shopify")
        .select("id").maybeSingle();
      if (error) throw error;
      if (!data) {
        errorJson(res,404,"Coupon unavailable on this channel.");
        return;
      }
      if (row.externalId.startsWith("excel:") && row.campaignId) {
        const issuer = await db.from("fc_coupon_campaign").update({ status: body.enabled ? "active" : "draft" })
          .eq("customer_id", customerId).eq("campaign_id", row.campaignId).eq("campaign_key", row.externalId);
        if (issuer.error) throw issuer.error;
      }
      json(res,200,{id:row.id,enabled:body.enabled,claimLimit:limit});
      return;
    }
    if (pathname === endpoint+"/imports" && body.action === "refresh") {
      const [snapshots,existing] = await Promise.all([previewShopifyCodeDiscounts(customerId),listCouponCatalog(customerId,"dtc")]);
      const imported = new Set(existing.filter(row=>row.source==="shopify").map(row=>row.externalId));
      const campaigns = Array.from(snapshots,([id,snapshot])=>({
        id,title:snapshot.title,status:snapshot.status,startsAt:snapshot.startsAt,endsAt:snapshot.endsAt,imported:imported.has(id),
      }));
      json(res,200,{campaigns,canWrite});
      return;
    }
    if (pathname === endpoint+"/imports" && body.action === "import") {
      finishAttempt = await setupAttempt(req, res, customerId, channel, "coupons");
      const ids = body.ids;
      if (!Array.isArray(ids) || !ids.length || ids.length > 100 || !ids.every(id =>
          typeof id === "string" && /^gid:\/\/shopify\/Discount(?:Code)?Node\/\d+$/.test(id))) {
        errorJson(res,400,"Select up to 100 Shopify discounts.");
        return;
      }
      const selected = await importSelectedShopifyCodeDiscounts(customerId,[...new Set(ids as string[])]);
      const inserts = selected.map(({campaign,snapshot}) => ({
        customer_id:customerId,channel,source:"shopify",external_id:campaign.shopify_discount_node_id,
        title:snapshot.title,campaign_id:campaign.campaign_id,starts_at:snapshot.startsAt,ends_at:snapshot.endsAt,
        status:snapshot.status,enabled:false,synced_at:new Date().toISOString(),
      }));
      if (inserts.length) {
        const {data,error} = await db.from("hommio_coupon").upsert(inserts,{
          onConflict:"customer_id,source,external_id",ignoreDuplicates:true,
        }).select("id");
        if (error) throw error;
        await finishAttempt?.("succeeded");
        json(res,200,{imported:data?.length??0});
        return;
      }
      await finishAttempt?.("succeeded");
      json(res,200,{imported:0});
      return;
    }
    if (pathname === endpoint+"/codes") {
      const row = await findCardCoupon(customerId,body.id);
      const campaign = row?.campaignId ? await findCampaignById(customerId,row.campaignId) :
        row ? (await listCampaignsByCustomerId(customerId)).find(item=>item.shopify_discount_node_id===row.externalId) : null;
      if (!campaign || !campaign.shopify_discount_node_id) {
        errorJson(res,404,"This coupon has no linked Shopify discount.");
        return;
      }
      if (body.action === "generate" && typeof body.count === "number" &&
          Number.isSafeInteger(body.count) && body.count >= 1 && body.count <= 500) {
        const summary=await addCampaignCodesToFc(customerId,campaign.campaign_id,{count:body.count});
        json(res,200,{summary});
        return;
      }
      if (body.action === "sync" && Array.isArray(body.add) && Array.isArray(body.withdraw) &&
          body.add.length + body.withdraw.length <= 25 &&
          [...body.add,...body.withdraw].every(id => typeof id === "string" && id.length <= 160)) {
        const filter = body.filter === "pending" ? "unsynced" : "all";
        const page = await listCampaignCodesForSync(customerId,campaign.campaign_id,{
          pageSize:25,after:typeof body.after === "string" ? body.after : null,
          resumeAfter:typeof body.resumeAfter === "string" ? body.resumeAfter : null,syncStatus:filter,
        });
        const known = new Set(page.codes.map(row=>row.redeemCodeId));
        const selected = new Set(body.add as string[]);
        const withdrawing = new Set(body.withdraw as string[]);
        if ([...selected,...withdrawing].some(id=>!known.has(id)) || [...selected].some(id=>withdrawing.has(id))) {
          errorJson(res,409,"The Shopify code page changed. Refresh before applying.");
          return;
        }
        const imports = page.codes.filter(row=>selected.has(row.redeemCodeId)&&!row.synced)
          .map(({redeemCodeId,code})=>({redeemCodeId,code}));
        const withdrawals = page.codes.flatMap(row=>withdrawing.has(row.redeemCodeId) &&
          row.fcStatus === "available" && row.fcUsageMode === "unique" && row.fcCouponCodeId ? [row.fcCouponCodeId] : []);
        const summary = imports.length ? await syncCampaignCodesToFc(customerId,campaign.campaign_id,{imports,removes:[]}) :
          {imported:0,removed:0,skipped:0,failed:[]};
        if (withdrawals.length) {
          // Keep existing code and assignment history. A concurrent claim can change this status first.
          const {data,error} = await db.from("fc_coupon_code").update({status:"disabled"})
            .eq("customer_id",customerId).eq("campaign_id",campaign.campaign_id)
            .eq("usage_mode","unique").eq("status","available").in("coupon_code_id",withdrawals).select("coupon_code_id");
          if (error) throw error;
          summary.removed = data?.length ?? 0;
          summary.skipped += withdrawals.length - summary.removed;
        }
        summary.skipped += selected.size - imports.length + withdrawing.size - withdrawals.length;
        json(res,200,{summary});
        return;
      }
    }
    errorJson(res,400,"Check the coupon action.");
  } catch (error) {
    await finishAttempt?.("failed").catch(() => {});
    const message = toErrorMessage(error,"Could not complete the coupon request.");
    errorJson(res,error instanceof AuthError ? error.statusCode : 400,
      /^Vault resolve failed/i.test(message) ? "Shopify authorization is incomplete. Reconnect the store to continue." : message);
  }
}
