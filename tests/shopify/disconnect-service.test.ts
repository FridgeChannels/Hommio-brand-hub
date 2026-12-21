import { expect, it, vi } from "vitest";
import { disconnectShopifyAuthorization } from "../../src/services/brand-config.service.js";

const mock = vi.hoisted(()=>({ rpc:vi.fn(), secret:vi.fn(), read:vi.fn(), write:vi.fn() }));
vi.mock("../../src/clients/supabase.client.js",()=>({getSupabase:()=>({rpc:mock.rpc})}));
vi.mock("../../src/repositories/customer-shopify-config.repo.js",async original=>({
  ...await original<typeof import("../../src/repositories/customer-shopify-config.repo.js")>(),
  getShopifyConfigByCustomerId:mock.read,upsertShopifyConfig:mock.write,
}));
vi.mock("../../src/clients/secrets.client.js",async original=>({
  ...await original<typeof import("../../src/clients/secrets.client.js")>(),
  hasSecret:async()=>true,deleteSecret:mock.secret
}));
it("rejects stale disconnects without independently deleting secrets or re-creating a revoked reservation",async()=>{
  mock.read.mockResolvedValue({customer_id:10,shop_domain:"a.myshopify.com",updated_at:"2026-12-01",access_token_ref:"SHOPIFY_TOKEN_REF_10",status:"active"});
  mock.rpc.mockResolvedValue({data:false,error:null});
  await expect(disconnectShopifyAuthorization(10)).rejects.toThrow(/changed/i);
  expect(mock.rpc).toHaveBeenCalledWith("hommio_disconnect_shopify",{
    p_customer:10,p_shop:"a.myshopify.com",p_ref:"SHOPIFY_TOKEN_REF_10",p_updated_at:"2026-12-01"
  });
  expect(mock.secret).not.toHaveBeenCalled();
  expect(mock.write).not.toHaveBeenCalled();
});
