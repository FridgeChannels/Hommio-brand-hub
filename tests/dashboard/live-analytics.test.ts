import type { IncomingMessage, ServerResponse } from "node:http";
import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { handleAdminDashboardMetricsApi } from "../../src/api/admin-dashboard-metrics.js";

const mocks = vi.hoisted(() => ({ customer: vi.fn(), database: vi.fn() }));
vi.mock("../../src/api/tenant-context.js", () => ({ getRequestCustomerId: mocks.customer }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: mocks.database }));
const path = "/api/admin/dashboard-metrics";
const relevantTime = "2026-12-03T05:00:00Z";
type EventRow = { id: string; customer_id: number; channel: string; name: string; sn: string;
  properties: Record<string, unknown>; occurred_at: string };
const events: EventRow[] = [
  { id: "0", customer_id: 42, channel: "dtc", name: "open_card", sn: "MOSH-QA-1", properties: { points_awarded: 4 }, occurred_at: relevantTime },
  { id: "1", customer_id: 42, channel: "dtc", name: "open_card", sn: "MOSH-QA-1", properties: {}, occurred_at: relevantTime },
  { id: "2", customer_id: 42, channel: "dtc", name: "open_card", sn: "sample-a", properties: { sample: true }, occurred_at: relevantTime },
  { id: "3", customer_id: 42, channel: "dtc", name: "open_card", sn: "OLD", properties: {}, occurred_at: "2026-11-30T23:59:59Z" },
  { id: "4", customer_id: 99, channel: "dtc", name: "open_card", sn: "OTHER", properties: {}, occurred_at: relevantTime },
  { id: "5", customer_id: 42, channel: "amazon", name: "open_card", sn: "QA-AMZ", properties: {}, occurred_at: relevantTime },
  { id: "6", customer_id: 42, channel: "dtc", name: "community_product_click", sn: "MOSH-QA-1", properties: { post_id: "post-1", product_id: "product-1" }, occurred_at: relevantTime },
  { id: "7", customer_id: 42, channel: "dtc", name: "community_product_click", sn: "sample-post", properties: { sample: true, post_id: "post-1", product_id: "product-1" }, occurred_at: relevantTime },
  { id: "8", customer_id: 42, channel: "amazon", name: "community_product_click", sn: "QA-AMZ", properties: { post_id: "amz-1", product_id: "product-2" }, occurred_at: relevantTime },
  { id: "9", customer_id: 42, channel: "dtc", name: "claim_coupon", sn: "MOSH-QA-1", properties: { coupon_id: "first", points_awarded: 2 }, occurred_at: "2026-12-03T04:00:00Z" },
  { id: "10", customer_id: 42, channel: "dtc", name: "outbound_jump", sn: "MOSH-QA-1", properties: { coupon_id: "first" }, occurred_at: relevantTime },
  { id: "11", customer_id: 42, channel: "dtc", name: "quikr_search", sn: "MOSH-QA-1", properties: { query: "Cocoa", outcome: "hit" }, occurred_at: relevantTime },
  { id: "12", customer_id: 42, channel: "dtc", name: "quikr_search", sn: "MOSH-QA-1", properties: { query: " cocoa ", outcome: "none" }, occurred_at: relevantTime },
  { id: "13", customer_id: 42, channel: "dtc", name: "quikr_search", sn: "sample-a", properties: { query: "sample", outcome: "none", sample: true }, occurred_at: relevantTime },
  { id: "14", customer_id: 42, channel: "dtc", name: "complete_survey", sn: "MOSH-QA-1", properties: { survey_id: "survey-1", points_awarded: 10 }, occurred_at: relevantTime },
  { id: "15", customer_id: 42, channel: "amazon", name: "recommendation_click", sn: "QA-AMZ", properties: { product_id: "product-2" }, occurred_at: relevantTime },
  { id: "16", customer_id: 42, channel: "amazon", name: "outbound_jump", sn: "QA-AMZ", properties: { product_id: "product-2" }, occurred_at: relevantTime },
  { id: "17", customer_id: 42, channel: "dtc", name: "product_impression", sn: "MOSH-QA-1", properties: { product_id: "product-1" }, occurred_at: relevantTime },
  { id: "18", customer_id: 42, channel: "amazon", name: "product_impression", sn: "sample-a", properties: { product_id: "product-2", sample: true }, occurred_at: relevantTime },
  { id: "19", customer_id: 99, channel: "amazon", name: "outbound_jump", sn: "OTHER", properties: { product_id: "product-2" }, occurred_at: relevantTime },
  { id: "20", customer_id: 42, channel: "dtc", name: "outbound_jump", sn: "MOSH-QA-1", properties: { product_id: "product-2" }, occurred_at: relevantTime },
  { id: "21", customer_id: 42, channel: "dtc", name: "add_shopping_item", sn: "MOSH-QA-1", properties: { points_awarded: 4 }, occurred_at: relevantTime },
  { id: "22", customer_id: 42, channel: "dtc", name: "add_shopping_item", sn: "MOSH-QA-1", properties: { points_awarded: 0 }, occurred_at: relevantTime },
  { id: "23", customer_id: 99, channel: "dtc", name: "add_shopping_item", sn: "OTHER", properties: { points_awarded: 40 }, occurred_at: relevantTime },
  { id: "24", customer_id: 42, channel: "amazon", name: "add_shopping_item", sn: "QA-AMZ", properties: { points_awarded: 40 }, occurred_at: relevantTime },
  { id: "25", customer_id: 42, channel: "dtc", name: "add_shopping_item", sn: "sample-a", properties: { sample: true, points_awarded: 123 }, occurred_at: relevantTime },
  { id: "26", customer_id: 42, channel: "amazon", name: "quikr_search", sn: "QA-AMZ", properties: { query: "amazon question", outcome: "none" }, occurred_at: relevantTime },
  { id: "27", customer_id: 42, channel: "dtc", name: "recommendation_click", sn: "MOSH-QA-1", properties: { points_awarded: 3 }, occurred_at: relevantTime },
];
const catalog = [
  { id: "product-1", customer_id: 42, channel: "dtc", title: "Honey oat bars" },
  { id: "product-2", customer_id: 42, channel: "amazon", title: "Oat protein mix" },
  { id: "product-3", customer_id: 42, channel: "amazon", title: "Plain oat bar" },
  { id: "product-4", customer_id: 99, channel: "amazon", title: "Other brand oat bar" },
];
const communityPosts = [
  { id: "post-1", customer_id: 42, channel: "dtc", title: "Instagram post", source: "instagram", product_id: "product-1", product_title: "Honey oat bars", rating: null },
  { id: "amz-1", customer_id: 42, channel: "amazon", title: "Amazon review", source: "amazon_review", product_id: "product-2", product_title: "Oat protein mix", rating: 5 },
];
const reports = [{
  id: "report-sample", customer_id: 42, channel: "dtc", source: "shopify", sample: true,
  currency: "USD", period_start: "2026-12-01", period_end: "2026-12-02",
  attributed_revenue: 999, attributed_orders: 99, imported_at: relevantTime,
}];
const previewSn = "registered-preview-without-prefix";
let queries: URL[];
let reportRows: typeof reports;
let communityState: "enabled" | "disabled" | "error";
let productRows: typeof catalog | null;
let eventRows: EventRow[];
let toki = false;
let amounts: (number|null)[]|undefined;
let historicalAwards: {sn:string; action_key:string; points:number; created_at:string}[];
let tokiReward: number | null;
let tokiPreviewOperations: string[];
let tokiUnconfirmed: { operation_id: string; state: string; reward_amount?: number; rule_key?: string }[];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(relevantTime));
  queries = [];
  reportRows = structuredClone(reports);
  communityState = "enabled";
  productRows = catalog.slice();
  eventRows = events.slice();
  toki = false;
  amounts = undefined;
  historicalAwards=[];
  tokiReward = null;
  tokiPreviewOperations = [];
  tokiUnconfirmed = [];
  mocks.customer.mockReset().mockResolvedValue(42);
  mocks.database.mockReturnValue(createClient("https://testing.supabase.co", "test", {
    global: { fetch: async (input, init) => {
      const url = new URL(String(input));
      queries.push(url);
      const params = url.searchParams;
      const scope = (row: { customer_id: number; channel: string }) =>
        params.get("customer_id") === `eq.${row.customer_id}` && params.get("channel") === `eq.${row.channel}`;
      if(url.pathname.endsWith("/rpc/hommio_recipe_engagement")){
        const body=JSON.parse(String(init?.body))
        expect(body.p_customer).toBe(42)
        expect(body.p_from).toBeTruthy()
        expect(body.p_to).toBeTruthy()
        return Response.json({toki,tracking:true,rows:[{title:"Mint tea",views:3,reads:2,adds:1,rewards:1,points:20}]})
      }
      if (url.pathname.endsWith("/hommio_card")) {
        expect(params.get("customer_id")).toBe("eq.42");
        expect(params.get("preview_channel")).toBe("not.is.null");
        return Response.json([{sn: previewSn}]);
      }
      if (url.pathname.endsWith("/rpc/hommio_toki_program")) {
        expect(JSON.parse(String(init?.body))).toEqual({ p_customer: 42, p_channel: "dtc" });
        return Response.json(toki);
      }
      if (url.pathname.endsWith("/hommio_integration")) return Response.json([{ toki_shop_domain: "demo.myshopify.com" }]);
      if (url.pathname.endsWith("/hommio_toki_activity_event")) {
        expect(params.get("state")).toBe("in.(confirmed,queued,verify,pending_provider,denied,rule_changed)");
        expect(params.get("rule.customer_id")).toBe("eq.42");
        expect(params.get("rule.shop_domain")).toBe("eq.demo.myshopify.com");
        expect(params.getAll("occurred_at")).toHaveLength(2);
        const receipts = (amounts ?? [tokiReward]).map((reward_amount, i) => ({
          operation_id: i ? "real-survey-" + i : "real-survey", reward_amount,
        }));
        return Response.json([
          ...[...receipts, ...tokiPreviewOperations.map(operation_id => ({ operation_id, reward_amount: tokiReward }))].map(receipt=>({...receipt,state:"confirmed"})),
          ...tokiUnconfirmed.map(receipt=>({reward_amount:null,...receipt})),
        ].map(receipt => ({ ...receipt, occurred_at: relevantTime, rule: { rule_key: "rule_key" in receipt ? receipt.rule_key ?? "survey:first" : "survey:first" } })));
      }
      if (url.pathname.endsWith("/hommio_point_ledger")) {
        expect(params.get("customer_id")).toBe("eq.42");
        expect(params.getAll("created_at")).toHaveLength(2);
        return Response.json(historicalAwards);
      }
      if (url.pathname.endsWith("/hommio_event")) {
        const dates = params.getAll("occurred_at");
        const names = (params.get("name") ?? "").slice(4, -1).split(",");
        return Response.json(eventRows.filter(row => scope(row) &&
          names.includes(row.name) &&
          dates.every(date => date.startsWith("gte.") ? Date.parse(row.occurred_at) >= Date.parse(date.slice(4)) :
            Date.parse(row.occurred_at) < Date.parse(date.slice(3)))));
      }
      if (url.pathname.endsWith("/hommio_attribution_report")) {
        return Response.json(reportRows.filter(scope));
      }
      if (url.pathname.endsWith("/hommio_product")) {
        if (!productRows) return Response.json({ message: "Unavailable" }, { status: 503 });
        const start = Number(params.get("offset"));
        return Response.json(productRows.filter(scope).slice(start, start + Number(params.get("limit"))));
      }
      if (url.pathname.endsWith("/hommio_community_setting")) {
        if (communityState === "error") return Response.json({ message: "Unavailable" }, { status: 503 });
        return Response.json([{ enabled: communityState === "enabled" }]);
      }
      if (url.pathname.endsWith("/hommio_visible_community_post")) {
        const posts = communityPosts.filter(scope);
        return Response.json(posts, { headers: { 'Content-Range': posts[0]?.channel === "dtc" ? "0-0/104" : "0-0/1" } });
      }
      return Response.json({ message: "Unexpected source" }, { status: 404 });
    } },
  }));
});
afterEach(() => vi.useRealTimers());

