import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { createClient } from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";
import { handleAdminPointsApi } from "../../src/api/admin-points.js";
import { AuthError } from "../../src/lib/auth/errors.js";

const mocks = vi.hoisted(() => ({ customer: vi.fn(), writable: vi.fn(), db: vi.fn(), catalog: vi.fn(), displays: vi.fn(), shopify: vi.fn() }));
vi.mock("../../src/api/tenant-context.js", () => ({ getRequestCustomerId: mocks.customer, assertRequestCanWriteConfig: mocks.writable }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: mocks.db }));
vi.mock("../../src/repositories/hommio-coupon.repo.js", () => ({ listCouponCatalog: mocks.catalog, listShopifyCouponDisplays: mocks.displays }));
vi.mock("../../src/api/membership-premises.js", () => ({ shopifyIsBound: mocks.shopify, bindMembershipPremises: vi.fn() }));
const path = "/api/admin/points";
let hits: URL[];
let writes: unknown[];
let migrated: boolean;
let allActionsMigrated: boolean;
let tapActionsMigrated: boolean;
let tokiBound: boolean;
let tokiDetached: boolean;
let extraActionDefinitions: {key:string;label:string;active:boolean}[];
const coupon = { id:"eligible",channel:"dtc",source:"shopify",title:"Real offer",externalId:"shopify-store-offer",enabled:true,
  unlocks:[{ conditionKey:"points",audience:"everyone",points:50,writable:true }] };
