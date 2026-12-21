import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readShopifyCatalog, shopifyCatalogSource } from "../../src/repositories/shopify-catalog.js";

const { readConfig, hasSecret, resolveSecret } = vi.hoisted(() => ({
  readConfig: vi.fn(), hasSecret: vi.fn(), resolveSecret: vi.fn(),
}));
vi.mock("../../src/repositories/customer-shopify-config.repo.js", () => ({
  getShopifyConfigByCustomerId: readConfig,
}));
vi.mock("../../src/clients/secrets.client.js", () => ({ hasSecret, resolveSecret }));

beforeEach(() => {
  readConfig.mockReset().mockResolvedValue({
    shop_domain: "catalog-qa.myshopify.com",
    api_version: "2025-04",
    access_token_ref: "shop-credential",
  });
  hasSecret.mockReset().mockResolvedValue(true);
  resolveSecret.mockReset().mockResolvedValue("fixture-token");
});
afterEach(() => vi.unstubAllGlobals());

it("reads successive pages for one authorized merchant and preserves real null storefront URLs", async () => {
  const sample = {
    id: "gid://shopify/Product/11", title: "Test chocolate", handle: "chocolate",
    tags: ["gift"], vendor: "Test", productType: "Snack", status: "ACTIVE",
    onlineStoreUrl: null, featuredImage: null,
    variants: { nodes: [{ sku: "BAR-42", price: "9.00" }] },
  };
  const reply = (nodes: unknown[], hasNextPage: boolean, endCursor?: string) =>
    Response.json({ data: { products: { nodes, pageInfo: { hasNextPage, endCursor } } } });
  const fetch = vi.fn().mockResolvedValueOnce(reply([sample], true, "next"))
    .mockResolvedValueOnce(reply([], false));
  vi.stubGlobal("fetch", fetch);
  const catalog = await readShopifyCatalog(824);
  expect(readConfig).toHaveBeenCalledWith(824, { activeOnly: true });
  expect(resolveSecret).toHaveBeenCalledWith("shop-credential");
  expect(fetch.mock.calls.map(([url, init]) => [url, JSON.parse(init.body).variables.cursor])).toEqual([
    ["https://catalog-qa.myshopify.com/admin/api/2025-04/graphql.json", null],
    ["https://catalog-qa.myshopify.com/admin/api/2025-04/graphql.json", "next"],
  ]);
  expect(catalog.products).toEqual([expect.objectContaining({ channel: "dtc", url: null, sku: "BAR-42" })]);
  expect(catalog.revision).toMatch(/^[a-f0-9]{64}$/);
});

it("rejects a missing credential and invalid tenant store before making an external request", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  hasSecret.mockResolvedValue(false);
  await expect(shopifyCatalogSource(824)).resolves.toBeNull();
  readConfig.mockResolvedValue({ shop_domain: "foreign.example", api_version: "2025-04", access_token_ref: "test" });
  await expect(readShopifyCatalog(824)).rejects.toThrow("Connect Shopify");
  expect(fetch).not.toHaveBeenCalled();
});

it("rejects GraphQL errors instead of treating them as an empty catalog", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ errors: [{ message: "Denied" }] })));
  await expect(readShopifyCatalog(824)).rejects.toThrow("authorized product catalog");
});

it("reads standard rating summaries with the product grant and keeps products with no readable rating", async () => {
  const product = {
    id: "gid://shopify/Product/11", title: "Catalog item", handle: "item", tags: [],
    status: "ACTIVE", onlineStoreUrl: null, featuredImage: null, variants: { nodes: [] },
  };
  const fetch = vi.fn().mockResolvedValue(Response.json({
    data: { products: { nodes: [
      { ...product, reviewRating: { type: "rating", value: '{"value":"4.7","scale_min":"1.0","scale_max":"5.0"}' }, reviewCount: { type: "number_integer", value: "11" } },
      { ...product, id: "gid://shopify/Product/12", reviewRating: null, reviewCount: null },
      { ...product, id: "gid://shopify/Product/13", reviewRating: { type: "rating", value: "invalid" }, reviewCount: { type: "number_integer", value: "20" } },
    ], pageInfo: { hasNextPage: false } } },
    errors: [{ message: "Rating unavailable", path: ["products", "nodes", 1, "reviewRating"] }],
  }));
  vi.stubGlobal("fetch", fetch);
  const { products } = await readShopifyCatalog(824);
  expect(JSON.parse(fetch.mock.calls[0][1].body).query).toContain('key: "rating_count"');
  expect(products.map(row => [row.shopifyRating, row.shopifyRatingCount])).toEqual([[4.7, 11], [null, null], [null, null]]);
});