it("counts distinct opened DTC searches against only linkable searches in the same period", async () => {
  const base = { customer_id: 42, channel: "dtc", sn: "MOSH-QA-1", occurred_at: relevantTime };
  const search = (id: string, resultIds: string[], extras: Partial<EventRow> = {}): EventRow => ({
    ...base, id, name: "quikr_search", properties: { query: "New search", outcome: resultIds.length ? "hit" : "none",
      result_ids: resultIds }, ...extras,
  });
  const open = (id: string, searchId: string, candidateId = "A", extras: Partial<EventRow> = {}): EventRow => ({
    ...base, id, name: "quikr_open", properties: { search_id: searchId, candidate_id: candidateId }, ...extras,
  });
  expect((await read()).payload.search.jumpRate).toBeUndefined();
  eventRows.push(
    open("open-a", "first"), search("first", ["A", "B"]), open("open-b", "first", "B"),
    search("empty", []), search("unopened", ["A"]),
    open("wrong-card", "unopened", "A", { sn: "ANOTHER-CARD" }),
    open("wrong-brand", "unopened", "A", { customer_id: 99 }),
    open("wrong-candidate", "unopened", "OTHER"), open("legacy-open", "11"),
    search("prior", ["A"], { occurred_at: "2026-11-30T23:59:59Z" }), open("after-month-change", "prior"),
  );
  expect((await read()).payload.search).toMatchObject({
    searches: 5, hits: 3, misses: 2, jumpRate: { numerator: 1, denominator: 3 },
  });
});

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
  expect(queries).toHaveLength(7);
  expect(queries.filter(url => !url.pathname.includes("/rpc/") && !url.pathname.endsWith("/hommio_card")).every(url => url.searchParams.get("customer_id") === "eq.42" && url.searchParams.get("channel") === "eq.dtc")).toBe(true);
  expect((await read("amazon")).payload).toMatchObject({ readings: expect.arrayContaining([
    expect.objectContaining({ key: "active_household", display: "1", sample: false }),
  ]) });
});

