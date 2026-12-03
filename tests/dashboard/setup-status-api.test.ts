import type { IncomingMessage, ServerResponse } from "node:http";
import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { handleSetupStatus } from "../../src/api/admin-setup-status.js";
import { AuthError } from "../../src/lib/auth/errors.js";

const auth = vi.hoisted(() => vi.fn(async () => ({ customer: { id: 71, status: 1 } })));
vi.mock("../../src/lib/auth/getCurrentCustomer.js", () => ({ getCurrentCustomer: auth }));
vi.mock("../../src/clients/secrets.client.js", () => ({ hasSecret: async () => true }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: () => db }));
const calls: URL[] = [];
let failProducts = false;
let hasSellerAccount = false;
const db = createClient("http://localhost:54321", "test-key", { global: { fetch: async (input, init) => {
  const url = new URL(String(input));
  expect(init?.method).toBe("GET");
  calls.push(url);
  const table = url.pathname.split("/").pop();
  const data: Record<string, unknown> = {
    customer_shopify_config: { shop_domain: "shop.example", access_token_ref: "test" }, reorder_selling_account: hasSellerAccount ? [{ seller_id: "A12345" }] : [],
    hommio_product: [{ external_id: "p-strawberry" }], hommio_coupon: [{ external_id: "live-coupon" }],
    hommio_campaign: [], hommio_integration: { status: "ready" },
    order: [{ id: 1 }, { id: 2 }], hommio_box: [{ id: "a", order_id: 1 }], hommio_order_channel: [{ order_id: 2, channel: "amazon" }],
  };
  if (table === "order" && url.searchParams.get("select")?.includes("hommio_box!inner")) {
    // The test brand's only box belongs to a legacy order with no channel row.
    const withoutAmazon = url.searchParams.get("amazon") === "is.null";
    return Response.json(withoutAmazon ? [{ id: 1 }] : []);
  }
  if (failProducts && table === "hommio_product") return Response.json({ message: "unavailable" }, { status: 503 });
  return Response.json(data[table!] ?? []);
} } });

async function read(channel: string, view = "") {
  calls.length = 0;
  const res = { writeHead: vi.fn(), end: vi.fn(), setHeader: vi.fn() };
  await handleSetupStatus({ method: "GET" } as IncomingMessage, res as unknown as ServerResponse, new URL("http://localhost/api/admin/setup-status?channel=" + channel + view));
  return { code: res.writeHead.mock.calls[0][0], body: JSON.parse(res.end.mock.calls[0][0]) };
}

it("only reads saved facts for the signed-in brand, selected channel and current reward source", async () => {
  expect(await read("dtc")).toMatchObject({ code: 200, body: { store: true, products: "sample", rewards: "available", loyalty: true, batches: true, published: false } });
  expect(calls.every(u => u.searchParams.get("customer_id") === "eq.71")).toBe(true);
  expect(calls.find(u => u.pathname.endsWith("/hommio_coupon"))?.searchParams.get("source")).toBe("eq.toki");
  expect((await read("amazon")).body.batches).toBe(false);
  expect(calls.every(u => u.searchParams.get("customer_id") === "eq.71")).toBe(true);
  for (const table of ["hommio_coupon", "hommio_product", "hommio_campaign"]) {
    expect(calls.find(u => u.pathname.endsWith("/" + table))?.searchParams.get("channel")).toBe("eq.amazon");
  }
  expect(calls.some(u => u.pathname.endsWith("/hommio_integration"))).toBe(false);
});

it("reports a failed resource as unknown and keeps the other results", async () => {
  failProducts = true;
  try {
    expect((await read("dtc")).body).toMatchObject({ products: null, rewards: "available", published: false });
  } finally {
    failProducts = false;
  }
});

it("checks the session before reading any setup facts", async () => {
  auth.mockRejectedValueOnce(new AuthError("Unauthorized"));
  expect((await read("dtc")).code).toBe(401);
  expect(calls).toHaveLength(0);
});

it("checks batch existence at the database without truncating large brands to a page of orders", async () => {
  await read("dtc");
  const orders = calls.find(url => url.pathname.endsWith("/order"))?.searchParams;
  expect(orders?.get("limit")).toBe("1");
  expect(orders?.get("select")).toContain("hommio_box!inner");
  expect(orders?.get("amazon.channel")).toBe("eq.amazon");
  expect(orders?.get("amazon")).toBe("is.null");
});

it("uses the signed-in brand's connection in the V1.1 live status view, including for a read-only account", async () => {
  auth.mockResolvedValueOnce({ customer: { id: 71, status: 2 } });
  expect(await read("dtc", "&view=live")).toMatchObject({ code: 200, body: { store: true } });
  expect(calls.find(url => url.pathname.endsWith("/customer_shopify_config"))?.searchParams.get("customer_id")).toBe("eq.71");
});

it("does not represent a saved Amazon seller ID as authorization", async () => {
  hasSellerAccount = true;
  try {
    expect((await read("amazon", "&view=live")).body.store).toBeNull();
  } finally {
    hasSellerAccount = false;
  }
});
