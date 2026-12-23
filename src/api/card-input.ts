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

export const registeredEvents = [
  "open_card",
  "product_impression",
  "product_tracking_ready",
  "recommendation_click",
  "purchase_cta_click",
  "community_product_click",
  "community_impression",
  "community_content_click",
  "outbound_jump",
  "quikr_open",
];

export function registeredEventProperties(input: Record<string, unknown> | undefined) {
  const properties: Record<string, string> = { source: "registered_card" };
  for (const key of ["product_id", "coupon_id", "post_id", "candidate_id", "tag", "query"]) {
    const value = input?.[key];
    if (typeof value === "string" && value.length <= 500) properties[key] = value;
  }
  return properties;
}
