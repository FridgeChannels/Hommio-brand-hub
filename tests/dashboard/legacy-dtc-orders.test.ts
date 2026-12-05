import type { IncomingMessage, ServerResponse } from "node:http";
import { expect, it, vi } from "vitest";
import { handleAdminInsertsApi } from "../../src/api/admin-inserts.js";
import { lookupSn } from "../../src/brand-console/admin-inserts.js";
import { createWorkspace } from "../../src/brand-console/workflows.js";

const getSupabase = vi.hoisted(() => vi.fn());
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase }));
vi.mock("../../src/api/tenant-context.js", () => ({
  getRequestCustomerId: async (_req: unknown, _res: unknown, lookup: (id: string) => Promise<{ id: number }>) =>
    (await lookup("verified-test-subject")).id,
}));

it("keeps a historical DTC order visible with a pending registration marker", async () => {
  const historical = {
    id: 410, order_no: "HISTORICAL-QA", quantity: 37, hommio_order_channel: null,
    order_item: [], hommio_order_design: [], fc_order_fulfillment: null,
  };
  const orders = [historical, { ...historical, id: 411, order_no: "REGISTERED-QA", hommio_order_channel: { channel: "dtc" } }];
  const query = {
    select: () => query,
    eq: () => query,
    order: () => query,
    maybeSingle: async () => ({ data: { id: 51, orders }, error: null }),
  };
  getSupabase.mockReturnValue({ from: () => query });
  const req = { method: "GET", headers: {} } as IncomingMessage;
  const res = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
  const url = new URL("http://localhost/api/admin/orders?channel=dtc");

  await handleAdminInsertsApi(req, res as unknown as ServerResponse, url.pathname, url);
  expect(res.writeHead.mock.lastCall?.[0]).toBe(200);
  const body = JSON.parse(res.end.mock.lastCall?.[0]);
  expect(body.orders[0]).toMatchObject({ id: "410", orderNumber: "HISTORICAL-QA", quantity: 37, channelRegistrationPending: true });
  expect(body.orders[1]).toMatchObject({ id: "411", orderNumber: "REGISTERED-QA", quantity: 37 });
  expect(body.orders[1].channelRegistrationPending).toBeUndefined();
});

it("requires a registered DTC order for a channel-scoped serial lookup", () => {
  const workspace = createWorkspace();
  const box = workspace.console.boxes.find(row => row.orderId === "dtc-1")!;
  const card = workspace.cards.find(row => row.boxId === box.id)!;

  expect(lookupSn(workspace, card.sn, "dtc")).toMatchObject({ orderId: "dtc-1", boxId: box.id });
  const historical = workspace.orders.find(order => order.id === "dtc-1")!;
  historical.channelRegistrationPending = true;
  expect(() => lookupSn(workspace, card.sn, "dtc")).toThrow("not registered in this channel");
  workspace.orders = workspace.orders.filter(order => order.id !== "dtc-1");
  expect(() => lookupSn(workspace, card.sn, "dtc")).toThrow("not registered in this channel");
});
