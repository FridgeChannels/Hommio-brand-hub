import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { handleAdminCommunityApi } from "../../src/api/admin-community.js";

const { authorize, writable, database } = vi.hoisted(() => ({ authorize: vi.fn(), writable: vi.fn(), database: vi.fn() }));
vi.mock("../../src/api/tenant-context.js", () => ({ getRequestCustomerId: authorize, assertRequestCanWriteConfig: writable }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: database }));

const path = "/api/admin/community";
const runCriteria = {
  current: { platforms:["Instagram"], keywords:["trail oats"], hashtags:["#trail"], accounts:["@oatrides"] },
  empty: { platforms:["YouTube"], keywords:["winter oats"], hashtags:[], accounts:[] },
  legacy: { platforms:["YouTube"], keywords:["legacy oats"], hashtags:[], accounts:[] },
};
const tables = {
  hommio_community_discovery_run: [
    { customer_id:42, channel:"dtc", id:"run-a", status:"completed", scheduled_on:"2026-12-08", started_at:"2026-12-08T01:00:00Z", finished_at:"2026-12-08T01:05:00Z", inserted_count:1, criteria:runCriteria.current },
    { customer_id:42, channel:"dtc", id:"run-empty", status:"completed", scheduled_on:"2026-12-07", criteria:runCriteria.empty },
    { customer_id:42, channel:"dtc", id:"run-legacy", status:"completed", scheduled_on:null, finished_at:"2026-12-05T17:00:00Z", criteria:runCriteria.legacy },
    { customer_id:42, channel:"dtc", id:"run-older", status:"completed", scheduled_on:null, finished_at:"2026-12-05T16:05:00Z", criteria:runCriteria.empty },
    { customer_id:42, channel:"dtc", id:"run-failed", status:"failed", scheduled_on:"2026-12-04", criteria:runCriteria.current },
    { customer_id:99, channel:"dtc", id:"run-foreign", status:"completed", scheduled_on:"2026-12-10", criteria:runCriteria.current },
  ],
  hommio_community_post: [
    { customer_id: 42, channel: "dtc", id: "own-post", discovery_run_id: "run-a" },
    { customer_id: 42, channel: "dtc", id: "legacy-post", discovery_run_id: "run-legacy" },
    { customer_id: 42, channel: "dtc", id: "hidden-post", discovery_run_id: "run-a" },
  ],
  hommio_community_setting: [
    { customer_id: 42, channel: "dtc", enabled: true, sync_enabled: false, mode: "custom", sources: ["instagram"], tags: ["almond"], discovery_revision: 1, discovery_criteria: { platforms: ["TikTok"], keywords: ["Protein bar"], hashtags: ["#MOSH"], accounts: ["@mosh"] } },
    { customer_id: 99, channel: "dtc", enabled: true, sync_enabled: false, mode: "default", sources: [], tags: [] },
  ],
  hommio_visible_community_post: [
    { customer_id: 42, channel: "dtc", id: "own-post", title: "From the test catalog", product_title: "Almond", source: "instagram", posted_at: "2026-10-01T12:00:00Z" },
    { customer_id: 42, channel: "dtc", id: "legacy-post", title: "Older sync", source: "youtube", posted_at: "2026-10-02T12:00:00Z" },
    { customer_id: 42, channel: "dtc", id: "untimed", title: "No capture record", source: "instagram", posted_at: null },
    { customer_id: 99, channel: "dtc", id: "other-brand" },
    { customer_id: 42, channel: "amazon", id: "other-channel" },
  ],
  hommio_product: [
    { customer_id: 42, channel: "dtc", tags: ["almond", "blueberry"] },
    { customer_id: 42, channel: "amazon", tags: ["amazon only"] },
    { customer_id: 99, channel: "dtc", tags: ["other brand"] },
  ],
};

