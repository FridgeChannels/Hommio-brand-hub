import { beforeEach, expect, it, vi } from "vitest";
import type { IncomingMessage } from "node:http";
import type { CardContext } from "../../src/api/registered-card.js";
import { TokiCatalogShopError } from "../../src/integrations/toki-client.js";
import { currentTokiMember, tokiWallet } from "../../src/api/card-loyalty.js";
const mocked=vi.hoisted(()=>({rpc:vi.fn(),rows:vi.fn(),benefits:vi.fn(),tier:vi.fn(),member:vi.fn()}));
vi.mock("../../src/integrations/toki-credentials.js",()=>({resolveTokiSecret:async()=>"access"}));
vi.mock("../../src/integrations/toki-program.js",async original=>({...await original<typeof import("../../src/integrations/toki-program.js")>(),readMemberBenefits:mocked.benefits,readShopperTier:mocked.tier}));
vi.mock("../../src/integrations/toki-client.js",async original=>({...await original<typeof import("../../src/integrations/toki-client.js")>(),findTokiMember:mocked.member}));
vi.mock("../../src/clients/supabase.client.js",()=>({getSupabase:()=>({rpc:mocked.rpc,from:()=>({select(){return this},eq(){return this},maybeSingle:mocked.rows})})}));
const req={headers:{cookie:"hommio_session_CARD-QA=fixture"}} as IncomingMessage;
const card={sn:"CARD-QA",customer_id:826} as CardContext;
const identity={shopper:"123",shop:"qa.myshopify.com",secretRef:"test",redemptionUrl:"https://qa.example/club#rewards"};
beforeEach(()=>{
  vi.resetAllMocks();
  mocked.rpc.mockResolvedValue({data:identity});
  mocked.rows.mockResolvedValue({data:{benefits:["Double points"]}});
  mocked.member.mockResolvedValue({id:"user-4",tier:"Other",balance:"12.5"});
  mocked.benefits.mockResolvedValue({tierId:"vip",tier:"VIP",availableBenefits:["Free shipping"]});
});
it("returns customer-facing benefits from their main tier without identifiers used by legacy redemption clients",async()=>{
  expect(await tokiWallet(req,card)).toEqual({provider:"toki",state:"member",tier:"VIP",balance:"12.5",tierBenefits:["Double points"],availableBenefits:["Free shipping"],
    walletUrl:identity.redemptionUrl,benefitsUnavailable:false});
  expect(mocked.rpc).toHaveBeenCalledWith("hommio_save_toki_tier_observation", expect.objectContaining({
    p_customer:826,p_sn:"CARD-QA",p_shop:"qa.myshopify.com",p_shopper:"123",p_tier:"vip",p_secret_ref:"test",
  }));
});

it("records a tier already verified for the card without changing delivery on write failure",async()=>{
  mocked.tier.mockResolvedValue({tierId:"vip",tier:"VIP"});
  mocked.rpc.mockImplementation(async name=>{
    if(name==="hommio_save_toki_tier_observation")throw Error("snapshot store unavailable");
    return {data:identity};
  });
  await expect(currentTokiMember(req,card)).resolves.toMatchObject({state:"member",member:{tierId:"vip"}});
  expect(mocked.tier).toHaveBeenCalledTimes(1);
  expect(mocked.rpc).toHaveBeenCalledWith("hommio_save_toki_tier_observation",expect.objectContaining({p_tier:"vip"}));
});
it("does not return the former account's benefits if sign-out completes during the provider read",async()=>{
  mocked.rpc.mockResolvedValueOnce({data:identity}).mockResolvedValue({data:null});
  expect(await tokiWallet(req,card)).toEqual({provider:"toki",state:"guest"});
});
it("distinguishes unavailable perks from a confirmed empty set and keeps the verified balance",async()=>{
  mocked.benefits.mockRejectedValue(new Error("unavailable"));
  expect(await tokiWallet(req,card)).toMatchObject({state:"member",balance:"12.5",benefitsUnavailable:true,availableBenefits:[]});
});

it("discards personal wallet data after Toki explicitly reports a different shop",async()=>{
  mocked.benefits.mockRejectedValue(new TokiCatalogShopError());
  expect(await tokiWallet(req,card)).toEqual({provider:"toki",state:"unavailable"});
});
it("does not downgrade a legacy merchant credential to REST after a positively mismatched shop",async()=>{
  mocked.tier.mockRejectedValue(new TokiCatalogShopError());
  await expect(currentTokiMember(req,card)).rejects.toBeInstanceOf(TokiCatalogShopError);
  expect(mocked.member).not.toHaveBeenCalled();
});

it("withholds an in-flight wallet after a concurrent permanent grant rejection",async()=>{
  mocked.rpc.mockResolvedValueOnce({data:identity}).mockResolvedValue({data:{...identity,reauthorizationRequired:true}});
  expect(await tokiWallet(req,card)).toEqual({provider:"toki",state:"unavailable"});
});

it("shows the wallet as temporarily unavailable when the chosen Toki store is disconnected",async()=>{
  mocked.rpc.mockResolvedValueOnce({data:null});
  expect(await tokiWallet({headers:{}} as IncomingMessage,card)).toEqual({provider:"toki",state:"unavailable"});
  expect(mocked.rpc).toHaveBeenCalledExactlyOnceWith("hommio_toki_earning_shop",{p_customer:826});
});

it("offers the current store's rewards page after confirming the signed-in shopper is unmatched",async()=>{
  mocked.member.mockResolvedValue(null);
  const updated="https://qa.example/club?locale=en#join";
  mocked.rpc.mockResolvedValueOnce({data:identity}).mockResolvedValue({data:{...identity,redemptionUrl:updated}});
  expect(await tokiWallet(req,{...card,channel:"dtc"})).toEqual({provider:"toki",state:"unmatched",joinUrl:updated});
});

it.each([null,"http://qa.example/rewards","https://user@qa.example/rewards"])("keeps an unmatched wallet usable without a valid rewards page (%s)",async redemptionUrl=>{
  mocked.member.mockResolvedValue(null);
  mocked.rpc.mockResolvedValue({data:{...identity,redemptionUrl}});
  expect(await tokiWallet(req,{...card,channel:"dtc"})).toEqual({provider:"toki",state:"unmatched"});
});

it("withholds the join link after sign-out or a provider lookup failure",async()=>{
  mocked.member.mockResolvedValue(null);
  mocked.rpc.mockResolvedValueOnce({data:identity}).mockResolvedValueOnce({data:null});
  expect(await tokiWallet(req,{...card,channel:"dtc"})).toEqual({provider:"toki",state:"guest"});
  mocked.member.mockRejectedValue(new Error("Toki unavailable"));
  expect(await tokiWallet(req,{...card,channel:"dtc"})).toEqual({provider:"toki",state:"unavailable"});
});
