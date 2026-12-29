import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { createClient } from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";
import { handleLiveCoupons } from "../../src/api/admin-coupons-live.js";
import { ShopifyCouponAuthorizationError } from "../../src/coupons/sync-campaigns-from-shopify.js";

const mocks = vi.hoisted(() => ({
  identify: vi.fn(), database: vi.fn(), catalog: vi.fn(), campaigns: vi.fn(), preview: vi.fn(), importSelected: vi.fn(),
  displays: vi.fn(), readByIds: vi.fn(), importSnapshot: vi.fn(),
}));
vi.mock("../../src/api/tenant-context.js", () => ({requireCurrentCustomer:mocks.identify}));
vi.mock("../../src/clients/supabase.client.js", () => ({getSupabase:mocks.database}));
vi.mock("../../src/repositories/hommio-coupon.repo.js", async original => ({
  ...await original<typeof import("../../src/repositories/hommio-coupon.repo.js")>(),
  listCouponCatalog:mocks.catalog,
  listShopifyCouponDisplays:mocks.displays,
  readShopifyImportSnapshot:mocks.importSnapshot,
}));
vi.mock("../../src/repositories/coupon-campaign.repo.js", () => ({
  listCampaignsByCustomerId:mocks.campaigns,
  listCouponDisplayCampaigns:mocks.campaigns,
}));
vi.mock("../../src/coupons/sync-campaigns-from-shopify.js", async original => ({
  ...await original<typeof import("../../src/coupons/sync-campaigns-from-shopify.js")>(),
  previewShopifyCodeDiscounts:mocks.preview,
  readShopifyCodeDiscountsByIds:mocks.readByIds,
  importSelectedShopifyCodeDiscounts:mocks.importSelected,
}));

const coupon = {
  id:"10101010-1010-4010-8010-101010101010",channel:"dtc",externalId:"qa-actual-coupon",source:"shopify",
  title:"QA coupon",campaignId:"20202020-2020-4020-8020-202020202020",enabled:true,claimLimit:2,unlocks:[],
};
const endpoint="/api/admin/coupons";
async function request(method: "GET" | "POST", channel: string, body?: object, suffix = "", query = "") {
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
  await handleLiveCoupons(req,res,endpoint+suffix,new URL("http://local"+endpoint+suffix+"?view=live&channel="+channel+"&customer_id=999"+query));
  return {status,data};
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.identify.mockResolvedValue({customer:{id:824,status:1}});
  mocks.displays.mockResolvedValue(new Map());
  mocks.importSnapshot.mockResolvedValue(null);
  mocks.catalog.mockResolvedValue([
    coupon,{...coupon,id:"sample",externalId:"shopify-welcome",campaignId:null,title:"Example"},
  ]);
  mocks.campaigns.mockResolvedValue([{campaign_id:coupon.campaignId,status:"active",shopify_discount_node_id:null}]);
});

it("returns an actionable authorization error separately from a temporary sync failure", async()=>{
  mocks.database.mockReturnValue(createClient("http://local","test-key",{global:{fetch:async () => Response.json(null)}}));
  mocks.preview.mockRejectedValueOnce(new ShopifyCouponAuthorizationError("saved-shop.myshopify.com"))
    .mockRejectedValueOnce(new Error("Vault resolve failed for internal-ref"));
  await expect(request("POST","dtc",{action:"refresh",afterReconnect:true},"/imports")).resolves.toMatchObject({status:409});
  expect(mocks.preview).not.toHaveBeenCalled();
  const refresh = () => request("POST","dtc",{action:"refresh"},"/imports");
  await expect(refresh()).resolves.toMatchObject({status:409,data:{code:"shopify_reauthorization_required",canReconnect:false}});
  await expect(refresh()).resolves.toEqual({status:503,data:{error:"Could not sync Shopify coupons. Use Sync coupons to retry."}});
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
  expect(mocks.displays).toHaveBeenCalledWith(824);
  expect(mocks.campaigns).toHaveBeenCalledWith(824);
  expect(from.mock.calls).toEqual([["customer_shopify_config"],["hommio_integration"]]);
});

