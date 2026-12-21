import { beforeEach, expect, it, vi } from "vitest";
import type { CustomerShopifyConfig } from "../../src/coupons/coupon.types.js";
import { bindPublicShopifyConfig } from "../../src/repositories/customer-shopify-config.repo.js";

const query = vi.hoisted(() => ({
  is: vi.fn().mockReturnThis(),
  eq: vi.fn().mockReturnThis(), insert: vi.fn().mockReturnThis(), update: vi.fn().mockReturnThis(),
  select: vi.fn().mockReturnThis(), single: vi.fn(), maybeSingle: vi.fn(),
}));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: () => ({ from: () => query }) }));

const binding = {
  customerId: 44, shopDomain: "test.myshopify.com", shopifyShopId: "gid://shopify/Shop/1", shopName: "Test store",
  shopifyAppClientId: "review-app", accessTokenRef: "candidate-secret", scopes: ["read_products", "read_discounts"], apiVersion: "2026-10",
};
const current = {
  customer_id: 44, shop_domain: binding.shopDomain, shopify_app_client_id: binding.shopifyAppClientId, auth_type: "oauth",
  status: "active", updated_at: "2026-12-04T10:00:00.000Z", access_token_ref: "current-secret",
  webhook_tenant_key: "existing-webhook-key",
} as CustomerShopifyConfig;

beforeEach(() => vi.clearAllMocks());

it("gets the authoritative shop and workspace uniqueness decision from a plain database insert", async () => {
  query.single.mockResolvedValue({ data: null, error: { code: "23505" } });
  expect(await bindPublicShopifyConfig(binding, null)).toBe(false);
  expect(query.insert).toHaveBeenCalledWith(expect.objectContaining({
    customer_id: 44, shop_domain: binding.shopDomain, shopify_app_client_id: binding.shopifyAppClientId,
    access_token_ref: binding.accessTokenRef,
  }));
  expect(query.update).not.toHaveBeenCalled();
});

it("compares the previously verified shop, app, reference and version before replacing a registered connection", async () => {
  query.maybeSingle.mockResolvedValue({ data: null, error: null });
  expect(await bindPublicShopifyConfig(binding, current)).toBe(false);
  expect(query.eq.mock.calls).toEqual(expect.arrayContaining([
    ["customer_id", current.customer_id], ["shop_domain", current.shop_domain],
    ["shopify_app_client_id", current.shopify_app_client_id], ["auth_type", current.auth_type],
    ["access_token_ref", current.access_token_ref], ["status", current.status], ["updated_at", current.updated_at],
  ]));
  expect(query.update).toHaveBeenCalledWith(expect.objectContaining({
    webhook_tenant_key: current.webhook_tenant_key, access_token_ref: binding.accessTokenRef,
  }));
});

it("compares the cleared app id when reconnecting a revoked grant", async () => {
  query.maybeSingle.mockResolvedValue({ data: { customer_id: 44 }, error: null });
  expect(await bindPublicShopifyConfig(binding, { ...current, status: "revoked", shopify_app_client_id: null })).toBe(true);
  expect(query.is).toHaveBeenCalledWith("shopify_app_client_id", null);
  expect(query.eq).toHaveBeenCalledWith("status", "revoked");
});

it("preserves a database transport error so the staged secret is not deleted after a possibly successful write", async () => {
  const transport = { code: "connection_lost" };
  query.single.mockResolvedValue({ data: null, error: transport });
  await expect(bindPublicShopifyConfig(binding, null)).rejects.toEqual(transport);
});
