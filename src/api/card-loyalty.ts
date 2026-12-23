import type { IncomingMessage } from "node:http";
import { createHash } from "node:crypto";
import { getSupabase } from "../clients/supabase.client.js";
import { resolveTokiSecret } from "../integrations/toki-credentials.js";
import { readMemberBenefits, readShopperTier, redemptionUrl } from "../integrations/toki-program.js";
import { submitAwards } from "./card-rewards.js";
import { deliverTokiEvent } from "../integrations/toki-activity-delivery.js";
import { findTokiMember, TokiCatalogShopError, TOKI_API_ORIGIN } from "../integrations/toki-client.js";
import { readCookie } from "../lib/supabase/cookies.js";
import type { CardContext } from "./registered-card.js";

type CardOwner = Pick<CardContext, "customer_id" | "sn">;
export type CardLoyalty =
  | { provider: "toki"; state: "guest" | "unavailable"; levels?: {name:string;benefits:string[]}[] }
  | { provider: "toki"; state: "unmatched"; joinUrl?: string }
  | { provider: "toki"; state: "member"; balance: string; tier: string | null; walletUrl?: string; tierBenefits: string[]; availableBenefits:string[]; benefitsUnavailable:boolean };

export function cardSessionHash(req: IncomingMessage, sn: string) {
  const cookie = readCookie(req, "hommio_session_" + sn);
  return cookie ? createHash("sha256").update(cookie).digest("hex") : null;
}

export function currentTokiMember(req: IncomingMessage, card: CardOwner) {
  return memberFromHash(card, cardSessionHash(req, card.sn));
}

async function observeTier(card: CardOwner, sessionHash: string, shop: string, shopper: string,
  secretRef: string, startedAt: string, tier: string | null | undefined) {
  if (!tier) return;
  await getSupabase().rpc("hommio_save_toki_tier_observation", {
    p_customer: card.customer_id, p_sn: card.sn, p_hash: sessionHash, p_shop: shop,
    p_shopper: shopper, p_secret_ref: secretRef, p_started_at: startedAt, p_tier: tier,
  });
}

async function memberFromHash(card: CardOwner, sessionHash: string | null,includeWallet=false) {
  if (!sessionHash) return { state: "guest" } as const;
  const db = getSupabase();
  const { data, error } = await db.rpc("hommio_toki_identity", {
    p_customer: card.customer_id, p_sn: card.sn, p_hash: sessionHash,
  });
  if (error) throw error;
  if (!data) return { state: "guest" } as const;
  return verifiedMember(card,sessionHash,data,includeWallet);
}

export async function verifiedMember(card:CardOwner,sessionHash:string,
  data:{shopper:string;shop?:string;secretRef:string;reauthorizationRequired?:boolean;redemptionUrl?:string},includeWallet=false) {
  if (data.reauthorizationRequired) throw new Error("Reconnect Toki for this store.");

  const shop = typeof data.shop==="string" ? data.shop : null;
  const config = { apiUrl: TOKI_API_ORIGIN, shopDomain:shop??undefined, apiKey: await resolveTokiSecret(card.customer_id,data.secretRef) };
  const shopper=String(data.shopper);
  const startedAt=new Date().toISOString();
  const saveTier=(tier: string | null | undefined) => {
    if (shop && typeof data.secretRef === "string") {
      void observeTier(card, sessionHash, shop, shopper, data.secretRef, startedAt, tier).catch(() => {});
    }
  };
  if(shop && !includeWallet) {
    try {
      const tier=await readShopperTier(config,shop,shopper);
      if(!tier) return {state:"unmatched",shop,shopper} as const;
      saveTier(tier.tierId);
      return { state:"member",customerId:card.customer_id,shop,shopper,member:{...tier,balance:null},
        config,availableBenefits:[] as string[],benefitsUnavailable:false,walletUrl:undefined } as const;
    } catch(error) {
      // Older merchant keys may allow only REST. These can still identify a member, but cannot establish a targeting tier ID.
      if(error instanceof TokiCatalogShopError || data.secretRef==="HOMMIO_TOKI_OAUTH_"+card.customer_id) throw error;
    }
  }
  const member = await findTokiMember(config, shopper);
  if (!member) return { state: "unmatched",shop,shopper } as const;
  const details = shop && includeWallet ? await readMemberBenefits(config,shop,member.id).catch(error=>{
    if(error instanceof TokiCatalogShopError) throw error;
    return null;
  }) : null;
  saveTier(details?.tierId);
  const walletUrl = typeof data.redemptionUrl==="string" && data.redemptionUrl.startsWith("https://") ? data.redemptionUrl : undefined;
  return { state:"member",customerId:card.customer_id,shop,member:{...member,tier:details?.tier??(details?null:member.tier),tierId:details?.tierId??null},
    availableBenefits:details?.availableBenefits??[],benefitsUnavailable:!details,config,shopper,walletUrl } as const;
}

