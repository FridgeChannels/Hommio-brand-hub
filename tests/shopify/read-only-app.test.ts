import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { addCampaignCodesToFc, listCampaignCodesForSync } from "../../src/services/coupon-code-sync.service.js";
import { createShopifyProduct } from "../../src/brand-collect/lib/shopifyAdmin.js";
import { fetchAllShopifyCodeDiscountSnapshots, fetchShopifyCodeDiscountSnapshotsByNodeIds } from "../../src/shopify/discount-sync.api.js";

const mocks = vi.hoisted(() => ({
  config: vi.fn(), resolve: vi.fn(), page: vi.fn(), mutateDiscount: vi.fn(), listCodes: vi.fn(), findCampaign: vi.fn(), graphql: vi.fn(),
}));
vi.mock("../../src/lib/shopify-connected-config.js", () => ({ getConnectedShopifyConfig: mocks.config }));
vi.mock("../../src/brand-collect/lib/shopifyConfig.js", () => ({ getShopifyConfig: mocks.config }));
vi.mock("../../src/brand-collect/lib/productDebug.js", () => ({ productLog: vi.fn(), productLogError: vi.fn() }));
vi.mock("../../src/shopify/admin-token.js", () => ({ resolveShopifyAdminToken: mocks.resolve }));
vi.mock("../../src/shopify/discount.api.js", () => ({ discountRedeemCodeBulkAdd: mocks.mutateDiscount }));
vi.mock("../../src/shopify/discount-codes.api.js", () => ({ fetchShopifyRedeemCodesPage: mocks.page }));
vi.mock("../../src/clients/shopify.client.js", () => ({ shopifyGraphql: mocks.graphql }));
vi.mock("../../src/repositories/coupon-campaign.repo.js", () => ({ findCampaignById: mocks.findCampaign }));
vi.mock("../../src/repositories/coupon-code.repo.js", () => ({ listCouponCodesByCampaignId: mocks.listCodes }));

const config = { auth_type: "oauth", shopify_app_client_id: "hommio-app", shop_domain: "qa-store.myshopify.com",
  api_version: "2026-10", scopes: ["read_products", "read_discounts"] };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ product: {} })));
  mocks.config.mockResolvedValue(config);
  mocks.resolve.mockResolvedValue("unit-test-token");
  mocks.findCampaign.mockResolvedValue({ campaign_id: "campaign-1", name: "QA coupon", campaign_key: "qa",
    shopify_discount_node_id: "gid://shopify/DiscountCodeNode/123", shopify_usage_limit: 1 });
  mocks.listCodes.mockResolvedValue([]);
  mocks.page.mockResolvedValue({ codes: [], pageInfo: { hasNextPage: false } });
});
afterEach(() => vi.unstubAllGlobals());

it("shows source codes and exposes Shopify generation only to a grant with write access", async () => {
  await expect(listCampaignCodesForSync(826, "campaign-1")).resolves.toMatchObject({ codes: [], canGenerateShopifyCodes: false });
  mocks.config.mockResolvedValueOnce({ ...config, scopes: ["write_discounts"] });
  await expect(listCampaignCodesForSync(826, "campaign-1")).resolves.toMatchObject({ canGenerateShopifyCodes: true });
});

it("rejects generating Shopify codes before using a read-only token", async () => {
  await expect(addCampaignCodesToFc(826, "campaign-1", { count: 1 })).rejects.toThrow(/write discounts/i);
  expect(mocks.resolve).not.toHaveBeenCalled();
  expect(mocks.mutateDiscount).not.toHaveBeenCalled();
});

it("does not send a product REST write with a public read-only Shopify grant", async () => {
  await expect(createShopifyProduct({ name: "Do not write" }, 826)).rejects.toThrow(/write products/i);
  expect(mocks.resolve).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("uses the store's supported Admin API version for the coupon import GraphQL queries", async () => {
  mocks.graphql.mockResolvedValueOnce({ codeDiscountNodes: { nodes: [], pageInfo: { hasNextPage: false } } });
  mocks.graphql.mockResolvedValueOnce({ nodes: [] });
  await fetchAllShopifyCodeDiscountSnapshots(config.shop_domain, "unit-test-token", config.api_version);
  await fetchShopifyCodeDiscountSnapshotsByNodeIds(config.shop_domain, "unit-test-token", ["123"], config.api_version);
  expect(mocks.graphql.mock.calls.map(args => args[4])).toEqual([config.api_version, config.api_version]);
});
