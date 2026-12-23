import { getSupabase } from "../clients/supabase.client.js";
import { fetchKlaviyoAccountInfo } from "../clients/klaviyo.client.js";
import { verifyPublicStorefront } from "../api/admin-storefront.js";
import { getKlaviyoConfigByCustomerId } from "../repositories/customer-klaviyo-config.repo.js";
import { ensureKlaviyoAccessToken } from "./klaviyo-oauth.tokens.js";
import { fetchKlaviyoSegments, KlaviyoRequestError, type SegmentSnapshot } from "./segments-api.js";

interface Job { customer_id: number; shop_domain: string; token_ref: string; run_id: string }

export async function checkedKlaviyoAccess(customerId: number, tokenRef: string) {
  const config = await getKlaviyoConfigByCustomerId(customerId);
  if (!config || config.oauth_token_ref !== tokenRef) return null;
  const grant = await ensureKlaviyoAccessToken(customerId,config);
  return grant && grant.config.oauth_token_ref === tokenRef
    ? { accessToken:grant.accessToken,revision:config.api_revision } : null;
}

export async function klaviyoAccountMatchesShop(website: string | undefined, shop: string) {
  if (!website || !/^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(shop)) return false;
  let url: URL;
  try { url = new URL(website); } catch { return false; }
  if (!["http:","https:"].includes(url.protocol) || url.port || url.username || url.password) return false;
  if (url.hostname === shop) return true;
  // Only Shopify's authoritative primary storefront may stand in for the myshopify domain.
  const store = await verifyPublicStorefront(shop);
  return Boolean(store && new URL(store.origin).hostname === url.hostname);
}

export async function syncNextKlaviyoDirectory(customerId?: number) {
  const db = getSupabase();
  const {data:job,error} = await db.rpc("hommio_claim_klaviyo_segments",{p_customer:customerId ?? null}).maybeSingle<Job>();
  if (error) throw error;
  if (!job) return false;
  let account: string | null = null;
  let rows: SegmentSnapshot[] | null = null;
  let failure: "authorization" | "shop_mismatch" | "retry" | null = null;
  let retry = 60;
  try {
    const access = await checkedKlaviyoAccess(job.customer_id,job.token_ref);
    if (!access) failure = "authorization";
    else {
      const profile = await fetchKlaviyoAccountInfo(access.accessToken,access.revision);
      if (!await klaviyoAccountMatchesShop(profile.website,job.shop_domain)) failure = "shop_mismatch";
      else {
        account = profile.id;
        rows = await fetchKlaviyoSegments(access);
      }
    }
  } catch (err) {
    failure = err instanceof KlaviyoRequestError && [401,403].includes(err.status) ? "authorization" : "retry";
    if (err instanceof KlaviyoRequestError && err.status === 429) retry = err.retryAfterSeconds;
  }
  if (failure && failure !== "retry") retry = 15 * 60;
  const finished = await db.rpc("hommio_finish_klaviyo_segments",{
    p_customer:job.customer_id,p_run:job.run_id,p_shop:job.shop_domain,p_account:account,p_rows:rows,p_failure:failure,p_retry:retry,
  });
  if (finished.error) throw finished.error;
  return true;
}

export async function refreshKlaviyoDirectory(customerId:number) {
  const db=getSupabase();
  // Bring a healthy snapshot forward only. Never take over a lease or bypass retry-after.
  const {error}=await db.from("customer_klaviyo_config")
    .update({segment_next_at:new Date(0).toISOString()})
    .eq("customer_id",customerId).eq("segment_sync_status","ready")
    .is("segment_run_id",null).not("oauth_token_ref","is",null);
  if(error) throw error;
  const claimed=await syncNextKlaviyoDirectory(customerId);
  const saved=await getKlaviyoConfigByCustomerId(customerId);
  if(!saved?.oauth_token_ref) return null;
  if(!claimed && saved.segment_sync_status==="ready") return null;
  return {status:saved.segment_sync_status,count:saved.segment_count??null,syncedAt:saved.segment_synced_at??null};
}

export function requestKlaviyoDirectorySync(customerId: number) {
  void syncNextKlaviyoDirectory(customerId).catch(() => {
    console.warn("[klaviyo-segments] Directory refresh remains queued",customerId);
  });
}

export function startKlaviyoDirectorySync() {
  let running = false;
  let stopped = false;
  let nextCheck = 0;
  async function tick() {
    if (running || stopped || Date.now() < nextCheck) return;
    running = true;
    try {
      // Workers lease different tenants; a large merchant cannot monopolize all workers.
      if (!await syncNextKlaviyoDirectory()) return;
      const worker = async () => { while (!stopped && await syncNextKlaviyoDirectory()) {} };
      await Promise.all([worker(),worker(),worker()]);
    } catch {
      nextCheck = Date.now()+60_000;
      console.warn("[klaviyo-segments] Could not refresh due directories");
    } finally {
      running = false;
    }
  }
  const timer = setInterval(() => { void tick(); },15_000).unref();
  void tick();
  return () => { stopped = true; clearInterval(timer); };
}