it("loads only this month's unique real card opens for the first Analytics value", async () => {
  eventRows.push({ ...events[0], sn: "LATER", occurred_at: "2026-12-30T12:00:00Z" });
  const result = await read("dtc&scope=active-households");
  expect(result).toEqual({ status: 200, payload: { channel: "dtc", activeHouseholds: 1, totalCardOpens: 2 } });
  expect(queries).toHaveLength(2);
  const params = queries.find(url => url.pathname.endsWith("/hommio_event"))!.searchParams;
  expect(params.get("customer_id")).toBe("eq.42");
  expect(params.get("channel")).toBe("eq.dtc");
  expect(params.get("select")).toBe("id,sn");
  expect(params.get("name")).toBe("in.(open_card)");
  expect(params.get("or")).toContain("properties->>sample.neq.true");
  eventRows = [];
  expect(await read("amazon&scope=active-households")).toEqual({ status: 200, payload: { channel: "amazon", activeHouseholds: 0, totalCardOpens: 0 } });
});

it("counts each card across server-capped pages and never guesses zero on a failed load",async()=>{
  const opens = Array.from({length:540},(_,index)=>({id:'event-'+index,sn:'test-'+(index%520)}));
  let failed=false;
  mocks.database.mockReturnValue(createClient("https://testing.supabase.co", "test", {
    global:{fetch:async input=>{
      if(failed)return Response.json({message:"Unavailable"},{status:503});
      const url = new URL(String(input));
      if (url.pathname.endsWith("/hommio_card")) return Response.json([]);
      const params=url.searchParams;
      const start=Number(params.get("offset"));
      const rows=opens.slice(start,start+Math.min(500,Number(params.get("limit"))));
      return Response.json(rows,{headers:{"content-range":start+"-"+(start+rows.length-1)+"/"+opens.length}});
    }},
  }));
  expect((await read("dtc&scope=active-households")).payload).toEqual({channel:"dtc",activeHouseholds:520,totalCardOpens:540});
  failed=true;
  expect((await read("dtc&scope=active-households")).payload).toEqual({channel:"dtc",activeHouseholds:null,totalCardOpens:null});
});