it("sets direct and points rules, accepting campaign only as the previous state", async () => {
  const rpc = vi.fn().mockResolvedValue({data:true,error:null});
  const query = {select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),maybeSingle:vi.fn().mockResolvedValue({data:null,error:null})};
  mocks.database.mockReturnValue({from:vi.fn().mockReturnValue(query),rpc});
  const expected={mode:null,points:null,enabled:true};
  expect((await request("POST","dtc",{id:coupon.id,mode:"campaign",points:null,enabled:true,expected},"/claim-rule")).status).toBe(400);
  expect(rpc).not.toHaveBeenCalled();
  for(const [mode,points,previous] of [["direct",null,expected],["points",100,expected],["direct",null,{...expected,mode:"campaign"}]] as const){
    const expected=previous;
    const result=await request("POST","dtc",{id:coupon.id,mode,points,enabled:true,expected},"/claim-rule");
    expect(result.status).toBe(200);
    expect(rpc).toHaveBeenLastCalledWith("hommio_set_coupon_claim_rule",{p_customer:824,p_coupon:coupon.id,p_mode:mode,p_points:points,p_enabled:true,p_expected:expected});
  }
  expect((await request("POST","dtc",{id:coupon.id,mode:"points",points:0,enabled:true,expected},"/claim-rule")).status).toBe(400);
  expect(rpc).toHaveBeenCalledTimes(3);
  mocks.identify.mockResolvedValue({customer:{id:824,status:3}});
  expect((await request("POST","dtc",{id:coupon.id,mode:"direct",points:null,enabled:true,expected},"/claim-rule")).status).toBe(403);
});

it("returns the saved Shopify history for a Toki brand and gates historical imports", async () => {
  mocks.database.mockReturnValue(createClient("http://local", "test-key", { global: { fetch: async input => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("/hommio_integration")) return Response.json({ status: "ready", secret_ref:"stored-ref" });
    return Response.json(null);
  } } }));
  await expect(request("GET", "dtc")).resolves.toMatchObject({ status: 200, data: { source: "shopify", tokiBound: true,
    canWrite: false, coupons: [{ id: coupon.id, title: coupon.title }] } });
  await expect(request("POST", "dtc", { action: "import", ids: [] }, "/imports")).resolves.toMatchObject({ status: 409 });
  await expect(request("POST", "dtc", { rows: [] }, "/imports/excel")).resolves.toMatchObject({ status: 409 });
  expect(mocks.importSelected).not.toHaveBeenCalled();
});

it("reads aggregate usage by the authenticated brand and tolerates an unavailable count", async () => {
  const rpc = vi.fn().mockResolvedValueOnce({ data: [{ coupon_id: coupon.id, issued: 3, used: 1 }], error: null })
    .mockResolvedValueOnce({ data: null, error: { code: "PGRST202" } });
  mocks.database.mockReturnValue({ rpc });
  await expect(request("GET", "dtc", undefined, "/usage")).resolves.toEqual({ status: 200,
    data: { usage: { [coupon.id]: { issued: 3, used: 1 } } } });
  expect(rpc).toHaveBeenCalledWith("hommio_shopify_coupon_usage", { p_customer: 824 });
  await expect(request("GET", "dtc", undefined, "/usage")).resolves.toEqual({ status: 200, data: { usage: {} } });
});

it("keeps the Shopify history read-only even when Toki needs attention", async()=>{
  const shop="qa.myshopify.com";
  const connection={status:"ready",toki_shop_domain:shop,toki_provider_shop_id:"active-store",secret_ref:"internal-ref"};
  let provider={...connection,toki_reauthorization_required:false};
  mocks.database.mockReturnValue(createClient("http://local","test-key",{global:{fetch:async(input)=>{
    const url=new URL(String(input));
    expect(url.searchParams.get("customer_id")).toBe("eq.824");
    if(url.pathname.endsWith("/customer_shopify_config"))return Response.json({shop_domain:shop});
    if(url.pathname.endsWith("/hommio_integration")){
      return Response.json(url.searchParams.get("select")==="status"?{status:provider.status}:provider);
    }
    throw Error("The Coupons page should not load the Toki directory");
  }}}));
  const catalog=()=>request("GET","dtc");
  const expectBound=()=>expect(catalog()).resolves.toMatchObject({
    status:200,data:{source:"shopify",tokiBound:true,canWrite:false,coupons:[{id:coupon.id}]},
  });
  await expectBound();
  expect(JSON.stringify(await catalog())).not.toContain(connection.secret_ref);
  provider={...provider,toki_shop_domain:"different-shop.myshopify.com"};
  await expectBound();
  provider={...connection,toki_reauthorization_required:true};
  await expectBound();
  await expect(request("POST","dtc",{},"/toki-sync")).resolves.toMatchObject({
    status:409,data:{code:"toki_setup_required"},
  });
  await expect(request("GET","dtc",undefined,"/imports")).resolves.toMatchObject({status:409});
  provider={...connection,status:"disconnected",toki_reauthorization_required:false};
  await expect(catalog()).resolves.toMatchObject({status:200,data:{source:"shopify",tokiBound:false,canWrite:true}});
});

