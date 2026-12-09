import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { createClient } from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";

const { readProducts, readShopifyCatalog, readShopifyCatalogNotice, refreshFeatured, persist, requireWrite } = vi.hoisted(() => ({
  readProducts: vi.fn(), readShopifyCatalog: vi.fn(), readShopifyCatalogNotice: vi.fn(), refreshFeatured: vi.fn(), persist: vi.fn(), requireWrite: vi.fn(),
}));
const amazon = vi.hoisted(() => ({ connectAmazonCatalog: vi.fn(), syncAmazonCatalog: vi.fn(), listAmazonCatalogSources: vi.fn() }));
const { getSupabase } = vi.hoisted(() => ({ getSupabase: vi.fn() }));
const { shopifyCatalogSource } = vi.hoisted(() => ({ shopifyCatalogSource: vi.fn() }));
vi.mock("../../src/services/amazon-catalog.service.js", () => amazon);
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase }));
vi.mock("../../src/api/tenant-context.js", () => ({
  getRequestCustomerId: async () => 824,
  assertRequestCanWriteConfig: requireWrite,
}));
vi.mock("../../src/api/brand-store.js", async importOriginal => ({
  ...(await importOriginal<typeof import("../../src/api/brand-store.js")>()),
  readProducts,
}));
vi.mock("../../src/repositories/hommio-brand.repo.js", async importOriginal => ({
  ...(await importOriginal<typeof import("../../src/repositories/hommio-brand.repo.js")>()),
  upsertProductRows: persist,
}));
vi.mock("../../src/repositories/shopify-catalog.js", () => ({ readShopifyCatalog, shopifyCatalogSource }));
vi.mock("../../src/repositories/shopify-catalog-sync.repo.js", () => ({ readShopifyCatalogNotice, refreshShopifyFeaturedProducts: refreshFeatured }));

import { handleAdminProductsApi } from "../../src/api/admin-products.js";

async function call(method: "GET" | "POST", payload?: unknown, channel = "dtc", view = "catalog") {
  const req = Object.assign(Readable.from(payload ? [Buffer.from(JSON.stringify(payload))] : []), { method, headers: { "content-type": "application/json" } });
  const res = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
  const url = new URL("http://localhost/api/admin/products?view=" + view + "&channel=" + channel);
  await handleAdminProductsApi(req as unknown as IncomingMessage, res as unknown as ServerResponse, url.pathname, url);
  return { status: res.writeHead.mock.calls[0][0], json: JSON.parse(res.end.mock.calls[0][0]) };
}

beforeEach(() => {
  vi.clearAllMocks();
  readProducts.mockResolvedValue([]);
  readShopifyCatalogNotice.mockReset().mockResolvedValue(null);
  readShopifyCatalog.mockResolvedValue({ revision: "shop-current", products: [{ id: "real-product", title: "Catalog product" }] });
});

it("scopes the real directory read by the authenticated brand and selected channel", async () => {
  expect(await call("GET", undefined, "amazon")).toEqual({ status: 200, json: { channel: "amazon", products: [] } });
  expect(readProducts).toHaveBeenCalledWith(824, "amazon", true);
  expect(readShopifyCatalogNotice).not.toHaveBeenCalled();
  expect(persist).not.toHaveBeenCalled();
});

it("shows the verified public domain only when it belongs to the current Shopify store", async () => {
  const shopDomain = "current.myshopify.com";
  const current = { shop_name: "New name", shop_domain: shopDomain };
  for (const [storefront, storefrontDomain] of [
    [{ storefront_shop_domain: shopDomain, storefront_origin: "https://shop.example.com" }, "shop.example.com"],
    [{ storefront_shop_domain: "previous.myshopify.com", storefront_origin: "https://old.example.com" }, null],
    [null, null],
  ] as const) {
    shopifyCatalogSource.mockResolvedValueOnce(current);
    const fetchStorefront = vi.fn(async (request: string | URL | Request) => {
      const query = new URL(request instanceof Request ? request.url : request);
      expect(query.pathname).toBe("/rest/v1/hommio_channel_content");
      expect(query.searchParams.get("customer_id")).toBe("eq.824");
      expect(query.searchParams.get("channel")).toBe("eq.dtc");
      return Response.json(storefront ? [storefront] : []);
    });
    getSupabase.mockReturnValueOnce(createClient("https://fixture.supabase.co", "test-key", {
      auth: { persistSession: false }, global: { fetch: fetchStorefront },
    }));
    expect(await call("POST", { action: "source" })).toEqual({
      status: 200, json: { shop: "New name", shopDomain, storefrontDomain },
    });
    expect(fetchStorefront).toHaveBeenCalledTimes(1);
  }
  shopifyCatalogSource.mockResolvedValueOnce(null);
  getSupabase.mockReturnValueOnce(createClient("https://fixture.supabase.co", "test-key", {
    auth: { persistSession: false }, global: { fetch: async () => Response.json([]) },
  }));
  expect(await call("POST", { action: "source" })).toEqual({
    status: 200, json: { shop: null, shopDomain: null, storefrontDomain: null },
  });
  expect(readShopifyCatalog).not.toHaveBeenCalled();
});

