import type { ShopifyOrderPayload } from "../coupons/coupon.types.js";
import { getSupabase } from "../clients/supabase.client.js";
import { orderAmounts } from "./shopify-order-amounts.js";
import { shopifyId } from "./shopify-purchase-points.js";

const financialStates = new Set(["pending", "authorized", "partially_paid", "paid", "partially_refunded", "refunded", "voided", "expired"]);
const sourceTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/;

function linesOf(value: unknown) {
  if (!Array.isArray(value)) return null;
  const lines = [];
  const seen = new Set<string>();
  for (const line of value) {
    if (!line || typeof line !== "object") return null;
    const id = shopifyId(line.id);
    if (!id || seen.has(id) || !Number.isSafeInteger(line.quantity) || line.quantity < 0) return null;
    seen.add(id);
    lines.push({id, product: shopifyId(line.product_id), variant: shopifyId(line.variant_id), quantity: line.quantity});
  }
  return lines.sort((a, b) => a.id.localeCompare(b.id, "en"));
}

export function orderObservation(order: ShopifyOrderPayload) {
  const id = shopifyId(order.id);
  const updated = order.updated_at;
  if (!id || typeof updated !== "string" || !sourceTime.test(updated) || !Number.isFinite(Date.parse(updated))) return null;
  const status = order.financial_status;
  const cancelled = order.cancelled_at;
  return {
    orderId: id, sourceAt: updated, customerId: shopifyId(order.customer?.id),
    status: typeof status === "string" && financialStates.has(status) ? status : "unknown",
    cancelled: cancelled === null ? false : typeof cancelled === "string" && sourceTime.test(cancelled) && Number.isFinite(Date.parse(cancelled)) ? true : null,
    lines: linesOf(order.line_items),
  };
}

export async function recordOrderObservation(customer: number, shop: string, order: ShopifyOrderPayload) {
  const observation = orderObservation(order);
  if (!observation) return;
  const amounts = orderAmounts(order);
  const {data, error} = await getSupabase().rpc("hommio_observe_shop_order", {p_customer: customer, p_shop: shop, p_order: amounts ? {...observation, amounts} : observation});
  if (error) throw error;
  if (data === "retry_later") throw new Error("Order observation is ahead of the receiver clock; retry delivery.");
  if (data === "invalid") throw new Error("Order projection rejected by the local schema.");
}
