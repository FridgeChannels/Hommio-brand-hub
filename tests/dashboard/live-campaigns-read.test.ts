import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { handleAdminCampaignsApi } from "../../src/api/admin-campaigns.js";
import { handleConsumerCards } from "../../src/api/consumer-cards.js";

const mocks = vi.hoisted(() => ({ identify: vi.fn(), authorizeWrite: vi.fn(), db: vi.fn(), card: vi.fn() }));
vi.mock("../../src/api/tenant-context.js", () => ({ getRequestCustomerId: mocks.identify, assertRequestCanWriteConfig: mocks.authorizeWrite }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: mocks.db }));
vi.mock("../../src/api/registered-card.js", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/api/registered-card.js")>(), cardContext: mocks.card,
}));
vi.mock("../../src/api/card-outbound.js", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/api/card-outbound.js")>(),
  cardOutbound: async () => (url: unknown) => url,
}));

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
async function getLiveCampaigns(path: string, method = "GET", body?: unknown, query = "") {
  const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), { method, headers: {} });
  let status = 0;
  let payload: unknown;
  const response = {
    setHeader: vi.fn(),
    writeHead(code: number) { status = code; },
    end(value: string) { payload = JSON.parse(value); },
  } as unknown as ServerResponse;
  await handleAdminCampaignsApi(req as unknown as IncomingMessage, response, path,
    new URL(`http://localhost${path}?view=live&channel=dtc&customer_id=999${query}`));
  return { status, payload };
}

it("validates the five Banner priorities before saving or publishing", async () => {
  const rpc = vi.fn().mockResolvedValue({data:{id:"saved-campaign"},error:null});
  mocks.identify.mockResolvedValue(824);
  mocks.authorizeWrite.mockResolvedValue(undefined);
  mocks.db.mockReturnValue({rpc});
  for (const action of ["draft","publish"]) {
    for (const priority of [undefined,-3,0,6,97,2.5,"3"]) {
      await expect(getLiveCampaigns(endpoint,"POST",{action,data:{priority}})).resolves.toEqual({
        status:400,payload:{error:"Choose a priority from 1 to 5."},
      });
    }
  }
  expect(rpc).not.toHaveBeenCalled();
  await expect(getLiveCampaigns(endpoint,"POST",{action:"draft",data:{priority:1}})).resolves.toMatchObject({status:200});
  await expect(getLiveCampaigns(endpoint,"POST",{action:"publish",data:{priority:5,audienceMode:"groups"}})).resolves.toMatchObject({status:200});
  expect(rpc).toHaveBeenNthCalledWith(1,"hommio_change_campaign",expect.objectContaining({p_data:{priority:1}}));
  expect(rpc).toHaveBeenNthCalledWith(2,"hommio_change_group_campaign",expect.objectContaining({p_data:{priority:5,audienceMode:"groups"}}));
});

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

it("reads a Banner product page only from the selected brand and channel", async () => {
  const id = "22345678-1234-4234-8234-123456789000";
  const requests: URL[] = [];
  let product: { title: string; url: string } | null = { title: "QA granola", url: "https://example.test/qa-granola" };
  mocks.identify.mockResolvedValue(824);
  mocks.db.mockReturnValue(createClient("https://testing.supabase.co", "test", {
    global: { fetch: async (input) => {
      const url = new URL(String(input));
      requests.push(url);
      return Response.json(product ? [product] : []);
    } },
  }));
  const get = () => {
    const path = endpoint + "/banner-page";
    return getLiveCampaigns(path, "GET", undefined, "&productId=" + id);
  };
  await expect(get()).resolves.toEqual({ status: 200, payload: { page: product } });
  expect(requests[0].pathname).toBe("/rest/v1/hommio_product");
  expect(requests[0].searchParams.get("select")).toBe("title,url");
  expect(requests[0].searchParams.get("customer_id")).toBe("eq.824");
  expect(requests[0].searchParams.get("channel")).toBe("eq.dtc");
  expect(requests[0].searchParams.get("id")).toBe("eq." + id);
  expect(requests[0].searchParams.get("or")).toContain("status.not.in.(draft,archived)");
  product = null;
  await expect(get()).resolves.toEqual({ status: 200, payload: { page: null } });
});

it("serves the first five ordered Banner placements in Card Home and SN preview", async () => {
  const sn = "QA-PLACEMENTS";
  const banners = Array.from({ length: 6 }, (_, index) => ({
    title: "Banner " + (index + 1),
    imageUrl: "https://example.test/banner.png",
    url: "https://example.test/activity",
  }));
  const ids = banners.map((_, index) => "campaign-" + index);
  const model = { brand: "Fixture", channel: "dtc", banners, campaignIds: ids, products: [] };
  const expected = banners.slice(0, 5).map(banner => ({ title: banner.title }));
  const rpc = vi.fn().mockResolvedValue({ data: model, error: null });
  mocks.db.mockReturnValue({ rpc });
  mocks.identify.mockResolvedValue(824);
  mocks.card.mockResolvedValue({ sn, customer_id: 824, channel: "dtc" });
  const response = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
  await handleConsumerCards({ method: "GET", headers: {} } as IncomingMessage,
    response as unknown as ServerResponse, new URL("https://example.test/api/consumer/cards/" + sn));
  expect(response.writeHead.mock.calls[0]?.[0]).toBe(200);
  expect(JSON.parse(response.end.mock.calls[0]?.[0]).banners).toMatchObject(expected);
  const preview = await getLiveCampaigns(endpoint + "/preview", "POST", { sn });
  expect(preview).toMatchObject({
    status: 200, payload: { banners: expected.map((banner, index) => ({ ...banner, campaignId: ids[index] })) },
  });
  expect(rpc).toHaveBeenCalledWith("hommio_storefront_home", { p_sn: sn });
  expect(rpc).toHaveBeenCalledWith("hommio_home", { p_sn: sn });
});

it("does not infer the current customer's membership tier in an SN-only preview",async()=>{
  mocks.identify.mockResolvedValue(824);
  mocks.card.mockResolvedValue({sn:"TIER-QA",customer_id:824,channel:"dtc",toki:true});
  const rpc=vi.fn().mockResolvedValue({data:{brand:"QA",channel:"dtc",banners:[],campaignIds:[],products:[]},error:null});
  mocks.db.mockReturnValue({rpc});
  const preview=await getLiveCampaigns(endpoint+"/preview","POST",{sn:"TIER-QA",audienceMode:"conditions",
    audience:[{kind:"dimension",dimensionKey:"membership_tier",value:"VIP"}]});
  expect(preview).toMatchObject({status:200,payload:{personalAudience:true,draftMatches:null}});
});

it("reads only the opened Campaign when the Audience editor has its ID", async () => {
  const id = "22345678-1234-4234-8234-123456789000";
  const rpc = vi.fn().mockResolvedValue({data:[{id}],error:null});
  mocks.identify.mockResolvedValue(824);
  mocks.db.mockReturnValue({rpc});
  await expect(getLiveCampaigns(endpoint,"GET",undefined,"&id="+id)).resolves.toMatchObject({status:200,payload:{campaigns:[{id}],detailId:id}});
  expect(rpc).toHaveBeenCalledWith("hommio_campaign_v11_rows",{p_customer:824,p_channel:"dtc",p_id:id});
  await expect(getLiveCampaigns(endpoint,"GET",undefined,"&id=bad")).resolves.toMatchObject({status:400});
});