it("returns the real scoped Belonging inventory and product activity, excluding samples", async () => {
  const dtc = await read();
  expect(dtc.payload).toMatchObject({ community: {
    enabled: true, total: 104, productClicks: 1,
    posts: [{ title: "Instagram post", source: "instagram", productTitle: "Honey oat bars", rating: null, productClicks: 1 }],
    products: [{ title: "Honey oat bars", clicks: 1 }],
  } });
  const amazon = await read("amazon");
  expect(amazon.payload).toMatchObject({ community: {
    enabled: true, total: 1, productClicks: 1,
    posts: [{ title: "Amazon review", source: "amazon_review", productTitle: "Oat protein mix", rating: 5, productClicks: 1 }],
    products: [{ title: "Oat protein mix", clicks: 1 }],
  } });
});

it("preserves the rest of Analytics when Community is unauthorized or unavailable", async () => {
  communityState = "disabled";
  expect((await read()).payload).toMatchObject({ community: { enabled: false } });
  communityState = "error";
  expect(await read()).toMatchObject({ status: 200, payload: {
    community: null, readings: expect.arrayContaining([expect.objectContaining({ key: "active_household", display: "1" })]),
  } });
});

it("shows genuine DTC impressions in Analytics and its product ranking", async () => {
  const dtc = await read();
  expect(dtc.status).toBe(200);
  expect(dtc.payload.readings).toEqual(expect.arrayContaining([
    expect.objectContaining({ key: "product_impressions", basis: "event", display: "1", sample: false }),
  ]));
  expect(dtc.payload.products).toEqual([{ label: "Honey oat bars", impressions: 1, clicks: 0, visits: 0 }]);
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
  expect(analytics.payload.reports).toEqual([{
    source: "shopify", start: "2026-12-01", end: "2026-12-02",
    currency: "USD", revenue: 12.50, orders: 2,
  }]);
});

