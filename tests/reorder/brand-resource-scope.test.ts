import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { beforeEach, expect, it, vi } from "vitest";
import { handleCreateReorderProduct, handleImportReorderProducts, handleListReorderDiscounts, handleListReorderProducts } from "../../src/api/reorder.js";

const { customer, discounts, products, accounts, insert } = vi.hoisted(() => ({
  customer: vi.fn(), discounts: vi.fn(), products: vi.fn(), accounts: vi.fn(), insert: vi.fn(),
}));
vi.mock("../../src/lib/auth/getCurrentCustomer.js", () => ({ getCurrentCustomer: customer }));
vi.mock("../../src/repositories/reorder-amazon.repo.js", async original => ({
  ...await original<typeof import("../../src/repositories/reorder-amazon.repo.js")>(), listSellingAccounts: accounts,
}));
vi.mock("../../src/repositories/reorder-product.repo.js", async original => ({
  ...await original<typeof import("../../src/repositories/reorder-product.repo.js")>(), createProductVersion: insert,
}));
vi.mock("../../src/services/reorder-discount.service.js", async original => ({
  ...await original<typeof import("../../src/services/reorder-discount.service.js")>(), listReorderDiscounts: discounts,
}));
vi.mock("../../src/services/reorder-product.service.js", async original => ({
  ...await original<typeof import("../../src/services/reorder-product.service.js")>(), listReorderProducts: products,
}));

const allowedAccount = "11111111-1111-4111-8111-111111111111";
const otherAccount = "22222222-2222-4222-8222-222222222222";
const sellerId = "SELLER824";
const asin = "B012345678";
const pdp = `https://www.amazon.com/dp/${asin}?smid=${sellerId}`;
const goodListing = { sellingAccountId: allowedAccount, productName: "QA listing", asin, amazonSellerPdpUrl: pdp, listingConfirmed: true };

beforeEach(() => {
  vi.resetAllMocks();
  customer.mockResolvedValue({customer:{id:824,status:1}});
  accounts.mockResolvedValue([{id:allowedAccount,status:"active",seller_id:sellerId,marketplace_code:"US",marketplace_domain:"amazon.com",label:"QA US"}]);
  insert.mockResolvedValue({id:"new-listing"});
});

async function post(
  payload: Record<string, unknown>,
  {importCsv = false, brandHub = true} = {},
) {
  const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(payload))]), {
    url:`/api/reorder/products${importCsv ? "/import" : ""}${brandHub ? "?view=brand-hub" : ""}`,method:"POST",
  });
  const response = {writeHead:vi.fn(), end:vi.fn()};
  const handler = importCsv ? handleImportReorderProducts : handleCreateReorderProduct;
  await handler(request as unknown as IncomingMessage, response as unknown as ServerResponse);
  return {status:response.writeHead.mock.calls[0]?.[0],body:JSON.parse(response.end.mock.calls[0]?.[0])};
}

it.each([
  ["discounts", handleListReorderDiscounts, discounts],
  ["products", handleListReorderProducts, products],
] as const)("uses the signed-in brand's %s in V1.1 for a read-only account", async (kind, handle, service) => {
  async function get(query: string) {
    const req = {url:`/api/reorder/${kind}${query}`} as IncomingMessage;
    const res = {writeHead:vi.fn(), end:vi.fn(), setHeader:vi.fn()};
    await handle(req, res as unknown as ServerResponse);
    expect(res.writeHead.mock.calls[0]?.[0]).toBe(200);
    return JSON.parse(res.end.mock.calls[0]?.[0]);
  }
  customer.mockResolvedValue({customer:{id:824,status:3}});
  service.mockImplementation(async id => [{id:`listing-${id}`}]);
  expect(await get("?view=brand-hub&customerId=999")).toEqual({[kind]:[{id:"listing-824"}],canWrite:false});
  expect(await get("")).toEqual({[kind]:[{id:"listing-5"}]});
});

