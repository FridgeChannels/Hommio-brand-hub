import {afterEach,beforeEach,expect,it,vi} from "vitest";
import {backfillTokiRewardAmount,deliverTokiEvent,syncNextTokiRule} from "../../src/integrations/toki-activity-delivery.js";
import {TokiActivityMissingAfterWrite,TokiMappedSettingsMismatch} from "../../src/integrations/toki-activities.js";
import {TokiMutationRejected} from "../../src/integrations/toki-program.js";
const stubs=vi.hoisted(()=>({rpc:vi.fn(),from:vi.fn(),member:vi.fn(),secret:vi.fn(),post:vi.fn(),check:vi.fn(),sync:vi.fn()}));
vi.mock("../../src/clients/supabase.client.js",()=>({getSupabase:()=>({rpc:stubs.rpc,from:stubs.from})}));
vi.mock("../../src/integrations/toki-client.js",()=>({TOKI_API_ORIGIN:"https://api.buildwithtoki.com",findTokiMember:stubs.member}));
vi.mock("../../src/integrations/toki-credentials.js",()=>({resolveTokiSecret:stubs.secret}));
vi.mock("../../src/integrations/toki-activities.js",async original=>({...await original<typeof import("../../src/integrations/toki-activities.js")>(),completeActivity:stubs.post,findCompletion:stubs.check,syncActivity:stubs.sync}));
const base={id:"event",rule_key:"survey:S",lease:"lease",rule_version:1,operation_id:"op",shopper:"17",occurred_at:"2026-01-01T00:00:00Z",activity_id:"A",secret_ref:"grant",customer_id:1,shop_domain:"qa.myshopify.com",receipt:null};
let job:{verify_only:boolean}&typeof base;
beforeEach(()=>{
 vi.resetAllMocks();job={...base,verify_only:false};
 stubs.rpc.mockImplementation(async(name)=>({data:name==="hommio_claim_toki_event"?[job]:true}));
 stubs.member.mockResolvedValue({id:"member",email:"a@test.example"});stubs.secret.mockResolvedValue("access");
 stubs.post.mockResolvedValue("receipt");stubs.check.mockResolvedValue({id:"receipt",verificationStatus:"approved",rewardAmount:8});
});
afterEach(()=>vi.unstubAllGlobals());
it("persists a definitive forbidden response as a terminal failure without a provider receipt",async()=>{
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response('{}',{status:403})));
 stubs.post.mockImplementationOnce((_access,_shop,_event,send)=>send('https://api.buildwithtoki.com/external/activities/A/complete',{method:'POST'}));
 expect(await deliverTokiEvent()).toEqual({state:'denied',points:0});
 expect(stubs.rpc).toHaveBeenLastCalledWith('hommio_finish_toki_event_diagnosed',expect.objectContaining({p_state:'denied',p_error:'HTTP_403',p_receipt:null}));
 expect(stubs.check).not.toHaveBeenCalled();
});
it("keeps rate limits retryable and reports an actual pending approval separately",async()=>{
 vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response('{}',{status:429})));
 stubs.post.mockImplementationOnce((_access,_shop,_event,send)=>send('https://api.buildwithtoki.com/external/activities/A/complete',{method:'POST'}));
 expect(await deliverTokiEvent()).toEqual({state:'queued',points:0});
 expect(stubs.rpc).toHaveBeenLastCalledWith('hommio_finish_toki_event_diagnosed',expect.objectContaining({p_error:'HTTP_429'}));
 stubs.check.mockResolvedValueOnce({id:'receipt',verificationStatus:'pending'});
 expect(await deliverTokiEvent()).toEqual({state:'pending_provider',points:0});
 expect(stubs.rpc).toHaveBeenLastCalledWith('hommio_finish_toki_event_diagnosed',expect.objectContaining({p_state:'pending_provider',p_error:null,p_receipt:'receipt'}));
});
it("returns only the supplier-confirmed amount and stores its receipt",async()=>{
 expect(await deliverTokiEvent({customerId:1,ruleKey:"survey:S",operation:"op"})).toEqual({state:"confirmed",points:8});
 expect(stubs.member).toHaveBeenCalledWith(expect.objectContaining({shopDomain:"qa.myshopify.com"}),"17");
 expect(stubs.rpc).toHaveBeenLastCalledWith("hommio_finish_toki_event_diagnosed",{p_id:"event",p_lease:"lease",p_state:"confirmed",p_receipt:"receipt",p_reward_amount:8,p_error:null});
});
it("persists an unknown write then uses only lookup when the lease is retried",async()=>{
 stubs.post.mockRejectedValueOnce(new Error("timeout"));
 expect(await deliverTokiEvent()).toEqual({state:"verify",points:0});expect(stubs.post).toHaveBeenCalledTimes(1);
 job.verify_only=true;
 expect(await deliverTokiEvent()).toEqual({state:"confirmed",points:8});expect(stubs.post).toHaveBeenCalledTimes(1);
});
it("skips the provider write if the shopper cannot be matched or the rule was superseded",async()=>{
 stubs.member.mockResolvedValueOnce(null);expect(await deliverTokiEvent()).toEqual({state:"queued",points:0});
 stubs.rpc.mockImplementation(async(name)=>({data:name==="hommio_claim_toki_event"?[job]:false}));
 expect(await deliverTokiEvent()).toEqual({state:"queued",points:0});expect(stubs.post).not.toHaveBeenCalled();
});

