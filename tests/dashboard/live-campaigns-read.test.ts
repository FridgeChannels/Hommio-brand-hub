import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { handleAdminCampaignsApi } from "../../src/api/admin-campaigns.js";

const mocks = vi.hoisted(() => ({ identify: vi.fn(), authorizeWrite: vi.fn(), db: vi.fn() }));
vi.mock("../../src/api/tenant-context.js", () => ({ getRequestCustomerId: mocks.identify, assertRequestCanWriteConfig: mocks.authorizeWrite }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: mocks.db }));

it("reads saved campaigns on the shared schema before draft metadata has been installed", async () => {
  const requests: URL[] = [];
  mocks.identify.mockResolvedValue(824);
  mocks.db.mockReturnValue(createClient("https://testing.supabase.co", "test", {
    global: { fetch: async (input) => {
      const url = new URL(String(input));
      requests.push(url);
      if (url.searchParams.get("customer_id") !== "eq.824") return Response.json([]);
      if (url.pathname.endsWith("/hommio_campaign")) {
        if (url.searchParams.get("select")?.includes("draft_payload")) {
          return Response.json({ code: "42703", message: "column hommio_campaign.draft_payload does not exist" }, { status: 400 });
        }
        return Response.json([
          { id: "qa-campaign", channel: "dtc", name: "QA offer", status: "published", priority: 3, starts_at: "2026-12-03", ends_at: "2026-12-04" },
        ]);
      }
      if (url.pathname.endsWith("/hommio_audience_rule")) return Response.json([
        { owner_id: "qa-campaign", kind: "dimension", dimension_key: "shopping_ingredient", value: "coffee" },
      ]);
      return Response.json([]);
    } },
  }));
  let status = 0;
  let payload: unknown;
  const response = { writeHead(code: number) { status = code; }, end(value: string) { payload = JSON.parse(value); } } as unknown as ServerResponse;
  const path = "/api/admin/campaigns";
  await handleAdminCampaignsApi({ method: "GET" } as IncomingMessage, response, path,
    new URL(`http://localhost${path}?channel=dtc&customer_id=999`));
  expect(status).toBe(200);
  expect(payload).toMatchObject({ campaigns: [{
    id: "qa-campaign", name: "QA offer", status: "published", audience: [
      { kind: "dimension", dimensionKey: "shopping_ingredient", value: "coffee" },
    ],
  }] });
  expect(requests.every(url => url.searchParams.get("customer_id") === "eq.824")).toBe(true);
});

const endpoint = "/api/admin/campaigns";
async function getLiveCampaigns(path: string, method = "GET", body?: unknown) {
  const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), { method });
  let status = 0;
  let payload: unknown;
  const response = {
    setHeader: vi.fn(),
    writeHead(code: number) { status = code; },
    end(value: string) { payload = JSON.parse(value); },
  } as unknown as ServerResponse;
  await handleAdminCampaignsApi(req as unknown as IncomingMessage, response, path,
    new URL(`http://localhost${path}?view=live&channel=dtc&customer_id=999`));
  return { status, payload };
}

it("uses the authenticated brand and selected channel for the list and atomic status changes", async () => {
  const id = "22345678-1234-4234-8234-123456789000";
  const rpc = vi.fn((name: string) => Promise.resolve({ data: name.endsWith("_list") ?
    [{ id, name: "QA Campaign", status: "published", revision: 4 }] : { id, status: "paused", revision: 5 }, error: null }));
  mocks.identify.mockResolvedValue(824);
  mocks.authorizeWrite.mockResolvedValue(undefined);
  mocks.db.mockReturnValue({rpc});
  await expect(getLiveCampaigns(endpoint)).resolves.toMatchObject({
    status: 200, payload: {channel:"dtc",campaigns:[{id,revision:4}]},
  });
  expect(rpc).toHaveBeenCalledWith("hommio_campaign_v11_list",{p_customer:824,p_channel:"dtc"});
  await expect(getLiveCampaigns(endpoint,"POST",{id,revision:4,action:"pause",customer_id:999,channel:"amazon"})).resolves.toEqual({
    status: 200, payload: {id,status:"paused",revision:5},
  });
  expect(rpc).toHaveBeenLastCalledWith("hommio_change_campaign",{
    p_customer:824,p_channel:"dtc",p_id:id,p_revision:4,p_action:"pause",p_data:{},
  });
  expect(mocks.authorizeWrite).toHaveBeenCalled();
});

it("does not read Campaigns before authenticating the session", async () => {
  mocks.identify.mockRejectedValueOnce(new Error("Unauthorized"));
  const calls = mocks.db.mock.calls.length;
  await expect(getLiveCampaigns(endpoint)).resolves.toMatchObject({status:401});
  expect(mocks.db).toHaveBeenCalledTimes(calls);
});
