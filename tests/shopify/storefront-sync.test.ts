import { expect, it, vi } from "vitest";
import { syncDueStorefronts } from "../../src/services/storefront-sync.js";

const mock = vi.hoisted(()=>({config:vi.fn(),verify:vi.fn(),db:vi.fn()}));
vi.mock("../../src/clients/supabase.client.js",()=>({getSupabase:mock.db}));
vi.mock("../../src/api/admin-storefront.js",()=>({verifyConnectedStorefront:mock.verify}));
vi.mock("../../src/repositories/customer-shopify-config.repo.js",()=>({getShopifyConfigByCustomerId:mock.config}));

it("only syncs due grants and reschedules failed jobs without clearing previous verification", async()=>{
  const stamp="2026-01-01T00:00:00Z";
  const rows=[1,2,3].map(customer_id=>({customer_id,storefront_grant_at:stamp,storefront_refresh_at:stamp}));
  const updates:{patch:unknown,where:Record<string,unknown>}[]=[];
  const q={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),lte:vi.fn().mockReturnThis(),order:vi.fn().mockReturnThis(),
    limit:async()=>({data:rows}),update:(patch:unknown)=>{
      const where:Record<string,unknown>={};updates.push({patch,where});
      return {eq(key:string,value:unknown){where[key]=value;return this;}};
    }};
  mock.db.mockReturnValue({from:()=>q});
  mock.config.mockImplementation(async(id:number)=>({installed_at:id===3?"new":stamp,shop_domain:id+".myshopify.com"}));
  mock.verify.mockResolvedValueOnce({domain:"1.myshopify.com",origin:"https://shop.example"}).mockRejectedValueOnce(new Error("timeout"));
  await syncDueStorefronts();
  expect(q.lte).toHaveBeenCalledWith("storefront_refresh_at",expect.any(String));
  expect(mock.verify).toHaveBeenCalledTimes(2);
  expect(updates).toContainEqual({patch:{storefront_origin:"https://shop.example",storefront_shop_domain:"1.myshopify.com"},
    where:{customer_id:1,channel:"dtc",storefront_grant_at:stamp,storefront_refresh_at:stamp}});
  expect(updates).toContainEqual({patch:{storefront_refresh_at:expect.any(String)},
    where:{customer_id:2,channel:"dtc",storefront_grant_at:stamp,storefront_refresh_at:stamp}});
  expect(updates).toHaveLength(2);
});
