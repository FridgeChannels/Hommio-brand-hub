import {afterEach, expect,it,vi} from "vitest";
import {campaignReader} from "../../src/klaviyo/banner-source.js";
vi.mock("../../src/repositories/customer-klaviyo-config.repo.js",()=>({getKlaviyoConfigByCustomerId:async(id:number)=>id?{oauth_token_ref:"linked"}:null}));
vi.mock("../../src/repositories/customer-shopify-config.repo.js",()=>({getShopifyConfigByCustomerId:async(id:number)=>({status:"active",shop_domain:id+"-test.myshopify.com"})}));
vi.mock("../../src/klaviyo/segment-sync.js",()=>({checkedKlaviyoAccess:async()=>({accessToken:"fake"}),klaviyoAccountMatchesShop:async(a:string,b:string)=>a===b}));
vi.mock("../../src/clients/klaviyo.client.js",()=>({fetchKlaviyoAccountInfo:async()=>({website:"789-test.myshopify.com",id:"org"})}));
afterEach(()=>{vi.unstubAllGlobals();});
it("discovers all current sources for a linked merchant, without a workspace, campaign or SN switch",async()=>{
  const row=(id:string,archived=false)=>({id,type:"campaign",attributes:{definition:{name:id,archived}}});
  const get=vi.fn().mockResolvedValueOnce(Response.json({data:[row("A"),row("old",true)],links:{next:"?cursor=2"}}))
    .mockResolvedValueOnce(Response.json({data:[row("A"),row("B")],links:{next:null}}));
  vi.stubGlobal("fetch",get);
  const reader=await campaignReader(789);
  expect(await reader.list()).toEqual([{id:"A",name:"A"},{id:"B",name:"B"}]);
  expect(get.mock.calls[1][0]).toBe("https://a.klaviyo.com/api/campaigns/?cursor=2");
  await expect(reader.source("../invalid")).rejects.toThrow(/Invalid/);
  await expect(campaignReader(790)).rejects.toThrow(/match/);
  await expect(campaignReader(0)).rejects.toThrow(/Connect/);
});
it("never follows a foreign page or reports a partial list",async()=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValue(Response.json({data:[],links:{next:"https://other.example/"}})));
  await expect((await campaignReader(789)).list()).rejects.toThrow();
  expect(fetch).toHaveBeenCalledTimes(1);
});