beforeEach(() => {
  hits = [];
  writes = [];
  migrated = true;
  allActionsMigrated = true;
  tapActionsMigrated = false;
  tokiBound = false;
  tokiDetached = false;
  extraActionDefinitions = [];
  mocks.customer.mockReset().mockResolvedValue(824);
  mocks.writable.mockReset().mockResolvedValue(undefined);
  mocks.shopify.mockReset().mockResolvedValue(false);
  mocks.displays.mockReset().mockResolvedValue(new Map([["eligible",{codes:["SAVE"],details:["10% off"]}]]));
  mocks.catalog.mockReset().mockResolvedValue([
    coupon,
    {...coupon,id:"demo",externalId:"shopify-welcome"},
    {...coupon,id:"foreign-channel",channel:"amazon"},
  ]);
  mocks.db.mockReturnValue(createClient("https://testing.supabase.co","test",{global:{fetch:async (input,init)=>{
    const url=new URL(String(input));
    hits.push(url);
    if(url.pathname.endsWith("/hommio_action_def"))return Response.json([
      {key:"open_card",label:"Tap a card",active:true},{key:"add_shopping_item",label:"Add an item",active:true},
      ...extraActionDefinitions,
      ...(tapActionsMigrated ? [{key:"first_nfc_tap",label:"First NFC Tap",active:true},{key:"monthly_nfc_goal",label:"Tap at least 4 times per month",active:true}] : []),
    ]);
    if(url.pathname.endsWith("/hommio_brand_action")&&url.searchParams.get("customer_id")==="eq.824"){
      if(!allActionsMigrated&&url.searchParams.get("select")?.includes("earning_points_published_at"))
        return Response.json({code:"42703",message:"column does not exist"},{status:400});
      if(!migrated&&url.searchParams.get("select")?.includes("max_completions_per_day"))
        return Response.json({code:"42703",message:"column does not exist"},{status:400});
      return Response.json([{action_key:"open_card",points:8,enabled:true,max_points:24},
        {action_key:"add_shopping_item",points:5,enabled:true,max_points:19,max_completions_per_day:2}]);
    }
    if(url.pathname.endsWith("/hommio_integration")&&url.searchParams.get("customer_id")==="eq.824")
      return Response.json(tokiBound || tokiDetached ? [{status:"ready",secret_ref:tokiDetached?null:"stored-ref"}] : []);
    if(url.pathname.endsWith("/fc_coupon_campaign")&&url.searchParams.get("customer_id")==="eq.824")return Response.json([
      {campaign_id:"old-campaign",discount_type:"percentage",value:15,local_codes:[{code:"OLDER"}]},
    ]);
    if(url.pathname.endsWith("/hommio_points_provider")&&url.searchParams.get("customer_id")==="eq.824")return Response.json(tokiDetached?[{provider:"toki"}]:[]);
    if(url.pathname.endsWith("/rpc/hommio_points_survey_rewards")){
      expect(JSON.parse(String(init?.body))).toEqual({p_customer:824});
      return Response.json([{id:surveyId,title:"Favorite flavor",revision:3,phase:"Draft",editable:true,points:null,maxPoints:null}]);
    }
    if(url.pathname.endsWith("/rpc/hommio_save_points_survey_rewards")){
      writes.push(JSON.parse(String(init?.body)));
      return Response.json({updated:1,surveyRewards:[{id:surveyId,revision:4,points:10,maxPoints:20}]});
    }
    if(url.pathname.endsWith("/rpc/hommio_publish_point_thresholds")){
      writes.push(JSON.parse(String(init?.body)));
      return Response.json(1);
    }
    if(url.pathname.endsWith("/rpc/hommio_publish_points")){
      writes.push(JSON.parse(String(init?.body)));
      return Response.json(2);
    }
    return Response.json({message:"Unexpected read"},{status:404});
  }}}));
});
async function read(channel="dtc",method="GET",body={}, scope=""){
  let status=0;
  let result;
  const res={setHeader:vi.fn(),writeHead(value:number){status=value;},end(text:string){ result=JSON.parse(text); }} as unknown as ServerResponse;
  const req=Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]),{method}) as unknown as IncomingMessage;
  await handleAdminPointsApi(req,res,path,new URL(`http://localhost${path}?view=live&channel=${channel}&customer_id=999&scope=${scope}`));
  return {status,result};
}
const surveyId="10000000-0000-4000-8000-000000000001";
it("loads lightweight survey rewards only when requested and only for the current DTC brand", async () => {
  expect(await read("dtc","GET",{},"survey-rewards")).toMatchObject({status:200,result:{surveyRewards:[{id:surveyId,editable:true}]}});
  expect(hits.map(url=>url.pathname)).toEqual(["/rest/v1/rpc/hommio_points_survey_rewards"]);
  expect(await read("amazon","GET",{},"survey-rewards")).toMatchObject({status:200,result:{available:false}});
  expect(hits).toHaveLength(1);
});
it("saves checked survey rewards with other earning changes and rejects malformed or unauthorized writes", async () => {
  const rule={id:surveyId,revision:3,points:10,maxPoints:20};
  const actions=[{key:"open_card",enabled:true,points:12,maxCompletionsPerDay:null,expected:{enabled:true,points:8,maxCompletionsPerDay:null}}];
  const payload={action:"publish",actions,thresholds:[],surveyRewards:[rule]};
  expect(await read("dtc","POST",payload)).toMatchObject({status:200,result:{surveyRewards:[{revision:4,points:10}]}});
  expect(writes).toEqual([{p_customer:824,p_actions:actions,p_rewards:[rule],p_toki:false}]);
  for (const change of [{...rule,points:-1},{...rule,revision:undefined},{...rule,points:null,maxPoints:20}]) {
    expect(await read("dtc","POST",{...payload,surveyRewards:[change]})).toMatchObject({status:400});
  }
  mocks.writable.mockRejectedValueOnce(new AuthError("Read only",403));
  expect(await read("dtc","POST",payload)).toMatchObject({status:403});
  expect(await read("amazon","POST",payload)).toMatchObject({status:405});
  expect(writes).toHaveLength(1);
});
it("returns saved points and thresholds while excluding old sample coupons and other channels", async()=>{
  expect(await read()).toMatchObject({status:200,result:{
    channel:"dtc",balanceSource:"hommio",
    actions:expect.arrayContaining([expect.objectContaining({key:"open_card",points:8,maxPoints:24,writable:true}),
      expect.objectContaining({key:"add_shopping_item",points:5,maxPoints:19,enabled:true,maxCompletionsPerDay:2,writable:true})]),
    coupons:[{id:"eligible",title:"Real offer",unlocks:[{points:50}],shopifyDisplay:{codes:["SAVE"],details:["10% off"]}}],
  }});
  expect(mocks.catalog).toHaveBeenCalledWith(824,"dtc");
  expect(hits.some(url=>url.searchParams.get("customer_id")==="eq.999")).toBe(false);
});
it("does no storage reads for Amazon, missing session or an unsupported write", async()=>{
  expect(await read("amazon")).toMatchObject({status:200,result:{available:false}});
  expect(await read("dtc","PUT")).toMatchObject({status:405});
  expect(await read("amazon","POST")).toMatchObject({status:405});
  mocks.customer.mockRejectedValueOnce(new Error("No session"));
  expect(await read()).toMatchObject({status:401});
  expect(hits).toEqual([]);
});
it("reads a legacy imported coupon reward from its saved campaign when display metadata is missing",async()=>{
  mocks.catalog.mockResolvedValueOnce([{...coupon,id:"old",campaignId:"old-campaign"},
    {...coupon,id:"direct",unlocks:[{conditionKey:"points",audience:"everyone",points:0,writable:true}]},
    {...coupon,id:"campaign",unlocks:[]},{...coupon,id:"draft",enabled:false,unlocks:[]}]);
  expect(await read()).toMatchObject({status:200,result:{coupons:[{id:"old",unlocks:coupon.unlocks,
    shopifyDisplay:{codes:["OLDER"],details:["15% off"]}}]}});
});
it("reads only earning rules for a brand bound to Toki",async()=>{
  tokiBound=true;
  expect(await read()).toMatchObject({status:200,result:{tokiConnected:true,balanceSource:"toki",coupons:[],
    actions:expect.arrayContaining([expect.objectContaining({key:"open_card",points:8})])}});
  expect(mocks.catalog).not.toHaveBeenCalled();
  expect(mocks.displays).not.toHaveBeenCalled();
});
it("loads just the requested Points data for an unbound brand",async()=>{
  const earning = await read("dtc","GET",{},"earning");
  expect(earning).toMatchObject({status:200,result:{tokiConnected:false,actions:expect.arrayContaining([
    expect.objectContaining({key:"open_card",points:8}),
  ])}});
  expect(earning.result).not.toHaveProperty("coupons");
  expect(mocks.catalog).not.toHaveBeenCalled();
  hits.length=0;
  const redemption = await read("dtc","GET",{},"redemption");
  expect(redemption).toMatchObject({status:200,result:{tokiConnected:false,coupons:[{id:"eligible"}]}});
  expect(redemption.result).not.toHaveProperty("actions");
  expect(hits.map(url=>url.pathname)).toEqual(["/rest/v1/hommio_integration"]);
});
it("identifies the points program on a direct redemption read without fetching earning rules",async()=>{
  const redemption = () => read("dtc","GET",{},"redemption");
  expect(await redemption()).toMatchObject({status:200,result:{balanceSource:"hommio",coupons:[{id:"eligible"}]}});
  tokiDetached=true;
  expect(await redemption()).toMatchObject({status:200,result:{balanceSource:"toki",tokiConnected:false,coupons:[]}});
  tokiDetached=false;
  tokiBound=true;
  expect(await redemption()).toMatchObject({status:200,result:{balanceSource:"toki",tokiConnected:true,coupons:[]}});
  expect(mocks.catalog).toHaveBeenCalledTimes(1);
  expect(hits.every(url=>url.pathname==="/rest/v1/hommio_integration")).toBe(true);
});
it("publishes changed thresholds atomically for the authenticated brand", async()=>{
  const thresholds=[{id:"33333333-3333-4333-8333-333333333333",expected:10,points:20}];
  expect(await read("dtc","POST",{action:"publish-thresholds",thresholds,customerId:999})).toEqual({status:200,result:{updated:1}});
  expect(mocks.writable).toHaveBeenCalledOnce();
  expect(writes).toEqual([{p_customer:824,p_changes:thresholds}]);
});
it("publishes action edits and thresholds as one authenticated database write",async()=>{
  const thresholds=[{id:"33333333-3333-4333-8333-333333333333",expected:10,points:20}];
  const actions=[{key:"add_shopping_item",expected:{enabled:true,points:5,maxCompletionsPerDay:2},
    enabled:true,points:6,maxCompletionsPerDay:3}];
  expect(await read("dtc","POST",{action:"publish",actions,thresholds,customerId:999})).toEqual({status:200,result:{updated:2}});
  expect(mocks.writable).toHaveBeenCalledOnce();
  expect(writes).toEqual([{p_customer:824,p_actions:actions,p_thresholds:thresholds}]);
});
it("keeps saved rule values visible and prevents editing before the schema update",async()=>{
  migrated=false;
  expect(await read()).toMatchObject({status:200,result:{actions:expect.arrayContaining([
    expect.objectContaining({key:"add_shopping_item",label:"Add an item",enabled:true,points:5,maxPoints:19,maxCompletionsPerDay:null,writable:false}),
  ])}});
});
it("rejects a read-only account before publishing brand settings",async()=>{
  mocks.writable.mockRejectedValueOnce(new AuthError("Read only",403));
  expect(await read("dtc","POST",{action:"publish",actions:[{}],thresholds:[]})).toMatchObject({status:403});
  expect(writes).toEqual([]);
});

