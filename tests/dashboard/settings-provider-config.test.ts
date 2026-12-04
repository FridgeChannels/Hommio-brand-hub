import type { IncomingMessage, ServerResponse } from "node:http";
import { expect, it, vi } from "vitest";
import { handleGetBrandConfig } from "../../src/api/brand-config.js";

const { current, demo, integration } = vi.hoisted(() => ({ current: vi.fn(), demo: vi.fn(), integration: vi.fn() }));
vi.mock("../../src/api/tenant-context.js", () => ({ getRequestCustomerId: current, getRequestConfigCustomerId: demo }));
vi.mock("../../src/services/brand-config.service.js", () => ({ getIntegrationConfig: integration, getBrandConfig: vi.fn() }));

it("loads native provider controls without exposing a demo tenant or refreshing provider state", async () => {
  current.mockResolvedValue(824);
  demo.mockResolvedValue(5);
  integration.mockResolvedValue({
    customerId: 824, shopifyOAuthAppConfigured: true, shopifyStoreSelectionConfigured: true,
    consumerCustomerCallbackUrl: "https://cards.example.test/oauth",
    shopify: { shopDomain: "actual.myshopify.com", status: "active", hasAccessToken: true, accessTokenRef: "internal-ref" },
    klaviyo: { oauthAppConfigured: true, hasOAuthToken: false, accountEmail: "private@example.test" },
  });
  const res = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
  await handleGetBrandConfig({ method: "GET" } as IncomingMessage, res as unknown as ServerResponse,
    new URL("http://localhost/api/brand-config?view=brand-hub-integrations&customerId=5"));
  expect(integration).toHaveBeenCalledWith(824, { refreshProfiles: false });
  expect(demo).not.toHaveBeenCalled();
  expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "private, no-store");
  const data = JSON.parse(res.end.mock.calls[0][0]);
  expect(data.shopify.shopDomain).toBe("actual.myshopify.com");
  expect(data.shopifyStoreSelectionConfigured).toBe(true);
  expect(data.shopify).not.toHaveProperty("accessTokenRef");
  expect(data.klaviyo).not.toHaveProperty("accountEmail");
});
