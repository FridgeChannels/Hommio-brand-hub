import { createClient } from "@supabase/supabase-js";
import { expect, it, vi } from "vitest";
import { findBestAssignmentForRedemption } from "../../src/repositories/coupon-assignment.repo.js";

const database = vi.hoisted(() => vi.fn());
vi.mock("../../src/clients/supabase.client.js", () => ({getSupabase:database}));

it("requires an unambiguous assignment across the numeric and GID forms of one customer ID", async () => {
  const rows = [{assignment_id:"first",fc_user_id:"customer"}];
  const fetch = vi.fn(async (url: RequestInfo | URL) => {
    const params = new URL(String(url)).searchParams;
    expect(params.get("customer_id")).toBe("eq.42");
    expect(params.get("coupon_code_id")).toBe("eq.code");
    expect(params.get("shopify_customer_id")).toBe("in.(17,gid://shopify/Customer/17)");
    expect(params.get("select")).toBe("assignment_id,fc_user_id");
    expect(params.get("limit")).toBe("2");
    return Response.json(rows);
  });
  database.mockReturnValue(createClient("https://test.example","local-test",{global:{fetch}}));
  const scope = {customerId:42,couponCodeId:"code"};
  expect(await findBestAssignmentForRedemption({...scope,shopifyCustomerId:"17"})).toEqual(rows[0]);
  rows.push({assignment_id:"second",fc_user_id:"customer"});
  expect(await findBestAssignmentForRedemption({...scope,shopifyCustomerId:"gid://shopify/Customer/17"})).toBeNull();
  expect(await findBestAssignmentForRedemption({...scope,shopifyCustomerId:""})).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
});
