import type { IncomingMessage, ServerResponse } from "node:http";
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
  { id: 1, quantity: 7, amount: "25", hommio_order_channel: null,
    order_item: [{ id: 1, item_type: "box", item_name: "Cards" }],
    fc_order_fulfillment: { status: "production" }, hommio_order_design: [{ side: "front", image_url: "/front" }] },
  { id: 2, quantity: 3, amount: "10", hommio_order_channel: { channel: "amazon" },
    order_item: [], fc_order_fulfillment: null, hommio_order_design: [] },
];
const rows: Record<string, unknown[]> = {
  order: [{ id: 1, quantity: 7, amount: "25" }, { id: 2, quantity: 3, amount: "10" }],
  hommio_order_channel: [{ order_id: 1, channel: "dtc" }, { order_id: 2, channel: "amazon" }],
  hommio_box: [{ id: "box-a", order_id: 1, capacity: 800 }],
  hommio_card: [{ sn: "card-a", box_id: "box-a" }],
  hommio_tracking: [{ channel: "dtc", tag: "saved" }, { channel: "amazon", tag: "tag=abc" }],
};
const db = createClient("http://localhost:54321", "test-key", {
  global: { fetch: async (input, init) => {
    const url = new URL(String(input));
    const table = url.pathname.split("/").pop()!;
    requests.push(url);
    queries.push(table);
    if (init?.method !== "GET") return Response.json({ message: "Unexpected write" }, { status: 400 });
    const selection = url.searchParams.get("select") ?? "";
    if (table === "customer" && selection.includes("hommio_box(")) {
      return Response.json({ id: 44, auth_user_id: "verified-user", hommio_brand_setting: { default_box_capacity: 700 }, orders: [
        { id: 11, hommio_order_channel: null, hommio_box: [{ id: "unassigned-box", capacity: 700, hommio_card: [] }] },
        { id: 10, hommio_order_channel: { channel: "dtc" }, hommio_box: [{ id: "existing-box", capacity: 700, hommio_card: [{sn:"existing-sn"}] }] },
      ] });
    }
    const relations = ["hommio_order_channel", "order_item", "fc_order_fulfillment", "hommio_order_design"];
    if (relations.every(name => selection.includes(name + "("))) {
      queries.push(...relations);
      if (table === "customer") return Response.json({ id: 44, auth_user_id: "verified-user", orders: joined });
      return Response.json(url.searchParams.get("customer_id") === "eq.55" ? [] : joined);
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
    expect(page.orders[0].quantity).toBe(7);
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
