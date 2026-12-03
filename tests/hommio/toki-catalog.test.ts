import { expect, it, vi } from "vitest";
import { readTokiRedemptionCatalog, TOKI_API_ORIGIN } from "../../src/integrations/toki-client.js";

const config = { apiKey: "test-key", apiUrl: TOKI_API_ORIGIN };
const shop = "tea.myshopify.com";
const options = [
  {id:"tea",amountToSpend:120.5,rewardMessage:"Tea discount",segment:"vip",configuration:{__typename:"TokiDiscountReward"}},
  {id:"coffee",amountToSpend:0,rewardName:"Free shipping",configuration:{__typename:"TokiFreeShippingReward"}},
];
const catalog = (domain: string, entries: unknown) => Response.json({data:{
  shop:{id:"shop-uuid",domain,publicDomain:"tea.example"},
  publishedModuleSettings:[{type:"wallet_v2"}],
  loyaltySettings:{loyaltySettings:{redemptionOptionsSettings:{options:entries}}},
}});

it("reads authoritative points and verifies the Shopify shop selected by the merchant key", async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(catalog(shop,options));
  const result = await readTokiRedemptionCatalog(config,shop,fetcher);
  expect(result).toMatchObject({shopId:"shop-uuid",walletPublished:true,storefrontUrl:"https://tea.example",entries:[
    {id:"tea",type:"discount",title:"Tea discount",points:120.5,segment:"vip"},
    {id:"coffee",type:"freeShipping",points:0},
  ]});
  const [url,request]=fetcher.mock.calls[0]!;
  expect(url).toBe(TOKI_API_ORIGIN+"/external/graphql");
  expect(request?.headers).toMatchObject({"X-Shop-Domain":shop,Authorization:"Bearer test-key"});
  expect(JSON.parse(String(request?.body)).query).toContain("amountToSpend");
});
it("rejects a credential for another shop and an incomplete snapshot", async () => {
  await expect(readTokiRedemptionCatalog(config,shop,async()=>catalog("other.myshopify.com",options))).rejects.toThrow(/shop/i);
  await expect(readTokiRedemptionCatalog(config,shop,async()=>catalog(shop,[{id:"tea",configuration:{__typename:"TokiDiscountReward"}}]))).rejects.toThrow(/invalid/i);
  const empty = await readTokiRedemptionCatalog(config,shop,async()=>catalog(shop,null));
  expect(empty.entries).toEqual([]);
});
it("rejects partial catalog responses to preserve the last complete sync", async () => {
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json({data:{},errors:[{extensions:{code:"FORBIDDEN"}}]}));
  await expect(readTokiRedemptionCatalog(config,shop,fetcher)).rejects.toThrow(/permission/i);
});
