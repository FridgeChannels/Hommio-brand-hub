import { afterEach, expect, it, vi } from "vitest";
import { fetchShopifyCustomerProfile } from "../../src/shopify/customer-account.api.js";

afterEach(() => vi.unstubAllGlobals());

it("binds with the provider customer ID while ignoring unsolicited profile attributes", async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({data:{customer:{
    id:"gid://shopify/Customer/42", emailAddress:{emailAddress:"synthetic@example.invalid"}, firstName:"Synthetic",
  }}}));
  vi.stubGlobal("fetch",fetcher);
  const profile = await fetchShopifyCustomerProfile("https://shop.example/graphql","local-token","https://consumer.example");
  expect(JSON.parse(fetcher.mock.calls[0]![1].body).query).toMatch(/customer\s*\{\s*id\s*\}/);
  expect(profile).toEqual({id:"gid://shopify/Customer/42"});
});