it("displays previously synchronized Shopify codes without using the discount title as its code", async()=>{
  const client = createClient("http://local", "test-key", {global:{fetch:async () => Response.json(null)}});
  mocks.database.mockReturnValue(client);
  mocks.campaigns.mockResolvedValue([{
    campaign_id:coupon.campaignId,shopify_discount_node_id:"gid://shopify/DiscountCodeNode/9001",
    discount_type:"free_shipping",synced_codes:[{code:"VERIFIED-SHOPIFY"}],local_codes:[{code:"NOT-A-SHOPIFY-CODE"}],
  }]);
  await expect(request("GET","dtc")).resolves.toMatchObject({status:200,data:{coupons:[{shopifyDisplay:{codes:["VERIFIED-SHOPIFY"]}}]}});
  mocks.campaigns.mockResolvedValue([{
    campaign_id:coupon.campaignId,shopify_discount_node_id:"gid://shopify/DiscountCodeNode/9001",
    discount_type:"free_shipping",synced_codes:[],local_codes:[{code:"NOT-A-SHOPIFY-CODE"}],
  }]);
  await expect(request("GET","dtc")).resolves.toMatchObject({status:200,data:{coupons:[{shopifyDisplay:{codes:[]}}]}});
});

it("hydrates only this brand's imported Shopify discounts with missing code data", async()=>{
  const missingId="gid://shopify/DiscountCodeNode/9001";
  const cachedId="gid://shopify/DiscountCodeNode/9002";
  const cachedCoupon={...coupon,id:"cached",externalId:cachedId};
  const cachedDisplay={codes:["CACHED"],hasMoreCodes:false,type:"Free shipping",classes:[],details:[]};
  const fetchedDisplay={...cachedDisplay,codes:["ACTUAL-SHOPIFY-CODE"]};
  const writes: unknown[]=[];
  mocks.database.mockReturnValue(createClient("http://local","test-key",{global:{fetch:async (input,init)=>{
    const path=new URL(String(input)).pathname;
    if(path.endsWith("/customer_shopify_config"))return Response.json({shop_domain:"qa.myshopify.com"});
    if(path.endsWith("/hommio_shopify_coupon_display")&&init?.method==="POST")writes.push(JSON.parse(String(init.body)));
    return Response.json(null);
  }}}));
  mocks.catalog.mockResolvedValue([{...coupon,externalId:missingId},cachedCoupon,{...coupon,id:"excel",externalId:"excel:unrelated"}]);
  mocks.displays.mockResolvedValue(new Map([[cachedCoupon.id,cachedDisplay]]));
  mocks.readByIds.mockResolvedValue(new Map([[missingId,{shopifyDisplay:fetchedDisplay}]]));
  await expect(request("GET","dtc")).resolves.toMatchObject({status:200,data:{needsShopifyCodes:true}});
  expect(mocks.readByIds).not.toHaveBeenCalled();
  await expect(request("GET","dtc",undefined,"/shopify-codes")).resolves.toMatchObject({status:200,data:{displays:{[coupon.id]:fetchedDisplay}}});
  expect(mocks.readByIds).toHaveBeenCalledExactlyOnceWith(824,[missingId]);
  expect(writes).toEqual([[{coupon_id:coupon.id,customer_id:824,display:fetchedDisplay}]]);
  mocks.displays.mockResolvedValue(new Map([[coupon.id,fetchedDisplay],[cachedCoupon.id,cachedDisplay]]));
  await expect(request("GET","dtc")).resolves.toMatchObject({status:200,data:{needsShopifyCodes:false,
    coupons:expect.arrayContaining([expect.objectContaining({id:coupon.id,shopifyDisplay:fetchedDisplay})])}});
  await expect(request("GET","dtc",undefined,"/shopify-codes")).resolves.toMatchObject({status:200,data:{displays:{}}});
  expect(mocks.readByIds).toHaveBeenCalledTimes(1);
});

it("keeps the coupon rules available when Shopify requires renewed authorization for missing codes", async()=>{
  mocks.database.mockReturnValue(createClient("http://local","test-key",{global:{fetch:async (input)=>
    Response.json(new URL(String(input)).pathname.endsWith("/customer_shopify_config")?{shop_domain:"qa.myshopify.com"}:null)}}));
  const id="gid://shopify/DiscountCodeNode/9001";
  mocks.catalog.mockResolvedValue([{...coupon,externalId:id}]);
  mocks.readByIds.mockRejectedValue(new ShopifyCouponAuthorizationError("qa.myshopify.com"));
  await expect(request("GET","dtc",undefined,"/shopify-codes")).resolves.toMatchObject({status:409,data:{code:"shopify_reauthorization_required"}});
  await expect(request("GET","dtc")).resolves.toMatchObject({status:200,data:{coupons:[{id:coupon.id}],needsShopifyCodes:true}});
});

it("rejects the previous save action for even a writable brand without altering its point threshold",async()=>{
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
    .resolves.toMatchObject({status:405});
  expect(update).not.toHaveBeenCalled();
  expect(mocks.catalog).not.toHaveBeenCalled();
});