it("keeps a previously imported Shopify draft out of the main DTC Product catalog", async () => {
  const actual = await vi.importActual<typeof import("../../src/api/brand-store.js")>("../../src/api/brand-store.js");
  readProducts.mockImplementationOnce(actual.readProducts);
  const fetchCatalog = vi.fn(async (request: string | URL | Request) => {
    const query = new URL(request instanceof Request ? request.url : request);
    expect(query.pathname).toBe("/rest/v1/hommio_product");
    expect(query.searchParams.get("customer_id")).toBe("eq.824");
    expect(query.searchParams.get("channel")).toBe("eq.dtc");
    const draft = { external_id: "gid://shopify/Product/123", title: "Test draft magnet", channel: "dtc", status: "draft" };
    const active = { ...draft, external_id: "gid://shopify/Product/124", title: "Test active magnet", status: "active" };
    return Response.json(query.searchParams.get("or")?.includes("status.neq.draft") ? [active] : [draft, active]);
  });
  getSupabase.mockReturnValueOnce(createClient("https://fixture.supabase.co", "test-key", {
    auth: { persistSession: false }, global: { fetch: fetchCatalog },
  }));
  expect(await call("GET")).toMatchObject({ status: 200, json: {
    products: [{ title: "Test active magnet", status: "active" }],
  } });
  expect(fetchCatalog).toHaveBeenCalledTimes(1);
});

it("keeps drafts in the preview, rejects selecting one and skips drafts for older import clients", async () => {
  const draft = { id: "draft-product", title: "Test draft magnet", status: "draft" };
  const active = { id: "active-product", title: "Test active magnet", status: "active" };
  readShopifyCatalog.mockResolvedValue({ revision: "shop-current", products: [draft, active] });

  expect((await call("POST", { action: "preview" })).json.products).toEqual([draft, active]);
  expect(await call("POST", { action: "import", revision: "shop-current", productIds: [active.id, draft.id] }))
    .toEqual({ status: 400, json: { error: "Draft Shopify products cannot be imported." } });
  expect(persist).not.toHaveBeenCalled();

  expect(await call("POST", { action: "import", revision: "shop-current" }))
    .toEqual({ status: 200, json: { count: 1, added: 1, updated: 0 } });
  expect(persist).toHaveBeenCalledExactlyOnceWith(824, [expect.objectContaining(active)]);
});

it("reads the active brand's completed daily notice independently from the DTC catalog", async () => {
  const notice = { finishedAt: "2026-12-04T00:15:00Z", added: 2, updated: 1, removed: 3 };
  readShopifyCatalogNotice.mockResolvedValueOnce(notice);

  expect(await call("GET")).toEqual({ status: 200, json: { channel: "dtc", products: [] } });
  expect(readShopifyCatalogNotice).not.toHaveBeenCalled();
  expect(await call("GET", undefined, "dtc", "daily-sync")).toEqual({ status: 200, json: { dailySyncNotice: notice } });
  expect(readShopifyCatalogNotice).toHaveBeenCalledExactlyOnceWith(824);
  expect(await call("GET", undefined, "dtc", "daily-sync")).toEqual({ status: 200, json: { dailySyncNotice: null } });
  expect(await call("GET", undefined, "amazon", "daily-sync")).toMatchObject({ status: 405 });
  expect(readShopifyCatalog).not.toHaveBeenCalled();
});