let requests: { table: string; method: string }[];
let includeHistory: boolean;
let missingDiscoveryStartedAt: boolean;
let bulkPosts: {customer_id:number;channel:string;id:string;source:string;posted_at:string}[];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-08T18:00:00Z"));
  requests = [];
  includeHistory = false;
  missingDiscoveryStartedAt = false;
  bulkPosts = [];
  const rowsByTable = structuredClone(tables);
  authorize.mockReset().mockResolvedValue(42);
  writable.mockReset().mockResolvedValue(undefined);
  database.mockReturnValue(createClient("https://testing.supabase.co", "test", {
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input));
        const table = url.pathname.split("/").at(-1) as keyof typeof tables;
        requests.push({ table, method: init?.method ?? "GET" });
        if (!rowsByTable[table]) return Response.json({ message: "Unexpected table" }, { status: 404 });
        const hasOlderRunSchema = missingDiscoveryStartedAt && table === "hommio_community_discovery_run";
        if (hasOlderRunSchema && url.searchParams.get("select")?.split(",").includes("started_at")) {
          return Response.json({ code: "42703", message: "Column started_at does not exist" }, { status: 400 });
        }
        const bulk = table === "hommio_visible_community_post" ? bulkPosts :
          table === "hommio_community_post" ? bulkPosts.map(post=>({...post,discovery_run_id:"run-a"})) : [];
        const rows = [...rowsByTable[table],...bulk].filter(row => url.searchParams.get("customer_id") === `eq.${row.customer_id}` &&
          url.searchParams.get("channel") === `eq.${row.channel}` &&
          (!url.searchParams.has("enabled") || ("enabled" in row && url.searchParams.get("enabled") === `eq.${row.enabled}`)) &&
          (!url.searchParams.has("mode") || ("mode" in row && url.searchParams.get("mode") === `eq.${row.mode}`)) &&
          (!url.searchParams.has("status") || ("status" in row && url.searchParams.get("status") === `eq.${row.status}`)) &&
          (!url.searchParams.has("id") || ("id" in row && url.searchParams.get("id")!.slice(4, -1).split(",").includes(row.id))));
        if (init?.method === "PATCH") {
          for (const row of rows) Object.assign(row, JSON.parse(String(init.body)));
          return Response.json(rows[0] ?? null);
        }
        const result = !includeHistory && table === "hommio_visible_community_post" ?
          rows.filter(row => !("id" in row) || !["legacy-post","untimed"].includes(row.id)) : rows;
        const offset = Number(url.searchParams.get("offset") || 0);
        const limit = Number(url.searchParams.get("limit") || result.length);
        return Response.json(result.slice(offset,offset+limit).map(row => hasOlderRunSchema ?
          Object.fromEntries(Object.entries(row).filter(([key]) => key !== "started_at")) : row));
      },
    },
  }));
});

afterEach(() => vi.useRealTimers());

async function request(channel = "dtc", method = "GET", payload = {}, view = "live") {
  let status = 0;
  let body: unknown;
  const setHeader = vi.fn();
  const res = {
    setHeader,
    writeHead(value: number) { status = value; },
    end(data: string) { body = JSON.parse(data); },
  } as unknown as ServerResponse;
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(payload))]), { method }) as unknown as IncomingMessage;
  await handleAdminCommunityApi(req, res, path,
    new URL(`http://localhost${path}?view=${view}&channel=${channel}&customer_id=99`));
  return { status, body, setHeader };
}

it("reads the saved configuration and the same brand/channel feed as the card, without creating sample products", async () => {
  const response = await request();
  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({ enabled: true, sync: false, mode: "custom", tags: ["almond"], availableTags: ["almond", "blueberry"], posts: [{ id: "own-post", title: "From the test catalog" }] });
  expect(response.setHeader).toHaveBeenCalledWith("Cache-Control", "private, no-store");
  expect(requests).toEqual(expect.arrayContaining([
    { table: "hommio_community_setting", method: "GET" },
    { table: "hommio_visible_community_post", method: "GET" },
    { table: "hommio_product", method: "GET" },
  ]));
  expect(requests).toHaveLength(3);
  expect(response.body).toMatchObject({ discovery: { revision: 1, criteria: { platforms: ["TikTok"], accounts: ["@mosh"] } } });
  expect(response.body.discovery).not.toHaveProperty("run");
});

it("shows an unconfigured channel without carrying over another channel’s authorization or posts", async () => {
  expect((await request("amazon")).body).toMatchObject({ enabled: false, sync: false, posts: [] });
});

it("rejects unauthenticated reads and unsupported writes before accessing storage", async () => {
  authorize.mockRejectedValueOnce(new Error("No session"));
  expect((await request()).status).toBe(401);
  expect((await request("dtc", "DELETE")).status).toBe(405);
  expect(requests).toHaveLength(0);
});

