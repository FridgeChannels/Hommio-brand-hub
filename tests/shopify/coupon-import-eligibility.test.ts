import { beforeEach, expect, it, vi } from "vitest";
import { shopifyGraphql } from "../../src/clients/shopify.client.js";
import { previewShopifyCodeDiscounts, importSelectedShopifyCodeDiscounts } from "../../src/coupons/sync-campaigns-from-shopify.js";
import * as campaigns from "../../src/repositories/coupon-campaign.repo.js";

vi.mock("../../src/clients/shopify.client.js", () => ({
  shopifyGraphql: vi.fn(), ShopifyAdminAuthorizationError: class extends Error {},
}));
vi.mock("../../src/shopify/admin-token.js", () => ({resolveShopifyAdminToken: async () => "fixture"}));
vi.mock("../../src/repositories/customer-shopify-config.repo.js", () => ({
  getShopifyConfigByCustomerId: async () => ({status:"active",shop_domain:"fixture.myshopify.com",access_token_ref:"fixture"}),
}));
vi.mock("../../src/repositories/coupon-campaign.repo.js", () => ({
  findCampaignByShopifyNodeId: vi.fn(async () => ({campaign_id:"existing"})),
  insertCampaignFromShopifySnapshot: vi.fn(),
}));

const node = (n: number, fields: Record<string,unknown> = {}) => ({
  id:"gid://shopify/DiscountCodeNode/"+n, codeDiscount:{
    __typename:"DiscountCodeFreeShipping",title:"Shipping "+n,status:"ACTIVE",asyncUsageCount:0,
    codes:{nodes:[{code:"SHIP"+n,id:"code"+n,asyncUsageCount:0}],pageInfo:{hasNextPage:false}},
    ...fields,
  },
});
beforeEach(() => vi.clearAllMocks());

const batchCode = (i: number, used: boolean) => ({
  id: "code-" + i, code: "SAVE-" + i, asyncUsageCount: used ? 1 : 0,
});

it("only marks a unique pool exhausted when every code is known to be spent", async () => {
  const pool = (n:number, used:boolean[], hasNextPage=false) => node(n,{
    usageLimit:1, asyncUsageCount:used.filter(Boolean).length,
    codes:{nodes:used.map((spent,i)=>batchCode(i,spent)),pageInfo:{hasNextPage}},
  });
  const nodes=[pool(1,[true,false]),pool(2,[true,true],true),pool(3,[true,true]),pool(4,[true])];
  vi.mocked(shopifyGraphql).mockResolvedValueOnce({codeDiscountNodes:{nodes,pageInfo:{hasNextPage:false}}});
  const preview=await previewShopifyCodeDiscounts(42);
  expect([...preview.values()].map(row=>Boolean(row.noAvailableCodes))).toEqual([false,false,true,true]);
  expect(shopifyGraphql).toHaveBeenCalledTimes(1);
});

it.each([1,1000])("checks all 1000 unique codes before import with %i used",async used=>{
  const codes=Array.from({length:1000},(_,i)=>batchCode(i,i<used));
  const page=(start:number,end:number)=>({
    nodes:codes.slice(start,end),pageInfo:{hasNextPage:end<codes.length,endCursor:String(end)},
  });
  const offer=node(12,{usageLimit:1,asyncUsageCount:used,codes:page(0,2)});
  const graphql=vi.mocked(shopifyGraphql).mockResolvedValueOnce({nodes:[offer]});
  for(let start=2;start<codes.length;start+=100){
    graphql.mockResolvedValueOnce({codeDiscountNode:{id:offer.id,codeDiscount:{codes:page(start,start+100)}}});
  }
  const result=importSelectedShopifyCodeDiscounts(42,[offer.id]);
  if(used===1000) {
    await expect(result).rejects.toThrow(/Sync coupons/);
    expect(campaigns.findCampaignByShopifyNodeId).not.toHaveBeenCalled();
  } else {
    const [{snapshot}]=await result;
    expect(snapshot.distributionMode).toBe("unique_pool");
    expect(snapshot.inventory?.codes).toEqual(codes);
  }
  expect(graphql).toHaveBeenCalledTimes(11);
});