it("withholds DTC totals for overlap or mixed currencies while keeping the underlying reports", async () => {
  const first = { ...reports[0], id: "report-a", sample: false, attributed_revenue: 27.25 };
  const overlapping = { ...first, id: "report-b", period_end: "2026-12-01", attributed_revenue: 30 };
  reportRows.push(first, overlapping);

  for (const result of await Promise.all([read(), read("dtc&days=7")])) {
    expect(result.status).toBe(200);
    expect(result.payload.readings).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: "cumulative_revenue", display: null, note: "Overlapping report periods" }),
      expect.objectContaining({ key: "verified_attributed_sales", display: null, note: "Overlapping report periods" }),
    ]));
  }
  expect((await read()).payload.reports).toHaveLength(2);

  reportRows = [first, { ...overlapping, period_start: "2026-12-03", period_end: "2026-12-03", currency: "CAD" }];
  expect((await read()).payload.readings).toEqual(expect.arrayContaining([
    expect.objectContaining({ key: "cumulative_revenue", display: null, note: "Multiple report currencies" }),
  ]));
});

it("returns all scoped catalog products, joining only real activity for the same brand and channel", async () => {
  const amazon = await read("amazon");
  expect(amazon.payload.products).toEqual([
    { label: "Oat protein mix", impressions: null, clicks: 1, visits: 1 },
    { label: "Plain oat bar", impressions: null, clicks: 0, visits: 0 },
  ]);
  const dtc = await read();
  expect(dtc.payload.products).toEqual([{ label: "Honey oat bars", impressions: 1, clicks: 0, visits: 0 }]);
});

it("pages through the full product catalog and isolates catalog failures", async () => {
  productRows = Array.from({ length: 501 }, (_, index) => ({ ...catalog[0], id: `product-${index}`, title: `Product ${index}` }));
  expect((await read()).payload.products).toHaveLength(501);
  expect((await read("amazon")).payload.products).toEqual([]);
  productRows = null;
  expect(await read()).toMatchObject({ status: 200, payload: { products: null, readings: expect.any(Array) } });
});

it("returns scoped chart counts, rate denominators and independent coupon stages from existing events", async () => {
  const dtc = await read();
  expect(dtc.payload).toMatchObject({
    readings: expect.arrayContaining([
      expect.objectContaining({ key: "repurchase_rate", fraction: { numerator: 1, denominator: 1 } }),
    ]),
    search: { searches: 2, hits: 1, misses: 1, terms: [{ label: "Cocoa", searches: 2, misses: 1 }],
      series: [{ date: "2026-12-01", value: 0 }, { date: "2026-12-02", value: 0 }, { date: "2026-12-03", value: 2 }] },
    survey: { completed: 1, series: expect.arrayContaining([{ date: "2026-12-03", value: 1 }]) },
    coupon: { claims: 1, storeVisits: 1 },
  });
  expect(dtc.payload.readings.find(({ key }: { key: string }) => key === "search_jump_rate")).toBeUndefined();
  const amazon = await read("amazon");
  expect(amazon.payload).toMatchObject({ search: { searches: 1, hits: 0, misses: 1, terms: [{ label: "amazon question", searches: 1, misses: 1 }] }, survey: { completed: 0 } });
  expect(amazon.payload.coupon).toBeUndefined();
  expect(queries).toHaveLength(13);
});

it("reports settled Hommio points by action for only the signed-in brand's DTC activity",async()=>{
  const dtc=await read();
  expect(dtc.payload.readings).toEqual(expect.arrayContaining([
    expect.objectContaining({key:"points_issued",display:"23",sample:false}),
    expect.objectContaining({key:"points_action_completion",display:expect.stringContaining("Add shopping list item · 1")}),
  ]));
  expect(dtc.payload.readings.find((row:{key:string})=>row.key==="points_action_completion").display)
    .toContain("Click recommended product · 1");
  const amazon=await read("amazon");
  expect(amazon.payload.readings.map((row:{key:string})=>row.key)).not.toContain("points_issued");
});

it("returns actual Quikr search counts and match rates separately by channel",async()=>{
  const dtc=await read();
  expect(dtc.payload.readings).toEqual(expect.arrayContaining([
    expect.objectContaining({key:"search_volume",display:"2",sample:false}),
    expect.objectContaining({key:"search_hit_rate",display:"50%",sample:false}),
  ]));
  expect((await read("amazon")).payload.readings).toEqual(expect.arrayContaining([
    expect.objectContaining({key:"search_volume",display:"1",sample:false}),
    expect.objectContaining({key:"search_hit_rate",display:"0%",sample:false}),
  ]));
});

