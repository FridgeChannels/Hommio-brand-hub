import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { beforeEach, expect, it, vi } from "vitest";

const { readProducts, readShopifyCatalog, persist, requireWrite } = vi.hoisted(() => ({
  readProducts: vi.fn(), readShopifyCatalog: vi.fn(), persist: vi.fn(), requireWrite: vi.fn(),
}));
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
vi.mock("../../src/repositories/shopify-catalog.js", () => ({ readShopifyCatalog }));

import { handleAdminProductsApi } from "../../src/api/admin-products.js";

async function call(method: "GET" | "POST", payload?: unknown, channel = "dtc") {
  const req = Object.assign(Readable.from(payload ? [Buffer.from(JSON.stringify(payload))] : []), { method, headers: { "content-type": "application/json" } });
  const res = { writeHead: vi.fn(), end: vi.fn() };
  const url = new URL("http://localhost/api/admin/products?view=catalog&channel=" + channel);
  await handleAdminProductsApi(req as unknown as IncomingMessage, res as unknown as ServerResponse, url.pathname, url);
  return { status: res.writeHead.mock.calls[0][0], json: JSON.parse(res.end.mock.calls[0][0]) };
}

beforeEach(() => {
  vi.clearAllMocks();
  readProducts.mockResolvedValue([]);
  readShopifyCatalog.mockResolvedValue({ revision: "shop-current", products: [{ id: "real-product", title: "Catalog product" }] });
});

it("scopes the real directory read by the authenticated brand and selected channel", async () => {
  expect(await call("GET", undefined, "amazon")).toEqual({ status: 200, json: { channel: "amazon", products: [] } });
  expect(readProducts).toHaveBeenCalledWith(824, "amazon", true);
  expect(persist).not.toHaveBeenCalled();
});

it("reviews without saving, refuses a stale confirmation, then writes the current brand import", async () => {
  expect((await call("POST", { action: "preview" })).json.revision).toBe("shop-current");
  expect(persist).not.toHaveBeenCalled();
  expect((await call("POST", { action: "import", revision: "old" })).status).toBe(400);
  expect(persist).not.toHaveBeenCalled();
  expect(await call("POST", { action: "import", revision: "shop-current" })).toEqual({ status: 200, json: { count: 1 } });
  expect(persist).toHaveBeenCalledWith(824, [expect.objectContaining({ id: "real-product" })]);
});
