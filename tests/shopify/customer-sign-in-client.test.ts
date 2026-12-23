import { expect,it,vi } from "vitest";
import { getCustomerOAuthAppConfig } from "../../src/api/shopify-customer-oauth.js";

const {shop,read} = vi.hoisted(()=>({shop:vi.fn(),read:vi.fn()}));
vi.mock("../../src/repositories/customer-shopify-config.repo.js",()=>({getShopifyConfigByShopDomain:shop}));
vi.mock("../../src/clients/secrets.client.js",()=>({
  shopifyCustomerAccountClientSecretRef:()=>"legacy",hasSecret:async(ref:string)=>ref!=="missing",resolveSecret:read,
}));

it("does not use a stale default secret after switching to Public or when a Confidential reference is missing",async()=>{
  const row={shopify_customer_account_client_id:"client",customer_id:71};
  read.mockResolvedValue("fixture-secret");
  shop.mockResolvedValue({...row,customer_account_type:"public"});
  expect((await getCustomerOAuthAppConfig("demo.myshopify.com")).clientSecret).toBeNull();
  expect(read).not.toHaveBeenCalled();
  for (const ref of [null,"missing"]) {
    shop.mockResolvedValue({...row,customer_account_type:"confidential",shopify_customer_account_client_secret_ref:ref});
    await expect(getCustomerOAuthAppConfig("demo.myshopify.com")).rejects.toThrow(/secret unavailable/);
  }
  shop.mockResolvedValue({...row,customer_account_type:"confidential",shopify_customer_account_client_secret_ref:"current"});
  expect((await getCustomerOAuthAppConfig("demo.myshopify.com")).clientSecret).toBe("fixture-secret");
  expect(read).toHaveBeenCalledWith("current");
  shop.mockResolvedValue(row);
  await getCustomerOAuthAppConfig("demo.myshopify.com");
  expect(read).toHaveBeenCalledWith("legacy");
});
