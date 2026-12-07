import { beforeEach, expect, it, vi } from "vitest";
import { observeShopifyPurchaseDelivery, settleShopifyPurchasePoints } from "../../src/services/shopify-purchase-points.js";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: () => ({ rpc }) }));
const token = "12345678-1234-4123-8123-123456789012";
const shop = "qa.myshopify.com";
const order = { id: 11, customer: { id: 22 }, updated_at: "2026-12-07T09:00:00Z",
  financial_status: "paid", total_price: "24.00", note_attributes: [{ name: "_hommio_purchase", value: token }],
  line_items: [{ id: 31, product_id: 41, quantity: 2 }], refunds: [] };

beforeEach(() => rpc.mockReset().mockResolvedValue({ data: null, error: null }));

it("counts only Shopify notifications with sufficient fields to verify payment and refunds", async () => {
  await observeShopifyPurchaseDelivery(4,shop,{...order,refunds:undefined},"orders/updated");
  await observeShopifyPurchaseDelivery(4,shop,{...order,customer:undefined},"orders/paid");
  expect(rpc).not.toHaveBeenCalled();
  await observeShopifyPurchaseDelivery(4,shop,order,"orders/updated");
  expect(rpc).toHaveBeenCalledExactlyOnceWith("hommio_observe_purchase_delivery",{
    p_customer:4,p_shop:shop,p_topic:"orders/updated",
  });
});

it("requires an attributable complete payment", async () => {
  await settleShopifyPurchasePoints(4, shop, { ...order, financial_status: "partially_paid" }, "orders/updated");
  await settleShopifyPurchasePoints(4, shop, { ...order, customer: undefined }, "orders/paid");
  await settleShopifyPurchasePoints(4, shop, { ...order, note_attributes: [] }, "orders/paid");
  await settleShopifyPurchasePoints(4, shop, { ...order, total_price: "0.00" }, "orders/paid");
  expect(rpc).not.toHaveBeenCalled();
  await settleShopifyPurchasePoints(4, shop, order, "orders/paid");
  expect(rpc).toHaveBeenCalledExactlyOnceWith("hommio_settle_purchase_points", {
    p_customer: 4, p_shop: shop, p_order: "11", p_shopper: "22", p_token: token,
    p_paid: true, p_cancelled: false, p_updated: order.updated_at, p_products: ["41"],
  });
});

it("removes fully refunded lines and retains eligible items after a partial return", async () => {
  await settleShopifyPurchasePoints(4, shop, { ...order, financial_status: "partially_refunded",
    refunds: [{ refund_line_items: [{ line_item_id: 31, quantity: 1 }] }] }, "orders/updated");
  expect(rpc).toHaveBeenLastCalledWith("hommio_settle_purchase_points", expect.objectContaining({
    p_products: ["41"], p_paid: false, p_cancelled: false,
  }));
  await settleShopifyPurchasePoints(4, shop, { ...order, financial_status: "refunded",
    refunds: [{ refund_line_items: [{ line_item_id: 31, quantity: 2 }] }] }, "orders/updated");
  expect(rpc).toHaveBeenLastCalledWith("hommio_settle_purchase_points", expect.objectContaining({
    p_products: [], p_paid: false, p_cancelled: true,
  }));
});