it("uses the Dashboard's selected 7, 30 or 90 day Eastern range without changing Analytics defaults",async()=>{
  const dashboard=await read("dtc&days=7");
  expect(dashboard.payload.from).toBe("2026-11-27T05:00:00.000Z");
  expect(queries.find(url=>url.pathname.endsWith("/hommio_event"))?.searchParams.get("name")).toBe("in.(open_card,claim_coupon,outbound_jump)");
  expect((await read()).payload.from).toBe("2026-12-01T05:00:00.000Z");
  const denied=await read("dtc&days=500");
  expect(denied.status).toBe(400);
});

it("uses confirmed Toki activity for completion and leaves points unavailable without the provider ledger", async () => {
  toki = true;
  const dtc = await read();
  expect(dtc.payload.readings).toEqual(expect.arrayContaining([
    expect.objectContaining({ key: "points_issued", display: null, state: "no_report", note: "Awaiting Toki ledger" }),
    expect.objectContaining({ key: "points_action_completion", display: "Complete survey · 1", items: [{ label: "Complete survey", value: 1 }] }),
  ]));
});

it("totals the verified Toki amounts when every confirmed receipt has an amount", async () => {
  toki = true;
  tokiReward = 8;
  expect((await read()).payload.readings).toEqual(expect.arrayContaining([
    expect.objectContaining({ key: "points_issued", display: "8", state: "value" }),
  ]));
});

it("shows queued and failed Toki rewards without counting them as issued points",async()=>{
  toki=true; amounts=[];
  tokiUnconfirmed=[{operation_id:"queue",state:"queued"},{operation_id:"approve",state:"pending_provider"},{operation_id:"denied",state:"denied"}];
  expect((await read()).payload.readings).toEqual(expect.arrayContaining([
    expect.objectContaining({key:"points_issued",display:"0",note:"Verified by Toki · 2 pending · 1 needs attention"}),
  ]));
});

it("includes local ledger awards earned before Toki activation once in the same range",async()=>{
  toki=true; amounts=[10];
  historicalAwards=[{sn:"MOSH-QA-1",action_key:"complete_recipe",points:15,created_at:relevantTime},
    {sn:previewSn,action_key:"open_card",points:50,created_at:relevantTime}];
  tokiUnconfirmed=[{operation_id:"transfer",state:"confirmed",reward_amount:15,rule_key:"legacy_points:batch"}];
  const {payload}=await read();
  expect(payload.readings).toContainEqual(expect.objectContaining({key:"points_issued",display:"25"}));
  expect(payload.readings.find((row:{key:string})=>row.key==="points_action_completion").items)
    .toContainEqual({label:"Content Completion",value:1});
});

it("reports historical transfers separately from newly earned points",async()=>{
  toki=true; amounts=[10];
  tokiUnconfirmed=[{operation_id:"legacy",state:"confirmed",reward_amount:110,rule_key:"legacy_points:batch"}];
  expect((await read()).payload.readings).toEqual(expect.arrayContaining([
    expect.objectContaining({key:"points_issued",display:"10",note:"Verified by Toki · 110 historical pts transferred"}),
  ]));
});

it("counts registered cart checkouts separately from reported sales for the current DTC brand", async () => {
  const checkout = { ...events[0]!, name: "checkout_started", properties: { source: "registered_card", entry: "cart" } };
  eventRows.push(
    { ...checkout, id: "checkout-1" },
    { ...checkout, id: "checkout-other", customer_id: 99 },
    { ...checkout, id: "checkout-preview", properties: { ...checkout.properties, sample: true } },
    { ...checkout, id: "checkout-other-source", properties: { entry: "preview" } },
    { ...checkout, id: "checkout-amazon", channel: "amazon" },
  );
  const dtc = (await read()).payload.readings;
  expect(dtc).toContainEqual(expect.objectContaining({ key: "checkout_starts", display: "1", basis: "event" }));
  expect(dtc).toContainEqual(expect.objectContaining({ key: "verified_attributed_sales", state: "no_report" }));
  expect((await read("amazon")).payload.readings.some((r: {key:string}) => r.key === "checkout_starts")).toBe(false);
});

it("keeps checkout coverage unknown for a DTC brand with no registered checkout events", async () => {
  expect((await read()).payload.readings).toContainEqual(expect.objectContaining({
    key: "checkout_starts", state: "unknown_coverage", display: null, sample: false,
  }));
});