it("persists Shopify display fields on confirmation without adding codes to the issuance pool", async () => {
  const id = "gid://shopify/DiscountCodeNode/9001";
  const shopifyDisplay = {codes:["FREE-SHIP"],hasMoreCodes:false,type:"Free shipping",classes:["Shipping discount"],details:["All customers"]};
  const campaign = {campaign_id:coupon.campaignId,shopify_discount_node_id:id};
  const snapshot = {title:coupon.title,status:"active",startsAt:null,endsAt:null,shopifyDisplay};
  const writes: {table:string; body:any}[] = [];
  const client = createClient("http://local", "test-key", {global:{fetch:async (input, init) => {
    const table = new URL(String(input)).pathname.split("/").at(-1)!;
    if (init?.method === "POST") {
      writes.push({table,body:JSON.parse(String(init.body))});
      return Response.json(1);
    }
    return Response.json(null);
  }}});
  mocks.database.mockReturnValue(client);
  mocks.importSelected.mockResolvedValue([{campaign,snapshot}]);
  await expect(request("POST", "dtc", {action:"import", ids:[id], publish:true}, "/imports")).resolves.toEqual({status:200,data:{imported:1}});
  expect(mocks.importSelected).toHaveBeenCalledWith(824,[id]);
  expect(writes).toEqual([{table:"hommio_import_shopify_coupons",body:{p_customer_id:824,
    p_coupons:[expect.objectContaining({external_id:id,shopify_display:shopifyDisplay,publish:true})],
  }}]);
  mocks.catalog.mockResolvedValue([{...coupon,externalId:id}]);
  mocks.displays.mockResolvedValue(new Map([[coupon.id,shopifyDisplay]]));
  await expect(request("GET", "dtc")).resolves.toMatchObject({status:200,data:{coupons:[{shopifyDisplay}]}});
});

it("rejects Amazon and read-only writes before accessing the catalog", async()=>{
  mocks.database.mockReturnValue({});
  await expect(request("POST","amazon",{action:"save"})).resolves.toMatchObject({status:405});
  mocks.identify.mockResolvedValue({customer:{id:824,status:2}});
  await expect(request("POST","dtc",{action:"save"})).resolves.toMatchObject({status:403});
  expect(mocks.catalog).not.toHaveBeenCalled();
});

it("rejects the removed coupon code drawer endpoint and its write actions", async()=>{
  mocks.database.mockReturnValue({});
  await expect(request("GET","dtc",undefined,"/codes",`&id=${coupon.id}`)).resolves.toMatchObject({status:405});
  await expect(request("POST","dtc",{action:"generate",id:coupon.id,count:1},"/codes")).resolves.toMatchObject({status:405});
  expect(mocks.catalog).not.toHaveBeenCalled();
});

it("refreshes dates, status and display together only for imported DTC Shopify discounts", async()=>{
  const importedId = "gid://shopify/DiscountCodeNode/9001";
  const unimportedId = "gid://shopify/DiscountCodeNode/9002";
  const shopifyDisplay = {codes:["WELCOME"],hasMoreCodes:false,type:"Amount off order",classes:["Order discount"],details:["10% off"]};
  const oldEnd="2026-12-08T08:29:35Z";
  const scoped = [{...coupon,externalId:importedId,status:"paused",endsAt:oldEnd},
    {...coupon,id:"excel",externalId:"excel:local"},{...coupon,id:"other",source:"amazon",channel:"amazon",externalId:unimportedId}];
  const writes: {url:URL;body:any}[] = [];
  const client = createClient("http://local", "test-key", {global:{fetch:async (input,init) => {
    if (init?.method === "POST") writes.push({url:new URL(String(input)),body:JSON.parse(String(init.body))});
    return Response.json(null);
  }}});
  mocks.database.mockReturnValue(client);
  mocks.catalog.mockResolvedValue(scoped);
  const extended={status:"active",shopifyStatus:"active",startsAt:"2026-12-04T01:30:32Z",endsAt:"2026-12-31T08:29:00Z",shopifyDisplay};
  const snapshots=new Map([[importedId,extended],[unimportedId,extended],["excel:local",extended]]);
  mocks.preview.mockResolvedValue(snapshots);
  mocks.displays.mockResolvedValue(new Map([[coupon.id,shopifyDisplay]]));
  await expect(request("POST","dtc",{action:"refresh"},"/imports")).resolves.toMatchObject({status:200,data:{campaigns:[
    {id:importedId,imported:true,shopifyDisplay},{id:unimportedId,imported:false,shopifyDisplay},{id:"excel:local",imported:false},
  ]}});
  expect(writes).toHaveLength(1);
  expect(writes[0].url.pathname).toBe("/rest/v1/rpc/hommio_refresh_shopify_coupons");
  expect(writes[0].body).toEqual({p_customer_id:824,p_coupons:[{coupon_id:coupon.id,external_id:importedId,
    starts_at:extended.startsAt,ends_at:extended.endsAt,status:"active",display:shopifyDisplay}]});
  mocks.preview.mockResolvedValue(new Map([[importedId,{...extended,status:"paused",shopifyStatus:"scheduled",endsAt:null}]]));
  await expect(request("POST","dtc",{action:"refresh"},"/imports")).resolves.toMatchObject({status:200,
    data:{campaigns:[{status:"scheduled",endsAt:null}]}});
  expect(writes[1].body.p_coupons).toMatchObject([{ends_at:null,status:"scheduled"}]);
  mocks.catalog.mockResolvedValue([{...scoped[0],status:"scheduled",startsAt:extended.startsAt,endsAt:null}]);
  mocks.campaigns.mockResolvedValue([{campaign_id:coupon.campaignId,shopify_discount_node_id:importedId,
    status:"paused",starts_at:extended.startsAt,ends_at:null}]);
  await expect(request("GET","dtc",undefined,"/imports")).resolves.toMatchObject({data:{
    campaigns:[{id:importedId,imported:true,status:"scheduled",endsAt:null}]}});
});

