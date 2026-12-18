import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { createClient } from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";
import { handleLiveCoupons } from "../../src/api/admin-coupons-live.js";
import { ShopifyCouponAuthorizationError } from "../../src/coupons/sync-campaigns-from-shopify.js";

const mocks = vi.hoisted(() => ({
  identify: vi.fn(), database: vi.fn(), catalog: vi.fn(), campaigns: vi.fn(), preview: vi.fn(), importSelected: vi.fn(),
  displays: vi.fn(), readByIds: vi.fn(),
}));
vi.mock("../../src/api/tenant-context.js", () => ({requireCurrentCustomer:mocks.identify}));
vi.mock("../../src/clients/supabase.client.js", () => ({getSupabase:mocks.database}));
vi.mock("../../src/repositories/hommio-coupon.repo.js", async original => ({
  ...await original<typeof import("../../src/repositories/hommio-coupon.repo.js")>(),
  listCouponCatalog:mocks.catalog,
  listShopifyCouponDisplays:mocks.displays,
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
  await expect(request("POST", "dtc", {action:"import", ids:[id]}, "/imports")).resolves.toEqual({status:200,data:{imported:1}});
  expect(mocks.importSelected).toHaveBeenCalledWith(824,[id]);
  expect(writes).toEqual([{table:"hommio_import_shopify_coupons",body:{p_customer_id:824,
    p_coupons:[expect.objectContaining({external_id:id,shopify_display:shopifyDisplay})],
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

it("refreshes display data for previously imported coupons and leaves other fields alone", async()=>{
  const importedId = "gid://shopify/DiscountCodeNode/9001";
  const unimportedId = "gid://shopify/DiscountCodeNode/9002";
  const shopifyDisplay = {codes:["WELCOME"],hasMoreCodes:false,type:"Amount off order",classes:["Order discount"],details:["10% off"]};
  const scoped = [{...coupon,externalId:importedId}];
  const writes: {url:URL;body:any}[] = [];
  const client = createClient("http://local", "test-key", {global:{fetch:async (input,init) => {
    if (init?.method === "POST") writes.push({url:new URL(String(input)),body:JSON.parse(String(init.body))});
    return Response.json(null);
  }}});
  mocks.database.mockReturnValue(client);
  mocks.catalog.mockResolvedValue(scoped);
  mocks.preview.mockResolvedValue(new Map([[importedId,{shopifyDisplay}],[unimportedId,{shopifyDisplay}]]));
  await expect(request("POST","dtc",{action:"refresh"},"/imports")).resolves.toMatchObject({status:200,data:{campaigns:[
    {id:importedId,imported:true,shopifyDisplay},{id:unimportedId,imported:false,shopifyDisplay},
  ]}});
  expect(writes).toHaveLength(1);
  expect(writes[0].url.pathname).toBe("/rest/v1/hommio_shopify_coupon_display");
  expect(writes[0].url.searchParams.get("on_conflict")).toBe("coupon_id");
  expect(writes[0].body).toEqual([{coupon_id:coupon.id,customer_id:824,display:shopifyDisplay}]);
  mocks.displays.mockResolvedValue(new Map([[coupon.id,shopifyDisplay]]));
  await expect(request("POST","dtc",{action:"refresh"},"/imports")).resolves.toMatchObject({status:200});
  expect(writes).toHaveLength(1);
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
  mocks.database.mockReturnValue({from:(table:string)=>table==="customer_shopify_config"?connection:program});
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
  expect(mocks.preview).toHaveBeenCalledWith(824);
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
