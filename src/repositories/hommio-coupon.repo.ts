import { getSupabase } from "../clients/supabase.client.js";
import type { CouponCatalogRow } from "../brand-console/workflows.js";

const SHOPIFY_START = "2026-01-01T00:00:00.000Z";
const SHOPIFY_END = "2026-12-31T23:59:59.000Z";
const AMAZON_SCHEDULE = "2026-06-01 – 2026-06-30";
const AMAZON_ASIN = "B0AMZCOUP1";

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
  claim_limit: number | null;
  campaign_id: string | null;
  hommio_coupon_asin: { asin: string }[] | null;
  hommio_coupon_unlock: UnlockJoin[] | null;
}

export function hasCouponSeeds(rows: CouponCatalogRow[]): boolean {
  return rows.some((row) => row.source === "shopify" && row.externalId === "shopify-welcome")
    && rows.some((row) => row.source === "toki" && row.externalId === "toki-reward-1")
    && rows.some((row) => row.source === "amazon" && row.externalId === "amz-coupon-1" && row.asins.includes(AMAZON_ASIN));
}

/** 这个品牌还没有券时，放入三条来源样例。已有的行不改。 */
export async function ensureCouponSeed(customerId: number): Promise<void> {
  const now = new Date().toISOString();
  const { error } = await getSupabase()
    .from("hommio_coupon")
    .upsert([
      {
        customer_id: customerId,
        channel: "dtc",
        source: "shopify",
        external_id: "shopify-welcome",
        title: "Welcome offer",
        starts_at: SHOPIFY_START,
        ends_at: SHOPIFY_END,
        enabled: true,
        synced_at: now,
      },
      {
        customer_id: customerId,
        channel: "dtc",
        source: "toki",
        external_id: "toki-reward-1",
        title: "Toki reward",
        status: "active",
        synced_at: now,
      },
      {
        customer_id: customerId,
        channel: "amazon",
        source: "amazon",
        external_id: "amz-coupon-1",
        title: "Amazon coupon",
        status: "RUNNING",
        schedule: AMAZON_SCHEDULE,
        synced_at: now,
      },
    ], { onConflict: "customer_id,source,external_id", ignoreDuplicates: true });
  if (error) throw error;

  const { data, error: lookupError } = await getSupabase()
    .from("hommio_coupon")
    .select("id")
    .eq("customer_id", customerId)
    .eq("external_id", "amz-coupon-1")
    .maybeSingle();
  if (lookupError) throw lookupError;
  if (!data?.id) return;
  const { error: asinError } = await getSupabase()
    .from("hommio_coupon_asin")
    .upsert({ coupon_id: data.id, asin: AMAZON_ASIN }, { onConflict: "coupon_id,asin", ignoreDuplicates: true });
  if (asinError) throw asinError;
}

export async function listCouponCatalog(customerId: number): Promise<CouponCatalogRow[]> {
  const { data, error } = await getSupabase()
    .from("hommio_coupon")
    .select("id, channel, source, external_id, title, status, starts_at, ends_at, schedule, enabled, claim_limit, campaign_id, hommio_coupon_asin(asin), hommio_coupon_unlock(condition_key, audience, points, writable)")
    .eq("customer_id", customerId)
    .order("external_id");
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

/** 同步只改来源事实。不改 enabled、claim_limit，也不改解锁行。 */
export async function syncCouponFacts(customerId: number, source: "shopify" | "toki" | "amazon"): Promise<void> {
  const now = new Date().toISOString();
  const facts = source === "shopify"
    ? { external_id: "shopify-welcome", title: "Welcome offer", status: null, starts_at: SHOPIFY_START, ends_at: SHOPIFY_END, schedule: null }
    : source === "toki"
      ? { external_id: "toki-reward-1", title: "Toki reward", status: "active", starts_at: null, ends_at: null, schedule: null }
      : { external_id: "amz-coupon-1", title: "Amazon coupon", status: "RUNNING", starts_at: null, ends_at: null, schedule: AMAZON_SCHEDULE };
  const { error } = await getSupabase()
    .from("hommio_coupon")
    .update({
      title: facts.title,
      status: facts.status,
      starts_at: facts.starts_at,
      ends_at: facts.ends_at,
      schedule: facts.schedule,
      synced_at: now,
    })
    .eq("customer_id", customerId)
    .eq("source", source)
    .eq("external_id", facts.external_id);
  if (error) throw error;
  if (source === "amazon") await ensureCouponSeed(customerId);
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
