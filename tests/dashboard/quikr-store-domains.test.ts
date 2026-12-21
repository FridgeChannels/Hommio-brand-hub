import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { adminStorefront } from "../../src/api/admin-storefront.js";

const mocks = vi.hoisted(() => ({
  current: vi.fn(), authorize: vi.fn(), origins: vi.fn(), upsert: vi.fn(), config: vi.fn(),
}));
vi.mock("../../src/lib/auth/getCurrentCustomer.js", () => ({ getCurrentCustomer: mocks.current }));
vi.mock("../../src/api/tenant-context.js", () => ({
  getRequestCustomerId: async () => 824, assertRequestCanWriteConfig: mocks.authorize,
  workspaceAccount: (current: { canWriteConfig: boolean }) => ({ access: { canWriteConfig: current.canWriteConfig } }),
}));
vi.mock("../../src/api/card-outbound.js", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/api/card-outbound.js")>(), readStoreOrigins: mocks.origins,
}));
vi.mock("../../src/repositories/customer-shopify-config.repo.js", () => ({ getShopifyConfigByCustomerId: mocks.config }));
vi.mock("../../src/shopify/admin-token.js", () => ({ resolveShopifyAdminToken: async () => "test-admin-token" }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: () => ({ from: () => ({ upsert: mocks.upsert }) }) }));

async function request(method: "GET" | "POST", payload?: Record<string, string>) {
  const req = Object.assign(Readable.from(payload ? [Buffer.from(JSON.stringify(payload))] : []), {
    method, url: "/api/admin/storefront" + (method === "GET" ? "?view=verified-domains" : ""),
  });
  const res = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
  await adminStorefront(req as unknown as IncomingMessage, res as unknown as ServerResponse);
  return { status: res.writeHead.mock.calls[0]?.[0], body: JSON.parse(res.end.mock.calls[0][0]) };
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.current.mockResolvedValue({ customer: { id: 824 }, canWriteConfig: false });
  mocks.origins.mockResolvedValue({
    connectedShop: "verified.myshopify.com", origins: ["https://verified.myshopify.com"],
  });
  mocks.upsert.mockResolvedValue({});
  mocks.config.mockResolvedValue({ shop_domain: "verified.myshopify.com", api_version: "2026-10" });
});
afterEach(() => vi.unstubAllGlobals());

it("shows the actual brand's accepted domains to a read-only team member", async () => {
  expect(await request("GET")).toEqual({
    status: 200, body: { domains: ["verified.myshopify.com"], connected: true, canVerify: false },
  });
  expect(mocks.origins).toHaveBeenCalledWith(824);
});

it("refreshes the primary domain from the active shop, ignoring client-selected domains", async () => {
  const fetch = vi.fn(async () => Response.json({ data: { shop: { primaryDomain: { url: "https://shop.example" } } } }));
  vi.stubGlobal("fetch", fetch);
  mocks.origins.mockResolvedValueOnce({
    connectedShop: "verified.myshopify.com", origins: [],
  }).mockResolvedValueOnce({
    connectedShop: "verified.myshopify.com", origins: ["https://shop.example", "https://verified.myshopify.com"],
  });
  expect(await request("POST", { action: "reverify", domain: "other.myshopify.com" })).toMatchObject({
    status: 200, body: { domains: ["shop.example", "verified.myshopify.com"], connected: true, canVerify: true },
  });
  expect(mocks.authorize).toHaveBeenCalledOnce();
  expect(mocks.config).toHaveBeenCalledWith(824, { activeOnly: true });
  expect(fetch).toHaveBeenCalledWith("https://verified.myshopify.com/admin/api/2026-10/graphql.json", expect.objectContaining({
    redirect: "error", headers: expect.objectContaining({ "X-Shopify-Access-Token": "test-admin-token" }),
  }));
  expect(mocks.upsert).toHaveBeenCalledWith({
    customer_id: 824, channel: "dtc", storefront_shop_domain: "verified.myshopify.com", storefront_origin: "https://shop.example",
  }, { onConflict: "customer_id,channel" });
});

it("preserves the previous verification if the connected shop changed while Shopify was queried", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: { shop: { primaryDomain: { url: "https://shop.example" } } } })));
  mocks.origins.mockResolvedValueOnce({ connectedShop: "replacement.myshopify.com", origins: [] });
  expect(await request("POST", { action: "reverify" })).toMatchObject({ status: 409 });
  expect(mocks.upsert).not.toHaveBeenCalled();
});

it("shows a verified primary separately, without verifying on page load", async () => {
  mocks.origins.mockResolvedValue({connectedShop:"verified.myshopify.com",primary:"https://shop.example",
    origins:["https://shop.example","https://verified.myshopify.com"]});
  expect((await request("GET")).body).toMatchObject({primary:"https://shop.example",canVerify:false});
  expect(mocks.upsert).not.toHaveBeenCalled();
});
