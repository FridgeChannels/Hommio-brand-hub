import { describe, expect, it, vi } from "vitest";
import { shopifyGraphql } from "../../src/clients/shopify.client.js";
import {
  fetchAllShopifyCodeDiscountSnapshots,
  fetchShopifyCodeDiscountSnapshotsByNodeIds,
  mapShopifyCampaignStatus,
  parseCombinesWithFromShopify,
  parseDiscountTargetFromCustomerGets,
  parseFreeShippingRulesFromShopify,
  parseMinPurchaseQuantity,
} from "../../src/shopify/discount-sync.api.js";

vi.mock("../../src/clients/shopify.client.js", () => ({ shopifyGraphql: vi.fn() }));

it("reads real Shopify codes, type and structured rules for preview and confirmation", async () => {
  const id = "gid://shopify/DiscountCodeNode/405";
  const node = { id, codeDiscount: {
    __typename: "DiscountCodeFreeShipping", title: "Internal discount name", status: "ACTIVE",
    codes: { nodes: [{ code: "MOCK-MAGNET-SHIP" }, { code: "MOCK-MAGNET-SHIP-2" }], pageInfo: { hasNextPage: true } },
    discountClasses: ["SHIPPING"], context: { __typename: "DiscountBuyerSelectionAll" },
    destinationSelection: { __typename: "DiscountCountries", countries: ["US"] },
    maximumShippingPrice: { amount: "10.00", currencyCode: "USD" },
    minimumRequirement: { __typename: "DiscountMinimumSubtotal", greaterThanOrEqualToSubtotal: { amount: "50.00", currencyCode: "USD" } },
    usageLimit: 20, appliesOncePerCustomer: true, combinesWith: { productDiscounts: false, orderDiscounts: false, shippingDiscounts: false },
    startsAt: "2026-12-01T00:00:00Z", endsAt: "2026-12-19T00:00:00Z",
  } };
  vi.mocked(shopifyGraphql)
    .mockResolvedValueOnce({codeDiscountNodes:{nodes:[node],pageInfo:{hasNextPage:false}}})
    .mockResolvedValueOnce({nodes:[node]});
  const preview = await fetchAllShopifyCodeDiscountSnapshots("qa.myshopify.com", "fixture");
  const selected = await fetchShopifyCodeDiscountSnapshotsByNodeIds("qa.myshopify.com", "fixture", [id]);
  for (const snapshot of [preview.snapshots.get(id), selected.get(id)]) {
    expect(snapshot).toMatchObject({shopifyDisplay:{
      codes:["MOCK-MAGNET-SHIP", "MOCK-MAGNET-SHIP-2"], hasMoreCodes:true,
      type:"Free shipping", classes:["Shipping discount"],
      details:["All customers", "United States", "Exclude shipping rates over $10.00", "Minimum purchase of $50.00",
        "Limit of 20 uses, one per customer", "Can’t combine with other discounts", "Active from 2026-12-01 to 2026-12-19"],
    }});
  }
  for (const call of vi.mocked(shopifyGraphql).mock.calls) {
    expect(call[2]).toMatch(/codes\(first: 2\)/);
    expect(call[2]).toMatch(/discountClasses/);
    expect(call[2]).toMatch(/context\s*\{\s*__typename/);
  }
});

it("preserves the Shopify state separately from issuance and reads past 500 discounts", async () => {
  const page = (start: number, count: number, endCursor: string | null) => ({codeDiscountNodes:{
    nodes:Array.from({length:count},(_,i)=>({id:'gid://shopify/DiscountCodeNode/'+(start+i),codeDiscount:{
      __typename:'DiscountCodeFreeShipping',title:'Shipping',status:start===500?'SCHEDULED':'EXPIRED',
      startsAt:'2027-01-01T12:00:00Z',endsAt:null,destinationSelection:{__typename:'DiscountCountryAll'},
    }})),pageInfo:{endCursor,hasNextPage:endCursor!==null},
  }});
  for(let i=0;i<500;i+=50)vi.mocked(shopifyGraphql).mockResolvedValueOnce(page(i,50,String(i+50)));
  vi.mocked(shopifyGraphql).mockResolvedValueOnce(page(500,1,null));
  const {snapshots}=await fetchAllShopifyCodeDiscountSnapshots("qa.myshopify.com","fixture");
  expect(snapshots.size).toBe(501);
  expect(snapshots.get("gid://shopify/DiscountCodeNode/0")).toMatchObject({shopifyStatus:"expired",status:"paused"});
  expect(snapshots.get("gid://shopify/DiscountCodeNode/500")).toMatchObject({shopifyStatus:"scheduled",status:"paused"});
});

it.each([null, "second-page"])("rejects incomplete Shopify discount pagination with continuation %s", async (cursor) => {
  const graphql = vi.mocked(shopifyGraphql);
  graphql.mockReset()
    .mockResolvedValueOnce({ codeDiscountNodes: { nodes: [], pageInfo: { hasNextPage: true, endCursor: "second-page" } } })
    .mockResolvedValueOnce({ codeDiscountNodes: { nodes: [], pageInfo: { hasNextPage: true, endCursor: cursor } } })
    .mockRejectedValueOnce(new Error("Requested a third page despite an invalid continuation"));

  await expect(fetchAllShopifyCodeDiscountSnapshots("qa.myshopify.com", "fixture"))
    .rejects.toThrow("Shopify returned an incomplete discount list.");
  expect(graphql).toHaveBeenCalledTimes(2);
});

it("keeps confirmed all-item and product discounts separate from variants, collections and private audiences", async () => {
  const basic = {
    __typename: "DiscountCodeBasic", status: "ACTIVE", context: { __typename: "DiscountBuyerSelectionAll" },
    minimumRequirement: { __typename: "DiscountMinimumSubtotal", greaterThanOrEqualToSubtotal: { amount: "30.00", currencyCode: "USD" } },
  };
  const product = "gid://shopify/Product/123";
  const items = [{ __typename: "AllDiscountItems", allItems: true },
    { __typename: "DiscountProducts", products: { nodes: [{ id: product }], pageInfo: { hasNextPage: true, endCursor: "next" } } },
    { __typename: "DiscountProducts", products: { nodes: [] } }, { __typename: "DiscountCollections" }, null];
  const nodes = items.map((item, i) => ({ id: String(i), codeDiscount: {
    ...basic, customerGets: { appliesOnOneTimePurchase: true, items: item, value: { __typename: "DiscountPercentage", percentage: 0.15 } },
  } }));
  const hidden = { id: "hidden", codeDiscount: { ...nodes[0].codeDiscount, context: { __typename: "DiscountCustomers" } } };
  const another = "gid://shopify/Product/234";
  vi.mocked(shopifyGraphql).mockReset().mockResolvedValueOnce({ nodes: [...nodes, hidden] })
    .mockResolvedValueOnce({ node: { codeDiscount: { customerGets: { items: { products: { nodes: [{ id: another }] } } } } } });
  const synced = await fetchShopifyCodeDiscountSnapshotsByNodeIds("qa.myshopify.com", "fixture", nodes.map(n => n.id).concat("hidden"));
  const scope = (id: string) => synced.get(id)?.shopifyDisplay?.quikr;
  expect(scope("0")).toMatchObject({ discountTarget: "order", minPurchaseAmount: 30, currencyCode: "USD" });
  expect(scope("1")).toMatchObject({ discountTarget: "product", productGids: [product, another] });
  for (const id of ["2", "3", "4", "hidden"]) expect(scope(id)).toBeUndefined();
});

describe("mapShopifyCampaignStatus", () => {
  it("maps ACTIVE to active", () => {
    expect(mapShopifyCampaignStatus("ACTIVE")).toBe("active");
  });

  it("maps non-ACTIVE Shopify states to paused", () => {
    expect(mapShopifyCampaignStatus("EXPIRED")).toBe("paused");
    expect(mapShopifyCampaignStatus("SCHEDULED")).toBe("paused");
    expect(mapShopifyCampaignStatus("DISABLED")).toBe("paused");
  });
});

describe("parseCombinesWithFromShopify", () => {
  it("parses Shopify combinesWith flags", () => {
    expect(
      parseCombinesWithFromShopify({
        combinesWith: {
          productDiscounts: true,
          orderDiscounts: true,
          shippingDiscounts: true,
        },
      }),
    ).toEqual({
      productDiscounts: true,
      orderDiscounts: true,
      shippingDiscounts: true,
    });
  });

  it("returns null when combinesWith is missing", () => {
    expect(parseCombinesWithFromShopify({})).toBeNull();
  });
});


describe("parseFreeShippingRulesFromShopify", () => {
  it("parses all countries and maximum shipping price", () => {
    expect(
      parseFreeShippingRulesFromShopify({
        destinationSelection: {
          __typename: "DiscountCountryAll",
          allCountries: true,
        },
        maximumShippingPrice: {
          amount: "20.00",
          currencyCode: "USD",
        },
      }),
    ).toEqual({
      shippingDestination: {
        mode: "all",
        countries: null,
        includeRestOfWorld: null,
      },
      maximumShippingPrice: {
        amount: 20,
        currencyCode: "USD",
      },
    });
  });

  it("parses selected countries", () => {
    expect(
      parseFreeShippingRulesFromShopify({
        destinationSelection: {
          __typename: "DiscountCountries",
          countries: ["US", "CA"],
          includeRestOfWorld: true,
        },
        maximumShippingPrice: null,
      }),
    ).toEqual({
      shippingDestination: {
        mode: "countries",
        countries: ["US", "CA"],
        includeRestOfWorld: true,
      },
      maximumShippingPrice: null,
    });
  });
});

describe("parseMinPurchaseQuantity", () => {
  it("parses DiscountMinimumQuantity", () => {
    expect(
      parseMinPurchaseQuantity({
        __typename: "DiscountMinimumQuantity",
        greaterThanOrEqualToQuantity: 3,
      }),
    ).toBe(3);
  });

  it("returns null for subtotal minimum", () => {
    expect(
      parseMinPurchaseQuantity({
        __typename: "DiscountMinimumSubtotal",
        greaterThanOrEqualToSubtotal: { amount: "50" },
      }),
    ).toBeNull();
  });
});

describe("parseDiscountTargetFromCustomerGets", () => {
  it("maps fixed_amount appliesOnEachItem=true to product", () => {
    expect(
      parseDiscountTargetFromCustomerGets("fixed_amount", {
        value: { __typename: "DiscountAmount", appliesOnEachItem: true },
      }),
    ).toBe("product");
  });

  it("maps fixed_amount appliesOnEachItem=false to order", () => {
    expect(
      parseDiscountTargetFromCustomerGets("fixed_amount", {
        value: { __typename: "DiscountAmount", appliesOnEachItem: false },
      }),
    ).toBe("order");
  });

  it("maps percentage with specific products to product", () => {
    expect(
      parseDiscountTargetFromCustomerGets("percentage", {
        items: { __typename: "DiscountProducts" },
        value: { __typename: "DiscountPercentage" },
      }),
    ).toBe("product");
  });

  it("maps percentage with collections to product", () => {
    expect(
      parseDiscountTargetFromCustomerGets("percentage", {
        items: { __typename: "DiscountCollections" },
        value: { __typename: "DiscountPercentage" },
      }),
    ).toBe("product");
  });

  it("returns null for percentage on all items (Shopify API ambiguous)", () => {
    expect(
      parseDiscountTargetFromCustomerGets("percentage", {
        items: { __typename: "AllDiscountItems" },
        value: { __typename: "DiscountPercentage" },
      }),
    ).toBeNull();
  });

  it("returns null for non-basic discount types", () => {
    expect(parseDiscountTargetFromCustomerGets("free_shipping", {})).toBeNull();
    expect(parseDiscountTargetFromCustomerGets("buy_x_get_y", {})).toBeNull();
  });
});

it("collects real IDs and usage across code pages only for selected Shopify discounts", async()=>{
  const id="gid://shopify/DiscountCodeNode/22";
  const code=(n:number)=>({id:"gid://shopify/DiscountRedeemCode/"+n,code:"GIFT"+n,asyncUsageCount:n===1?1:0});
  const discount={__typename:"DiscountCodeFreeShipping",status:"ACTIVE",usageLimit:200,asyncUsageCount:1,
    codes:{nodes:[code(1),code(2)],pageInfo:{hasNextPage:true,endCursor:"two"}}};
  const graphql=vi.mocked(shopifyGraphql).mockReset();
  graphql.mockResolvedValueOnce({codeDiscountNodes:{nodes:[{id,codeDiscount:discount},{id:id+"1",codeDiscount:discount}],pageInfo:{hasNextPage:false}}})
    .mockResolvedValueOnce({codeDiscountNode:{id,codeDiscount:{codes:{nodes:[code(3)],pageInfo:{hasNextPage:false,endCursor:null}}}}});
  const result=await fetchAllShopifyCodeDiscountSnapshots("qa.myshopify.com","fixture","2026-10",new Set([id]));
  expect(result.snapshots.get(id)?.inventory).toEqual({limit:200,used:1,once:true,codes:[code(1),code(2),code(3)]});
  expect(result.snapshots.get(id+"1")?.inventory).toBeUndefined();
  expect(graphql.mock.calls[0][2]).toMatch(/nodes\s*\{\s*id code asyncUsageCount/);
  expect(graphql.mock.calls[1][3]).toMatchObject({id,after:"two"});
  graphql.mockResolvedValueOnce({nodes:[{id,codeDiscount:discount}]}).mockResolvedValueOnce({codeDiscountNode:{id,codeDiscount:discount}});
  await expect(fetchShopifyCodeDiscountSnapshotsByNodeIds("qa.myshopify.com","fixture",[id],"2026-10",true))
    .rejects.toThrow(/incomplete.*codes/i);
  graphql.mockResolvedValueOnce({nodes:[{id,codeDiscount:{...discount,codes:{nodes:[{code:"NO-ID"}],pageInfo:{hasNextPage:false}}}}]});
  await expect(fetchShopifyCodeDiscountSnapshotsByNodeIds("qa.myshopify.com","fixture",[id],"2026-10",true))
    .rejects.toThrow(/incomplete.*codes/i);
});

it("requests the supported destination list for Shopify discount sync",async()=>{
  const graphql=vi.mocked(shopifyGraphql).mockReset();
  graphql.mockResolvedValueOnce({nodes:[]});
  await fetchShopifyCodeDiscountSnapshotsByNodeIds("qa.myshopify.com","fixture",["gid://shopify/DiscountCodeNode/22"],"2026-10",true);
  expect(graphql.mock.calls[0][2]).toContain("countries");
  expect(graphql.mock.calls[0][2]).not.toContain("includeRestOfWorld");
});

it("syncs only code-based discounts and reads additional pages using the supported Shopify queries",async()=>{
  const graphql=vi.mocked(shopifyGraphql).mockReset();
  const id="gid://shopify/DiscountCodeNode/22";
  const discount={__typename:"DiscountCodeFreeShipping",status:"ACTIVE",usageLimit:200,asyncUsageCount:0,
    codes:{nodes:[],pageInfo:{hasNextPage:true,endCursor:"two"}}};
  graphql.mockResolvedValueOnce({codeDiscountNodes:{nodes:[{id,codeDiscount:discount}],pageInfo:{hasNextPage:false}}})
    .mockResolvedValueOnce({codeDiscountNode:{id,codeDiscount:{codes:{nodes:[],pageInfo:{hasNextPage:false,endCursor:null}}}}});
  await fetchAllShopifyCodeDiscountSnapshots("qa.myshopify.com","fixture","2026-10",new Set([id]));
  expect(graphql.mock.calls[0][2]).toContain('discountNodes(');
  expect(graphql.mock.calls[0][2]).toContain('method:code');
  expect(graphql.mock.calls[1][2]).toContain('discountNode(');
});