it("counts observed Community impressions and opens separately by brand, month, channel and post",async()=>{
  const row = {...events[6]!,name:"community_impression",properties:{post_id:"post-1"}};
  eventRows.push(row,{...row,id:"i2"},{...row,id:"i3",customer_id:99},{...row,id:"i4",sn:"QTEST-834"},
    {...row,id:"i5",occurred_at:"2026-11-15T12:00:00Z"},{...row,id:"i6",sn:"PREVIEW-HUB-TEST"},
    {...row,id:"i7",sn:"sample-x"},{...row,id:"i8",properties:{sample:true,post_id:"post-1"}},
    {...row,id:"c",name:"community_content_click"},{...row,id:"other",properties:{post_id:"post-2"}},
    {...row,id:"amz",channel:"amazon",properties:{post_id:"amz-1"}});
  expect((await read()).payload.community).toMatchObject({impressions:3,contentClicks:1,productClicks:1,
    posts:[{impressions:2,contentClicks:1,productClicks:1}]});
  expect((await read("amazon")).payload.community).toMatchObject({impressions:1,contentClicks:0,
    posts:[{impressions:1,contentClicks:0}]});
});

it.each([
  ["today","2026-12-03T05:00:00.000Z",relevantTime],
  ["yesterday","2026-12-02T05:00:00.000Z","2026-12-03T04:59:59.999Z"],
  ["7","2026-11-27T05:00:00.000Z",relevantTime],
  ["30","2026-11-04T05:00:00.000Z",relevantTime],
  ["90","2026-09-05T04:00:00.000Z",relevantTime],
  ["last-month","2026-11-01T04:00:00.000Z","2026-12-01T04:59:59.999Z"],
  ["custom&from=2026-03-08&to=2026-03-08","2026-03-08T05:00:00.000Z","2026-03-09T03:59:59.999Z"],
  ["custom&from=2026-11-01&to=2026-11-01","2026-11-01T04:00:00.000Z","2026-11-02T04:59:59.999Z"],
])("uses the same brand calendar for %s in first counts and all boards",async(range,from,to)=>{
  const base="dtc&range="+range;
  const first=await read(base+"&scope=active-households");
  const full=await read(base);
  expect(full.status).toBe(200);
  expect(full.payload).toMatchObject({from,to:new Date(to).toISOString(),products:expect.any(Array),community:{total:104}});
  const active=full.payload.readings.find((item:{key:string})=>item.key==="active_household");
  expect(first.payload.activeHouseholds).toBe(Number(active.display));
  expect(queries.filter(q=>q.pathname.endsWith("/hommio_event")).map(q=>q.searchParams.getAll("occurred_at")[0])).toEqual(["gte."+from,"gte."+from]);
});

it("filters product, coupon, community, points and survey facts together, excluding partial attribution periods",async()=>{
  reportRows.push({...reports[0],sample:false});
  const {payload}=await read("dtc&range=custom&from=2026-12-02&to=2026-12-02");
  expect(payload).toMatchObject({reports:[],partialReports:1,coupon:{claims:1,storeVisits:0},
    community:{total:104,productClicks:0},products:[{clicks:0,impressions:null}],search:{searches:0},
    survey:{completed:0,series:[{date:"2026-12-02",value:0}]}});
  expect(payload.readings).toContainEqual(expect.objectContaining({key:"points_issued",display:"2"}));
  const amazon=await read("amazon&range=yesterday");
  expect(amazon.payload).toMatchObject({products:[{clicks:0},{clicks:0}],community:{productClicks:0}});
  expect(amazon.payload.coupon).toBeUndefined();
});

it("rejects unknown, ambiguous, impossible, reversed, incomplete and future ranges before reading data",async()=>{
  for(const query of ["range=bad","range=today&days=30","range=7&range=30","from=2026-10-01",
    "range=custom&from=2026-12-01","range=custom&from=2026-02-29&to=2026-03-01",
    "range=custom&from=2026-12-03&to=2026-12-02","range=custom&from=2026-12-01&to=2026-12-04"]){
    expect((await read("dtc&"+query)).status,query).toBe(400);
  }
  expect(queries).toHaveLength(0);
});

it("bounds daily series while allowing a full leap year",async()=>{
  const year=await read("dtc&range=custom&from=2024-01-01&to=2024-12-31");
  expect(year.status).toBe(200);
  expect(year.payload.survey.series).toHaveLength(366);
  expect((await read("dtc&range=custom&from=2024-01-01&to=2025-01-01")).status).toBe(400);
});

it("keeps the verified subtotal and distinguishes an empty period from missing amounts",async()=>{
  toki=true;
  amounts=[15,10,null];
  expect((await read()).payload.readings).toContainEqual(expect.objectContaining({key:"points_issued",display:"25",note:"2 verified · 1 awaiting reconciliation"}));
  amounts=[];
  expect((await read()).payload.readings).toContainEqual(expect.objectContaining({key:"points_issued",display:"0"}));
});