it("includes labeled nutrition and late variants in the saved catalog revision", async () => {
  const item = {
    id:"gid://shopify/Product/7", title:"Catalog item",handle:"item",tags:[],vendor:"Brand",productType:"Food",status:"ACTIVE",
    onlineStoreUrl:null,featuredImage:null,descriptionHtml:"<p>12 g protein per bar</p><script>unpublished()</script>",
    options:[{name:"Size",values:["Small","Large"]}], publicSpecs:{type:"multi_line_text_field",value:"Sugar: 2 g per bar"},
    variants:{nodes:[{title:"Small",sku:"S",price:"2"}],pageInfo:{hasNextPage:true,endCursor:"tail"}},
  };
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json({data:{products:{nodes:[item],pageInfo:{hasNextPage:false}}}}))
    .mockResolvedValueOnce(Response.json({data:{product:{variants:{nodes:[{title:"Large",sku:"L",price:"4"}],pageInfo:{hasNextPage:false}}}}})));
  const { products } = await readShopifyCatalog(824);
  expect(products[0]?.quikrDetails).toEqual(["12 g protein per bar","Sugar: 2 g per bar","Size: Small, Large","Small · SKU S","Large · SKU L"]);
});

it("explicitly reads Active and Draft pages for the claimed daily store", async () => {
  const dailyForShop = "catalog-qa.myshopify.com";
  const draft = {
    id: "gid://shopify/Product/12", title: "Draft product", handle: "draft",
    tags: [], status: "DRAFT", onlineStoreUrl: null, featuredImage: null,
    variants: { nodes: [], pageInfo: { hasNextPage: true, endCursor: "draft-variant-tail" } },
  };
  const active = {
    ...draft, id: "gid://shopify/Product/13", title: "Active product", handle: "active", status: "ACTIVE",
    variants: { nodes: [{ sku: "FRESH-1", price: "3.00" }] },
  };
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ data: { products: { nodes: [draft], pageInfo: { hasNextPage: true, endCursor: "next" } } } }))
    .mockResolvedValueOnce(Response.json({ data: { products: { nodes: [active], pageInfo: { hasNextPage: false } } } }));
  vi.stubGlobal("fetch", fetch);

  const { products } = await readShopifyCatalog(824, { dailyForShop });
  expect(products.map(product => product.status)).toEqual(["draft", "active"]);
  expect(fetch.mock.calls.map(([, init]) => JSON.parse(init.body).variables)).toEqual([
    { cursor: null, search: "status:active,draft" },
    { cursor: "next", search: "status:active,draft" },
  ]);

  await expect(readShopifyCatalog(824, { dailyForShop: "other.myshopify.com" })).rejects.toThrow("Shopify store changed");
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("rejects a repeated page cursor even when a later response claims the snapshot is complete", async () => {
  const reply = (hasNextPage: boolean) => Response.json({
    data: { products: { nodes: [], pageInfo: { hasNextPage, endCursor: "same-cursor" } } },
  });
  const fetch = vi.fn().mockResolvedValueOnce(reply(true)).mockResolvedValueOnce(reply(true)).mockResolvedValueOnce(reply(false));
  vi.stubGlobal("fetch", fetch);
  await expect(readShopifyCatalog(824, { dailyForShop: "catalog-qa.myshopify.com" })).rejects.toThrow(/incomplete/i);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("keeps unlisted Shopify products out of available manual imports", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
    data: { products: { nodes: [{
      id: "gid://shopify/Product/18", title: "Direct link only", handle: "direct-link", tags: [],
      status: "UNLISTED", onlineStoreUrl: null, featuredImage: null, variants: { nodes: [] },
    }], pageInfo: { hasNextPage: false } } },
  })));
  const { products } = await readShopifyCatalog(824);
  expect(products).toEqual([expect.objectContaining({ status: "archived" })]);
});

it("derives one Shopify pack size across every variant without assuming a store or guessing from descriptions", async () => {
  const sample = {
    title: "Gift box", handle: "gift-box", tags: [], vendor: "Any brand", productType: "Food",
    status: "ACTIVE", onlineStoreUrl: null, featuredImage: null, descriptionHtml: "<p>20 g and Pack of 40</p>",
  };
  const unit = (quantityValue: number, quantityUnit = "ITEM") => ({
    unitPriceMeasurement: { measuredType: quantityUnit === "ITEM" ? "COUNT" : "WEIGHT", quantityUnit, quantityValue },
  });
  const option = (name: string, value: string) => ({ selectedOptions: [{ name, value }] });
  const rows = [
    { nodes: [unit(12), option("Pack size", "12")] },
    { nodes: [option("Size", "6-pack"), { title: "Box of 6" }] },
    { nodes: [{ title: "Default Title" }] },
    { nodes: [unit(24, "G"), option("Size", "24")] },
    { nodes: [unit(10)], pageInfo: { hasNextPage: true, endCursor: "more" } },
    { nodes: [unit(16), { title: "Default Title" }] },
    { nodes: [unit(10), unit(12)] },
    { nodes: [{ title: "Default Title" }] },
    { nodes: [unit(10), { title: "Default Title" }] },
    { nodes: [option("Count", "0")] },
    { nodes: [option("Size", "6 Pack — 12 fl oz (355 mL) cans")] },
    { nodes: [option("Size", "12 fl oz (355 mL) cans")] },
  ].map((variants, i) => ({
    ...sample, id: "gid://shopify/Product/" + i, variants,
    ...(i >= 6 && i <= 8 && { packSize: { type: "number_integer", value: "12" } }),
  }));
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ data: { products: { nodes: rows, pageInfo: { hasNextPage: false } } } }))
    .mockResolvedValueOnce(Response.json({ data: { product: { variants: { nodes: [unit(12)], pageInfo: { hasNextPage: false } } } } }));
  vi.stubGlobal("fetch", fetch);
  const { products } = await readShopifyCatalog(824);
  expect(products.map(product => product.packSize)).toEqual([12, 6, null, null, null, null, null, 12, null, null, 6, null]);
  for (const [, request] of fetch.mock.calls) {
    expect(JSON.parse(request.body).query).toContain("unitPriceMeasurement");
    expect(JSON.parse(request.body).query).toContain("selectedOptions");
  }
});