it("prevents a read-only account from creating a listing and requires the selected active seller", async () => {
  customer.mockResolvedValue({customer:{id:824,status:3}});
  expect((await post(goodListing)).status).toBe(401);
  expect((await post({csv:"qa"},{importCsv:true})).status).toBe(401);
  expect(accounts).not.toHaveBeenCalled();
  customer.mockResolvedValue({customer:{id:824,status:1}});
  expect((await post({...goodListing,sellingAccountId:otherAccount})).status).toBe(400);
  expect(insert).not.toHaveBeenCalled();
  expect((await post(goodListing)).status).toBe(201);
  expect(insert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({customerId:824,sellingAccountId:allowedAccount}));
});

it.each([
  [{productName:"  "},"Enter a product name"],
  [{asin:""},"ASIN must contain exactly 10 letters or digits"],
  [{asin:"B0-123"},"ASIN must contain exactly 10 letters or digits"],
  [{amazonSellerPdpUrl:""},"must be a valid URL"],
  [{amazonSellerPdpUrl:pdp.replace("amazon.com","amazon.ca")},"selected marketplace domain"],
  [{amazonSellerPdpUrl:pdp.replace(asin,"B099999999")},`must contain ASIN ${asin}`],
  [{amazonSellerPdpUrl:pdp.replace(sellerId,"ANOTHERSHOP")},"matching smid Seller ID"],
  [{amazonSellerPdpUrl:pdp.split("?")[0]},"matching smid Seller ID"],
  [{listingConfirmed:false},"Confirm this listing is correct"],
  [{listingConfirmed:undefined},"Confirm this listing is correct"],
])("rejects the invalid Brand Hub listing fields %o without writing", async (fields, message) => {
  const response = await post({...goodListing,...fields});
  expect(response.status).toBe(400);
  expect(response.body.error).toContain(message);
  expect(insert).not.toHaveBeenCalled();
});

it("preserves the normalized ASIN, seller link and confirmed listing without adding image or SKU requirements", async () => {
  expect((await post({...goodListing,asin:` ${asin.toLowerCase()} `})).status).toBe(201);
  expect(insert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    customerId:824, sellingAccountId:allowedAccount, productName:"QA listing", asin,
    amazonSellerPdpUrl:pdp, attributionUrl:pdp, listingConfirmed:true, sku:"", imageUrl:null,
  }));
});

it("reports invalid Brand Hub CSV rows while importing the independently verified row", async () => {
  const csv = [
    "marketplace,seller id,seller sku,asin,product title,variant / size,seller-specific amazon url",
    `US,${sellerId},,${asin},Good row,,${pdp}`,
    `US,${sellerId},,B0-123,Bad ASIN,,${pdp}`,
    `US,${sellerId},,${asin},Bad PDP,,${pdp.replace(sellerId,"ANOTHERSHOP")}`,
    `US,${sellerId},,${asin},,,${pdp}`,
    `US,${sellerId},,${asin},Missing PDP,,`,
  ].join("\n");
  const response = await post({csv},{importCsv:true});
  expect(response.status).toBe(200);
  expect(response.body).toMatchObject({imported:1,rejected:4,results:[
    {rowNumber:2,productId:"new-listing"},
    {rowNumber:3,error:expect.stringContaining("ASIN must contain exactly 10")},
    {rowNumber:4,error:expect.stringContaining("matching smid Seller ID")},
    {rowNumber:5,error:expect.stringContaining("Enter a product name")},
    {rowNumber:6,error:expect.stringContaining("must be a valid URL")},
  ]});
  expect(insert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({productName:"Good row",asin,amazonSellerPdpUrl:pdp}));
});

it("retains the separate legacy API contract for existing callers", async () => {
  const result = await post({asin:"",productName:"",listingConfirmed:false},{brandHub:false});
  expect(result.status).toBe(201);
  expect(insert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    asin:"0000000000",productName:"Untitled Amazon Catalog Item",amazonSellerPdpUrl:"https://www.amazon.com/",listingConfirmed:true,
  }));
});
