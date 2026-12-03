import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { createClient } from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";
import { handleAdminPointsApi } from "../../src/api/admin-points.js";

const mocks = vi.hoisted(() => ({ customer: vi.fn(), writable: vi.fn(), db: vi.fn(), catalog: vi.fn(), shopify: vi.fn() }));
vi.mock("../../src/api/tenant-context.js", () => ({ getRequestCustomerId: mocks.customer, assertRequestCanWriteConfig: mocks.writable }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: mocks.db }));
vi.mock("../../src/repositories/hommio-coupon.repo.js", () => ({ listCouponCatalog: mocks.catalog }));
vi.mock("../../src/api/membership-premises.js", () => ({ shopifyIsBound: mocks.shopify, bindMembershipPremises: vi.fn() }));
const path = "/api/admin/points";
let hits: URL[];
let writes: unknown[];
const coupon = { id:"eligible",channel:"dtc",source:"shopify",title:"Real offer",externalId:"shopify-store-offer",enabled:true,
  unlocks:[{ conditionKey:"points",audience:"everyone",points:50,writable:true }] };
beforeEach(() => {
  hits = [];
  writes = [];
  mocks.customer.mockReset().mockResolvedValue(824);
  mocks.writable.mockReset().mockResolvedValue(undefined);
  mocks.shopify.mockReset().mockResolvedValue(false);
  mocks.catalog.mockReset().mockResolvedValue([
    coupon,
    {...coupon,id:"demo",externalId:"shopify-welcome"},
    {...coupon,id:"foreign-channel",channel:"amazon"},
  ]);
  mocks.db.mockReturnValue(createClient("https://testing.supabase.co","test",{global:{fetch:async (input,init)=>{
    const url=new URL(String(input));
    hits.push(url);
    if(url.pathname.endsWith("/hommio_action_def"))return Response.json([{key:"open_card",label:"Tap a card"},{key:"add_shopping_item",label:"Add an item"}]);
    if(url.pathname.endsWith("/hommio_brand_action")&&url.searchParams.get("customer_id")==="eq.824")
      return Response.json([{action_key:"open_card",points:8,enabled:true,max_points:24}]);
    if(url.pathname.endsWith("/hommio_integration")&&url.searchParams.get("customer_id")==="eq.824")return Response.json([]);
    if(url.pathname.endsWith("/rpc/hommio_publish_point_thresholds")){
      writes.push(JSON.parse(String(init?.body)));
      return Response.json(1);
    }
    return Response.json({message:"Unexpected read"},{status:404});
  }}}));
});
async function read(channel="dtc",method="GET",body={}){
  let status=0;
  let result;
  const res={setHeader:vi.fn(),writeHead(value:number){status=value;},end(text:string){ result=JSON.parse(text); }} as unknown as ServerResponse;
  const req=Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]),{method}) as unknown as IncomingMessage;
  await handleAdminPointsApi(req,res,path,new URL(`http://localhost${path}?view=live&channel=${channel}&customer_id=999`));
  return {status,result};
}
it("returns saved points and thresholds while excluding old sample coupons and other channels", async()=>{
  expect(await read()).toMatchObject({status:200,result:{
    channel:"dtc",balanceSource:"hommio",
    actions:[{key:"open_card",points:8,maxPoints:24},{key:"add_shopping_item",points:null,enabled:false}],
    coupons:[{id:"eligible",title:"Real offer",unlocks:[{points:50}]}],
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
it("publishes changed thresholds atomically for the authenticated brand", async()=>{
  const thresholds=[{id:"33333333-3333-4333-8333-333333333333",expected:10,points:20}];
  expect(await read("dtc","POST",{action:"publish-thresholds",thresholds,customerId:999})).toEqual({status:200,result:{updated:1}});
  expect(mocks.writable).toHaveBeenCalledOnce();
  expect(writes).toEqual([{p_customer:824,p_changes:thresholds}]);
});
