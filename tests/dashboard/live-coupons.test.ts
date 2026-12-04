import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { createClient } from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";
import { handleLiveCoupons } from "../../src/api/admin-coupons-live.js";

const mocks = vi.hoisted(() => ({
  identify: vi.fn(), database: vi.fn(), catalog: vi.fn(), campaigns: vi.fn(),
}));
vi.mock("../../src/api/tenant-context.js", () => ({requireCurrentCustomer:mocks.identify}));
vi.mock("../../src/clients/supabase.client.js", () => ({getSupabase:mocks.database}));
vi.mock("../../src/repositories/hommio-coupon.repo.js", async original => ({
  ...await original<typeof import("../../src/repositories/hommio-coupon.repo.js")>(),
  listCouponCatalog:mocks.catalog,
}));
vi.mock("../../src/repositories/coupon-campaign.repo.js", () => ({listCampaignsByCustomerId:mocks.campaigns}));

const coupon = {
  id:"10101010-1010-4010-8010-101010101010",channel:"dtc",externalId:"qa-actual-coupon",source:"shopify",
  title:"QA coupon",campaignId:"20202020-2020-4020-8020-202020202020",enabled:true,claimLimit:2,unlocks:[],
};
const endpoint="/api/admin/coupons";
async function request(method: "GET" | "POST", channel: string, body?: object, suffix = "") {
  const req=Object.assign(Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]),{
    method,headers:{"content-type":"application/json"},
  }) as unknown as IncomingMessage;
  let status=0;
  let data: unknown;
  const res={
    setHeader:vi.fn(),
    writeHead(value:number){status=value;},
    end(value:string){data=JSON.parse(value);},
  } as unknown as ServerResponse;
  await handleLiveCoupons(req,res,endpoint+suffix,new URL("http://local"+endpoint+suffix+"?view=live&channel="+channel+"&customer_id=999"));
  return {status,data};
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.identify.mockResolvedValue({customer:{id:824,status:1}});
  mocks.catalog.mockResolvedValue([
    coupon,{...coupon,id:"sample",externalId:"shopify-welcome",campaignId:null,title:"Example"},
  ]);
  mocks.campaigns.mockResolvedValue([{campaign_id:coupon.campaignId,status:"active",shopify_discount_node_id:null}]);
});

it("reads the signed-in brand's catalog without seeding it or reporting a local issuer as linked to Shopify", async()=>{
  const select=vi.fn();
  const query={select,eq:vi.fn(),not:vi.fn(),maybeSingle:vi.fn().mockResolvedValue({data:null,error:null})};
  select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  query.not.mockReturnValue(query);
  const from=vi.fn().mockReturnValue(query);
  mocks.database.mockReturnValue({from});
  const result=await request("GET","dtc");
  expect(result).toMatchObject({status:200,data:{source:"shopify",coupons:[{...coupon,shopifyLinked:false}]}});
  expect(mocks.catalog).toHaveBeenCalledWith(824,"dtc");
  expect(mocks.campaigns).toHaveBeenCalledWith(824);
  expect(from.mock.calls).toEqual([["customer_shopify_config"],["hommio_integration"]]);
});

it("updates only the signed-in brand's DTC Shopify row without altering its point threshold",async()=>{
  const update=vi.fn();
  const eq=vi.fn();
  const query={update,eq,select:vi.fn(),maybeSingle:vi.fn().mockResolvedValue({data:{id:coupon.id},error:null})};
  update.mockReturnValue(query);
  eq.mockReturnValue(query);
  query.select.mockReturnValue(query);
  const program={select:vi.fn(),eq:vi.fn(),maybeSingle:vi.fn().mockResolvedValue({data:null,error:null})};
  program.select.mockReturnValue(program);
  program.eq.mockReturnValue(program);
  mocks.database.mockReturnValue({from:(table:string)=>table==="hommio_integration" ? program : query});
  await expect(request("POST","dtc",{action:"save",id:coupon.id,enabled:false,claimLimit:0,customer_id:999,points:1}))
    .resolves.toMatchObject({status:200,data:{enabled:false,claimLimit:0}});
  expect(update).toHaveBeenCalledWith({enabled:false,claim_limit:0});
  expect(eq.mock.calls).toEqual([["id",coupon.id],["customer_id",824],["channel","dtc"],["source","shopify"]]);
});

it("rejects Amazon and read-only writes before accessing the catalog", async()=>{
  mocks.database.mockReturnValue({});
  await expect(request("POST","amazon",{action:"save"})).resolves.toMatchObject({status:405});
  mocks.identify.mockResolvedValue({customer:{id:824,status:2}});
  await expect(request("POST","dtc",{action:"save"})).resolves.toMatchObject({status:403});
  expect(mocks.catalog).not.toHaveBeenCalled();
});

it("imports Excel into the FC code pool and DTC catalog as the authenticated brand, without Shopify", async () => {
  const campaignId = "0db96ae6-b6cc-446d-aea7-a976da6211ed";
  let issuer: Record<string, unknown> | undefined;
  let codes: { code: string; campaign_id: string }[] = [];
  const calls: { table: string; method: string; body: any }[] = [];
  const client = createClient("http://local", "test-key", { global: { fetch: async (input, init) => {
    const url = new URL(String(input));
    const table = url.pathname.split("/").at(-1)!;
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    calls.push({ table, method, body });
    if (method === "GET") {
      expect(url.searchParams.get("customer_id")).toBe("eq.824");
      return Response.json(table === "fc_coupon_campaign" ? [{ ...issuer, campaign_id: campaignId }] : codes);
    }
    if (table === "fc_coupon_campaign") [issuer] = body;
    if (table === "fc_coupon_code") codes = body;
    return new Response(null, { status: 201 });
  } } });
  mocks.database.mockReturnValue(client);
  const row = { name:"Independent workbook reward", code:"WORKBOOK20", inventory:20, expires:"2099-01-30" };
  await expect(request("POST", "dtc", { rows:[row], customerId:999 }, "/imports/excel"))
    .resolves.toEqual({ status:200, data:{ imported:1 } });
  expect(calls.filter(call => call.method === "POST").map(call => call.table))
    .toEqual(["fc_coupon_campaign", "fc_coupon_code", "hommio_coupon"]);
  expect(issuer).toMatchObject({ customer_id:824, status:"draft", distribution_mode:"shared_code" });
  expect(codes[0]).toMatchObject({ code:"WORKBOOK20", campaign_id:campaignId, usage_mode:"shared" });
  expect(calls.at(-1)?.body[0]).toMatchObject({ customer_id:824, channel:"dtc", enabled:false, claim_limit:20, campaign_id:campaignId });
});
