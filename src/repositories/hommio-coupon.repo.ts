import { getSupabase } from "../clients/supabase.client.js";
import { readCouponPages } from "./coupon-pages.js";
import type { CouponCatalogRow } from "../brand-console/workflows.js";
import type { ShopifyCouponDisplay } from "../shopify/coupon-display.js";
import type { CouponDisplayCampaign } from "./coupon-campaign.repo.js";

export interface ShopifyImportSnapshotRow {
  campaign: CouponDisplayCampaign;
  coupon: Pick<CouponCatalogRow, "status" | "startsAt" | "endsAt"> | null;
  display: ShopifyCouponDisplay | null;
}

interface ShopifyImportSnapshot {
  shopifyBound: boolean;
  tokiBound: boolean;
  rows: ShopifyImportSnapshotRow[];
}

export async function readShopifyImportSnapshot(customerId: number): Promise<ShopifyImportSnapshot | null> {
  const { data, error } = await getSupabase().rpc("hommio_shopify_import_snapshot", { p_customer: customerId });
  if (error?.code === "PGRST202" || error?.code === "42883") return null;
  if (error) throw error;
  if (!data || typeof data.shopifyBound !== "boolean" || typeof data.tokiBound !== "boolean" ||
      !Array.isArray(data.rows)) throw new Error("Shopify import snapshot is unavailable.");
  return data as ShopifyImportSnapshot;
}

const historicalExamples = new Set(["shopify-welcome", "toki-reward-1", "amz-coupon-1"]);

export function isHistoricalCouponSample(row: Pick<CouponCatalogRow,"externalId"|"campaignId">): boolean {
  return !row.campaignId && historicalExamples.has(row.externalId);
}

interface UnlockJoin {
  condition_key: string;
  audience: string;
  points: number;
  writable: boolean;
}

interface CouponJoin {
  id: string;
  channel: string;
  source: string;
  external_id: string;
  title: string;
  status: string | null;
  starts_at: string | null;
  ends_at: string | null;
  schedule: string | null;
  enabled: boolean | null;
  archived_at?: string | null;
  published_once?: boolean;
  claim_mode?: CouponCatalogRow["claimMode"];
  claim_limit: number | null;
  campaign_id: string | null;
  hommio_coupon_asin?: { asin: string }[] | null;
  hommio_coupon_unlock?: UnlockJoin[] | null;
}

export async function listCouponCatalog(customerId: number, channel?: "dtc" | "amazon", scope?: "shopify-import"): Promise<CouponCatalogRow[]> {
  const columns = "id, channel, source, external_id, title, status, starts_at, ends_at, schedule, enabled, claim_limit, campaign_id";
  const extended = `${columns}, hommio_coupon_asin(asin), hommio_coupon_unlock(condition_key, audience, points, writable)` as const;
  const read = (level: number) => {
    const table = getSupabase().from("hommio_coupon");
    const query = table.select<string,CouponJoin>(scope === "shopify-import" ? columns : level === 2 ? `${extended},claim_mode,archived_at,published_once` : level === 1 ? `${extended},claim_mode` : extended)
      .eq("customer_id", customerId).order("external_id").order("id");
    if (scope === "shopify-import") query.eq("source","shopify");
    return readCouponPages(channel ? query.eq("channel", channel) : query);
  };
  let { data, error } = await read(2);
  if (error && scope !== "shopify-import" && ["42703","PGRST204"].includes(error.code)) ({data,error} = await read(1));
  if (error && scope !== "shopify-import" && ["42703","PGRST204"].includes(error.code)) ({data,error} = await read(0));
  if (error) throw error;
  return ((data ?? []) as CouponJoin[]).map((row) => ({
    id: row.id,
    channel: row.channel,
    source: row.source,
    externalId: row.external_id,
    campaignId: row.campaign_id,
    title: row.title,
    status: row.status,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    schedule: row.schedule,
    enabled: row.enabled,
    ...(row.published_once !== undefined && { archivedAt: row.archived_at, publishedOnce: row.published_once }),
    ...(row.claim_mode !== undefined && { claimMode: row.claim_mode }),
    claimLimit: row.claim_limit,
    asins: (row.hommio_coupon_asin ?? []).map((item) => item.asin),
    unlocks: (row.hommio_coupon_unlock ?? []).map((item) => ({
      conditionKey: item.condition_key,
      audience: item.audience,
      points: item.points,
      writable: item.writable,
    })),
  }));
}

export async function listShopifyCouponDisplays(customerId: number): Promise<Map<string,ShopifyCouponDisplay>> {
  const {data,error} = await readCouponPages(getSupabase().from("hommio_shopify_coupon_display")
    .select("coupon_id,display").eq("customer_id",customerId).order("coupon_id"));
  if (error?.code === "42P01" || error?.code === "PGRST205") return new Map();
  if (error) throw error;
  return new Map((data ?? []).map(row => [row.coupon_id,row.display as ShopifyCouponDisplay]));
}

export async function saveCouponUnlock(
  customerId: number,
  couponId: string,
  enabled: boolean,
  claimLimit: number,
  points: number,
): Promise<void> {
  const { error } = await getSupabase()
    .from("hommio_coupon")
    .update({ enabled, claim_limit: claimLimit })
    .eq("customer_id", customerId)
    .eq("id", couponId)
    .eq("source", "shopify");
  if (error) throw error;
  const { error: unlockError } = await getSupabase()
    .from("hommio_coupon_unlock")
    .upsert({
      coupon_id: couponId,
      condition_key: "points",
      audience: "everyone",
      points,
      writable: true,
    }, { onConflict: "coupon_id,condition_key,audience" });
  if (unlockError) throw unlockError;
}
