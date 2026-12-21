import type { IncomingMessage } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { checkedKlaviyoAccess } from "../klaviyo/segment-sync.js";
import { fetchShopperSegments, KlaviyoRequestError } from "../klaviyo/segments-api.js";
import { cardSessionHash } from "./card-loyalty.js";

type Card = {customer_id:number; sn: string};
interface Identity {
  tokenRef: string; shop: string; account: string; shopper: string; basis: Array<string | number>; profileId: string;
  started: string; segments: string[]|null; expiresAt:number|null;
}

const inflight = new Map<string,Promise<void>>();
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
  const {data,error} = await getSupabase().rpc("hommio_verified_klaviyo_identity",{p_customer:card.customer_id,p_sn:card.sn,p_hash:hash});
  if (error) throw error;
  return data as Identity | null;
}

export async function readCardKlaviyoSegments(req: IncomingMessage,card: Card,onExpiresAt?:(epochMs:number)=>void): Promise<string[]|null> {
  const hash = cardSessionHash(req,card.sn);
  if (!hash) return null;
  const shopper = await identity(card,hash).catch(() => null);
  if (!shopper || !Array.isArray(shopper.basis)) {
    onExpiresAt?.(Date.now());
    return null;
  }
  if (Array.isArray(shopper.segments) && typeof shopper.expiresAt === "number" && shopper.expiresAt > Date.now()) {
    onExpiresAt?.(shopper.expiresAt);
    return shopper.segments;
  }
  onExpiresAt?.(Date.now());
  void refresh(card,hash,shopper).catch(() => {});
  return null;
}

export async function refreshCardKlaviyoAfterLogin(card: Card, hash: string): Promise<void> {
  const shopper = await identity(card,hash);
  if (shopper && Array.isArray(shopper.basis) && !Array.isArray(shopper.segments)) await refresh(card,hash,shopper);
}

async function refresh(card: Card, hash: string, shopper: Identity): Promise<void> {
  // Save checks the initiating session and proof again. A different browser can retry independently.
  const key = JSON.stringify([card.customer_id,card.sn,hash,shopper.basis]);
  const running = inflight.get(key);
  if (running) return running;
  const job = refreshVerifiedMembership(card,hash,shopper).finally(() => inflight.delete(key));
  inflight.set(key,job);
  return job;
}

async function refreshVerifiedMembership(card: Card, hash: string, shopper: Identity): Promise<void> {
  const access = await checkedKlaviyoAccess(card.customer_id,shopper.tokenRef);
  if (!access) return;
  let snapshot;
  try {
    snapshot = await fetchShopperSegments(access,shopper.profileId,() => reserveRelationSlot(shopper.account));
  } catch (err) {
    if (err instanceof KlaviyoRequestError && err.status === 429) {
      relationBudget.set(shopper.account,Math.max(relationBudget.get(shopper.account) ?? 0,Date.now()+err.retryAfterSeconds*1000));
    }
    throw err;
  }
  if (!snapshot) return;
  const saved = await getSupabase().rpc("hommio_save_verified_klaviyo_membership",{
    p_customer:card.customer_id,p_sn:card.sn,p_hash:hash,p_basis:shopper.basis,
    p_profile:snapshot.profileId,p_segments:snapshot.segments,p_started:shopper.started,
  });
  if (saved.error) throw saved.error;
}