it("discovers collections and reads selected members in paginated Shopify default order", async () => {
  const { readShopifyCollectionOptions, readShopifyCollectionMembers } = await import("../../src/repositories/shopify-collections.js");
  const id = "gid://shopify/Collection/502312763669";
  const product = (id: number) => ({ id: "gid://shopify/Product/" + id });
  const page = (nodes: unknown[], next?: string) => ({
    nodes, pageInfo: { hasNextPage: !!next, endCursor: next ?? null },
  });
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json({ data: { collections: page([{ id, title: "Featured Flavors" }], "options") } }))
    .mockResolvedValueOnce(Response.json({ data: { collections: page([]) } }))
    .mockResolvedValueOnce(Response.json({ data: { collection: { title: "Featured Flavors", products: page([product(2)], "members") } } }))
    .mockResolvedValueOnce(Response.json({ data: { collection: { title: "Featured Flavors", products: page([product(1)]) } } }));
  vi.stubGlobal("fetch", fetch);
  const source = await shopifyCatalogSource(826);
  expect(await readShopifyCollectionOptions(source!)).toEqual([{ id, title: "Featured Flavors" }]);
  expect(await readShopifyCollectionMembers(source!, [id])).toEqual([
    { id, title: "Featured Flavors", productIds: [product(2).id, product(1).id] },
  ]);
  expect(fetch.mock.calls.slice(2).map(([, init]) => [JSON.parse(init.body).variables.cursor, JSON.parse(init.body).query]))
    .toEqual([[null, expect.stringContaining("sortKey: COLLECTION_DEFAULT")], ["members", expect.stringContaining("sortKey: COLLECTION_DEFAULT")]]);
});

it("invalidates a preview when the same shop is rebound with identical products", async () => {
  const config = { shop_domain: "catalog-qa.myshopify.com", api_version: "2025-04", access_token_ref: "shop-credential" };
  const first = "2026-12-01T00:00:00Z";
  readConfig.mockResolvedValueOnce({ ...config, updated_at: first }).mockResolvedValueOnce({ ...config, updated_at: first })
    .mockResolvedValueOnce({ ...config, updated_at: "2026-12-02T00:00:00Z" });
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ data: { products: { nodes: [], pageInfo: { hasNextPage: false } } } })));
  const before = await readShopifyCatalog(824);
  expect((await readShopifyCatalog(824)).revision).toBe(before.revision);
  expect((await readShopifyCatalog(824)).revision).not.toBe(before.revision);
});

it("keeps complete variant evidence for daily profiles outside the shopper-facing product data",async()=>{
  const v={id:"gid://shopify/ProductVariant/51",sku:"A",price:"4",selectedOptions:[{name:"Flavor",value:"Vanilla"}]};
  const row={id:"gid://shopify/Product/41",title:"Ice cream",handle:"ice",tags:[],vendor:"Test",productType:"Food",status:"ACTIVE",
    onlineStoreUrl:null,featuredImage:null,variants:{nodes:[v],pageInfo:{hasNextPage:false}}};
  const fetch=vi.fn().mockResolvedValue(Response.json({data:{products:{nodes:[row],pageInfo:{hasNextPage:false}}}}));
  vi.stubGlobal("fetch",fetch);
  const result=await readShopifyCatalog(824,{dailyForShop:"catalog-qa.myshopify.com"});
  expect(result.profileRows).toEqual([{gid:row.id,variants:[{ref:v.id,sku:"A",options:{Flavor:"Vanilla"}}]}]);
  expect(result.products[0]).not.toHaveProperty("variants");
  expect(JSON.parse(fetch.mock.calls[0][1].body).query).toMatch(/variants\(first: 10\)\s*\{ nodes \{\s*id\b/);
});
