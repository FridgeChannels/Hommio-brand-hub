import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { handleAdminCampaignsApi } from "../../src/api/admin-campaigns.js";
import { handleConsumerCards } from "../../src/api/consumer-cards.js";

const mocks = vi.hoisted(() => ({ identify: vi.fn(), authorizeWrite: vi.fn(), db: vi.fn(), card: vi.fn(), prepareBanner: vi.fn(),
  outbound:vi.fn(async () => (url:unknown) => url) }));
// The publishing fixtures represent a brand with a current Klaviyo grant.
vi.mock("../../src/repositories/customer-klaviyo-config.repo.js", () => ({
  getKlaviyoConfigByCustomerId: async () => ({oauth_token_ref:"qa-grant", scopes:"profiles:write events:write"}),
}));
vi.mock("../../src/clients/secrets.client.js", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/clients/secrets.client.js")>(),
  hasSecret: async (ref: string) => ref === "qa-grant",
}));
vi.mock("../../src/api/tenant-context.js", () => ({ getRequestCustomerId: mocks.identify, assertRequestCanWriteConfig: mocks.authorizeWrite }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: mocks.db }));
vi.mock("../../src/services/campaign-banner.service.js", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/services/campaign-banner.service.js")>(),
  prepareCampaignBanner: mocks.prepareBanner,
}));
vi.mock("../../src/api/registered-card.js", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/api/registered-card.js")>(), cardContext: mocks.card,
}));
vi.mock("../../src/api/card-outbound.js", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/api/card-outbound.js")>(),
  cardOutbound: async (card: unknown) => mocks.outbound(card) ?? ((url: unknown) => url),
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

it("rejects duplicate Banner audience names in the current brand and channel on save and publish", async () => {
  const first = "87000000-0000-4000-8000-000000000001";
  const second = "87000000-0000-4000-8000-000000000002";
  const group = "87000000-0000-4000-8000-000000000003";
  const url = "https://testing.supabase.co";
  const writes: string[] = [];
  const db = createClient(url, "test", { global: { fetch: async (input) => {
    const request = new URL(String(input));
    if (request.pathname.endsWith("/hommio_campaign")) {
      expect(request.searchParams.get("customer_id")).toBe("eq.824");
      const rows = request.searchParams.get("channel") === "eq.dtc"
        ? [{id:first,draft_groups:[{name:"  Early Access  "}],sn_groups:[{name:"Live audience"}]}] : [];
      return Response.json(rows);
    }
    writes.push(request.pathname);
    return Response.json({id:second});
  } } });
  mocks.identify.mockResolvedValue(824);
  mocks.authorizeWrite.mockResolvedValue(undefined);
  mocks.db.mockReturnValue(db);
  const data = {priority:3,audienceMode:"groups",audienceVersion:"sn-v1",audienceGroups:[{id:group,name:"early access"}]};
  const rejected = {status:409,payload:{error:"This audience name is already in use. Enter a different name.",
    code:"banner_audience_name_taken",audienceGroupId:group}};
  for (const action of ["draft", "publish"]) {
    await expect(getLiveCampaigns(endpoint,"POST",{id:second,revision:1,action,data})).resolves.toEqual(rejected);
  }
  expect(writes).toHaveLength(0);
  await expect(getLiveCampaigns(endpoint,"POST",{id:second,revision:1,action:"draft",
    data:{...data,audienceGroups:[{id:group,name:"live audience"}]}})).resolves.toEqual(rejected);
  await expect(getLiveCampaigns(endpoint,"POST",{id:second,revision:1,action:"draft",
    data:{...data,audienceGroups:[{name:"Test audience"},{id:group,name:"test audience"}]}})).resolves.toEqual(rejected);
  expect(writes).toHaveLength(0);
  await expect(getLiveCampaigns(endpoint,"POST",{id:first,revision:1,action:"draft",data})).resolves.toMatchObject({status:200});
  await expect(getLiveCampaigns(endpoint,"POST",{id:second,revision:1,action:"publish",data},"",{},"amazon")).resolves.toMatchObject({status:200});
  expect(writes).toHaveLength(2);

});

it.each(["published","ended"])("publishes a creative edit without renaming an existing %s audience", async status => {
  const id = "87000000-0000-4000-8000-000000000011";
  const other = "87000000-0000-4000-8000-000000000012";
  const group = {id:"87000000-0000-4000-8000-000000000013",name:"Audience 1"};
  const reads: string[] = [];
  const writes: unknown[] = [];
  const db = createClient("https://testing.supabase.co", "test", {global:{fetch:async (input, init) => {
    const request = new URL(String(input));
    if(request.pathname.endsWith("/hommio_campaign")) {
      const columns = request.searchParams.get("select") ?? "";
      reads.push(columns);
      if(columns.split(",").includes("audience_groups")) return Response.json({
        code:"42703",message:"column hommio_campaign.audience_groups does not exist",
      },{status:400});
      return Response.json([{id,status,sn_groups:[group]},
        {id:other,status:"published",sn_groups:[{name:"audience 1"},{name:"Spring group"}]}]);
    }
    writes.push(JSON.parse(String(init?.body)));
    return Response.json({id,status:"published",revision:8});
  }}});
  mocks.identify.mockResolvedValue(824);
  mocks.authorizeWrite.mockResolvedValue(undefined);
  mocks.db.mockReturnValue(db);
  const data = {...(status==="ended" && {editEnded:true}),priority:3,audienceMode:"groups",audienceVersion:"sn-v1",audienceGroups:[group],banner:{ctaLabel:"Shop now"}};
  const publish = (audienceGroups: unknown[]) => getLiveCampaigns(endpoint,"POST",{action:"publish",id,revision:7,data:{...data,audienceGroups}});
  await expect(publish([group])).resolves.toMatchObject({status:200,payload:{id,status:"published"}});
  expect(reads).toHaveLength(2);
  await expect(publish([{...group,name:"spring GROUP"}])).resolves.toMatchObject({status:409,payload:{audienceGroupId:group.id}});
  await expect(publish([group,{...group,id:"additional-group"}])).resolves.toMatchObject({status:409,payload:{audienceGroupId:"additional-group"}});
  expect(writes).toEqual([{p_customer:824,p_channel:"dtc",p_action:"publish",p_id:id,p_revision:7,p_data:data}]);
});

it("keeps draft activity links and verifies every group destination against card delivery before publication", async () => {
  const good="https://brand.example/events/summer", blocked="https://unverified.example/activity";
  const rpc=vi.fn().mockResolvedValue({data:{id:"saved"},error:null});
  mocks.identify.mockResolvedValue(824);
  mocks.authorizeWrite.mockResolvedValue(undefined);
  mocks.db.mockReturnValue({rpc});
  mocks.outbound.mockResolvedValueOnce(url=>url===good?good:null);
  const data={priority:3,audienceMode:"groups",audienceVersion:"sn-v1",banner:{destinationType:"activity",url:good},
    audienceGroups:[{experience:{destinationType:"activity",url:blocked}}]};
  expect((await getLiveCampaigns(endpoint,"POST",{action:"draft",data})).status).toBe(200);
  const publish=await getLiveCampaigns(endpoint,"POST",{action:"publish",data});
  expect(publish.status).toBe(400);
  expect(publish.payload).toEqual({error:expect.stringContaining(blocked)});
  expect(rpc).toHaveBeenCalledTimes(1);
  data.audienceGroups[0].experience.url=good;
  expect((await getLiveCampaigns(endpoint,"POST",{action:"publish",data})).status).toBe(200);
});

it("rejects manually supplied card numbers in the Engagement preview", async () => {
  mocks.identify.mockResolvedValue(824);
  mocks.db.mockReturnValue({});
  mocks.card.mockClear();
  await expect(getLiveCampaigns(endpoint + "/experience-preview", "POST", { mode: "sn", sn: "PREVIEW-QA-CARD" }))
    .resolves.toMatchObject({ status: 400 });
  expect(mocks.card).not.toHaveBeenCalled();
});

it("opens a draft preview with a temporary read-only consumer card", async () => {
  mocks.identify.mockResolvedValue(824);
  mocks.db.mockReturnValue({});
  const created = await getLiveCampaigns(endpoint + "/experience-preview", "POST", {
    mode: "draft", brand: "Preview Brand", banner: { title: "Draft creative", ctaLabel: "See the range", imageUrl: "https://example.test/draft.webp" },
  });
  expect(created).toMatchObject({ status: 200, payload: { path: expect.stringMatching(/^\/p\/PREVIEW-HUB-/) } });
  const path = (created.payload as { path: string }).path;
  await expect(readConsumerPreview(path)).resolves.toMatchObject({ status: 200, payload: { brand: "Preview Brand", banners: [{ title: "Draft creative", ctaLabel: "See the range" }] } });
  await expect(readConsumerPreview(path + "/shopping", "POST")).resolves.toMatchObject({ status: 403 });
  await expect(readConsumerPreview(path + "/events", "POST")).resolves.toMatchObject({ status: 204 });
  mocks.identify.mockResolvedValue(999);
  await expect(readConsumerPreview(path)).resolves.toMatchObject({ status: 404 });
});

async function readConsumerPreview(path: string, method = "GET") {
  let status = 0;
  let payload: unknown;
  const res = { setHeader: vi.fn(), writeHead(code: number) { status = code; }, end(data?: string) { if (data) payload = JSON.parse(data); } };
  await handleConsumerCards({ method, headers: { "content-type": "application/json" } } as IncomingMessage,
    res as unknown as ServerResponse, new URL("http://localhost" + path.replace("/p/", "/api/consumer/cards/")));
  return { status, payload };
}

it("uses only an in-scope registered card assigned to the selected published group", async () => {
  const campaignId = "8a000000-0000-4000-8000-000000000001";
  const groupId = "8a000000-0000-4000-8000-000000000002";
  const cutoff = new Date().toISOString();
  const banners = Array.from({ length: 6 }, (_, index) => ({ title: `Assigned offer ${index + 1}`, url: "https://example.test/offer" }));
  const database = createClient("https://testing.supabase.co", "test", { global: { fetch: async (input, init) => {
    const url = new URL(String(input));
    const table = url.pathname.split("/").pop();
    const filter = url.searchParams;
    if (table === "hommio_home") {
      expect(JSON.parse(String(init?.body))).toEqual({ p_sn: "CARD-CORRECT" });
      return Response.json({ brand: "Test Brand", channel: "dtc", banners, products: [] });
    }
    expect(filter.get("customer_id")).toBe("eq.824");
    expect(filter.get("channel")).toBe("eq.dtc");
    if (table === "hommio_campaign") {
      expect(filter.get("id")).toBe("eq." + campaignId);
      expect(filter.get("status")).toBe("eq.published");
      return Response.json([{ audience_summary: { previewedAt: cutoff }, audience_groups: [{ id: groupId }],
        starts_at: new Date(Date.now() - 60_000).toISOString(), ends_at: new Date(Date.now() + 60_000).toISOString() }]);
    }
    expect(table).toBe("hommio_audience_assignment");
    expect(filter.get("group_id")).toBe("eq." + groupId);
    expect(filter.get("household.revoked_at")).toBe("is.null");
    expect(filter.get("household.eligible_since")).toBe("lte." + cutoff);
    return Response.json([{ household: { sn: "CARD-WRONG-CHANNEL" } }, { household: { sn: "CARD-CORRECT" } }]);
  } } });
  mocks.identify.mockResolvedValue(824);
  mocks.db.mockReturnValue(database);
  mocks.card.mockImplementation(async sn => ({ sn, customer_id: 824, channel: sn === "CARD-CORRECT" ? "dtc" : "amazon" }));
  const created = await getLiveCampaigns(endpoint + "/experience-preview", "POST", { mode: "audience", campaignId, groupId });
  expect(created).toMatchObject({ status: 200, payload: { path: expect.stringMatching(/^\/p\/PREVIEW-HUB-/) } });
  expect(JSON.stringify(created)).not.toContain("CARD-CORRECT");
  const preview = await readConsumerPreview((created.payload as { path: string }).path);
  expect(preview).toMatchObject({ status: 200, payload: { banners: banners.slice(0, 5).map(banner => ({ title: banner.title, url: null })) } });
});
async function getLiveCampaigns(path: string, method = "GET", body?: unknown, query = "",
  headers: IncomingMessage["headers"] = {}, channel = "dtc") {
  const req = Object.assign(Readable.from(body === undefined ? [] : [Buffer.from(JSON.stringify(body))]), { method, headers });
  let status = 0;
  let payload: unknown;
  const response = {
    setHeader: vi.fn(),
    writeHead(code: number) { status = code; },
    end(value: string) { payload = JSON.parse(value); },
  } as unknown as ServerResponse;
  await handleAdminCampaignsApi(req as unknown as IncomingMessage, response, path,
    new URL(`http://localhost${path}?view=live&channel=${channel}&customer_id=999${query}`));
  return { status, payload };
}

it("reports registered Audience option timeouts as a loading error", async () => {
  mocks.identify.mockResolvedValue(826);
  const rpc = vi.fn().mockResolvedValue({ error: { code: "57014", message: "canceling statement due to statement timeout" } });
  mocks.db.mockReturnValue({ rpc });
  await expect(getLiveCampaigns(endpoint + "/audience","GET",undefined,"&source=sn&scope=groups"))
    .resolves.toEqual({ status: 503, payload: { error: "Loading audience options took too long. Try again." } });
  expect(rpc).toHaveBeenCalledExactlyOnceWith("hommio_sn_group_editor",{p_customer:826,p_channel:"dtc"});
});

it("keeps one brand-owned Default Banner and preserves the published image if replacing it fails", async () => {
  const rows = new Map<string, { id: string; customer_id: number; payload: { imageUrl: string } }>();
  let failWrite = false;
  mocks.identify.mockResolvedValue(824);
  mocks.authorizeWrite.mockResolvedValue(undefined);
  mocks.db.mockReturnValue(createClient("https://testing.supabase.co", "test", {
    global: { fetch: async (input, init) => {
      const url = new URL(String(input));
      if (!url.pathname.endsWith("/hommio_content_block")) return Response.json([]);
      if (init?.method !== "POST" && init?.method !== "PATCH") {
        return Response.json([...rows.values()].filter(row =>
          url.searchParams.get("id") === "eq." + row.id && url.searchParams.get("customer_id") === "eq." + row.customer_id));
      }
      if (failWrite) return Response.json({ code: "40001", message: "Write failed" }, { status: 500 });
      const body = JSON.parse(String(init.body));
      const row = init.method === "POST" ? body : { ...rows.get(url.searchParams.get("id")?.slice(3) ?? ""), ...body };
      if (init.method === "POST") {
        expect(url.searchParams.get("on_conflict")).toBe("id");
        expect(row).toMatchObject({ customer_id: 824, owner_type: "default", owner_id: row.id, block_type: "brand_default_banner" });
      }
      rows.set(row.id, row);
      return Response.json([{ id: row.id }], { status: 200 });
    } },
  }));
  const platform = "/api/consumer/banner-media/default-banner.webp";
  const replace = (image: string) => getLiveCampaigns(endpoint + "/default-banner", "POST", { image }, "",
    { "content-type": "application/json" });
  const read = () => getLiveCampaigns(endpoint, "GET", undefined, "&scope=banner-list");
  const shows = (imageUrl: string) => ({ status: 200, payload: { defaultBanner: { imageUrl } } });
  await expect(read()).resolves.toMatchObject(shows(platform));
  expect(rows.size).toBe(0);
  const first = "https://example.test/first.webp";
  const second = "https://example.test/second.webp";
  mocks.prepareBanner.mockResolvedValueOnce({ imageUrl: first }).mockResolvedValue({ imageUrl: second });
  await expect(replace("first")).resolves.toMatchObject(shows(first));
  failWrite = true;
  await expect(replace("second")).resolves.toMatchObject({ status: 503 });
  await expect(read()).resolves.toMatchObject(shows(first));
  failWrite = false;
  await expect(replace("second")).resolves.toMatchObject(shows(second));
  await expect(getLiveCampaigns(endpoint + "/default-banner", "DELETE")).resolves.toMatchObject({ status: 405 });
  await expect(read()).resolves.toMatchObject(shows(second));
  expect(rows.size).toBe(1);
  mocks.identify.mockResolvedValue(825);
  await expect(read()).resolves.toMatchObject(shows(platform));
});

it("saves shared Default Banner creative and independent channel destinations using one revision", async () => {
  let saved: Record<string, unknown> | undefined;
  const asset = "https://example.test/uploaded.webp";
  const platform = "/api/consumer/banner-media/default-banner.webp";
  const productId = "dcd5bde7-429e-442a-9243-5fcd37bdcbc0";
  mocks.identify.mockResolvedValue(824);
  mocks.authorizeWrite.mockResolvedValue(undefined);
  mocks.outbound.mockResolvedValue((value: unknown) => value);
  mocks.db.mockReturnValue(createClient("https://testing.supabase.co", "test", {
    global: { fetch: async (input, init) => {
      const url = new URL(String(input));
      const table = url.pathname.split("/").pop();
      const filters = url.searchParams;
      if (table === "hommio_campaign_banner_asset") {
        expect(filters.get("customer_id")).toBe("eq.824");
        expect(filters.get("channel")).toBe("eq.amazon");
        return Response.json(filters.get("image_url") === "eq." + asset ? [{ alt: "Confirmed upload" }] : []);
      }
      if (table === "hommio_product") {
        expect(filters.get("customer_id")).toBe("eq.824");
        expect(filters.get("channel")).toBe("eq.amazon");
        return Response.json([{ id: productId, url: "https://www.amazon.com/dp/B012345678" }]);
      }
      if (table !== "hommio_content_block") return Response.json([]);
      if (init?.method === "POST") {
        expect(filters.get("on_conflict")).toBe("id");
        expect(JSON.parse(String(init.body))).toMatchObject({ customer_id: 824, owner_type: "default" });
      } else if (init?.method === "PATCH") {
        expect(filters.get("payload")).toBe("eq." + JSON.stringify(saved));
      } else {
        return Response.json(saved ? [{ payload: saved }] : []);
      }
      saved = JSON.parse(String(init.body)).payload;
      return Response.json([{ id: "existing-default" }]);
    } },
  }));
  const path = endpoint + "/default-banner";
  const write = (body: unknown, channel = "dtc") => getLiveCampaigns(path,"POST",body,"",
    {"content-type":"application/json"},channel);
  const dtc = { updatedAt: null, imageUrl: platform, ctaLabel: "Learn more", destinationType: "activity", url: "https://example.test/welcome" };
  await expect(write(dtc)).resolves.toMatchObject({ status: 200, payload: { defaultBanner: {
    imageUrl: platform, ctaLabel: "Learn more", destinationType: "activity", url: dtc.url,
  } } });
  const edit = { updatedAt: saved?.updatedAt, imageUrl: asset, ctaLabel: "Explore now", destinationType: "product", productId };
  await expect(write({ ...edit, imageUrl: "https://example.test/unapproved.webp" },"amazon")).resolves.toMatchObject({ status: 400 });
  await expect(write(edit,"amazon")).resolves.toMatchObject({ status: 200, payload: { defaultBanner: {
    imageUrl: asset, ctaLabel: "Explore now", destinationType: "product", productId, alt: "Confirmed upload",
  } } });
  await expect(write(dtc)).resolves.toMatchObject({ status: 409 });
  await expect(getLiveCampaigns(path)).resolves.toMatchObject({ status: 200, payload: { defaultBanner: {
    imageUrl: asset, ctaLabel: "Explore now", url: dtc.url,
  } } });
});

it("ignores stale Banner coupons on read, save and publish without touching survey rewards", async () => {
  const destination = {destinationType:"activity",url:"https://example.test/sale"};
  const surveyReward = {surveyId:"survey",couponId:"independent"};
  const stale = {priority:3,audienceMode:"groups",audienceVersion:"sn-v1",surveyReward,
    audienceGroups:[{experience:{...destination,couponId:"expired",couponTitle:"Old",couponCaption:"Old"}}]};
  const clean = {...stale,audienceGroups:[{experience:destination}]};
  const rpc = vi.fn().mockResolvedValueOnce({data:[{...structuredClone(stale),draft:structuredClone(stale)}]})
    .mockResolvedValue({data:{id:"saved-campaign"},error:null});
  mocks.identify.mockResolvedValue(824);
  mocks.authorizeWrite.mockResolvedValue(undefined);
  mocks.db.mockReturnValue({rpc});
  expect((await getLiveCampaigns(endpoint)).payload).toEqual(expect.objectContaining({campaigns:[{...clean,draft:clean}]}));
  for (const action of ["draft","publish"]) {
    expect((await getLiveCampaigns(endpoint,"POST",{action,data:stale})).status).toBe(200);
    expect(rpc).toHaveBeenLastCalledWith("hommio_change_sn_campaign",expect.objectContaining({p_data:clean}));
  }
  expect((await getLiveCampaigns(endpoint+"/audience/coupons","GET",undefined,"&source=sn")).status).toBe(405);
  expect(rpc).toHaveBeenCalledTimes(3);
});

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

it("lists imported Creative products even when their purchase URL is missing", async () => {
  const ready = { id: "22345678-1234-4234-8234-123456789000", title: "Granola", image_url: null, url: "https://example.test/granola" };
  const missing = { id: "22345678-1234-4234-8234-123456789001", title: "Oats", image_url: "https://example.test/oats.png", url: null };
  const invalid = { id: "22345678-1234-4234-8234-123456789002", title: "Seeds", image_url: null, url: "http://example.test/seeds" };
  const requests: URL[] = [];
  mocks.identify.mockResolvedValue(824);
  mocks.db.mockReturnValue(createClient("https://testing.supabase.co", "test", {
    global: { fetch: async (input) => {
      const url = new URL(String(input));
      requests.push(url);
      return Response.json(url.searchParams.has("url") ? [ready] : [ready, missing, invalid]);
    } },
  }));
  await expect(getLiveCampaigns(endpoint + "/banner-products")).resolves.toEqual({ status: 200, payload: {
    products: [ready, missing, invalid].map(({ url, ...product }) => product),
  } });
  expect(requests).toHaveLength(1);
  expect(requests[0].pathname).toBe("/rest/v1/hommio_product");
  expect(requests[0].searchParams.get("customer_id")).toBe("eq.824");
  expect(requests[0].searchParams.get("channel")).toBe("eq.dtc");
  expect(requests[0].searchParams.get("or")).toContain("status.not.in.(draft,archived)");
  expect(requests[0].searchParams.has("url")).toBe(false);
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
  expect(requests[0].searchParams.get("select")).toContain("title,url");
  expect(requests[0].searchParams.get("customer_id")).toBe("eq.824");
  expect(requests[0].searchParams.get("channel")).toBe("eq.dtc");
  expect(requests[0].searchParams.get("id")).toBe("eq." + id);
  expect(requests[0].searchParams.get("or")).toContain("status.not.in.(draft,archived)");
  product = null;
  await expect(get()).resolves.toEqual({ status: 200, payload: { page: null } });
});

it("resolves the same Shopify product ID for Review and a registered card when the catalog has no URL", async () => {
  const id = "22345678-1234-4234-8234-123456789000";
  const shop = "qa-card.myshopify.com";
  const gid = "gid://shopify/Product/12345";
  const url = `https://${shop}/products/granola`;
  const row = { id, title: "QA granola", image_url: null, price: "12", url: null,
    external_id: gid, quikr_source: url, handle: "granola" };
  let returnedId = gid;
  let product: typeof row | null = row;
  mocks.identify.mockResolvedValue(824);
  mocks.card.mockResolvedValue({ sn: "CARD-SHOPIFY", customer_id: 824, channel: "dtc" });
  mocks.db.mockReturnValue(createClient("https://testing.supabase.co", "test", { global: { fetch: async input => {
    const request = new URL(String(input));
    expect(request.searchParams.get("customer_id")).toBe("eq.824");
    if (request.pathname.endsWith("/customer_shopify_config")) return Response.json([{ shop_domain: shop }]);
    expect(request.searchParams.get("channel")).toBe("eq.dtc");
    expect(request.searchParams.get("id")).toBe("eq." + id);
    return Response.json(product ? [product] : []);
  } } }));
  const fetchPublic = vi.fn(async (input: URL, init: RequestInit) => {
    expect(new URL(input).hostname).toBe(shop);
    expect(JSON.parse(String(init.body)).variables.id).toBe(gid);
    return Response.json({ data: { product: { id: returnedId, onlineStoreUrl: url } } });
  });
  vi.stubGlobal("fetch", fetchPublic);
  try {
    const query = "&productId=" + id;
    await expect(getLiveCampaigns(endpoint + "/banner-page", "GET", undefined, query))
      .resolves.toEqual({ status: 200, payload: { page: { title: row.title, url } } });
    const path = "/p/CARD-SHOPIFY/product?productId=" + id;
    await expect(readConsumerPreview(path)).resolves.toMatchObject({ status: 200,
      payload: { product: { id, url: null }, lookupStore: true } });
    expect(fetchPublic).toHaveBeenCalledTimes(1);
    await expect(readConsumerPreview(path + "&view=destination")).resolves.toEqual({ status: 200,
      payload: { product: { id, title: row.title, url, imageUrl: null, price: "12" } } });
    returnedId = "gid://shopify/Product/99999";
    await expect(readConsumerPreview(path + "&view=destination")).resolves.toMatchObject({ status: 200, payload: { product: { id, url: null } } });
    product = null;
    await expect(readConsumerPreview(path)).resolves.toMatchObject({ status: 404 });
  } finally {
    vi.unstubAllGlobals();
  }
});

it("uses the registered DTC card purchase policy for the Review product link", async () => {
  const id = "22345678-1234-4234-8234-123456789000";
  const { cardOutbound } = await vi.importActual<typeof import("../../src/api/card-outbound.js")>("../../src/api/card-outbound.js");
  let tag: string | null = null;
  let origin: string | null = null;
  const product = { title: "QA granola", url: "https://verified.example/products/bar?variant=12&discount=QA&utm_SOURCE=old#size" };
  mocks.identify.mockResolvedValue(824);
  mocks.outbound.mockImplementation(cardOutbound);
  mocks.db.mockReturnValue(createClient("https://testing.supabase.co", "test", {
    global: { fetch: async input => {
      const url = new URL(String(input));
      expect(url.searchParams.get("customer_id")).toBe("eq.824");
      if (url.pathname.endsWith("/hommio_product")) return Response.json([product]);
      if (url.pathname.endsWith("/hommio_tracking")) return Response.json([{ channel: "dtc", tag }]);
      if (url.pathname.endsWith("/hommio_channel_content")) return Response.json(origin ? [{ storefront_origin: origin }] : []);
      return Response.json([]);
    } },
  }));
  const read = () => getLiveCampaigns(endpoint + "/banner-page", "GET", undefined, "&productId=" + id);
  try {
    await expect(read()).resolves.toEqual({ status: 200, payload: { page: { title: product.title, url: null } } });
    origin = "https://verified.example";
    await expect(read()).resolves.toEqual({ status: 200, payload: { page: { title: product.title, url: null } } });
    tag = "utm_source=brand-qa&utm_medium=card";
    origin = "https://unrelated.example";
    await expect(read()).resolves.toEqual({ status: 200, payload: { page: { title: product.title, url: null } } });
    origin = "https://verified.example";
    await expect(read()).resolves.toEqual({ status: 200, payload: { page: {
      title: product.title, url: "https://verified.example/products/bar?variant=12&discount=QA&utm_source=brand-qa&utm_medium=card#size",
    } } });
  } finally {
    mocks.outbound.mockReset();
  }
});

it("serves the first five ordered Banner placements in Card Home and SN preview", async () => {
  const sn = "QA-PLACEMENTS";
  const banners = Array.from({ length: 6 }, (_, index) => ({
    title: "Banner " + (index + 1),
    ctaLabel: "Explore offer " + (index + 1),
    imageUrl: "https://example.test/banner.png",
    url: "https://example.test/activity",
  }));
  const ids = banners.map((_, index) => "campaign-" + index);
  const model = { brand: "Fixture", channel: "dtc", banners, campaignIds: ids, products: [] };
  const expected = banners.slice(0, 5).map(({title,ctaLabel}) => ({title,ctaLabel}));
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
  expect(rpc).toHaveBeenCalledWith("hommio_campaign_editor_rows",{p_customer:824,p_channel:"dtc",p_id:id});
  await expect(getLiveCampaigns(endpoint,"GET",undefined,"&id=bad")).resolves.toMatchObject({status:400});
});

it("trims the Banner CTA before saving and rejects labels the consumer cannot display in full", async () => {
  const rpc = vi.fn().mockResolvedValue({data:{id:"saved"},error:null});
  mocks.identify.mockResolvedValue(824);
  mocks.authorizeWrite.mockResolvedValue(undefined);
  mocks.db.mockReturnValue({rpc});
  const data = {priority:3,audienceMode:"all",banner:{ctaLabel:"  See the range  "}};
  expect((await getLiveCampaigns(endpoint,"POST",{action:"draft",data})).status).toBe(200);
  expect(rpc).toHaveBeenLastCalledWith("hommio_change_campaign",expect.objectContaining({
    p_data:{...data,banner:{ctaLabel:"See the range"}},
  }));
  data.banner.ctaLabel = " ";
  expect((await getLiveCampaigns(endpoint,"POST",{action:"draft",data})).status).toBe(200);
  expect(rpc).toHaveBeenLastCalledWith("hommio_change_campaign",expect.objectContaining({
    p_data:{...data,banner:{ctaLabel:"Shop now"}},
  }));
  data.banner.ctaLabel = "a".repeat(81);
  expect((await getLiveCampaigns(endpoint,"POST",{action:"draft",data})).status).toBe(400);
  expect(rpc).toHaveBeenCalledTimes(2);
});

it("routes Banner batch choices and estimates to separate tenant-scoped reads", async () => {
  mocks.identify.mockResolvedValue(826);
  const rpc = vi.fn().mockResolvedValue({ data: {}, error: null });
  mocks.db.mockReturnValue({ rpc });
  const scope = { p_customer: 826, p_channel: "dtc" };
  await getLiveCampaigns(endpoint + "/audience", "GET", undefined, "&source=sn&scope=batches");
  expect(rpc).toHaveBeenLastCalledWith("hommio_sn_audience_batches", scope);
  await getLiveCampaigns(endpoint + "/audience", "GET", undefined, "&source=sn&scope=estimate");
  expect(rpc).toHaveBeenLastCalledWith("hommio_banner_audience_options", scope);
  await getLiveCampaigns(endpoint + "/audience/preview", "POST", { groups: [], snapshot: 123 }, "&source=sn&mode=estimate");
  expect(rpc).toHaveBeenLastCalledWith("hommio_banner_audience_estimate", { ...scope, p_groups: [], p_snapshot: 123 });
  await getLiveCampaigns(endpoint + "/audience/preview", "POST", { groups: [] }, "&source=sn");
  expect(rpc).toHaveBeenLastCalledWith("hommio_sn_preview", { ...scope, p_groups: [] });
});

it("saves an incomplete product draft but blocks inaccessible group and default products before they go live", async () => {
  mocks.identify.mockResolvedValue(824);
  mocks.authorizeWrite.mockResolvedValue(undefined);
  const writes:string[]=[];
  mocks.db.mockReturnValue(createClient("https://testing.supabase.co","test",{global:{fetch:async(input,init)=>{
    const url=new URL(String(input));
    if(init?.method==="POST") {
      writes.push(url.pathname);
      return Response.json({id:"saved"});
    }
    return Response.json([]);
  }}}));
  const product={destinationType:"product",productId:"a63633ec-45a7-4a32-a996-ac676abcbaf4"};
  const data={priority:2,audienceMode:"groups",audienceVersion:"sn-v1",audienceGroups:[{experience:product}]};
  expect((await getLiveCampaigns(endpoint,"POST",{action:"draft",data})).status).toBe(200);
  const publish=await getLiveCampaigns(endpoint,"POST",{action:"publish",data});
  expect(publish.status).toBe(400);
  expect(publish.payload).toMatchObject({error:expect.stringMatching(/product/i)});
  expect(writes).toHaveLength(1);
  const body={...product,updatedAt:null,ctaLabel:"Shop",imageUrl:""};
  expect((await getLiveCampaigns(endpoint+"/default-banner","POST",body)).status).toBe(403);
  const direct=await getLiveCampaigns(endpoint+"/default-banner","POST",body,"",{"content-type":"application/json"});
  expect(direct.status).toBe(400);
});

it("stores an incomplete Default Banner draft separately, scoped to the brand, channel and live revision",async()=>{
  const current={updatedAt:"2026-12-01T00:00:00Z",imageUrl:"/api/consumer/banner-media/default-banner.webp",ctaLabel:"Live"};
  const saved=new Map<string,Record<string,unknown>>();
  mocks.identify.mockResolvedValue(824);
  mocks.authorizeWrite.mockResolvedValue(undefined);
  mocks.db.mockReturnValue(createClient("https://testing.supabase.co","test",{global:{fetch:async(input,init)=>{
    const url=new URL(String(input)),filters=url.searchParams;
    expect(url.pathname.endsWith("/hommio_content_block")).toBe(true);
    if(init?.method==="POST"){
      const row=JSON.parse(String(init.body));
      expect(row.customer_id).toBe(824);
      expect(row.block_type).toBe("brand_default_banner_draft");
      saved.set(row.id,row);
      return Response.json([row]);
    }
    expect(filters.get("customer_id")).toBe("eq.824");
    if(filters.get("block_type")==="eq.brand_default_banner")return Response.json([{payload:current}]);
    const match=saved.get(filters.get("id")?.slice(3)??"");
    return Response.json(match?[match]:[]);
  }}}));
  const path=endpoint+"/default-banner";
  const draft={...current,action:"draft",destinationType:"activity",url:"",ctaLabel:"Try coffee"};
  const headers={"content-type":"application/json"};
  expect((await getLiveCampaigns(path,"POST",draft,"",headers)).status).toBe(200);
  expect(saved.size).toBe(1);
  expect((await getLiveCampaigns(path,"GET",undefined,"&includeDraft=1")).payload).toMatchObject({
    defaultBanner:{ctaLabel:"Live"}, draft:{ctaLabel:"Try coffee",url:""}});
  expect((await getLiveCampaigns(path,"GET",undefined,"&includeDraft=1",{},"amazon")).payload).not.toHaveProperty("draft");
  current.updatedAt="2026-12-02T00:00:00Z";
  expect((await getLiveCampaigns(path,"GET",undefined,"&includeDraft=1")).payload).not.toHaveProperty("draft");
  expect((await getLiveCampaigns(path,"POST",draft,"",headers)).status).toBe(409);
});

it("loads the editor's saved, draft and inherited artwork concurrently and uses only a matching channel owner", async()=>{
  mocks.identify.mockResolvedValue(824);
  const started:string[]=[];
  let initialReads:string[]|undefined;
  mocks.db.mockReturnValue(createClient("https://testing.supabase.co","test",{global:{fetch:async(input)=>{
    const url=new URL(String(input)), group=url.searchParams.get("block_type") || "channels";
    started.push(group);
    await new Promise(resolve=>setTimeout(resolve,5));
    initialReads??=[...started];
    if(group==="channels")return Response.json([{id:"own"}]);
    if(group==="eq.hero")return Response.json([{owner_id:"other",payload:{imageUrl:"https://example.org/wrong.webp"}},
      {owner_id:"own",payload:{imageUrl:"https://example.org/correct.webp"}}]);
    return Response.json([]);
  }}}));
  const response=await getLiveCampaigns(endpoint+"/default-banner","GET",undefined,"&includeDraft=1");
  expect(response.payload).toMatchObject({defaultBanner:{imageUrl:"https://example.org/correct.webp"}});
  expect(initialReads).toEqual(expect.arrayContaining(["channels","eq.hero","eq.brand_default_banner","eq.brand_default_banner_draft"]));
});

it("rejects a product from the previous Shopify store on publish and rechecks saved products on resume",async()=>{
  const id="e525eab6-4feb-4e05-a639-16b927acf909";
  const productId="e525eab6-4feb-4e05-a639-16b927acf900";
  const banner={destinationType:"product",productId};
  const shop="coffee.myshopify.com";
  const origin="https://coffee.example";
  let source="https://old.myshopify.com/products/espresso";
  const writes:string[]=[];
  mocks.identify.mockResolvedValue(824);
  mocks.authorizeWrite.mockResolvedValue(undefined);
  const original=await vi.importActual<typeof import("../../src/api/card-outbound.js")>("../../src/api/card-outbound.js");
  mocks.outbound.mockImplementation(original.cardOutbound);
  mocks.db.mockReturnValue(createClient("https://testing.supabase.co","test",{global:{fetch:async(input,init)=>{
    const url=new URL(String(input)),table=url.pathname.split("/").pop()!;
    if(init?.method==="POST"){
      writes.push(table);
      return Response.json({id});
    }
    if(table==="customer_shopify_config")return Response.json([{shop_domain:shop}]);
    if(table==="hommio_channel_content")return Response.json([{storefront_shop_domain:shop,storefront_origin:origin}]);
    if(table==="hommio_tracking")return Response.json([{channel:"dtc",tag:"utm_source=coffee"}]);
    if(table==="hommio_campaign")return Response.json([{sn_groups:[]}]);
    if(table==="hommio_content_block")return Response.json([{payload:banner}]);
    if(table==="hommio_product")return Response.json([{id:productId,external_id:"gid://shopify/Product/3",title:"Coffee",url:origin+"/products/espresso",quikr_source:source}]);
    return Response.json([]);
  }}}));
  try{
    const publish=()=>getLiveCampaigns(endpoint,"POST",{action:"publish",id,revision:1,data:{priority:2,banner}});
    const resume=()=>getLiveCampaigns(endpoint,"POST",{action:"resume",id,revision:1});
    expect((await publish()).status).toBe(400);
    expect((await resume()).status).toBe(400);
    expect(writes).toEqual([]);
    source="https://"+shop+"/products/espresso";
    expect((await resume()).status).toBe(200);
  }finally{mocks.outbound.mockReset();}
});

it("writes a scoped batch of priorities through one authorized RPC and rejects invalid requests",async()=>{
  const rpc=vi.fn().mockResolvedValue({data:{updated:1},error:null});
  mocks.identify.mockResolvedValue(824);
  mocks.authorizeWrite.mockClear().mockResolvedValue(undefined);
  mocks.db.mockReturnValue({rpc});
  const entry={id:"87000000-0000-4000-8000-000000000001",revision:1,status:"Active",priority:5};
  const post=(changes:unknown[])=>getLiveCampaigns(endpoint,"POST",{action:"priorities",changes});
  expect((await post([entry])).status).toBe(200);
  expect(mocks.authorizeWrite).toHaveBeenCalledOnce();
  expect(rpc).toHaveBeenCalledWith("hommio_set_banner_priorities",{p_customer:824,p_channel:"dtc",p_changes:[entry]});
  for(const changes of [[],[entry,entry],[{...entry,status:"Ended"}],[{...entry,priority:6}],[{...entry,revision:null}]]){
    expect((await post(changes)).status).toBe(400);
  }
  expect(rpc).toHaveBeenCalledOnce();
  rpc.mockResolvedValueOnce({error:{code:"55000",message:"Refresh"}});
  expect((await post([entry])).status).toBe(409);
});

it("loads priority fields without content blocks, and basic edits without thumbnail bytes",async()=>{
  const id="87000000-0000-4000-8000-000000000001";
  const requests:URL[]=[];
  mocks.identify.mockResolvedValue(824);
  mocks.db.mockReturnValue(createClient("https://testing.supabase.co","test",{global:{fetch:async input=>{
    const path=new URL(String(input));requests.push(path);
    return Response.json([{id,status:"draft",revision:4,name:"Berry",priority:3,draftPriority:5,draftName:"Berry draft",draftMode:"all"}]);
  }}}));
  expect(await getLiveCampaigns(endpoint,"GET",undefined,"&scope=priority")).toMatchObject({
    status:200,payload:{campaigns:[{id,draft:{name:"Berry draft",priority:5}}]}
  });
  expect(requests[0].pathname).toMatch(/\/hommio_campaign$/);
  expect(requests[0].searchParams.get("customer_id")).toBe("eq.824");
  expect(requests[0].searchParams.get("channel")).toBe("eq.dtc");
  expect(requests[0].searchParams.get("select")).not.toMatch(/sn_groups|banner|audienceGroups/);
  await getLiveCampaigns(endpoint,"GET",undefined,"&id="+id+"&scope=basic");
  expect(requests[1].pathname).toMatch(/\/rpc\/hommio_campaign_v11_rows$/);
  expect(requests).toHaveLength(2);
});

it("retains older draft priorities when audienceMode is an empty string",async()=>{
  mocks.identify.mockResolvedValue(824);
  mocks.db.mockReturnValue(createClient("https://testing.supabase.co","test",{global:{fetch:async()=>Response.json([
    {status:"draft",name:"Old draft",priority:3,draftPriority:98,draftMode:"",draftName:"Old draft"},
    {status:"published",name:"Live",priority:2,draftPriority:null,draftMode:null,draftName:null},
  ])}}));
  expect((await getLiveCampaigns(endpoint,"GET",undefined,"&scope=priority")).payload).toMatchObject({
    campaigns:[{draft:{priority:98,audienceMode:""}},{draft:null}],
  });
});
