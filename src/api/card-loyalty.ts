import type { IncomingMessage } from "node:http";
import { createHash } from "node:crypto";
import { getSupabase } from "../clients/supabase.client.js";
import { vaultResolveSecret } from "../clients/vault.client.js";
import { creditTokiAction, findTokiMember, TOKI_API_ORIGIN } from "../integrations/toki-client.js";
import { readCookie } from "../lib/supabase/cookies.js";
import type { CardContext } from "./registered-card.js";

type CardOwner = Pick<CardContext, "customer_id" | "sn">;
export type CardLoyalty =
  | { provider: "toki"; state: "guest" | "unavailable" | "unmatched" }
  | { provider: "toki"; state: "member"; balance: string; tier: string | null; tokiUserId: string; shopifyCustomerId: string; walletUrl?: string };

export function cardSessionHash(req: IncomingMessage, sn: string) {
  const cookie = readCookie(req, "hommio_session_" + sn);
  return cookie ? createHash("sha256").update(cookie).digest("hex") : null;
}

export function currentTokiMember(req: IncomingMessage, card: CardOwner) {
  return memberFromHash(card, cardSessionHash(req, card.sn));
}

async function memberFromHash(card: CardOwner, sessionHash: string | null) {
  if (!sessionHash) return { state: "guest" } as const;
  const db = getSupabase();
  const { data, error } = await db.rpc("hommio_toki_identity", {
    p_customer: card.customer_id, p_sn: card.sn, p_hash: sessionHash,
  });
  if (error) throw error;
  if (!data) return { state: "guest" } as const;

  const config = { apiUrl: TOKI_API_ORIGIN, apiKey: await vaultResolveSecret(data.secretRef) };
  const member = await findTokiMember(config, data.shopper);
  if (!member) return { state: "unmatched" } as const;

  if (member.tier) {
    // Brand selectors collect tier names without storing a personal tier against a shared card.
    await db.from("hommio_toki_tier").upsert(
      { customer_id: card.customer_id, name: member.tier },
      { onConflict: "customer_id,name", ignoreDuplicates: true },
    );
  }
  const walletUrl = data.walletPublished && typeof data.storefrontUrl === "string"
    && /^https:\/\/[a-z0-9][a-z0-9.-]*\.[a-z0-9]+$/i.test(data.storefrontUrl)
    ? data.storefrontUrl + "/#toki-open" : undefined;
  return { state: "member", member, config, shopper: String(data.shopper), walletUrl } as const;
}

export async function tokiWallet(req: IncomingMessage, card: CardContext): Promise<CardLoyalty> {
  try {
    const identity = await currentTokiMember(req, card);
    if (identity.state !== "member") return { provider: "toki", state: identity.state };
    return { provider: "toki", state: "member", balance: identity.member.balance, tier: identity.member.tier,
      walletUrl: identity.walletUrl, tokiUserId: identity.member.id, shopifyCustomerId: identity.shopper.replace(/^gid:\/\/shopify\/Customer\//, "") };
  } catch {
    return { provider: "toki", state: "unavailable" };
  }
}

type Member = Extract<Awaited<ReturnType<typeof currentTokiMember>>, { state: "member" }>;

export async function sendTokiEarning(identity: Member, action: string, points: number, operation: string) {
  try {
    await creditTokiAction(identity.config, identity.member.id, action, points, operation);
    return "credited";
  } catch {
    return "unconfirmed";
  }
}

export async function tokiCardAction(
  req: IncomingMessage, card: CardContext, kind: string, data: Record<string, unknown>,
  sessionHash = cardSessionHash(req, card.sn),
) {
  const identity = await memberFromHash(card, sessionHash).catch(() => null);
  const member = identity?.state === "member" ? identity : null;
  const { data: outcome, error } = await getSupabase().rpc("hommio_toki_card_action", {
    p_sn: card.sn, p_hash: sessionHash, p_shopper: member?.shopper ?? null, p_kind: kind,
    p_data: { ...data, memberTier: member?.member.tier ?? null },
  });
  if (error) throw error;
  if (member) {
    for (const award of outcome.awards) {
      await sendTokiEarning(member, award.key, award.points, award.operation);
    }
  }
  return outcome.result;
}