it.each([
  {status:"EXPIRED"}, {status:"SCHEDULED"}, {status:"PAUSED"}, {status:undefined},
  {endsAt:"2020-05-01T00:00:00Z"}, {startsAt:"2099-01-01T00:00:00Z"}, {endsAt:"invalid"},
  {usageLimit:2,asyncUsageCount:2}, {codes:{nodes:[],pageInfo:{hasNextPage:false}}},
])("rejects a whole mixed selection before creating any issuer when Shopify returns %j",async fields=>{
  const nodes=[node(1),node(2,fields)];
  vi.mocked(shopifyGraphql).mockResolvedValueOnce({nodes});
  await expect(importSelectedShopifyCodeDiscounts(42,nodes.map(n=>n.id))).rejects.toThrow(/Sync coupons/);
  expect(campaigns.findCampaignByShopifyNodeId).not.toHaveBeenCalled();
  expect(campaigns.insertCampaignFromShopifySnapshot).not.toHaveBeenCalled();
});

it("treats starts as inclusive and expiry as exclusive on the connected store's fresh snapshot",async()=>{
  const boundary="2027-03-14T05:00:00Z";
  const clock=vi.spyOn(Date,"now").mockReturnValue(Date.parse(boundary));
  try {
    const active=node(3,{startsAt:boundary,usageLimit:2,asyncUsageCount:1});
    vi.mocked(shopifyGraphql).mockResolvedValueOnce({nodes:[active]})
      .mockResolvedValueOnce({nodes:[node(3,{endsAt:boundary})]});
    await expect(importSelectedShopifyCodeDiscounts(42,[active.id])).resolves.toHaveLength(1);
    expect(campaigns.findCampaignByShopifyNodeId).toHaveBeenCalledWith(42,active.id);
    await expect(importSelectedShopifyCodeDiscounts(42,[active.id])).rejects.toThrow(/Sync coupons/);
  } finally {clock.mockRestore();}
});

it("retains expired history and flags known empty or exhausted discounts without fetching preview inventory",async()=>{
  const nodes=[node(1),node(2,{status:"EXPIRED"}),node(3,{usageLimit:3,asyncUsageCount:3}),
    node(4,{codes:{nodes:[],pageInfo:{hasNextPage:false}}})];
  vi.mocked(shopifyGraphql).mockResolvedValueOnce({codeDiscountNodes:{nodes,pageInfo:{hasNextPage:false}}});
  const preview=await previewShopifyCodeDiscounts(42);
  expect(preview.get(nodes[1].id)?.shopifyStatus).toBe("expired");
  expect([...preview.values()].map(row=>Boolean(row.noAvailableCodes))).toEqual([false,false,true,true]);
  expect([...preview.values()].every(row=>!row.inventory)).toBe(true);
  expect(shopifyGraphql).toHaveBeenCalledTimes(1);
});

it("checks the cutoff again after preparing issuers, before returning rows for the import transaction",async()=>{
  const endsAt="2027-07-01T18:00:00Z",end=Date.parse(endsAt);
  const clock=vi.spyOn(Date,"now").mockReturnValue(end-1);
  try {
    const offer=node(6,{endsAt});
    vi.mocked(shopifyGraphql).mockResolvedValueOnce({nodes:[offer]});
    vi.mocked(campaigns.findCampaignByShopifyNodeId).mockImplementationOnce(async()=>{
      clock.mockReturnValue(end);
      return {campaign_id:"existing"} as NonNullable<Awaited<ReturnType<typeof campaigns.findCampaignByShopifyNodeId>>>;
    });
    await expect(importSelectedShopifyCodeDiscounts(42,[offer.id])).rejects.toThrow(/Sync coupons/);
  } finally {clock.mockRestore();}
});
