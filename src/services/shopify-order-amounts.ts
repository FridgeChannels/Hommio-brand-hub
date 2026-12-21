import type { ShopifyOrderPayload } from "../coupons/coupon.types.js";
import { shopifyId } from "./shopify-purchase-points.js";

function money(amount: unknown, currency: unknown) {
  if (typeof amount !== "string" || !/^(?:0|[1-9]\d{0,17})(?:\.\d{1,6})?$/.test(amount) ||
      typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency)) return null;
  const [whole, fraction = ""] = amount.split(".");
  return {amount: whole + "." + fraction.replace(/0+$/, "").padEnd(2, "0"), currency};
}

type Row = Record<string, unknown>;
function row(value: unknown): Row {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Row : {};
}

function refundRows(value: unknown, orderId: string) {
  if (!Array.isArray(value)) return null;
  const refunds = new Map<string, Row>();
  for (const item of value) {
    const refund = row(item), id = shopifyId(refund.id);
    if (!id || refunds.has(id) || (refund.order_id != null && shopifyId(refund.order_id) !== orderId)) return null;
    refunds.set(id, refund);
  }
  return [...refunds].sort(([a],[b]) => a.localeCompare(b, "en"));
}

function transactions(refunds: [string,Row][], orderId: string) {
  const output = [], seen = new Set<string>();
  for (const [refund, data] of refunds) {
    if (!Array.isArray(data.transactions)) return null;
    for (const value of data.transactions) {
      const tx = row(value), id = shopifyId(tx.id), amount = money(tx.amount,tx.currency);
      if (!id || seen.has(id) || !amount || tx.kind !== "refund" ||
          (tx.order_id != null && shopifyId(tx.order_id) !== orderId) ||
          typeof tx.status !== "string" || !["success","pending","failure","error"].includes(tx.status)) return null;
      seen.add(id);
      output.push({refund,id,status:tx.status,...amount});
    }
  }
  return output.sort((a,b) => a.id.localeCompare(b.id,"en"));
}

function refundLines(refunds: [string,Row][]) {
  const output = [];
  for (const [refund, data] of refunds) {
    if (!Array.isArray(data.refund_line_items)) return null;
    const seen = new Set<string>();
    for (const value of data.refund_line_items) {
      const item = row(value), line = shopifyId(item.line_item_id), quantity = item.quantity;
      if (!line || seen.has(line) || typeof quantity !== "number" || !Number.isSafeInteger(quantity) || quantity <= 0) return null;
      seen.add(line); output.push({refund,line,quantity});
    }
  }
  return output.sort((a,b) => a.refund.localeCompare(b.refund,"en") || a.line.localeCompare(b.line,"en"));
}

export function orderAmounts(order: ShopifyOrderPayload) {
  const orderId = shopifyId(order.id);
  if (!orderId || (order.total_price === undefined && order.refunds === undefined && order.total_price_set === undefined)) return null;
  const shopMoney = row(row(order.total_price_set).shop_money);
  const total = order.total_price_set === undefined ? money(order.total_price,order.currency) : money(shopMoney.amount,shopMoney.currency_code);
  const refunds = refundRows(order.refunds, orderId);
  return {total, transactions:refunds && transactions(refunds,orderId), refundLines:refunds && refundLines(refunds)};
}
