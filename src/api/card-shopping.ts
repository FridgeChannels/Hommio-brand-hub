import type { IncomingMessage } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { cardSessionHash, currentTokiMember, sendTokiEarning } from "./card-loyalty.js";
import type { CardContext } from "./registered-card.js";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const text = (value: unknown, limit: number): value is string =>
  typeof value === "string" && value.length <= limit;
const revision = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 1;

function validDetails(kitchen: unknown, checkRecipePortions: boolean) {
  return object(kitchen) && text(kitchen.manual, 160)
    && (kitchen.addedOrder === undefined || revision(kitchen.addedOrder))
    && Array.isArray(kitchen.sources) && kitchen.sources.length <= 100
    && kitchen.sources.every(source => object(source) && text(source.recipe, 160)
      && (!checkRecipePortions || (source.selectedServings === undefined && source.amountKnown === undefined) ||
          (revision(source.selectedServings) && typeof source.amountKnown === "boolean"))
      && text(source.slot, 1500) && text(source.unit, 80)
      && typeof source.value === "number" && Number.isFinite(source.value) && source.value > 0);
}

function validChange(change: unknown, checkRecipePortions: boolean) {
  if (!object(change) || typeof change.id !== "string" || !uuid.test(change.id)) return false;
  if (change.action === "remove") return revision(change.revision);
  if (change.action !== "add" && change.action !== "edit") return false;
  return text(change.label, 160) && !!change.label.trim() && validDetails(change.kitchen, checkRecipePortions)
    && (change.action === "add" || (revision(change.revision) && typeof change.purchased === "boolean"));
}

export function validKitchenBatch(payload: Record<string, unknown>, checkRecipePortions = false) {
  return typeof payload.operationId === "string" && uuid.test(payload.operationId)
    && object(payload.expected) && Object.entries(payload.expected).every(([id, version]) => uuid.test(id) && revision(version))
    && Array.isArray(payload.changes) && payload.changes.length > 0 && payload.changes.length <= 60
    && payload.changes.every(change => validChange(change, checkRecipePortions)) && new Set(payload.changes.map(change => change.id)).size === payload.changes.length;
}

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
