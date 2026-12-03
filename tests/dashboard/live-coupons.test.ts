import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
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
async function request(method: "GET" | "POST", channel: string, body?: object) {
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
  await handleLiveCoupons(req,res,endpoint,new URL("http://local"+endpoint+"?view=live&channel="+channel+"&customer_id=999"));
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
