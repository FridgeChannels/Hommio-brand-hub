import { expect, it, vi } from "vitest";
import { shopifyGraphql } from "../../src/clients/shopify.client.js";
import { fetchOrderById } from "../../src/shopify/order.api.js";

vi.mock("../../src/clients/shopify.client.js", () => ({shopifyGraphql:vi.fn()}));

it("requests only order accounting, coupon and customer ID fields during manual sync", async () => {
  vi.mocked(shopifyGraphql).mockResolvedValue({order:{
    id:"gid://shopify/Order/42", name:"#42", totalPriceSet:{shopMoney:{amount:"10",currencyCode:"USD"}},
    totalDiscountsSet:{shopMoney:{amount:"2"}}, customer:{id:"gid://shopify/Customer/7"}, discountCodes:["VANILLA"]
  }});
  const order=await fetchOrderById("local-shop.example","local-test","gid://shopify/Order/42");
  const document=vi.mocked(shopifyGraphql).mock.calls[0]![2];
  expect(document).not.toMatch(/email|phone|address/i);
  expect(order).toMatchObject({customerId:"gid://shopify/Customer/7",totalPrice:"10",discountCodes:["VANILLA"]});
  expect(order).not.toHaveProperty("email");
});