it("keeps existing shopping edits available while new earning actions await migration",async()=>{
  allActionsMigrated=false;
  expect(await read()).toMatchObject({status:200,result:{actions:expect.arrayContaining([
    expect.objectContaining({key:"open_card",writable:false}),
    expect.objectContaining({key:"add_shopping_item",writable:true}),
  ])}});
});

it("publishes all three new rules in a single request scoped to the authenticated brand",async()=>{
  const actions=["open_card","click_recommended_product","claim_coupon"].map(key=>({
    key,expected:{enabled:false,points:null,maxCompletionsPerDay:null},enabled:true,points:4,maxCompletionsPerDay:null,
  }));
  expect(await read("dtc","POST",{action:"publish",actions,thresholds:[]})).toMatchObject({status:200});
  expect(writes).toEqual([{p_customer:824,p_actions:actions,p_thresholds:[]}]);
});

it("shows implemented Tap rules awaiting migration and excludes Subscription", async()=>{
  const result = (await read()).result;
  expect(result).toMatchObject({actions:expect.arrayContaining([
    expect.objectContaining({key:"first_nfc_tap",label:"First magnet tap",writable:false,unavailableReason:expect.stringContaining("database update")}),
    expect.objectContaining({key:"monthly_nfc_goal",writable:false,unavailableReason:expect.stringContaining("database update")}),
  ])});
  expect(result).not.toMatchObject({actions:expect.arrayContaining([expect.objectContaining({key:"first_subscription"})])});
  const configured = (await read("dtc","POST",{action:"publish",actions:[{key:"first_subscription"}],thresholds:[]})).status;
  expect(configured).toBe(400);
  expect(writes).toEqual([]);
});

