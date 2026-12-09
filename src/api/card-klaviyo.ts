import type { IncomingMessage } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { checkedKlaviyoAccess } from "../klaviyo/segment-sync.js";
import { fetchShopperSegments, KlaviyoRequestError } from "../klaviyo/segments-api.js";
import { cardSessionHash } from "./card-loyalty.js";

type Card = {customer_id:number; sn: string};
interface Identity {
  tokenRef: string; shop: string; account: string; shopper: string; email: string; profileId: string|null;
  started: string; segments: string[]|null; expiresAt:number|null;
}

const inflight = new Map<string,ReturnType<typeof fetchShopperSegments>>();
const relationBudget = new Map<string,number>();

async function reserveRelationSlot(account: string) {
  const now = Date.now();
  const next = Math.max(now,relationBudget.get(account) ?? now);
  // Klaviyo permits 60 relation requests per minute/account. Bound foreground queueing.
  if (next-now>2_000) throw new Error("Klaviyo membership capacity reached");
  relationBudget.set(account,next+1_000);
  if (next>now) await new Promise(resolve=>setTimeout(resolve,next-now));
}

async function identity(card: Card, hash: string) {
  const {data,error} = await getSupabase().rpc("hommio_klaviyo_card_identity",{p_customer:card.customer_id,p_sn:card.sn,p_hash:hash});
  if (error) throw error;
  return data as Identity | null;
}

export async function readCardKlaviyoSegments(req: IncomingMessage,card: Card,onExpiresAt?:(epochMs:number)=>void): Promise<string[]|null> {
  const hash = cardSessionHash(req,card.sn);
  if (!hash) return null;
  return readSegmentsForSession(card,hash,onExpiresAt);
}

export async function refreshCardKlaviyoAfterLogin(card: Card, hash: string): Promise<void> {
  const {data,error}=await getSupabase().rpc("hommio_capture_klaviyo_card_binding",{
    p_customer:card.customer_id,p_sn:card.sn,p_hash:hash,
  });
  if(!error&&data===true)await readSegmentsForSession(card,hash);
}

async function readSegmentsForSession(card: Card,hash: string,onExpiresAt?:(epochMs:number)=>void): Promise<string[]|null> {
  const cached=(result:Identity|null)=>{
    if(!result || !Array.isArray(result.segments))return null;
    if(typeof result.expiresAt==="number" && Number.isSafeInteger(result.expiresAt))onExpiresAt?.(result.expiresAt);
    return result.segments;
  };
  try {
    const shopper = await identity(card,hash);
    if (!shopper) return null;
    if (Array.isArray(shopper.segments)) return cached(shopper);
    const key = JSON.stringify([card.customer_id,shopper.tokenRef,shopper.account,shopper.shop,shopper.shopper,shopper.email]);
    let pending = inflight.get(key);
    if (!pending) {
      pending = (async () => {
        const access = await checkedKlaviyoAccess(card.customer_id,shopper.tokenRef);
        if (!access) return null;
        try {
          return await fetchShopperSegments(access,shopper.email,shopper.profileId ?? undefined,
            () => reserveRelationSlot(shopper.account));
        } catch (err) {
          if (err instanceof KlaviyoRequestError && err.status === 429) {
            relationBudget.set(shopper.account,Math.max(relationBudget.get(shopper.account) ?? 0,Date.now()+err.retryAfterSeconds*1000));
          }
          throw err;
        }
      })().finally(() => { inflight.delete(key); });
      inflight.set(key,pending);
    }
    const snapshot = await pending;
    if (!snapshot) return null;
    const {error,data} = await getSupabase().rpc("hommio_save_klaviyo_membership",{
      p_customer:card.customer_id,p_sn:card.sn,p_hash:hash,p_token:shopper.tokenRef,p_account:shopper.account,p_shop:shopper.shop,
      p_profile:snapshot.profileId,p_segments:snapshot.segments,p_started:shopper.started,
    });
    if (error || data !== true) return null;
    // A later refresh, account change, or sign-out may have completed during the request.
    return cached(await identity(card,hash));
  } catch {
    return null;
  }
}
