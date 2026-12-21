import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { getSupabase } from "../../src/clients/supabase.client.js";
import { listCouponCatalog, listShopifyCouponDisplays } from "../../src/repositories/hommio-coupon.repo.js";
import { listCouponDisplayCampaigns } from "../../src/repositories/coupon-campaign.repo.js";

vi.mock("../../src/clients/supabase.client.js", () => ({getSupabase:vi.fn()}));

it("includes imported Shopify coupons beyond the database row limit in sync and both lists", async () => {
  const rows = Array.from({length:1001},(_,i)=>({
    id:String(i),coupon_id:String(i),campaign_id:String(i),source:"shopify",
    external_id:"gid://shopify/DiscountCodeNode/"+(i+1),display:{codes:["CODE"+i]},
  }));
  vi.mocked(getSupabase).mockReturnValue(createClient("http://local","test-key",{global:{fetch:async input=>{
    const params = new URL(String(input)).searchParams;
    expect(params.get("customer_id")).toBe("eq.824");
    const offset = Number(params.get("offset"));
    const limit = Math.min(1000, Number(params.get("limit") ?? 1000));
    return Response.json(rows.slice(offset,offset+limit));
  }}}));
  const [coupons,displays,campaigns] = await Promise.all([
    listCouponCatalog(824,"dtc"),listShopifyCouponDisplays(824),listCouponDisplayCampaigns(824),
  ]);
  expect([coupons.length,displays.size,campaigns.length]).toEqual([1001,1001,1001]);
  expect(coupons[1000].externalId).toBe("gid://shopify/DiscountCodeNode/1001");
  expect(displays.get("1000")?.codes).toEqual(["CODE1000"]);
  expect(campaigns[1000].campaign_id).toBe("1000");
});

it("loads saved Shopify candidates without unrelated redemption, Amazon and local voucher data",async()=>{
  const requests: URL[]=[];
  vi.mocked(getSupabase).mockReturnValue(createClient("http://local","test-key",{global:{fetch:async input=>{
    requests.push(new URL(String(input)));
    return Response.json([]);
  }}}));
  await listCouponCatalog(824,"dtc","shopify-import");
  await listCouponDisplayCampaigns(824,undefined,"shopify-import");
  const [directory,issuer]=requests.map(request=>request.searchParams);
  expect(directory.get("channel")).toBe("eq.dtc");
  expect(directory.get("source")).toBe("eq.shopify");
  expect(directory.get("select")).not.toMatch(/coupon_unlock|coupon_asin/);
  expect(issuer.get("shopify_discount_node_id")).toBe("not.is.null");
  expect(issuer.get("select")).toContain("synced_codes:fc_coupon_code");
  expect(issuer.get("select")).not.toContain("local_codes");
  for(const params of [directory,issuer]) expect(params.get("customer_id")).toBe("eq.824");
});