it("loads the scoped recipe breakdown only on the full DTC report",async()=>{
  expect((await read("amazon")).payload.recipeEngagement).toBeUndefined();
  await read("dtc&days=7");
  expect(queries.some(q=>q.pathname.endsWith("hommio_recipe_engagement"))).toBe(false);
  expect((await read()).payload.recipeEngagement).toMatchObject({tracking:true,rows:[{title:"Mint tea",views:3,reads:2,adds:1,rewards:1,points:20}]});
});

it("keeps Analytics identical after the registered preview card repeats every consumer action", async () => {
  const scopes = ["dtc", "amazon", "dtc&scope=active-households", "amazon&scope=active-households", "dtc&days=7", "dtc&days=30", "amazon&days=90"];
  const before = await Promise.all(scopes.map(scope => read(scope)));
  expect(before.every(result => result.status === 200)).toBe(true);
  eventRows.push(...events.filter(event => event.customer_id === 42 && !event.properties.sample).map(event => ({
    ...event, sn: previewSn, id: "preview-" + event.id,
  })));
  expect(await Promise.all(scopes.map(scope => read(scope)))).toEqual(before);
  expect(eventRows.some(event => event.sn === previewSn)).toBe(true);
});

it("removes confirmed Toki receipts linked to the preview event ID or its operation ID", async () => {
  toki = true;
  tokiReward = 8;
  tokiPreviewOperations = ["preview-tap", "preview-survey"];
  eventRows.push(
    {...events[0], id: "preview-tap", sn: previewSn},
    {...events[14], sn: previewSn, properties: {operation_id: "preview-survey"}},
  );
  expect((await read()).payload.readings).toEqual(expect.arrayContaining([
    expect.objectContaining({key: "points_issued", display: "8"}),
    expect.objectContaining({key: "points_action_completion", display: "Complete survey · 1"}),
  ]));
});

it("keeps fast clicks separate and distinguishes partial coverage, unverified periods and a measured zero",async()=>{
  eventRows=[{...events[0]!,name:'recommendation_click',properties:{quick_click:true}}];
  expect((await read()).payload.productTracking).toMatchObject({coverage:"partial",quickClicks:1});
  eventRows=[];
  expect((await read()).payload.productTracking.coverage).toBe("unavailable");
  eventRows=[{...events[0]!,name:'recommendation_click',properties:{quick_click:false}}];
  expect((await read()).payload.productTracking.coverage).toBe("partial");
  eventRows=[{...events[0]!,name:"product_impression",properties:{product_id:"product-1"}}];
  expect((await read()).payload.productTracking.coverage).toBe("active");
  expect((await read("amazon")).payload.productTracking).toBeUndefined();
});

it("reports scoped DTC tracking access separately from the rewards program",async()=>{
  vi.stubEnv("HOMMIO_P0A_ENABLED","1");
  try {
    const result=await read("dtc&scope=tracking");
    expect(result.payload.recipeEngagement).toEqual({tracking:true});
    expect(result.payload.registeredEvents).toEqual({open_card:true,product_impression:true,recommendation_click:true});
    expect(result.payload.readings).toBeUndefined();
    expect((await read("amazon&scope=tracking")).status).toBe(400);
  } finally {vi.unstubAllEnvs()}
});
it("counts zero only when the consumer confirmed measurement",async()=>{
  eventRows=[{...events[0]!,name:"product_tracking_ready",properties:{}}];
  expect((await read()).payload.productTracking.coverage).toBe("active");
});

it("reads the actual isolated Amazon SQL rollup through the live dashboard and leaves DTC unchanged",async()=>{
  const {createAttributionLab}=await import('../../docs/design/brand-hub-v1.1/attribution-lab.mjs');
  const lab=await createAttributionLab();
  try{
    const scope={market:'US',campaign:'HOMMIO'};
    await lab.run('42',{action:'import',...scope,csv:'Date,Campaign ID,Ad Group ID,Currency,14-Day Product Sales,14-Day Purchases\n2026-12-02,HOMMIO,Banner,USD,10.01,1'});
    await lab.run('42',{action:'sync',...scope});
    reportRows=await lab.databaseRows('42',42);
    const live=await read('amazon');
    expect(live.payload.reports).toMatchObject([{revenue:10.01,orders:1},{revenue:89.97,orders:3}]);
    expect(live.payload.readings).toContainEqual(expect.objectContaining({key:'cumulative_revenue',display:'USD 99.98'}));
    expect((await read('dtc')).payload.reports).toEqual([]);
  }finally{await lab.close();}
},30000);
