import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { createClient } from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";
import { handleAdminCommunityApi } from "../../src/api/admin-community.js";

const { authorize, writable, database } = vi.hoisted(() => ({ authorize: vi.fn(), writable: vi.fn(), database: vi.fn() }));
vi.mock("../../src/api/tenant-context.js", () => ({ getRequestCustomerId: authorize, assertRequestCanWriteConfig: writable }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: database }));

const path = "/api/admin/community";
const tables = {
  hommio_community_discovery_run: [{ customer_id: 42, channel: "dtc", criteria_revision: 1, status: "completed", inserted_count: 1 }],
  hommio_community_setting: [
    { customer_id: 42, channel: "dtc", enabled: true, sync_enabled: false, mode: "custom", sources: ["instagram"], tags: ["almond"], discovery_revision: 1, discovery_criteria: { platforms: ["TikTok"], keywords: ["Protein bar"], hashtags: ["#MOSH"], accounts: ["@mosh"] } },
    { customer_id: 99, channel: "dtc", enabled: true, sync_enabled: false, mode: "default", sources: [], tags: [] },
  ],
  hommio_visible_community_post: [
    { customer_id: 42, channel: "dtc", id: "own-post", title: "From the test catalog", product_title: "Almond" },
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
beforeEach(() => {
  requests = [];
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
        const rows = rowsByTable[table].filter(row => url.searchParams.get("customer_id") === `eq.${row.customer_id}` &&
          url.searchParams.get("channel") === `eq.${row.channel}` &&
          (!url.searchParams.has("enabled") || ("enabled" in row && url.searchParams.get("enabled") === `eq.${row.enabled}`)) &&
          (!url.searchParams.has("mode") || ("mode" in row && url.searchParams.get("mode") === `eq.${row.mode}`)));
        if (init?.method === "PATCH") {
          for (const row of rows) Object.assign(row, JSON.parse(String(init.body)));
          return Response.json(rows[0] ?? null);
        }
        return Response.json(rows);
      },
    },
  }));
});

async function request(channel = "dtc", method = "GET", payload = {}) {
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
    new URL(`http://localhost${path}?view=live&channel=${channel}&customer_id=99`));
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
    { table: "hommio_community_discovery_run", method: "GET" },
  ]));
  expect(requests).toHaveLength(4);
  expect(response.body).toMatchObject({ discovery: { revision: 1, criteria: { platforms: ["TikTok"], accounts: ["@mosh"] }, run: { status: "completed", inserted_count: 1 } } });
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

it("saves an authorized Discovery revision for the session brand and queues only on explicit start", async () => {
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
  expect((await request("dtc", "POST", { action: "start-discovery", revision: 1, criteria: { ...criteria, platforms: [] } })).status).toBe(400);
});

it("makes Discovery the sole hosted DTC editor and connects it to persisted settings", () => {
  const source = readFileSync(new URL("../../docs/design/brand-hub-v1.1/community.js", import.meta.url), "utf8");
  expect(source).not.toContain("community-collection-settings");
  expect(source).toContain("save-discovery");
  expect(source).toContain("start-discovery");
});