it("makes first and monthly card openings publishable after the updated definitions are installed", async () => {
  tapActionsMigrated = true;
  const result = (await read()).result;
  expect(result).toMatchObject({actions:expect.arrayContaining([
    expect.objectContaining({key:"first_nfc_tap",label:"First magnet tap",writable:true,enabled:false}),
    expect.objectContaining({key:"monthly_nfc_goal",writable:true,enabled:false}),
  ])});
  const actions = ["first_nfc_tap","monthly_nfc_goal"].map(key=>({
    key, expected:{enabled:false,points:null,maxCompletionsPerDay:null},
    enabled:true,points:5,maxCompletionsPerDay:null,
  }));
  expect(await read("dtc","POST",{action:"publish",actions,thresholds:[]})).toMatchObject({status:200});
  expect(writes).toEqual([{p_customer:824,p_actions:actions,p_thresholds:[]}]);
});

it("lists active catalog entries with earning capability and hides inactive and deferred definitions", async () => {
  extraActionDefinitions = [
    {key:"first_subscription",label:"Subscription",active:true},
    {key:"monthly_nfc_goal",label:"Monthly tap goal",active:false},
    {key:"catalog_test_action",label:"QA catalog action",active:true},
  ];
  const {result} = await read();
  expect(result).toMatchObject({actions:expect.arrayContaining([
    expect.objectContaining({key:"catalog_test_action",label:"QA catalog action",writable:false}),
  ])});
  for(const key of ["monthly_nfc_goal","first_subscription"]) {
    expect(result).not.toMatchObject({actions:expect.arrayContaining([expect.objectContaining({key})])});
  }
});

it("keeps the locked balance source without switching the sidebar back to Membership after detachment", async () => {
  tokiDetached = true;
  expect(await read("dtc","GET",{},"earning")).toMatchObject({status:200,result:{
    balanceSource:"toki",tokiConnected:false,actions:expect.arrayContaining([expect.objectContaining({key:"open_card",writable:false})]),
  }});
  expect(hits.filter(url=>url.pathname.includes("/rpc/")).map(url=>url.pathname)).toEqual([]);
  expect(await read("dtc","GET",{},"redemption")).toMatchObject({status:200,result:{tokiConnected:false,coupons:[]}});
  expect(mocks.catalog).not.toHaveBeenCalled();
});

it("returns shopping limits without waiting on a hidden purchase check for the earning table only", async()=>{
  extraActionDefinitions=[{key:"purchase_completed",label:"Purchase",active:true}];
  const earning=await read("dtc","GET",{},"earning&visible=1");
  expect(earning.result.actions).toContainEqual(expect.objectContaining({key:"add_shopping_item",maxCompletionsPerDay:2}));
  expect(hits.some(url=>url.pathname.endsWith("/hommio_purchase_ready"))).toBe(false);
  expect(earning.result.actions).not.toContainEqual(expect.objectContaining({key:"purchase_completed"}));
  const full=await read("dtc","GET",{},"earning");
  expect(full.result.actions).toContainEqual(expect.objectContaining({key:"purchase_completed"}));
  expect(hits.some(url=>url.pathname.endsWith("/hommio_purchase_ready"))).toBe(true);
});