it("backfills only a matching approved receipt, without sending another award", async () => {
  stubs.rpc.mockImplementation(async (name) => ({
    data: name === "hommio_claim_toki_reward_backfill" ? [{ ...base, receipt: "receipt", verify_only: true }] : true,
  }));
  stubs.check.mockResolvedValueOnce({ id: "different", verificationStatus: "approved", rewardAmount: 11 });
  await backfillTokiRewardAmount();
  expect(stubs.rpc).toHaveBeenLastCalledWith("hommio_finish_toki_event_diagnosed",
    expect.objectContaining({ p_state: "confirmed", p_receipt: "receipt", p_reward_amount: null }));
  await backfillTokiRewardAmount();
  expect(stubs.rpc).toHaveBeenLastCalledWith("hommio_finish_toki_event_diagnosed",
    expect.objectContaining({ p_state: "confirmed", p_receipt: "receipt", p_reward_amount: 8 }));
  expect(stubs.post).not.toHaveBeenCalled();
});
it("sends a complete absence proof to the guarded rule recovery RPC, and preserves the provider rejection code",async()=>{
 const rule={...base,rule_key:'open_card',version:1,external_id:null,desired:{points:5},verify_only:true};
 stubs.rpc.mockImplementation(async(name)=>({data:name==='hommio_claim_toki_rule_reconciled'?[rule]:[]}));
 stubs.sync.mockRejectedValueOnce(new TokiActivityMissingAfterWrite());
 await syncNextTokiRule(1);
 expect(stubs.rpc).toHaveBeenLastCalledWith('hommio_finish_toki_rule_reconciled',expect.objectContaining({p_id:rule.id,p_version:1,p_missing:true,p_rejected:false,p_error:'ACTIVITY_NOT_FOUND'}));
 rule.verify_only=false;
 stubs.sync.mockRejectedValueOnce(new TokiMutationRejected('BAD_USER_INPUT'));
 await syncNextTokiRule(1);
 expect(stubs.rpc).toHaveBeenLastCalledWith('hommio_finish_toki_rule_reconciled',expect.objectContaining({p_missing:false,p_rejected:true,p_error:'BAD_USER_INPUT'}));
});

it("passes the owned Open card ID to the read-only reconciliation step",async()=>{
 const rule={...base,rule_key:'open_card',version:2,external_id:'original',desired:{points:10},verify_only:true};
 stubs.rpc.mockImplementation(async(name)=>({data:name==='hommio_claim_toki_rule_reconciled'?[rule]:[]}));
 stubs.sync.mockRejectedValueOnce(new TokiMappedSettingsMismatch());
 await syncNextTokiRule(1);
 expect(stubs.rpc).toHaveBeenLastCalledWith('hommio_finish_toki_rule_reconciled',expect.objectContaining({
   p_external:'original',p_error:'MAPPED_SETTINGS_MISMATCH',p_version:2,p_ok:false,p_missing:false,p_rejected:false,
 }));
 expect(stubs.post).not.toHaveBeenCalled();
});

it("reads a settled survey when a worker already took the lease and keeps an outstanding receipt pending",async()=>{
  const {surveyReward}=await import("../../src/api/card-rewards.js");
  const card={customer_id:1,sn:"SURVEY-QA",channel:"dtc",toki:true} as Parameters<typeof surveyReward>[0];
  stubs.rpc.mockImplementation(async name=>({data:name==="hommio_claim_toki_event"?[]:{shop:"shop",shopper:"member"}}));
  const query={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),in:vi.fn().mockReturnThis(),
    then:(resolve:(row:unknown)=>unknown)=>resolve({data:[row]})};
  let row={operation_id:"op",state:"confirmed",reward_amount:20 as number|null};
  stubs.from.mockReturnValue(query);
  expect(await surveyReward(card,"hash","survey-id","op",true)).toEqual({state:"credited",points:20});
  row={...row,state:"verify",reward_amount:null};
  expect(await surveyReward(card,"hash","survey-id","op",true)).toEqual({state:"pending"});
  expect(stubs.post).not.toHaveBeenCalled();
});

it("rechecks a newly issued survey receipt once before deferring reconciliation",async()=>{
  stubs.check.mockResolvedValueOnce(null);
  expect(await deliverTokiEvent()).toEqual({state:"confirmed",points:8});
  expect(stubs.post).toHaveBeenCalledTimes(1);
  expect(stubs.check).toHaveBeenCalledTimes(2);
});

it("keeps the approved receipt for backfill when the second amount lookup is unavailable",async()=>{
  stubs.check.mockResolvedValueOnce({id:"receipt",verificationStatus:"approved",rewardAmount:null}).mockRejectedValueOnce(Error("unavailable"));
  expect(await deliverTokiEvent()).toEqual({state:"verify",points:0});
  expect(stubs.post).toHaveBeenCalledTimes(1);
  expect(stubs.rpc).toHaveBeenLastCalledWith("hommio_finish_toki_event_diagnosed",
    expect.objectContaining({p_state:"confirmed",p_receipt:"receipt",p_reward_amount:null}));
});

it("distinguishes a rejected survey from an unavailable personal receipt",async()=>{
  const {surveyReward}=await import("../../src/api/card-rewards.js");
  const card={customer_id:1,sn:"SURVEY-QA",channel:"dtc",toki:true} as Parameters<typeof surveyReward>[0];
  stubs.check.mockResolvedValueOnce({id:"receipt",verificationStatus:"denied"});
  expect(await surveyReward(card,"hash","survey-id","op",true)).toEqual({state:"denied"});
  expect(await surveyReward(card,null,"survey-id","op",false)).toEqual({state:"none"});
});