it("reviews without saving, refuses a stale confirmation, then writes the current brand import", async () => {
  const shopifyProduct = { id: "real-product", title: "Catalog product", packSize: 12 };
  readShopifyCatalog.mockResolvedValue({ revision: "shop-current", products: [shopifyProduct] });
  expect((await call("POST", { action: "preview" })).json.revision).toBe("shop-current");
  expect(persist).not.toHaveBeenCalled();
  expect((await call("POST", { action: "import", revision: "old" })).status).toBe(400);
  expect(persist).not.toHaveBeenCalled();
  expect(await call("POST", { action: "import", revision: "shop-current" })).toEqual({ status: 200, json: { count: 1, added: 1, updated: 0 } });
  expect(persist).toHaveBeenCalledWith(824, [expect.objectContaining({ id: "real-product", packSize: 12 })]);
  expect(refreshFeatured).toHaveBeenCalledExactlyOnceWith(824, [shopifyProduct]);
});

it("accepts authenticated Amazon connection and sync commands only in that channel", async () => {
  const accountId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const credentials = { clientId: "app", clientSecret: "private", refreshToken: "authorization", brand: "MOSH" };
  const payload = { action: "amazon-connect", accountId, ...credentials };
  amazon.connectAmazonCatalog.mockResolvedValue({ connected: true });
  amazon.syncAmazonCatalog.mockResolvedValue({ count: 2, archived: 1 });
  expect(await call("POST", payload, "amazon")).toEqual({ status: 200, json: { connected: true } });
  expect(amazon.connectAmazonCatalog).toHaveBeenCalledWith(824, accountId, credentials);
  expect(await call("POST", { action: "amazon-sync", accountId }, "amazon")).toEqual({
    status: 200, json: { count: 2, archived: 1 },
  });
  expect(amazon.syncAmazonCatalog).toHaveBeenCalledWith(824, accountId);
  expect(requireWrite).toHaveBeenCalledTimes(2);
  expect((await call("POST", payload, "dtc")).status).toBe(405);
  expect(amazon.connectAmazonCatalog).toHaveBeenCalledTimes(1);
});

it("imports only selected products and replaces their stored names with the confirmed Shopify titles", async () => {
  readShopifyCatalog.mockResolvedValue({ revision: "shop-current", products: [
    { id: "real-product", title: "Catalog product" },
    { id: "another-product", title: "Another product" },
  ] });
  for (const productIds of [[], ["foreign-product"]]) {
    expect((await call("POST", { action: "import", revision: "shop-current", productIds })).status).toBe(400);
  }
  expect(persist).not.toHaveBeenCalled();
  readProducts.mockResolvedValue([{
    id: "another-product", title: "Old name", tags: ["merchant-tag"], url: "https://brand.example/manual-link",
  }]);
  expect(await call("POST", { action: "import", revision: "shop-current", productIds: ["another-product"] }))
    .toEqual({ status: 200, json: { count: 1, added: 0, updated: 1 } });
  expect(persist).toHaveBeenCalledExactlyOnceWith(824, [expect.objectContaining({
    id: "another-product", title: "Another product", tags: ["merchant-tag"], url: "https://brand.example/manual-link",
  })]);
});

it("reports mixed results only for selected products, including a product added back from draft", async () => {
  readProducts.mockResolvedValue([
    { id: "existing", title: "Customized title", status: "active" },
    { id: "reactivated", title: "Returning product", status: "draft" },
  ]);
  readShopifyCatalog.mockResolvedValue({ revision: "shop-current", products: [
    { id: "existing", title: "Source title", status: "active" },
    { id: "reactivated", title: "Returning product", status: "active" },
    { id: "unselected", title: "Unselected product", status: "active" },
  ] });
  const selection = { action: "import", revision: "shop-current", productIds: ["existing", "reactivated"] };
  expect(await call("POST", selection)).toEqual({ status: 200, json: { count: 2, added: 1, updated: 1 } });
  expect(persist).toHaveBeenCalledExactlyOnceWith(824, [
    expect.objectContaining({ id: "existing", title: "Source title" }),
    expect.objectContaining({ id: "reactivated", status: "active" }),
  ]);
  persist.mockRejectedValueOnce(new Error("Write failed"));
  expect(await call("POST", selection)).toEqual({ status: 400, json: { error: "Write failed" } });
});

it("keeps the merchant URL separate from Shopify Online Store publication evidence", async () => {
  readProducts.mockResolvedValue([{ id: "real-product", url: "https://brand.example/manual-link" }]);
  readShopifyCatalog.mockResolvedValue({ revision: "shop-current", products: [{ id: "real-product", title: "Catalog product", url: null }] });
  expect(await call("POST", { action: "import", revision: "shop-current" })).toMatchObject({ status: 200 });
  expect(persist).toHaveBeenCalledWith(824, [expect.objectContaining({
    url: "https://brand.example/manual-link", shopifySourceFields: { url: null },
  })]);
});
