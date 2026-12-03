import type { IncomingMessage, ServerResponse } from "node:http";
import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { handleAdminDashboardMetricsApi } from "../../src/api/admin-dashboard-metrics.js";

const mocks = vi.hoisted(() => ({ customer: vi.fn(), database: vi.fn() }));
vi.mock("../../src/api/tenant-context.js", () => ({ getRequestCustomerId: mocks.customer }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: mocks.database }));
const path = "/api/admin/dashboard-metrics";
const relevantTime = "2026-12-03T05:00:00Z";
const events = [
  { id: "0", customer_id: 42, channel: "dtc", name: "open_card", sn: "MOSH-QA-1", properties: {}, occurred_at: relevantTime },
  { id: "1", customer_id: 42, channel: "dtc", name: "open_card", sn: "MOSH-QA-1", properties: {}, occurred_at: relevantTime },
  { id: "2", customer_id: 42, channel: "dtc", name: "open_card", sn: "sample-a", properties: { sample: true }, occurred_at: relevantTime },
  { id: "3", customer_id: 42, channel: "dtc", name: "open_card", sn: "OLD", properties: {}, occurred_at: "2026-11-30T23:59:59Z" },
  { id: "4", customer_id: 99, channel: "dtc", name: "open_card", sn: "OTHER", properties: {}, occurred_at: relevantTime },
  { id: "5", customer_id: 42, channel: "amazon", name: "open_card", sn: "QA-AMZ", properties: {}, occurred_at: relevantTime },
];
const reports = [{
  id: "report-sample", customer_id: 42, channel: "dtc", source: "shopify", sample: true,
  currency: "USD", period_start: "2026-12-01", period_end: "2026-12-02",
  attributed_revenue: 999, attributed_orders: 99, imported_at: relevantTime,
}];
let queries: URL[];
let reportRows: typeof reports;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(relevantTime));
  queries = [];
  reportRows = structuredClone(reports);
  mocks.customer.mockReset().mockResolvedValue(42);
  mocks.database.mockReturnValue(createClient("https://testing.supabase.co", "test", {
    global: { fetch: async (input) => {
      const url = new URL(String(input));
      queries.push(url);
      const params = url.searchParams;
      const scope = (row: { customer_id: number; channel: string }) =>
        params.get("customer_id") === `eq.${row.customer_id}` && params.get("channel") === `eq.${row.channel}`;
      if (url.pathname.endsWith("/hommio_event")) {
        const dates = params.getAll("occurred_at");
        return Response.json(events.filter(row => scope(row) &&
          dates.every(date => date.startsWith("gte.") ? Date.parse(row.occurred_at) >= Date.parse(date.slice(4)) :
            Date.parse(row.occurred_at) < Date.parse(date.slice(3)))));
      }
      if (url.pathname.endsWith("/hommio_attribution_report")) {
        return Response.json(reportRows.filter(scope));
      }
      return Response.json({ message: "Unexpected source" }, { status: 404 });
    } },
  }));
});
afterEach(() => vi.useRealTimers());

async function read(channel = "dtc", method = "GET") {
  let status = 0;
  let payload;
  const response = {
    setHeader: vi.fn(),
    writeHead(code: number) { status = code; },
    end(body: string) { payload = JSON.parse(body); },
  } as unknown as ServerResponse;
  await handleAdminDashboardMetricsApi({ method } as IncomingMessage, response, path,
    new URL(`http://localhost${path}?view=live-overview&channel=${channel}&customer_id=99`));
  return { status, payload };
}

it("counts unique real card opens in the period and never presents sample attribution as revenue", async () => {
  const dtc = await read();
  expect(dtc.status).toBe(200);
  expect(dtc.payload).toMatchObject({ readings: expect.arrayContaining([
    expect.objectContaining({ key: "active_household", display: "1", sample: false }),
    expect.objectContaining({ key: "cumulative_revenue", display: null, state: "no_report" }),
  ]) });
  expect(queries).toHaveLength(2);
  expect(queries.every(url=>url.searchParams.get("customer_id")==="eq.42"&&url.searchParams.get("channel")==="eq.dtc")).toBe(true);
  expect((await read("amazon")).payload).toMatchObject({ readings: expect.arrayContaining([
    expect.objectContaining({ key: "active_household", display: "1", sample: false }),
  ]) });
});

it("rejects mock refresh and loads no facts for a missing session", async () => {
  expect((await read("dtc", "POST")).status).toBe(405);
  mocks.customer.mockRejectedValueOnce(new Error("No session"));
  expect((await read()).status).toBe(401);
  expect(queries).toHaveLength(0);
});

it("uses the actual channel report when it exists and ignores sample rows in the same period", async () => {
  reportRows.push({ ...reports[0], id: "report-real", sample: false, attributed_revenue: 12.50, attributed_orders: 2 });
  const analytics = await read();
  expect(analytics.status).toBe(200);
  expect(analytics.payload).toMatchObject({ readings: expect.arrayContaining([
    expect.objectContaining({ key: "cumulative_revenue", display: "USD 12.50", state: "value", sample: false }),
    expect.objectContaining({ key: "revenue_report", display: "2026-12-01 to 2026-12-02 · USD 12.50 · 2 orders" }),
  ]) });
});
