import type { IncomingMessage, ServerResponse } from "node:http";
import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { handleSetupStatus } from "../../src/api/admin-setup-status.js";
import { AuthError } from "../../src/lib/auth/errors.js";

const auth = vi.hoisted(() => vi.fn(async () => ({ customer: { id: 71, status: 1 }, authUser: { id: "brand-owner" } })));
vi.mock("../../src/lib/auth/getCurrentCustomer.js", () => ({ getCurrentCustomer: auth }));
vi.mock("../../src/clients/secrets.client.js", () => ({ hasSecret: async () => true, klaviyoOauthTokenRef: (id: number) => `fixture-${id}` }));
vi.mock("../../src/clients/vault.client.js", () => ({ vaultHasSecret: async (ref: string) => ref === "toki-fixture" }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: () => db }));
const calls: URL[] = [];
let failProducts = false;
let hasSellerAccount = false;
let integrationCards = false;
let subscriptionUrl = "https://shop.example/portal";
const guidedToken = "ff8fc94d-bc8a-4de1-94d6-f66c0f92a120";
const guidedBanner = "0db96ae6-b6cc-446d-aea7-a976da6211ed";
let guidedStartsAt: string | undefined;
const db = createClient("http://localhost:54321", "test-key", { global: { fetch: async (input, init) => {
  const url = new URL(String(input));
  expect(init?.method).toBe("GET");
  calls.push(url);
  const table = url.pathname.split("/").pop();
  const data: Record<string, unknown> = {
    customer_shopify_config: { shop_domain: "shop.example", access_token_ref: "test", status: "active" }, reorder_selling_account: hasSellerAccount ? [{ seller_id: "A12345" }] : [],
    hommio_product: [{ external_id: "p-strawberry" }], hommio_coupon: [{ external_id: "live-coupon" }],
    hommio_campaign: [], hommio_integration: { status: "ready" },
    order: [{ id: 1 }, { id: 2 }], hommio_box: [{ id: "a", order_id: 1 }], hommio_order_channel: [{ order_id: 2, channel: "amazon" }],
  };
  if (table === "order" && url.searchParams.get("select")?.includes("hommio_box!inner")) {
    // The test brand's only box belongs to a legacy order with no channel row.
    const withoutAmazon = url.searchParams.get("amazon") === "is.null";
    return Response.json(withoutAmazon ? [{ id: 1 }] : []);
  }
  if (integrationCards && table === "hommio_integration") return Response.json({ status: "ready", toki_shop_domain: "shop.example", secret_ref: "toki-fixture", toki_reauthorization_required: true, toki_memberships_synced_at:"2026-12-20T03:00:00Z" });
  if (integrationCards && table === "hommio_content_block") return Response.json([{ block_type: "brand_setup_applicability", payload: { task: "loyalty", applicable: false } }]);
  if (integrationCards && table === "hommio_quikr_link") return Response.json([{ shortcut: "subscription", title: "My subscription", url: subscriptionUrl }]);
  if (guidedStartsAt && table === "hommio_content_block" && url.searchParams.get("id") === "eq." + guidedToken) {
    return Response.json({ payload: { token: guidedToken, source: "setup_checklist", return_path: "/brand/setup-status",
      task_id: "publish", actor: "brand-owner", channel: "dtc", expires: Date.now() + 60_000, returned: true, seen: [], subject: guidedBanner } });
  }
  if (guidedStartsAt && table === "hommio_campaign" && url.searchParams.get("id") === "eq." + guidedBanner) {
    return Response.json({ starts_at: guidedStartsAt });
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
  auth.mockResolvedValueOnce({ customer: { id: 71, status: 2 }, authUser: { id: "brand-owner" } });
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

it("reads DTC providers and checklist preferences together, shares Shopify verification and keeps a saved skip", async () => {
  integrationCards = true;
  try {
    auth.mockResolvedValueOnce({ customer: { id: 71, status: 2 }, authUser: { id: "brand-owner" } });
    const result = await read("dtc", "&view=checklist&scope=preferences");
    expect(result).toMatchObject({ code: 200, body: { channel: "dtc", canWrite: false,
      providers: { shopify: { status: "connected" }, klaviyo: { status: "disconnected" },
        toki: { status:"refresh_required", syncedAt:"2026-12-20T03:00:00Z" } },
      tasks: {
        subscription: { applicable: true, complete: true, status: "Configured" },
        loyalty: { applicable: false, configured: true, complete: false, status: "Not Applicable" },
      },
    } });
    expect(calls.map(url => url.pathname.split("/").at(-1)).sort()).toEqual([
      "customer_klaviyo_config", "customer_shopify_config", "hommio_content_block", "hommio_integration", "hommio_quikr_link",
    ]);
    expect(calls.find(url => url.pathname.endsWith("/hommio_content_block"))?.searchParams.get("block_type")).toBe("in.(brand_setup_applicability)");
    expect(calls.every(url => url.searchParams.get("customer_id") === "eq.71")).toBe(true);
  } finally {
    integrationCards = false;
  }
});


it("derives live checklist statuses from tenant, catalog, saved choices and registered cards", async () => {
  const result = await read("dtc", "&view=checklist");
  expect(result.code).toBe(200);
  expect(result.body.tasks.map(({ id, status }: { id: string; status: string }) => [id, status])).toEqual([
    ["shopify", "Connected"], ["products", "Synced"], ["coupons", "Imported"], ["subscription", "Not Configured"],
    ["loyalty", "Not Connected"], ["batch", "Not Started"], ["publish", "Not Ready"],
  ]);
  expect(result.body.next.id).toBe("additional");
  expect(calls.every(url => url.searchParams.get("customer_id") === "eq.71")).toBe(true);
  expect(calls.some(url => url.pathname.endsWith("/hommio_campaign") && url.searchParams.get("select")?.includes("draft_payload"))).toBe(true);
  expect(calls.filter(url => url.pathname.endsWith("/order")).some(url => url.searchParams.get("select")?.includes("hommio_card!inner"))).toBe(true);
});

it("reports whether the banner from this guided publish is scheduled or already started", async () => {
  try {
    for (const [startsAt, scheduled] of [["2099-01-01T00:00:00Z", true], ["2025-01-01T00:00:00Z", false]] as const) {
      guidedStartsAt = startsAt;
      expect(await read("dtc", "&view=checklist&setup_context=" + guidedToken)).toMatchObject({
        code: 200, body: { feedback: "publish", feedbackScheduled: scheduled },
      });
      const lookup = calls.find(url => url.pathname.endsWith("/hommio_campaign") && url.searchParams.get("id") === "eq." + guidedBanner);
      expect(lookup?.searchParams.get("select")).toBe("starts_at");
      expect(lookup?.searchParams.get("channel")).toBe("eq.dtc");
      expect(lookup?.searchParams.get("customer_id")).toBe("eq.71");
    }
  } finally {
    guidedStartsAt = undefined;
  }
});

it("requires the brand to replace a historical private DTC portal address", async () => {
  integrationCards = true;
  subscriptionUrl = "https://shop.example/portal?token=placeholder";
  try {
    const result = await read("dtc", "&view=checklist&scope=preferences");
    expect(result).toMatchObject({ code: 200, body: { tasks: {
      subscription: { configured: false, complete: false, status: "Not Configured" },
    } } });
  } finally {
    integrationCards = false;
    subscriptionUrl = "https://shop.example/portal";
  }
});

it("checks only the selected brand's store and first eligible product for Quikr guidance", async () => {
  const view = "&view=checklist&scope=product-guidance";
  const result = await read("dtc", view);
  expect(result).toEqual({ code: 200, body: { channel: "dtc", store: "connected", products: true } });
  expect(calls.map(u => u.pathname.split("/").pop()).sort()).toEqual(["customer_shopify_config", "hommio_product"]);
  const product = calls.find(u => u.pathname.endsWith("/hommio_product"))!;
  expect(product.searchParams.get("customer_id")).toBe("eq.71");
  expect(product.searchParams.get("channel")).toBe("eq.dtc");
  expect(product.searchParams.get("limit")).toBe("1");
  failProducts = true;
  try {
    expect((await read("dtc", view)).body.products).toBeNull();
  } finally { failProducts = false; }
});

it("omits coupon checks for the live Amazon workspace", async () => {
  expect((await read("amazon", "&view=live")).body.rewards).toBeNull();
  expect(calls.some(u=>u.pathname.endsWith("/hommio_coupon"))).toBe(false);
});
