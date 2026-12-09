import type { IncomingMessage, ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { handleAdminInsertsApi } from "../../src/api/admin-inserts.js";
import { handleAdminCampaignsApi } from "../../src/api/admin-campaigns.js";
import { handleAdminTrackingApi } from "../../src/api/admin-tracking.js";

const { authorize } = vi.hoisted(() => ({ authorize: vi.fn(async (..._args: any[]) => 42) }));
vi.mock("../../src/api/tenant-context.js", () => ({ getRequestCustomerId: authorize }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: () => db }));

const queries: string[] = [];
const requests: URL[] = [];
const joined = [
  { id: 1, quantity: 7, amount: "25", total_amount: "29.50", currency: "USD", hommio_order_channel: null,
    order_item: [{ id: 1, item_type: "box", item_name: "Cards" }],
    fc_order_fulfillment: { status: "production" }, hommio_order_design: [{ side: "front", image_url: "/front" }] },
  { id: 2, quantity: 3, amount: "10", total_amount: 0, currency: "CAD", hommio_order_channel: { channel: "amazon" },
    order_item: [], fc_order_fulfillment: null, hommio_order_design: [] },
  { id: 150, order_no: "QA-MOSH-331ceabc-561", customer_id: 824, quantity: 1000, amount: "1850.00",
    total_amount: "2000.00", shipping_fee: "42.00", tax_fee: "108.00", currency: "USD",
    receiver_name: "Demo receiving", shipping_address: "100 Example Way, Los Angeles, CA",
    remark: "Hommio demo order", created_at: "2026-12-02T07:30:00Z",
    hommio_order_channel: { channel: "dtc" },
    order_item: [{ id: 15, item_type: "magnet", item_name: "MOSH sample magnet", unit_price: "1.85", quantity: 1000, subtotal: "1850.00" }],
    fc_order_fulfillment: { status: "delivered", carrier: "UPS", tracking_number: "DEMO-150",
      invoice_number: "DEMO-INV-150", delivered_at: "2026-12-04T00:00:00Z",
      events: [{ event_type: "demo_payment", description: "Test card", occurred_at: "2026-12-02T08:00:00Z" },
        { event_type: "design_approved", occurred_at: "2026-12-02T10:00:00Z" }] },
    demo_boxes: [{ id: "box-demo", box_code: "MOSH-DEMO-B01", created_at: "2026-12-02T12:00:00Z" }],
    hommio_order_design: [] },
];
const rows: Record<string, unknown[]> = {
  order: [{ id: 1, quantity: 7, amount: "25" }, { id: 2, quantity: 3, amount: "10" }],
  hommio_order_channel: [{ order_id: 1, channel: "dtc" }, { order_id: 2, channel: "amazon" }],
  hommio_box: [{ id: "box-a", order_id: 1, capacity: 800 }],
  hommio_card: [{ sn: "card-a", box_id: "box-a" }],
  hommio_tracking: [{ channel: "dtc", tag: "saved" }, { channel: "amazon", tag: "tag=abc" }],
};
const largeRoster = [1, 2, 3].flatMap(batch => Array.from({ length: 1000 }, (_, index) => ({
  sn: `VOL-O156-B0${batch}-${String(index).padStart(4, "0")}`,
  box_id: `large-box-${batch}`,
})));
const largeBoxes = [1, 2, 3].map(batch => ({
  id: `large-box-${batch}`, order_id: 156, box_code: `B0${batch}`, capacity: 1000,
}));
const db = createClient("http://localhost:54321", "test-key", {
  global: { fetch: async (input, init) => {
    const url = new URL(String(input));
    const table = url.pathname.split("/").pop()!;
    requests.push(url);
    queries.push(table);
    if (init?.method !== "GET") return Response.json({ message: "Unexpected write" }, { status: 400 });
    const selection = url.searchParams.get("select") ?? "";
    if (table === "customer" && selection.includes("hommio_box(")) {
      if (url.searchParams.get("auth_user_id") === "eq.volterra-user") {
        return Response.json({ id: 826, auth_user_id: "volterra-user", orders: [{
          id: 156, hommio_order_channel: { channel: "dtc" },
          hommio_box: largeBoxes.map(box => ({
            ...box, hommio_card: largeRoster.slice(0, 1000).filter(card => card.box_id === box.id),
          })),
        }] });
      }
      return Response.json({ id: 44, auth_user_id: "verified-user", hommio_brand_setting: { default_box_capacity: 700 }, orders: [
        { id: 11, hommio_order_channel: null, hommio_box: [{ id: "unassigned-box", capacity: 700, hommio_card: [] }] },
        { id: 10, hommio_order_channel: { channel: "dtc" }, hommio_box: [{ id: "existing-box", capacity: 700, hommio_card: [{sn:"existing-sn"}] }] },
      ] });
    }
    const relations = ["hommio_order_channel", "order_item", "fc_order_fulfillment", "hommio_order_design"];
    if (relations.every(name => selection.includes(name + "("))) {
      queries.push(...relations);
      if (table === "customer") return Response.json({ id: 44, auth_user_id: "verified-user", orders: joined.slice(0,2) });
      const customer = url.searchParams.get("customer_id");
      return Response.json(customer === "eq.55" ? [] : customer === "eq.824" ? joined.slice(2) : joined.slice(0,2));
    }
    if (url.searchParams.get("customer_id") === "eq.826") {
      if (table === "hommio_card") {
        const after = url.searchParams.get("sn")?.slice(3) ?? "";
        return Response.json(largeRoster.filter(card => card.sn > after).slice(0, 1000));
      }
      if (table === "order") return Response.json([{ id: 156, quantity: 3000, amount: "13500" }]);
      if (table === "hommio_order_channel") return Response.json([{ order_id: 156, channel: "dtc" }]);
      if (table === "hommio_box") return Response.json(largeBoxes);
    }
    return Response.json(rows[table] ?? []);
  } },
});

