import { expect, it, vi, afterEach } from "vitest";
import { bannerContent, campaignAudience, campaignReader } from "../../src/klaviyo/banner-source.js";

it("reads only the actual heading, copy and HTTPS action of the chosen email", () => {
  expect(bannerContent('<h1>Cozy &amp; bright</h1><p>Shop the collection.</p><p><a href="https://shop.hommio.ai/">Explore</a></p>')).toEqual({
    title:"Cozy & bright", detail:"Shop the collection.", ctaLabel:"Explore", url:"https://shop.hommio.ai/"
  });
});
it("refuses ambiguous or missing actions instead of inventing a destination", () => {
  for (const html of ['<h1>Test</h1>', '<h1>Test</h1><a href="http://shop.hommio.ai">Buy</a>',
    '<h1>Test</h1><a href="https://a.example">A</a><a href="https://b.example">B</a>']) expect(() => bannerContent(html)).toThrow();
});
it("keeps both include and exclude and refuses an incomplete source", () => {
  expect(campaignAudience({ included:["routine"], excluded:["cozy"] })).toEqual({ included:["routine"], excluded:["cozy"] });
  for(const raw of [{included:["routine"]},{included:[],excluded:[]},{included:["routine"],excluded:[null]}])
    expect(() => campaignAudience(raw)).toThrow();
});


vi.mock("../../src/repositories/customer-klaviyo-config.repo.js",()=>({
  getKlaviyoConfigByCustomerId:async()=>({oauth_token_ref:"connection"})
}));
vi.mock("../../src/repositories/customer-shopify-config.repo.js",()=>({
  getShopifyConfigByCustomerId:async()=>({status:"active",shop_domain:"shop.myshopify.com"})
}));
vi.mock("../../src/klaviyo/segment-sync.js",()=>({
  checkedKlaviyoAccess:async()=>({accessToken:"test",revision:"test"}),klaviyoAccountMatchesShop:async()=>true
}));
vi.mock("../../src/clients/klaviyo.client.js",()=>({fetchKlaviyoAccountInfo:async()=>({id:"tenant"})}));
vi.mock("../../src/repositories/klaviyo-segment.repo.js",()=>({
  listKlaviyoAudienceSegments:async(customer:number)=>customer===826?[{segment_id:"a1",name:"Cozy Home"}]:[]
}));
afterEach(()=>{vi.unstubAllEnvs();vi.unstubAllGlobals()});

it("compares unarchived campaigns with their own email subject, message status and scoped audiences",async()=>{
  const updatedAt="2026-12-20T02:12:23Z";
  let partial=false;
  const fetcher=vi.fn(async(input:string|URL)=>{
    const url=new URL(input);
    if(url.pathname==="/api/campaigns/")return Response.json({links:{next:null},
      data:["A","B"].map(id=>({type:"campaign",id,attributes:{definition:{name:"Campaign "+id,archived:false}}}))});
    const id=url.pathname.split("/").at(-2)!;
    const audience={type:"campaign-audience",id:"aud"+id,attributes:{definition:{
      included:id==="A"?["a1"]:["missing"],excluded:partial?undefined:id==="A"?[]:["a1"]}}};
    const message={type:"campaign-message",id:"msg"+id,attributes:{definition:{status:"draft"}}};
    if(url.pathname.startsWith("/api/campaigns/"))return Response.json({
      data:{type:"campaign",id,attributes:{updated_at:updatedAt,definition:{name:"Campaign "+id,archived:false}},
        relationships:{"campaign-audiences":{data:[audience]},"campaign-messages":{data:[message]}}},
      included:[message,audience]});
    const variation={type:"campaign-variation",id:"v"+id,attributes:{definition:{details:{channel:"email",subject:"Subject "+id}}}};
    if(url.pathname.startsWith("/api/campaign-messages/"))return Response.json({
      data:{type:"campaign-message",id,attributes:{definition:{status:"draft"}},relationships:{"campaign-variations":{data:[variation]}}},
      included:[{...variation,id:"other"},variation]});
    throw Error("Unexpected request");
  });
  vi.stubGlobal("fetch",fetcher);
  const reader=await campaignReader(826);
  expect(await reader.list({withDetails:true})).toEqual([
    {id:"A",name:"Campaign A",subject:"Subject msgA",status:"draft",included:["Cozy Home"],excluded:[],updatedAt},
    {id:"B",name:"Campaign B",subject:"Subject msgB",status:"draft",included:["ID: missing"],excluded:["Cozy Home"],updatedAt}
  ]);
  expect(fetcher).toHaveBeenCalledTimes(5);
  partial=true;
  expect((await reader.list({withDetails:true}))[0]).toMatchObject({included:["Cozy Home"],excluded:null});
  await expect(reader.source("../invalid")).rejects.toThrow("Invalid Klaviyo resource ID");
});