it("provides the same Shopify discount details and import status on open and refresh", async()=>{
  const id="gid://shopify/DiscountCodeNode/9001";
  const dates={startsAt:"2020-01-01T00:00:00Z",endsAt:null};
  const candidate={id,title:"Shopify candidate",status:"active",discountType:"fixed_amount",value:12.5,currencyCode:"CAD",
    ...dates,imported:true};
  const program={select:vi.fn(),eq:vi.fn(),maybeSingle:vi.fn().mockResolvedValue({data:null,error:null})};
  program.select.mockReturnValue(program);
  program.eq.mockReturnValue(program);
  const connection={select:vi.fn(),eq:vi.fn(),not:vi.fn(),maybeSingle:vi.fn().mockResolvedValue({data:{shop_domain:"qa.myshopify.com"},error:null})};
  connection.select.mockReturnValue(connection);
  connection.eq.mockReturnValue(connection);
  connection.not.mockReturnValue(connection);
  mocks.database.mockReturnValue({from:(table:string)=>table==="customer_shopify_config"?connection:program,
    rpc:vi.fn().mockResolvedValue({error:null})});
  mocks.catalog.mockResolvedValue([{...coupon,externalId:id}]);
  mocks.campaigns.mockResolvedValue([{
    campaign_id:coupon.campaignId,shopify_discount_node_id:id,shopify_discount_title:candidate.title,
    discount_type:candidate.discountType,value:candidate.value,currency_code:candidate.currencyCode,
    starts_at:dates.startsAt,ends_at:dates.endsAt,status:candidate.status,
  }]);
  mocks.preview.mockResolvedValue(new Map([[id,candidate]]));
  const expected={status:200,data:{campaigns:[candidate],canWrite:true,shopifyBound:true}};
  await expect(request("GET","dtc",undefined,"/imports")).resolves.toEqual(expected);
  expect(connection.eq.mock.calls).toEqual([["customer_id",824],["status","active"]]);
  expect(mocks.preview).not.toHaveBeenCalled();
  await expect(request("POST","dtc",{action:"refresh"},"/imports")).resolves.toEqual(expected);
  expect(mocks.preview).toHaveBeenCalledExactlyOnceWith(824,new Set([id]));
  connection.maybeSingle.mockResolvedValue({data:null,error:null});
  await expect(request("GET","dtc",undefined,"/imports")).resolves.toMatchObject({status:200,data:{shopifyBound:false}});
  program.maybeSingle.mockResolvedValue({data:{status:"ready",secret_ref:"stored-ref"},error:null});
  await expect(request("GET","dtc",undefined,"/imports")).resolves.toMatchObject({status:409});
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

it("allows Shopify catalog sync after Toki detachment without reopening new claims or unrelated imports", async () => {
  const shop = "qa.myshopify.com";
  const provider = {status:"ready",secret_ref:null,toki_reauthorization_required:true};
  mocks.database.mockReturnValue(createClient("http://local","test-key",{global:{fetch:async input=>{
    const url = new URL(String(input));
    if(url.pathname.endsWith("/hommio_integration") && url.searchParams.get("customer_id")==="eq.824")
      return Response.json([provider]);
    return Response.json([{shop_domain:shop}]);
  }}}));
  mocks.preview.mockResolvedValue(new Map([["gid://shopify/DiscountCodeNode/42",{title:"Tea offer"}]]));
  await expect(request("GET","dtc")).resolves.toMatchObject({status:200,data:{
    tokiBound:false,shopifyClaimsClosed:true,shop,canWrite:true,coupons:[{id:coupon.id}],
  }});
  await expect(request("GET","dtc",undefined,"/imports")).resolves.toMatchObject({status:200,data:{shopifyBound:true,canWrite:true}});
  expect(mocks.preview).not.toHaveBeenCalled();
  await expect(request("POST","dtc",{action:"refresh"},"/imports")).resolves.toMatchObject({status:200,data:{
    campaigns:[{title:"Tea offer",imported:false}],
  }});
  expect(mocks.preview).toHaveBeenCalledWith(824);
  expect(mocks.importSelected).not.toHaveBeenCalled();
  await expect(request("POST","dtc",{rows:[]},"/imports/excel")).resolves.toMatchObject({status:409});
  mocks.identify.mockResolvedValue({customer:{id:824,status:0}});
  await expect(request("POST","dtc",{action:"refresh"},"/imports")).resolves.toMatchObject({status:403});
  expect(mocks.preview).toHaveBeenCalledTimes(1);
});

it("explains coupon stock without exposing codes or counting other kinds of assignments", async()=>{
  const keys=["missing","expired","spent","disabled","wrong","shared","valid","mixed","paused","full","partial"];
  mocks.catalog.mockResolvedValue([...keys.map(id=>({...coupon,id,campaignId:id,claimLimit:id==="full"||id==="partial"?2:null})),
    {...coupon,id:"lost",campaignId:null,externalId:"no-match"}]);
  mocks.campaigns.mockResolvedValue(keys.map(id=>({campaign_id:id,status:id==="paused"?"paused":"active",
    distribution_mode:id==="shared"?"shared_code":"unique_pool"})));
  const rows=[
    ["expired","unique","available","2020-01-01T00:00:00Z"],["spent","unique","assigned"],["spent","unique","redeemed"],
    ["disabled","unique","disabled"],["wrong","shared","available"],["shared","shared","assigned"],
    ["valid","unique","expired"],["valid","unique","available"],["mixed","unique","disabled"],["mixed","unique","redeemed"],
    ["paused","unique","available"],["full","unique","available"],["partial","unique","available"]
  ].map(([campaign_id,usage_mode,status,expires_at])=>({campaign_id,usage_mode,status,expires_at:expires_at??null,code:"PRIVATE-REWARD"}));
  const reads:URL[]=[];
  mocks.database.mockReturnValue(createClient("http://local","test-key",{global:{fetch:async input=>{
    const url=new URL(String(input));reads.push(url);
    if(url.pathname.endsWith("/hommio_integration"))return Response.json(null);
    if(url.pathname.endsWith("/fc_coupon_assignment"))return Response.json([{campaign_id:"full"},{campaign_id:"full"},{campaign_id:"partial"}]);
    return Response.json(rows);
  }}}));
  const result=await request("GET","dtc",undefined,"/inventory");
  expect(result).toMatchObject({status:200,data:{
    counts:{expired:0,missing:0,spent:0,disabled:0,wrong:0,shared:1,valid:1,mixed:0},
    issues:{expired:"expired",missing:"missing",spent:"spent",disabled:"disabled",wrong:"mode",mixed:"unavailable",
      paused:"inactive",full:"limit",lost:"unlinked"}
  }});
  expect((result.data as {issues:object}).issues).not.toHaveProperty("partial");
  for(const url of reads){
    expect(url.searchParams.get("customer_id")).toBe("eq.824");
    expect(url.searchParams.get("select")?.split(",")).not.toContain("code");
    if(url.pathname.endsWith("/fc_coupon_assignment"))expect(url.searchParams.get("assignment_reason")).toBe("eq.hommio_points_unlock");
  }
  expect(JSON.stringify(result)).not.toContain("PRIVATE-REWARD");
});

it("reports an inventory read failure instead of inventing a zero count", async()=>{
  mocks.database.mockReturnValue(createClient("http://local","test-key",{global:{fetch:async input=>
    String(input).includes("hommio_integration")?Response.json(null):Response.json({message:"Unexpected database error",code:"42501"},{status:403})}}));
  const result=await request("GET","dtc",undefined,"/inventory");
  expect(result.status).toBeGreaterThanOrEqual(400);
  expect(result.data).not.toHaveProperty("counts");
});

it("passes verified Shopify inventory through both transactions, never trusting client codes or exposing the pool",async()=>{
  const id="gid://shopify/DiscountCodeNode/9001";
  const writes:any[]=[];
  mocks.database.mockReturnValue(createClient("http://local","test-key",{global:{fetch:async(_,init)=>{
    if(init?.method==="POST")writes.push(JSON.parse(String(init.body)));
    return Response.json(null);
  }}}));
  const inventory={limit:200,used:0,once:true,codes:[{code:"INTERNAL",id:"gid://shopify/DiscountRedeemCode/17",asyncUsageCount:0}]};
  const snapshot={title:"Current",shopifyStatus:"active",inventory};
  mocks.catalog.mockResolvedValue([{...coupon,externalId:id}]);
  mocks.preview.mockResolvedValue(new Map([[id,snapshot]]));
  mocks.importSelected.mockResolvedValue([{campaign:{campaign_id:coupon.campaignId,shopify_discount_node_id:id},snapshot}]);
  for (const action of ["refresh","import"]){
    const result=await request("POST","dtc",{action,ids:[id],inventory:{codes:["FAKE"]}},"/imports");
    expect(result.status).toBe(200);
    expect(JSON.stringify(result.data)).not.toContain("INTERNAL");
    expect(writes.at(-1)).toMatchObject({p_customer_id:824,p_coupons:[{external_id:id,inventory}]});
  }
  expect(mocks.preview).toHaveBeenCalledWith(824,new Set([id]));
});

it("counts every shared assignment for the Shopify cap, separately from point unlocks",async()=>{
  mocks.catalog.mockResolvedValue([{...coupon,claimLimit:null}]);
  mocks.campaigns.mockResolvedValue([{campaign_id:coupon.campaignId,status:"active",distribution_mode:"shared_code",shopify_usage_limit:2}]);
  mocks.database.mockReturnValue(createClient("http://local","test-key",{global:{fetch:async input=>{
    const url=new URL(String(input));
    if(url.pathname.endsWith("/fc_coupon_code"))return Response.json([{campaign_id:coupon.campaignId,status:"available",usage_mode:"shared"}]);
    if(url.pathname.endsWith("/fc_coupon_assignment")&&!url.searchParams.has("assignment_reason"))
      return Response.json(["survey","hommio_points_unlock"].map(assignment_reason=>({campaign_id:coupon.campaignId,assignment_reason})));
    return Response.json(null);
  }}}));
  expect(await request("GET","dtc",undefined,"/inventory")).toMatchObject({status:200,data:{issues:{[coupon.id]:"shopify_limit"}}});
});

it("tells merchants what was not synced and where to get help when this workspace cannot reconnect",async()=>{
  mocks.database.mockReturnValue(createClient("http://local","test-key",{global:{fetch:async()=>Response.json(null)}}));
  mocks.preview.mockRejectedValue(new ShopifyCouponAuthorizationError("saved-shop.myshopify.com"));
  const response=await request("POST","dtc",{action:"refresh"},"/imports");
  expect(response).toMatchObject({status:409,data:{canReconnect:false,error:expect.stringMatching(/not updated.*Hommio support/i)}});
});

it('reports a temporary candidate or Shopify binding read failure as retryable',async()=>{
  const connection={select:vi.fn(),eq:vi.fn(),not:vi.fn(),maybeSingle:vi.fn().mockResolvedValue({data:null,error:null})};
  connection.select.mockReturnValue(connection);
  connection.eq.mockReturnValue(connection);
  connection.not.mockReturnValue(connection);
  mocks.database.mockReturnValue({from:()=>connection});
  const timeout={code:'57014',message:'canceling statement due to statement timeout'};
  mocks.campaigns.mockRejectedValueOnce(timeout);
  await expect(request('GET','dtc',undefined,'/imports')).resolves.toMatchObject({status:503});
  connection.maybeSingle.mockResolvedValueOnce({data:null,error:null}).mockResolvedValueOnce({data:null,error:timeout});
  await expect(request('GET','dtc',undefined,'/imports')).resolves.toMatchObject({status:503});
  expect(mocks.preview).not.toHaveBeenCalled();
});

it("opens Shopify imports from one authenticated saved snapshot without querying the legacy directory", async () => {
  const id = "gid://shopify/DiscountCodeNode/9001";
  const display = {codes:["SAVED-SHIP"],hasMoreCodes:false,type:"Free shipping",classes:[],details:[]};
  mocks.importSnapshot.mockResolvedValue({shopifyBound:true,tokiBound:false,rows:[{
    campaign:{campaign_id:coupon.campaignId,shopify_discount_node_id:id,name:"Saved offer",status:"active"},
    coupon:{status:"expired",startsAt:null,endsAt:"2026-12-01T00:00:00+00:00"},display,
  }]});
  const from = vi.fn().mockImplementation(()=>{throw Error("The fast path must not issue another database query");});
  mocks.database.mockReturnValue({from});
  await expect(request("GET","dtc",undefined,"/imports")).resolves.toMatchObject({status:200,data:{
    canWrite:true,shopifyBound:true,campaigns:[{id,status:"expired",imported:true,shopifyDisplay:display}],
  }});
  expect(mocks.importSnapshot).toHaveBeenCalledExactlyOnceWith(824);
  expect(from).not.toHaveBeenCalled();
  expect(mocks.campaigns).not.toHaveBeenCalled();
  expect(mocks.catalog).not.toHaveBeenCalled();
  expect(mocks.preview).not.toHaveBeenCalled();
  mocks.importSnapshot.mockResolvedValue({shopifyBound:true,tokiBound:true,rows:[]});
  await expect(request("GET","dtc",undefined,"/imports")).resolves.toMatchObject({status:409});
});

it("on an older database avoids reading coupon codes for empty or already displayed candidates", async () => {
  mocks.database.mockReturnValue(createClient("http://local","test-key",{global:{fetch:async input=>
    Response.json(new URL(String(input)).pathname.endsWith("/customer_shopify_config")?{shop_domain:"qa.myshopify.com"}:null)}}));
  mocks.catalog.mockResolvedValue([]);
  mocks.campaigns.mockResolvedValue([]);
  await expect(request("GET","dtc",undefined,"/imports")).resolves.toMatchObject({status:200,data:{campaigns:[]}});
  expect(mocks.campaigns).toHaveBeenCalledExactlyOnceWith(824,undefined,"shopify-import-metadata");
  mocks.campaigns.mockClear();
  const id="gid://shopify/DiscountCodeNode/9001";
  const display={codes:["SAVED"],hasMoreCodes:false,type:"Amount off order",classes:[],details:[]};
  mocks.catalog.mockResolvedValue([{...coupon,externalId:id}]);
  mocks.displays.mockResolvedValue(new Map([[coupon.id,display]]));
  mocks.campaigns.mockResolvedValue([{campaign_id:coupon.campaignId,shopify_discount_node_id:id,discount_type:"percentage"}]);
  await expect(request("GET","dtc",undefined,"/imports")).resolves.toMatchObject({status:200,data:{campaigns:[{shopifyDisplay:display,imported:true}]}});
  expect(mocks.campaigns).toHaveBeenCalledExactlyOnceWith(824,undefined,"shopify-import-metadata");
});

it("restricts the older database's code preview to legacy candidates lacking displays", async () => {
  mocks.database.mockReturnValue(createClient("http://local","test-key",{global:{fetch:async input=>
    Response.json(new URL(String(input)).pathname.endsWith("/customer_shopify_config")?{shop_domain:"qa.myshopify.com"}:null)}}));
  const base={shopify_discount_node_id:"gid://shopify/DiscountCodeNode/9001",campaign_id:coupon.campaignId,
    discount_type:"percentage",status:"active",name:"Current"};
  const legacy={...base,shopify_discount_node_id:"gid://shopify/DiscountCodeNode/9002",campaign_id:"legacy",name:"Legacy"};
  mocks.catalog.mockResolvedValue([{...coupon,externalId:base.shopify_discount_node_id}]);
  mocks.displays.mockResolvedValue(new Map([[coupon.id,{codes:["CURRENT"],type:"Amount off order"}]]));
  mocks.campaigns.mockResolvedValueOnce([base,legacy]).mockResolvedValueOnce([{...legacy,
    synced_codes:[{code:"LEGACY-1"},{code:"LEGACY-2"},{code:"LEGACY-3"}]}]);
  await expect(request("GET","dtc",undefined,"/imports")).resolves.toMatchObject({status:200,data:{campaigns:[
    {id:base.shopify_discount_node_id,shopifyDisplay:{codes:["CURRENT"]}},
    {id:legacy.shopify_discount_node_id,shopifyDisplay:{codes:["LEGACY-1","LEGACY-2"],hasMoreCodes:true}},
  ]}});
  expect(mocks.campaigns.mock.calls).toEqual([[824,undefined,"shopify-import-metadata"],[824,["legacy"],"shopify-import"]]);
});

it("archives and restores only through an authorized DTC request",async()=>{
  const rpc=vi.fn().mockResolvedValue({data:true,error:null});
  const query={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),maybeSingle:vi.fn().mockResolvedValue({data:null,error:null})};
  mocks.database.mockReturnValue({from:vi.fn().mockReturnValue(query),rpc});
  for(const archived of [true,false]){
    expect((await request("POST","dtc",{id:coupon.id,archived},"/archive")).status).toBe(200);
    expect(rpc).toHaveBeenLastCalledWith("hommio_archive_coupon",{p_customer:824,p_coupon:coupon.id,p_archived:archived});
  }
  expect((await request("POST","dtc",{id:coupon.id,archived:"false"},"/archive")).status).toBe(400);
  mocks.identify.mockResolvedValue({customer:{id:824,status:3}});
  expect((await request("POST","dtc",{id:coupon.id,archived:true},"/archive")).status).toBe(403);
  expect(rpc).toHaveBeenCalledTimes(2);
});

it("does not load an Amazon coupon inventory through a direct request", async () => {
  expect((await request("GET","amazon")).status).toBe(404);
  expect(mocks.catalog).not.toHaveBeenCalled();
});