export async function tokiWallet(req: IncomingMessage, card: CardContext, shopReady?: boolean | null, savedShop?: string | null): Promise<CardLoyalty> {
  try {
    const identity = await memberFromHash(card,cardSessionHash(req,card.sn),true);
    if (identity.state === "guest") {
      if (shopReady === false) return { provider: "toki", state: "unavailable" };
      const db = getSupabase();
      if (shopReady && savedShop === null) return {provider:"toki",state:"guest"};
      const { data: shop, error } = shopReady && savedShop ? {data:savedShop,error:null}
        : await db.rpc("hommio_toki_earning_shop", { p_customer: card.customer_id });
      if (!error && !shop) return { provider: "toki", state: "unavailable" };
      if (!error && typeof shop === "string" && card.channel === "dtc") {
        const tiers = await db.from("hommio_toki_membership").select("name,benefits")
          .eq("customer_id",card.customer_id).eq("shop_domain",shop).eq("is_active",true).order("sort_order").order("name");
        if (!tiers.error && tiers.data?.length) return { provider:"toki", state:"guest",
          levels:tiers.data.map(({name,benefits}) => ({name,benefits:Array.isArray(benefits) ? benefits.filter(b=>typeof b==="string") : []})) };
      }
      return { provider:"toki", state:"guest" };
    }
    if(identity.state==="member" && identity.member.balance===null) throw new Error("Toki balance unavailable.");
    const [verified,tier] = await Promise.all([
      getSupabase().rpc("hommio_toki_identity",{p_customer:card.customer_id,p_sn:card.sn,p_hash:cardSessionHash(req,card.sn)}),
      identity.state==="member" && identity.member.tierId && identity.shop
      ? getSupabase().from("hommio_toki_membership").select("benefits").eq("customer_id",card.customer_id)
          .eq("shop_domain",identity.shop).eq("tier_id",identity.member.tierId).eq("is_active",true).maybeSingle()
      : null,
    ]);
    if(verified.error) throw verified.error;
    if(verified.data?.reauthorizationRequired) return {provider:"toki",state:"unavailable"};
    if(!verified.data || verified.data.shopper!==identity.shopper || (verified.data.shop??null)!==identity.shop) return {provider:"toki",state:"guest"};
    if(identity.state==="unmatched") {
      let joinUrl: string | null = null;
      if(card.channel==="dtc" && identity.shop && verified.data.redemptionUrl) {
        try { joinUrl=redemptionUrl(verified.data.redemptionUrl); }
        catch { /* An invalid legacy URL must not hide the membership result. */ }
      }
      return {provider:"toki",state:"unmatched",...(joinUrl && {joinUrl})};
    }
    return { provider: "toki", state: "member", tierBenefits:tier?.data?.benefits??[],availableBenefits:[...identity.availableBenefits],
      benefitsUnavailable:identity.benefitsUnavailable || Boolean(identity.member.tierId && !tier?.data), balance: identity.member.balance, tier: identity.member.tier,
      walletUrl: identity.walletUrl };
  } catch {
    return { provider: "toki", state: "unavailable" };
  }
}

type Member = Extract<Awaited<ReturnType<typeof currentTokiMember>>, { state: "member" }>;

export async function sendTokiEarning(identity: Member, action: string, operation: string) {
  try {
    const delivered = await deliverTokiEvent({customerId:identity.customerId,ruleKey:action,operation});
    return {reward:delivered?.state==="confirmed"?"credited":"unconfirmed",points:delivered?.points??0};
  } catch {
    return {reward:"unconfirmed",points:0};
  }
}

export async function tokiCardAction(
  req: IncomingMessage, card: CardContext, kind: string, data: Record<string, unknown>,
  sessionHash = cardSessionHash(req, card.sn),
) {
  const identity = await memberFromHash(card, sessionHash).catch(() => null);
  const member = identity?.state === "member" ? identity : null;
  const { data: outcome, error } = await getSupabase().rpc("hommio_toki_native_card_action", {
    p_sn: card.sn, p_hash: sessionHash, p_shopper: member?.shopper ?? null, p_kind: kind,
    p_data: { ...data, memberTier: member?.member.tier ?? null },
  });
  if (error) throw error;
  if (member && (kind==="recipe-read" || kind==="shopping")) {
    const reward=submitAwards(card.customer_id,outcome.awards);
    if (kind==="recipe-read" && !outcome.result?.completed && data.attempt) {
      const {data:ticket,error}=await getSupabase().from("hommio_toki_recipe_attempt").select("started_at")
        .eq("customer_id",card.customer_id).eq("sn",card.sn).eq("shopper",member.shopper)
        .eq("recipe_id",data.recipeId).eq("token",data.attempt).maybeSingle();
      if(error) throw error;
      if(ticket) return {retryAfterMs:Math.min(5000,Math.max(150,Date.parse(ticket.started_at)+5050-Date.now()))};
    }
    return {...outcome.result,...(reward && {reward})};
  }
  if (member) {
    for (const award of outcome.awards) {
      void sendTokiEarning(member, award.key, award.operation);
    }
  }
  return outcome.result;
}