async function read(handler: typeof handleAdminInsertsApi, path: string) {
  queries.length = 0;
  requests.length = 0;
  const url = new URL(path, "http://localhost");
  const res = { writeHead: vi.fn(), end: vi.fn(), setHeader: vi.fn() };
  await handler({ method: "GET" } as IncomingMessage, res as unknown as ServerResponse, url.pathname, url);
  expect(res.writeHead.mock.calls[0]?.[0]).toBe(200);
  return JSON.parse(res.end.mock.calls[0][0]);
}

describe("admin page query boundaries", () => {
  it("only reads order details and preserves the legacy DTC channel fallback", async () => {
    const result = await read(handleAdminInsertsApi, "/api/admin/orders?channel=dtc");
    expect(result.orders.map((order: { id: string }) => order.id)).toEqual(["1"]);
    expect(queries.sort()).toEqual(["fc_order_fulfillment","hommio_order_channel","hommio_order_design","order","order_item"]);
  });
  it("loads populated order cards in one request, reuses them across channels only after authorization and expires after 30 seconds", async () => {
    vi.useFakeTimers();
    authorize.mockResolvedValue(43);
    try {
      const path = "/api/admin/orders?channel=";
      const fresh = await read(handleAdminInsertsApi, path + "dtc");
      expect(requests.map(url => url.pathname.split("/").pop())).toEqual(["order"]);
      expect(fresh.orders[0]).toMatchObject({ id: "1", quantity: 7, stage: "production", modules: ["Cards"], designs: [{side:"front",imageUrl:"/front"}] });
      const checks = authorize.mock.calls.length;
      const otherChannel = await read(handleAdminInsertsApi, path + "amazon");
      expect(authorize).toHaveBeenCalledTimes(checks + 1);
      expect(otherChannel.orders.map((order: {id: string}) => order.id)).toEqual(["2"]);
      expect(otherChannel.orders[0]).toMatchObject({ amount: "10", totalAmount: "0", currency: "CAD" });
      expect(requests).toHaveLength(0);
      authorize.mockResolvedValue(55);
      expect((await read(handleAdminInsertsApi, path + "dtc")).orders).toEqual([]);
      expect(requests[0].searchParams.get("customer_id")).toBe("eq.55");
      authorize.mockResolvedValue(43);
      vi.advanceTimersByTime(30_001);
      await read(handleAdminInsertsApi, path + "dtc");
      expect(requests).toHaveLength(1);
    } finally {
      authorize.mockResolvedValue(42);
      vi.useRealTimers();
    }
  });

  it("reads the verified identity and populated orders together on a cold open", async () => {
    authorize.mockImplementationOnce(async (_req, _res, lookup) => {
      const customer = await lookup("verified-user");
      expect(customer.orders).toBeUndefined();
      return customer.id;
    });
    const page = await read(handleAdminInsertsApi, "/api/admin/orders?channel=dtc");
    expect(page.orders[0]).toMatchObject({ quantity: 7, amount: "25", totalAmount: "29.50", currency: "USD" });
    expect(requests.map(url => url.pathname.split("/").pop())).toEqual(["customer"]);
    expect(requests[0].searchParams.get("auth_user_id")).toBe("eq.verified-user");
  });

  it("reads batch membership without order line items or designs", async () => {
    const result = await read(handleAdminInsertsApi, "/api/admin/batches?channel=dtc");
    expect(result.orders[0].boxes[0].sns).toEqual(["card-a"]);
    expect(queries.sort()).toEqual(["hommio_box","hommio_brand_setting","hommio_card","hommio_order_channel","order"]);
  });
  it("opens the campaign list without fetching editor options", async () => {
    expect((await read(handleAdminCampaignsApi, "/api/admin/campaigns?channel=dtc")).campaigns).toEqual([]);
    expect(queries).toEqual(["hommio_campaign"]);
  });
  it("reads saved tracking tags without seeding them again", async () => {
    expect((await read(handleAdminTrackingApi, "/api/admin/tracking?channel=dtc")).value).toBe("saved");
    expect(queries).toEqual(["hommio_tracking"]);
  });
});