it("saves the DTC sources and tags together and reads them back without replacing posts", async () => {
  expect((await request("dtc", "POST", { action: "set-custom", sources: ["x"], tags: ["blueberry"] })).status).toBe(200);
  expect((await request()).body).toMatchObject({ sources: ["x"], tags: ["blueberry"], posts: [{ id: "own-post" }] });
  expect(requests.filter(row => row.method === "PATCH")).toEqual([{table:"hommio_community_setting",method:"PATCH"}]);
  expect((await request("dtc", "POST", { action: "set-sync", sync: true })).status).toBe(200);
  expect((await request("dtc", "POST", { action: "set-mode", mode: "default" })).status).toBe(200);
  expect((await request()).body).toMatchObject({ sync: true, mode: "default", sources: [], tags: [], posts: [{ id: "own-post" }] });
});

it("rejects fake authorization and cannot replace settings using a foreign tag, readonly account or unapproved channel", async () => {
  expect((await request("dtc", "POST", { action: "enable", actor: "hommio" })).status).toBe(400);
  expect((await request("dtc", "POST", { action: "set-custom", sources: ["x"], tags: ["other brand"] })).status).toBe(400);
  expect((await request("dtc", "POST", { action: "set-custom", sources: ["x"], tags: ["amazon only"] })).status).toBe(400);
  expect((await request("amazon", "POST", { action: "set-sync", sync: true })).status).toBe(409);
  writable.mockRejectedValueOnce(new Error("This account is read-only"));
  expect((await request("dtc", "POST", { action: "set-sync", sync: true })).status).toBe(403);
  expect((await request()).body).toMatchObject({ sync: false, sources: ["instagram"], tags: ["almond"] });
});

it("connects the hosted V1.1 Community page to the real read", () => {
  const source = readFileSync(new URL("../../docs/design/brand-hub-v1.1/resources.js", import.meta.url), "utf8");
  expect(source).toContain("/api/admin/community?view=live");
});

it("saves an authorized Discovery revision for the session brand without accepting a request to start", async () => {
  const rpc = vi.fn().mockResolvedValue({ data: { revision: 2, criteria: { platforms: ["TikTok"], keywords: ["Protein bar"], hashtags: ["#MOSH"], accounts: ["@mosh"] }, run: null }, error: null });
  database.mockReturnValueOnce({ rpc });
  const criteria = { platforms: ["TikTok"], keywords: [" Protein bar "], hashtags: ["MOSH", "#mosh"], accounts: ["mosh"] };
  expect(await request("dtc", "POST", { action: "save-discovery", customerId: 99, revision: 1, criteria })).toMatchObject({
    status: 200, body: { discovery: { revision: 2 } },
  });
  expect(rpc).toHaveBeenCalledWith("hommio_save_community_discovery", {
    p_customer: 42, p_revision: 1, p_start: false, p_prompt_version: 1,
    p_criteria: { platforms: ["TikTok"], keywords: ["Protein bar"], hashtags: ["#MOSH"], accounts: ["@mosh"] },
  });
  expect((await request("amazon", "POST", { action: "start-discovery", revision: 1, criteria })).status).toBe(400);
  expect((await request("dtc", "POST", { action: "start-discovery", revision: 1, criteria })).status).toBe(400);
  expect(rpc).toHaveBeenCalledTimes(1);
});

it.each([
  [[], [], "Select at least one platform. Enter at least one keyword, hashtag or account."],
  [["Instagram"], [], "Enter at least one keyword, hashtag or account."],
  [[], ["Trail Oats"], "Select at least one platform."],
])("rejects incomplete Discovery criteria before writing (platforms %j, keywords %j)", async (platforms, keywords, error) => {
  const rpc = vi.fn().mockResolvedValue({ data: { revision: 2 } });
  database.mockReturnValue({ rpc });
  expect(await request("dtc", "POST", {
    action: "save-discovery", revision: 1, criteria: { platforms, keywords, hashtags: [], accounts: [] },
  })).toMatchObject({ status: 400, body: { error } });
  expect(rpc).not.toHaveBeenCalled();
});

