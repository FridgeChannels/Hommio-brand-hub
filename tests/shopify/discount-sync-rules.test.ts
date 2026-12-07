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