it("returns real boxes and SNs in the verified customer lookup on the first Batches visit", async () => {
  authorize.mockImplementationOnce(async (_req, _res, lookup) => {
    const record = await lookup("verified-user");
    expect(record.orders).toBeUndefined();
    return record.id;
  });
  const page = await read(handleAdminInsertsApi, "/api/admin/batches?channel=dtc");
  expect(page.orders.map((order: {id: string}) => order.id)).toEqual(["10"]);
  expect(page.orders[0].boxes[0].sns).toEqual(["existing-sn"]);
  expect(requests).toHaveLength(1);
  expect(requests[0].searchParams.get("auth_user_id")).toBe("eq.verified-user");
});

it.each(["cold", "warm"])("reads all 3,000 cards for the %s Batches visit despite the row cap", async (visit) => {
  if (visit === "cold") {
    authorize.mockImplementationOnce(async (_req, _res, lookup) => (await lookup("volterra-user")).id);
  } else {
    authorize.mockResolvedValueOnce(826);
  }
  const page = await read(handleAdminInsertsApi, "/api/admin/batches?channel=dtc");
  expect(page.orders[0].boxes.map((box: { sns: string[] }) => box.sns)).toEqual(
    largeBoxes.map(box => largeRoster.filter(card => card.box_id === box.id).map(card => card.sn)),
  );
  for (const request of requests.filter(url => url.pathname.endsWith("/hommio_card"))) {
    expect(request.searchParams.get("customer_id")).toBe("eq.826");
    expect(request.searchParams.get("order")).toBe("sn.asc");
  }
});

it("returns the saved demo line, charges, delivery, milestones and box label in the order response", async () => {
  authorize.mockResolvedValueOnce(824);
  const page = await read(handleAdminInsertsApi, "/api/admin/orders?channel=dtc");
  expect(page.orders[0]).toMatchObject({
    id: "150",
    demo: {
      recipientName: "Demo receiving",
      createdAt: "2026-12-02T07:30:00Z",
      charges: { subtotal: 185000, shipping: 4200, tax: 10800, total: 200000,
        lines: [{ name: "MOSH sample magnet", count: 1000, unit: 185, amount: 185000 }],
        payment: { method: "Test card", invoice: "DEMO-INV-150" } },
      shipment: { carrier: "UPS", number: "DEMO-150", deliveredAt: "2026-12-04T00:00:00Z" },
      productionEvents: [{ stage: "Design Approved", at: "2026-12-02T10:00:00Z" }],
      boxes: [{ id: "box-demo", code: "MOSH-DEMO-B01" }],
    },
  });
  expect(requests).toHaveLength(1);
  expect((await read(handleAdminInsertsApi, "/api/admin/orders?channel=dtc")).orders[0]).not.toHaveProperty("demo");
});

it("starts and consumes both cold fulfillment reads for the selected channel", () => {
  const script = readFileSync("docs/design/brand-hub-v1.1/first-resource-read.js", "utf8");
  const orders = Promise.resolve({ ok: true });
  const batches = Promise.resolve({ ok: true });
  const fetch = vi.fn().mockReturnValueOnce(orders).mockReturnValueOnce(batches);
  const window = { brandChannel: { read: () => "dtc" }, takeInitialBrandRead: (_url: string) => null as unknown };
  runInNewContext(script, { window, location: { pathname: "/brand/orders/150", search: "" }, history: {}, URLSearchParams, fetch });
  const orderPath = "/api/admin/orders?channel=dtc";
  const batchPath = "/api/admin/batches?channel=dtc";
  expect(fetch.mock.calls.map(args => args[0])).toEqual([orderPath, batchPath]);
  expect(window.takeInitialBrandRead("/api/admin/orders?channel=amazon")).toBeNull();
  expect(window.takeInitialBrandRead(orderPath)).toBeInstanceOf(Promise);
  expect(window.takeInitialBrandRead(orderPath)).toBeNull();
  expect(window.takeInitialBrandRead(batchPath)).toBeInstanceOf(Promise);
});

it.each([
  ["/brand/resources/products", "dtc", ["/api/admin/products?view=catalog&channel=dtc"]],
  ["/brand/settings/for-you", "dtc", ["/api/admin/for-you?view=products&channel=dtc"]],
  ["/brand/settings/for-you", "amazon", []],
])("prefetches only the business fields for %s in %s", (pathname, channel, urls) => {
  const script = readFileSync("docs/design/brand-hub-v1.1/first-resource-read.js", "utf8");
  const fetch = vi.fn().mockResolvedValue({ ok: true });
  const window = { brandChannel: { read: () => channel } };
  runInNewContext(script, { window, location: { pathname, search: "" }, history: {}, URLSearchParams, fetch });
  expect(fetch.mock.calls.map(args => args[0])).toEqual(urls);
});
