import { it, expect, vi } from "vitest";
import { findTokiMember, creditTokiAction, probeToki, TOKI_API_ORIGIN } from "../../src/integrations/toki-client.js";
const config = { apiKey: "test-key", apiUrl: TOKI_API_ORIGIN };
it("selects only the exact Shopify customer and preserves the supplier balance", async () => {
  const fetcher = vi.fn(async () => Response.json({users:[
    {id:"other",shopifyCustomerId:"88",balance:"999"},
    {id:"alice",shopifyCustomerId:"17",balance:"23.500000000000000000",currentTier:{name:"VIP"}}
  ]}));
  expect(await findTokiMember(config,"gid://shopify/Customer/17",fetcher)).toEqual({id:"alice",balance:"23.5",tier:"VIP"});
  expect(fetcher.mock.calls[0][0]).toBe(TOKI_API_ORIGIN+"/external/users?shopifyCustomerId=17");
});
it("fails closed on an ambiguous member, a bad response or a malformed credential probe", async()=>{
  const row={id:"a",shopifyCustomerId:"17",balance:"0"};
  expect(await findTokiMember(config,"17",async()=>Response.json({users:[]}))).toBeNull();
  await expect(findTokiMember(config,"17",async()=>Response.json({users:[row,row]}))).rejects.toThrow();
  expect((await probeToki(config,async()=>Response.json({errors:["bad key"]}))).ok).toBe(false);
});
it("submits the configured amount once and does not retry unclear writes", async()=>{
  const fetcher=vi.fn(async()=>Response.json({ok:true}));
  await creditTokiAction(config,"alice","complete_survey",12,"submission-1",fetcher);
  expect(fetcher).toHaveBeenCalledTimes(1);
  const [url, request]=fetcher.mock.calls[0];
  expect(url).toBe(TOKI_API_ORIGIN+"/external/users/alice/transactions");
  expect(JSON.parse(request.body)).toMatchObject({type:"ADDED",amount:"12",description:expect.stringContaining("complete_survey")});
  const failed=vi.fn(async()=>{throw new Error("timeout");});
  await expect(creditTokiAction(config,"alice","complete_survey",12,"submission-1",failed)).rejects.toThrow();
  expect(failed).toHaveBeenCalledTimes(1);
});

it("sends the verified Shopify domain in REST requests for a store-scoped credential",async()=>{
  const fetcher=vi.fn(async()=>Response.json({users:[]}));
  await findTokiMember({...config,shopDomain:"store-a.myshopify.com"},"17",fetcher);
  expect(fetcher.mock.calls[0][1].headers).toMatchObject({"X-Shop-Domain":"store-a.myshopify.com"});
});
