import { getSupabase } from "../clients/supabase.client.js";
import type { ShopifyOrderPayload } from "../coupons/coupon.types.js";

export const purchaseAttribute = "_hommio_purchase";
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function object(value: unknown) {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

export function shopifyId(value: unknown) {
  if (typeof value !== "string" && (typeof value !== "number" || !Number.isSafeInteger(value))) return null;
  const id = String(value);
  return /^[1-9][0-9]{0,19}$/.test(id) ? id : null;
}

function remainingProducts(order: ShopifyOrderPayload): string[] | null {
  if (!Array.isArray(order.line_items) || !Array.isArray(order.refunds)) return null;
  const quantities = new Map<string, number>();
  for (const refund of order.refunds) {
    const lines = object(refund).refund_line_items;
    if (!Array.isArray(lines)) return null;
    for (const raw of lines) {
      const line = object(raw);
      const id = shopifyId(line.line_item_id ?? object(line.line_item).id);
      if (!id || typeof line.quantity !== "number" || !Number.isSafeInteger(line.quantity) || line.quantity < 1) return null;
      quantities.set(id, (quantities.get(id) ?? 0) + line.quantity);
    }
  }
  const products = new Set<string>();
  for (const raw of order.line_items) {
    const line = object(raw);
    const id = shopifyId(line.id);
    const product = shopifyId(line.product_id);
    if (!id || typeof line.quantity !== "number" || !Number.isSafeInteger(line.quantity) || line.quantity < 0) return null;
    if (product && line.quantity > (quantities.get(id) ?? 0)) products.add(product);
  }
  return [...products];
}

export async function observeShopifyPurchaseDelivery(customer: number, shop: string, order: ShopifyOrderPayload, topic: string) {
  if (!((topic === "orders/paid" && order.financial_status === "paid") || topic === "orders/updated") ||
    !shopifyId(order.customer?.id) || typeof order.updated_at !== "string" ||
    !Number.isFinite(Date.parse(order.updated_at)) || remainingProducts(order) === null) return;
  const { error } = await getSupabase().rpc("hommio_observe_purchase_delivery", { p_customer: customer, p_shop: shop, p_topic: topic });
  if (error && !["PGRST202", "42883"].includes(error.code)) throw error;
}

export async function settleShopifyPurchasePoints(customer: number, shop: string, order: ShopifyOrderPayload, topic: string) {
  if (!["orders/paid", "orders/updated", "orders/cancelled"].includes(topic)) return;
  const attributes = Array.isArray(order.note_attributes) ? order.note_attributes.map(object) : [];
  const tokens = attributes.filter(attribute => attribute.name === purchaseAttribute);
  const token = tokens.length === 1 ? tokens[0]?.value : null;
  const id = shopifyId(order.id);
  const shopper = shopifyId(order.customer?.id);
  const updated = order.updated_at;
  if (typeof token !== "string" || !uuid.test(token) || !id || !shopper ||
    typeof updated !== "string" || !Number.isFinite(Date.parse(updated))) return;
  const status = order.financial_status?.toLowerCase();
  const paid = status === "paid" && Number(order.total_price) > 0;
  const cancelled = topic === "orders/cancelled" || Boolean(order.cancelled_at) || status === "refunded" || status === "voided";
  if (!paid && !cancelled && status !== "partially_refunded") return;
  const products = remainingProducts(order);
  if (products === null && !cancelled) return;
  const { error } = await getSupabase().rpc("hommio_settle_purchase_points", {
    p_customer: customer, p_shop: shop, p_order: id, p_shopper: shopper, p_token: token,
    p_paid: paid, p_cancelled: cancelled, p_updated: updated, p_products: products,
  });
  if (error) throw error;
}
