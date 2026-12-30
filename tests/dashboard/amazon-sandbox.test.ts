import { afterEach, expect, it, vi } from "vitest";
import { readAmazonSandbox } from "../../src/services/amazon-catalog.service.js";

const credentials = { clientId: "sample", clientSecret: "secret", refreshToken: "refresh" };
const marketplaceId = "ATVPDKIKX0DER";
const item = { asin: "B07N4M94X4", summaries: [{ marketplaceId, brand: "Samsung", itemName: "TV" }] };
afterEach(() => { vi.unstubAllGlobals(); });
function setup(response: Response) {
  const request = vi.fn().mockResolvedValueOnce(Response.json({access_token:"temporary"})).mockResolvedValueOnce(response);
  vi.stubGlobal("fetch", request);
  return request;
}
it("exchanges LWA and reads only the US static Catalog example", async () => {
  const request = setup(Response.json(item));
  expect(await readAmazonSandbox(credentials)).toMatchObject({asin:item.asin, title:"TV",brand:"Samsung"});
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[0][0].href).toBe("https://api.amazon.com/auth/o2/token");
  const [url, init] = request.mock.calls[1];
  expect(url.origin + url.pathname).toBe("https://sandbox.sellingpartnerapi-na.amazon.com/catalog/2022-04-01/items/B07N4M94X4");
  expect(url.searchParams.get("marketplaceIds")).toBe(marketplaceId);
  expect(init.headers["x-amz-access-token"]).toBe("temporary");
  expect(init.redirect).toBe("error");
});
it("stops after failed authorization without echoing secrets", async () => {
  const request = vi.fn().mockResolvedValue(new Response("secret",{status:401}));
  vi.stubGlobal("fetch",request);
  await expect(readAmazonSandbox(credentials)).rejects.toThrow(/could not exchange/);
  expect(request).toHaveBeenCalledTimes(1);
});
it.each([{...item,asin:"OTHER"}, {...item,summaries:[]}])("rejects missing or mismatched data", async data => {
  setup(Response.json(data));
  await expect(readAmazonSandbox(credentials)).rejects.toThrow(/sample/);
});