it("distinguishes missing Toki earning settings from saved rules",async()=>{
  tokiBound=true;
  tapActionsMigrated=true;
  expect((await read("dtc","GET",{},"earning")).result.actions).toEqual(expect.arrayContaining([
    expect.objectContaining({key:"open_card",configured:true}),
    expect.objectContaining({key:"monthly_nfc_goal",configured:false,enabled:false}),
  ]));
});

const syncMocks = vi.hoisted(() => ({ check:vi.fn(), token:vi.fn(), queue:vi.fn() }));
vi.mock("../../src/integrations/toki-activities.js", () => ({checkActivity:syncMocks.check}));
vi.mock("../../src/integrations/toki-credentials.js", () => ({resolveTokiSecret:syncMocks.token}));
vi.mock("../../src/integrations/toki-activity-delivery.js", () => ({requestTokiRuleSync:syncMocks.queue}));
function mockSyncStore(activeShop = "qa.myshopify.com") {
  mocks.db.mockReturnValue(createClient("https://testing.supabase.co","test",{global:{fetch:async(input,init)=>{
    const url=new URL(String(input));
    hits.push(url);
    expect(url.searchParams.get("customer_id")).toBe("eq.824");
    if(url.pathname.endsWith("/customer_shopify_config"))return Response.json([{shop_domain:activeShop,access_token_ref:"stored"}]);
    if(url.pathname.endsWith("/hommio_integration"))return Response.json([{status:"ready",secret_ref:"ref",toki_shop_domain:"qa.myshopify.com"}]);
    expect(url.pathname).toMatch(/hommio_toki_activity_rule$/);
    expect(url.searchParams.get("shop_domain")).toBe("eq.qa.myshopify.com");
    if(init?.method==="PATCH"){
      writes.push(JSON.parse(String(init.body)));
      return Response.json({id:"mapping"});
    }
    const ready={sync_status:"ready",version:2,synced_version:2,desired:{enabled:true}};
    return Response.json([
      {...ready,id:"local",rule_key:"open_card",external_id:"external"},
      {...ready,id:"missing",rule_key:"monthly_nfc_goal",external_id:null},
      {...ready,id:"older",rule_key:"first_nfc_tap",external_id:"old",synced_version:1},
      {...ready,id:"retry",rule_key:"complete_recipe",sync_status:"retry"}
    ]);
  }}}));
}
it("only checks current store mappings and cannot claim a missing or stale rule is synced",async()=>{
  mockSyncStore();
  syncMocks.token.mockResolvedValue("fixture");
  syncMocks.check.mockResolvedValue(false);
  expect(await read("dtc","GET",{},"toki-sync")).toMatchObject({status:200,result:{rules:{
    open_card:"drift",monthly_nfc_goal:"drift",first_nfc_tap:"pending",complete_recipe:"retry"
  }}});
  expect(syncMocks.check).toHaveBeenCalledExactlyOnceWith(expect.anything(),"qa.myshopify.com",{enabled:true,alias:"hommio-local"},"external");
  expect(writes).toEqual([]);
  mockSyncStore("other.myshopify.com");
  expect(await read("dtc","GET",{},"toki-sync")).toEqual({status:200,result:{reconnect:true}});
  expect(syncMocks.token).toHaveBeenCalledTimes(1);
});
it("requires write permission and only expedites unleased retry jobs without an uncertain write",async()=>{
  mockSyncStore();
  const retry=()=>read("dtc","POST",{action:"retry-toki",key:"open_card"});
  mocks.writable.mockRejectedValueOnce(new AuthError("Read only",403));
  expect((await retry()).status).toBe(403);
  expect(hits).toEqual([]);
  expect(await retry()).toEqual({status:200,result:{queued:true}});
  expect(Object.fromEntries(hits.at(-1)!.searchParams)).toMatchObject({rule_key:"eq.open_card",sync_status:"eq.retry",lease:"is.null",attempted_version:"is.null"});
  expect(writes).toEqual([{sync_status:"pending",next_at:expect.any(String)}]);
  expect(syncMocks.queue).toHaveBeenCalledWith(824);
});

it("keeps paused thresholds in the redemption list but excludes archived and unpublished coupons",async()=>{
  mocks.catalog.mockResolvedValueOnce([
    {...coupon,id:"paused",enabled:false,publishedOnce:true},
    {...coupon,id:"archive",enabled:false,publishedOnce:true,archivedAt:"2026-12-22T06:00:00Z"},
    {...coupon,id:"unpublished",enabled:false,publishedOnce:false},
  ]);
  expect(await read("dtc","GET",{},"redemption")).toMatchObject({
    status:200,result:{coupons:[{id:"paused",enabled:false,publishedOnce:true}]}
  });
});
