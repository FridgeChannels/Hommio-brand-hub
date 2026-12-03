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
