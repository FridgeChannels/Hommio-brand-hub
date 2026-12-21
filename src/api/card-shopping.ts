import type { IncomingMessage } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { cardSessionHash, currentTokiMember, sendTokiEarning } from "./card-loyalty.js";
import type { CardContext } from "./registered-card.js";

export { validKitchenBatch } from "./card-input.js";

export async function editKitchenBatch(req: IncomingMessage, card: CardContext, payload: Record<string, unknown>) {
  const changes = payload.changes as Record<string, unknown>[];
  const toki = !!card.toki && changes.some(change => change.action === "add");
  const identity = toki ? await currentTokiMember(req, card).catch(() => null) : null;
  const member = identity?.state === "member" ? identity : null;
  const { data, error } = await getSupabase().rpc("hommio_edit_kitchen_batch", {
    p_customer: card.customer_id, p_sn: card.sn, p_operation: payload.operationId,
    p_expected: payload.expected, p_changes: changes, p_toki: toki,
    p_hash: toki ? cardSessionHash(req, card.sn) : null, p_shopper: member?.shopper ?? null, p_tier: member?.member.tier ?? null,
  });
  if (member && !error) {
    for (const award of data ?? []) await sendTokiEarning(member, award.key, award.operation);
  }
  return error;
}
