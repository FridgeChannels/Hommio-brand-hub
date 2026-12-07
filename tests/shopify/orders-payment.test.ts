import { createHmac } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dispatchShopifyWebhook } from "../../src/api/webhooks/dispatch.js";
import { handleShopifyOrdersCreateWebhook } from "../../src/api/webhooks/shopify-orders.js";
import { handleShopifyOrdersPaymentWebhook } from "../../src/api/webhooks/shopify-orders-payment.js";

const mock = vi.hoisted(() => ({
  signingSecret: "isolated-shopify-test-signing-value",
  coupon: vi.fn(),
  assignment: vi.fn(),
  upsert: vi.fn(),
  markRedeemed: vi.fn(),
}));

vi.mock("../../src/config/env.js", () => ({ env: {
  shopifyAppHost: "https://brand-hub.example.test",
  shopifyClientId: "isolated-payment-test-app",
  shopifyClientSecret: mock.signingSecret,
} }));
vi.mock("../../src/clients/secrets.client.js", () => ({
  hasSecret: async () => false,
  resolveSecret: vi.fn(),
  shopifyWebhookSecretRef: () => "isolated-payment-signing-ref",
}));
vi.mock("../../src/repositories/customer-shopify-config.repo.js", () => ({
  getShopifyConfigByWebhookTenantKey: async () => ({
    customer_id: 824,
    shop_domain: "isolated-dtc-qa.myshopify.com",
  }),
}));
vi.mock("../../src/repositories/coupon-code.repo.js", () => ({
  findCouponCodeByCode: mock.coupon,
  markCouponCodeRedeemed: mock.markRedeemed,
}));
vi.mock("../../src/repositories/coupon-assignment.repo.js", () => ({
  findAssignmentByCouponCodeId: mock.assignment,
  findBestAssignmentForRedemption: vi.fn(),
}));
vi.mock("../../src/repositories/coupon-redemption.repo.js", () => ({
  upsertRedemption: mock.upsert,
}));

const tenantKey = "isolated-qa-tenant-path-key";
const privateOrder = {
  id: 10101,
  name: "#10101",
  email: "payment-qa@example.test",
  phone: "555-0108",
  shipping_address: { address1: "41 QA Parcel Lane" },
  discount_codes: [{ code: "QA-ONE-PRIVATE-COUPON" }],
};

function request(topic: string, financialStatus?: string) {
  const rawBody = Buffer.from(JSON.stringify({ ...privateOrder, financial_status: financialStatus }));
  return {
    rawBody,
    headers: {
      "x-shopify-topic": topic,
      "x-shopify-shop-domain": "isolated-dtc-qa.myshopify.com",
      "x-shopify-hmac-sha256": createHmac("sha256", mock.signingSecret).update(rawBody).digest("base64"),
    },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mock.coupon.mockResolvedValue({
    coupon_code_id: "qa-code",
    code: privateOrder.discount_codes[0].code,
    usage_mode: "unique",
    status: "assigned",
  });
  mock.assignment.mockResolvedValue({ assignment_id: "qa-card-coupon" });
  mock.upsert.mockResolvedValue({ redemption_id: "qa-paid-redemption" });
});

afterEach(() => vi.restoreAllMocks());

it("processes a signed paid DTC order and logs only a reconciliation summary", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const result = await handleShopifyOrdersPaymentWebhook(request("orders/paid", "paid"), tenantKey);

  expect(result).toEqual({ status: 200, body: "OK" });
  expect(mock.upsert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    customerId: 824,
    assignmentId: "qa-card-coupon",
    shopifyOrderId: "10101",
  }));
  expect(mock.markRedeemed).toHaveBeenCalledWith("qa-code", expect.any(String));

  const output = JSON.stringify(log.mock.calls);
  for (const privateValue of [privateOrder.email, privateOrder.phone, privateOrder.shipping_address.address1,
    privateOrder.discount_codes[0].code, tenantKey]) {
    expect(output).not.toContain(privateValue);
  }
  expect(log).toHaveBeenCalledWith("[shopify-orders-payment] handled", expect.objectContaining({
    orderId: privateOrder.id,
    topic: "orders/paid",
    processed: true,
    couponRedemption: { discountCodeCount: 1, matchedCouponCount: 1, alreadyRedeemedCount: 0 },
  }));
});

it("receives a signed pending DTC order update without recording coupon redemption", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const result = await handleShopifyOrdersPaymentWebhook(request("orders/updated", "pending"), tenantKey);

  expect(result).toEqual({ status: 200, body: "OK" });
  expect(mock.upsert).not.toHaveBeenCalled();
  expect(mock.markRedeemed).not.toHaveBeenCalled();
  expect(log).toHaveBeenCalledWith("[shopify-orders-payment] handled", expect.objectContaining({
    topic: "orders/updated",
    financialStatus: "pending",
    processed: false,
    couponRedemption: null,
  }));
});

it.each(["pending", "authorized", undefined])("keeps a DTC coupon available for an order created with status %s", async (status) => {
  const result = await handleShopifyOrdersCreateWebhook(request("orders/create", status), tenantKey);

  expect(result).toEqual({ status: 200, body: "OK" });
  expect(mock.upsert).not.toHaveBeenCalled();
  expect(mock.markRedeemed).not.toHaveBeenCalled();
});

it.each(["paid", "partially_paid"])("keeps coupon reconciliation for a DTC order created with status %s", async (status) => {
  const result = await handleShopifyOrdersCreateWebhook(request("orders/create", status), tenantKey);

  expect(result).toEqual({ status: 200, body: "OK" });
  expect(mock.upsert).toHaveBeenCalledTimes(1);
  expect(mock.markRedeemed).toHaveBeenCalledTimes(1);
});

it("returns a retryable response without logging private persistence error details", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  mock.upsert.mockRejectedValueOnce({
    code: "23505",
    details: `Duplicate redemption for ${privateOrder.email}: ${privateOrder.discount_codes[0].code}`,
  });
  const { rawBody, headers } = request("orders/paid", "paid");
  const incoming = Object.assign(Readable.from([rawBody]), { headers }) as unknown as IncomingMessage;
  const response = { writeHead: vi.fn(), end: vi.fn() };

  await dispatchShopifyWebhook(incoming, response as unknown as ServerResponse, tenantKey, handleShopifyOrdersPaymentWebhook);

  expect(response.writeHead).toHaveBeenCalledWith(500);
  expect(response.end).toHaveBeenCalledWith("Internal Server Error");
  expect(JSON.stringify(error.mock.calls)).not.toContain(privateOrder.email);
  expect(JSON.stringify(error.mock.calls)).not.toContain(privateOrder.discount_codes[0].code);
});