it.each([
  ["save-discovery", { hashtags: ["#tuft & paw"] }, "Hashtags can only contain letters, numbers, and underscores."],
  ["save-next-discovery", { accounts: ["@tuft & paw"] }, "Account handles can only contain letters, numbers, periods, underscores, and hyphens."],
])("rejects invalid Discovery terms with field-specific feedback for %s", async (action, search, error) => {
  const rpc = vi.fn();
  database.mockReturnValue({ rpc });
  expect(await request("dtc", "POST", {
    action, revision: 1, criteria: { platforms: ["Instagram"], keywords: ["tuft & paw"], hashtags: [], accounts: [], ...search },
  })).toMatchObject({ status: 400, body: { error } });
  expect(rpc).not.toHaveBeenCalled();
});

it.each([
  { keywords: ["Trail Oats"] }, { hashtags: ["#TrailOats"] }, { accounts: ["@trailoats"] },
])("accepts each Discovery search field on its own (%j)", async search => {
  const criteria = { platforms: ["Instagram"], keywords: [], hashtags: [], accounts: [], ...search };
  const rpc = vi.fn().mockResolvedValue({ data: { revision: 2, criteria } });
  database.mockReturnValueOnce({ rpc });
  expect(await request("dtc", "POST", { action: "save-discovery", revision: 1, criteria }))
    .toMatchObject({ status: 200, body: { discovery: { criteria, revision: 2 } } });
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("makes Discovery the sole hosted DTC editor and connects it to persisted settings", () => {
  const source = readFileSync(new URL("../../docs/design/brand-hub-v1.1/community.js", import.meta.url), "utf8");
  expect(source).not.toContain("community-collection-settings");
  expect(source).toContain("save-discovery");
  expect(source).not.toContain("start-discovery");
});

it("reads daily sync status for the session brand using a dedicated read-only view", async () => {
  const summary = { status: "running", startedAt: "2026-12-08T01:00:00Z", lastSuccessAt: null };
  const rpc = vi.fn().mockResolvedValue({ data: summary, error: null });
  database.mockReturnValueOnce({ rpc });
  expect(await request("dtc", "GET", {}, "discovery-status")).toMatchObject({ status: 200, body: { syncStatus: summary } });
  expect(rpc).toHaveBeenCalledExactlyOnceWith("hommio_community_daily_status", { p_customer: 42 });
  expect((await request("amazon", "GET", {}, "discovery-status")).status).toBe(400);
  expect((await request("dtc", "POST", {}, "discovery-status")).status).toBe(405);
});

it.each([
  ["PGRST202", "status_setup_required"],
  ["42883", "status_setup_required"],
  ["42501", "status_access_denied"],
  ["08006", "status_read_failed"],
])("returns a public sync status reason for database error %s", async (code, reason) => {
  const rpc = vi.fn().mockResolvedValue({ data: null, error: { code, message: "Internal database details" } });
  database.mockReturnValueOnce({ rpc });
  expect(await request("dtc", "GET", {}, "discovery-status")).toMatchObject({
    status: 503, body: { error: "Could not read the Discovery sync status.", reason },
  });
});

it("returns a public sync status reason when the database call throws", async () => {
  database.mockReturnValueOnce({ rpc: vi.fn().mockRejectedValue(new Error("Internal connection details")) });
  expect(await request("dtc", "GET", {}, "discovery-status")).toMatchObject({
    status: 503, body: { error: "Could not read the Discovery sync status.", reason: "status_read_failed" },
  });
});

it("reads only saved settings or posts for the corresponding DTC Community page", async () => {
  await request("dtc", "GET", {}, "live&scope=discovery");
  expect(requests.map(row => row.table)).toEqual(["hommio_community_setting"]);
  requests.length = 0;
  expect((await request("dtc", "GET", {}, "live&scope=library")).body).toMatchObject({ enabled: true, posts: [{ id: "own-post" }] });
  expect(requests.map(row => row.table).sort()).toEqual([
    "hommio_community_discovery_run","hommio_community_discovery_run","hommio_community_post","hommio_community_setting",
    "hommio_visible_community_post","hommio_visible_community_post",
  ]);
});

it("saves a separate future rule and rejects an in-flight ordinary save", async () => {
  const criteria = {platforms:["YouTube"],keywords:["Mosh"],hashtags:[],accounts:[]};
  const nextRules = {effectiveOn:"2026-12-09",revision:5,criteria};
  const rpc = vi.fn().mockResolvedValueOnce({data:{error:"running"},error:null})
    .mockResolvedValueOnce({data:{criteria,revision:4,nextRules},error:null});
  database.mockReturnValue({rpc});
  expect((await request("dtc","POST",{action:"save-discovery",criteria,revision:4})).status).toBe(409);
  expect(await request("dtc","POST",{action:"save-next-discovery",criteria,revision:4,nextRevision:null})).toMatchObject({
    status:200,body:{discovery:{revision:4,nextRules}},
  });
  expect(rpc).toHaveBeenLastCalledWith("hommio_save_next_community_discovery",{
    p_customer:42,p_revision:4,p_next_revision:null,p_criteria:criteria,
  });
});

it("returns selected run rules separately from the current saved criteria, with the selected date's visible posts", async () => {
  includeHistory = true;
  const response = await request("dtc","GET",{},"live&scope=library");
  expect(response.body).toMatchObject({library:{day:"2026-12-08",days:[
    {date:"2026-12-08",count:1},{date:"2026-12-07",count:0},{date:"2026-12-05",count:1},{date:"2026-12-04",count:0},{date:"unknown",count:1},
  ],count:1,runs:[{status:"completed",criteria:runCriteria.current}]},posts:[{id:"own-post",posted_at:"2026-10-01T12:00:00Z"}]});
  const filtered = await request("dtc","GET",{},"live&scope=library&platform=YouTube&date=2026-12-07");
  expect(filtered.body).toMatchObject({library:{day:"2026-12-07",count:0,days:[
    {date:"2026-12-08",count:0},{date:"2026-12-07",count:0},{date:"2026-12-05",count:1},{date:"2026-12-04",count:0},
  ],runs:[{criteria:runCriteria.empty}]},posts:[]});
  const legacy = await request("dtc","GET",{},"live&scope=library&date=2026-12-05");
  expect(legacy.body).toMatchObject({library:{day:"2026-12-05",runs:[{criteria:runCriteria.legacy},{criteria:runCriteria.empty}]},posts:[{id:"legacy-post"}]});
});

it("keeps the chosen day when it has no run or a failed run, and keeps undated posts accessible", async () => {
  includeHistory = true;
  const failed = await request("dtc","GET",{},"live&scope=library&date=2026-12-04");
  expect(failed.body).toMatchObject({library:{day:"2026-12-04",count:0,runs:[{status:"failed",criteria:runCriteria.current}]},posts:[]});
  const missing = await request("dtc","GET",{},"live&scope=library&date=2026-12-06");
  expect(missing.body).toMatchObject({library:{day:"2026-12-06",count:0,runs:[]},posts:[]});
  const undated = await request("dtc","GET",{},"live&scope=library&date=unknown");
  expect(undated.body).toMatchObject({library:{day:"unknown",count:1,runs:[]},posts:[{id:"untimed"}]});
  const invalid = await request("dtc","GET",{},"live&scope=library&date=2026-02-30");
  expect(invalid.body).toMatchObject({library:{day:"2026-12-08"}});
});

it("keeps accurate daily totals when the projected inventory and detail table both span multiple pages", async () => {
  bulkPosts = Array.from({length:425},(_,index)=>({
    customer_id:42,channel:"dtc",id:"bulk-"+String(index).padStart(3,"0"),source:"instagram",posted_at:"2026-10-02T00:00:00Z",
  }));
  const result = await request("dtc","GET",{},"live&scope=library&date=2026-12-08&page=18");
  expect(result.body).toMatchObject({
    library:{day:"2026-12-08",total:426,count:426,page:18,pageCount:18,days:[
      {date:"2026-12-08",count:426},{date:"2026-12-07",count:0},{date:"2026-12-05",count:0},{date:"2026-12-04",count:0},
    ]},
    posts:[{id:"own-post"}],
  });
});

it("starts Content Library on the current New York date and rejects a future selection", async () => {
  vi.setSystemTime(new Date("2026-12-09T04:59:00Z"));
  expect((await request("dtc","GET",{},"live&scope=library")).body).toMatchObject({
    library:{today:"2026-12-08",day:"2026-12-08",count:1},
  });
  vi.setSystemTime(new Date("2026-12-09T05:00:00Z"));
  for (const date of ["", "&date=2026-12-10"]) {
    expect(await request("dtc","GET",{},"live&scope=library"+date)).toMatchObject({
      status:200, body:{library:{today:"2026-12-09",day:"2026-12-09",count:0,runs:[]},posts:[]},
    });
  }
});

it("uses the day's recorded platforms and preserves a configured filter with zero posts", async () => {
  expect(await request("dtc","GET",{},"live&scope=library&date=2026-12-07&platform=YouTube")).toMatchObject({
    body:{library:{platforms:["YouTube"],platform:"YouTube",count:0}},
  });
  expect(await request("dtc","GET",{},"live&scope=library&date=2026-12-08&platform=YouTube")).toMatchObject({
    body:{library:{platforms:["Instagram"],platform:"",count:1}},
  });
});

it.each([false, true])("uses the latest authorized daily run when the status function is unavailable (old schema %s)", async oldSchema => {
  missingDiscoveryStartedAt = oldSchema;
  const db = database();
  const rpc = vi.fn().mockResolvedValue({data:null,error:{code:"PGRST202"}});
  database.mockReturnValue({...db, from:db.from.bind(db),rpc});
  const expected = {
    status:200,body:{syncStatus:{status:"completed",scheduledOn:"2026-12-08",
      startedAt:oldSchema ? null : "2026-12-08T01:00:00Z",finishedAt:"2026-12-08T01:05:00Z",insertedCount:1}},
  };
  expect(await request("dtc","GET",{},"discovery-status")).toMatchObject(expected);
  requests.length = 0;
  expect(await request("dtc","GET",{},"discovery-status")).toMatchObject(expected);
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(requests.map(({table})=>table).sort()).toEqual(["hommio_community_discovery_run", "hommio_community_setting"]);
});

it.each([["2026-12-22T00:59:59Z","2026-12-22T01:00:00.000Z"],["2026-12-22T01:00:00Z","2026-12-23T01:00:00.000Z"],
  ["2027-07-01T18:00:00Z","2027-07-02T01:00:00.000Z"]])("returns the platform window independently from a missing run at %s",async(now,expected)=>{
  vi.setSystemTime(new Date(now));
  database.mockReturnValueOnce({rpc:vi.fn().mockResolvedValue({data:null,error:null})});
  expect(await request("dtc","GET",{},"discovery-status")).toMatchObject({status:200,body:{syncStatus:null,nextWindowAt:expected}});
  expect((await request("dtc","GET",{},"live&scope=library")).body).toMatchObject({library:{nextWindowAt:expected}});
});

it("skips the next platform window when this brand already completed its New York day",async()=>{
  const summary={status:"completed",startedAt:"2026-12-08T13:08:26Z",insertedCount:0};
  database.mockReturnValueOnce({rpc:vi.fn().mockResolvedValue({data:summary,error:null})});
  const estimate={nextWindowAt:"2026-12-10T01:00:00.000Z",skippedCompletedDay:true};
  expect((await request("dtc","GET",{},"discovery-status")).body).toMatchObject(estimate);
  expect((await request("dtc","GET",{},"live&scope=library")).body.library).toMatchObject(estimate);
});

it("includes saved-rule readiness on an empty Library date",async()=>{
  expect((await request("dtc","GET",{},"live&scope=library&date=2026-12-01")).body.library).toMatchObject({configured:true,runs:[]});
});

it("limits Amazon review visibility writes to the signed-in configuration editor and a valid review", async () => {
  const payload = {action:"set-review-hidden",id:"00000000-0000-4000-8000-000000000002",hidden:true};
  expect((await request("dtc","POST",payload)).status).toBe(400);
  expect((await request("amazon","POST",{...payload,hidden:"false"})).status).toBe(400);
  expect((await request("amazon","POST",{...payload,id:"sandbox:B0SB000001"})).status).toBe(400);
  writable.mockRejectedValueOnce(new Error("Read only"));
  expect((await request("amazon","POST",payload)).status).toBe(403);
  const rpc = vi.fn().mockResolvedValueOnce({data:true,error:null}).mockResolvedValueOnce({data:false,error:null});
  database.mockReturnValue({rpc});
  expect((await request("amazon","POST",{...payload,customer_id:99})).status).toBe(200);
  expect(rpc).toHaveBeenCalledWith("hommio_set_amazon_review_hidden",{p_customer:42,p_post:payload.id,p_hidden:true});
  expect((await request("amazon","POST",{...payload,hidden:false})).status).toBe(409);
});
