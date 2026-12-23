import { getSupabase } from "../clients/supabase.client.js";
import { findTokiMember,TOKI_API_ORIGIN } from "./toki-client.js";
import { resolveTokiSecret } from "./toki-credentials.js";
import { completeActivity,findCompletion,syncActivity,UnsupportedTokiLimit,TokiActivityMissingAfterWrite,TokiMappedSettingsMismatch,type ActivityRule } from "./toki-activities.js";
import { TokiMutationRejected } from "./toki-program.js";

interface Job { id:string; customer_id:number;shop_domain:string;rule_key:string;lease:string;secret_ref:string;verify_only:boolean }
interface RuleJob extends Job {desired:ActivityRule;version:number;external_id:string|null}
interface EventJob extends Job {operation_id:string;shopper:string;subject:string;occurred_at:string;activity_id:string;receipt:string|null}

async function rpc(name:string,args:Record<string,unknown>) {
  const {data,error}=await getSupabase().rpc(name,args);
  if(error)throw error;
  return data;
}
class RejectedByToki extends Error {
  constructor(readonly code:string) { super("Toki rejected the request"); }
}
const writeFetch:typeof fetch=async(input,init)=>{
  const response=await fetch(input,init);
  // These HTTP rejections occur before acceptance. Unknown outcomes only permit reconciliation.
  const body=typeof init?.body==="string"?init.body:"";
  const write=String(input).endsWith("/complete") || (String(input).endsWith("/graphql") && JSON.parse(body||"{}").query?.startsWith("mutation "));
  if(write && [400,401,403,404,405,422,429].includes(response.status))throw new RejectedByToki("HTTP_"+response.status);
  return response;
};
async function config(job:Job) {
  return {apiUrl:TOKI_API_ORIGIN,shopDomain:job.shop_domain,apiKey:await resolveTokiSecret(job.customer_id,job.secret_ref)};
}
export async function syncNextTokiRule(customerId?:number) {
  const [job]=await rpc("hommio_claim_toki_rule_reconciled",{p_customer:customerId??null}) as RuleJob[];
  if(!job)return false;
  await syncClaimedTokiRule(job);
  return true;
}
export async function syncClaimedTokiRule(job:RuleJob) {
  let id:string|null=null, ok=false, rejected=false, missing=false, failure:string|null=null;
  try {
    const access=await config(job);
    id=await syncActivity(access,job.shop_domain,{...job.desired,alias:"hommio-"+job.id},job.external_id,job.verify_only,writeFetch,async()=>{
      const maySend=await rpc("hommio_toki_rule_mark_write",{p_id:job.id,p_lease:job.lease,p_version:job.version});
      if(!maySend)throw new Error("Rule changed before publication");
    });
    ok=true;
  } catch(error) {
    if(error instanceof UnsupportedTokiLimit && !job.verify_only) {
      await rpc("hommio_toki_unsupported_rule",{p_id:job.id,p_lease:job.lease,p_version:job.version});
      return;
    }
    missing=job.verify_only && error instanceof TokiActivityMissingAfterWrite;
    rejected=!job.verify_only && (error instanceof RejectedByToki || error instanceof TokiMutationRejected);
    failure=missing?"ACTIVITY_NOT_FOUND":error instanceof RejectedByToki || error instanceof TokiMutationRejected?error.code:"UNKNOWN_RESULT";
    if(job.verify_only && error instanceof TokiMappedSettingsMismatch) {
      id=job.external_id;
      failure="MAPPED_SETTINGS_MISMATCH";
    }
  }
  await rpc("hommio_finish_toki_rule_reconciled",{p_id:job.id,p_lease:job.lease,p_version:job.version,p_external:id,p_ok:ok,p_rejected:rejected,p_missing:missing,p_error:failure});
}

type EventFilter={customerId:number;ruleKey:string;operation:string};
export async function deliverTokiEvent(filter?:EventFilter) {
  const [job]=await rpc("hommio_claim_toki_event",{p_customer:filter?.customerId??null,p_key:filter?.ruleKey??null,p_op:filter?.operation??null}) as EventJob[];
  if(!job)return null;
  let state=job.verify_only?"verify":"queued", receipt=job.receipt;
  let points: number | null = null;
  let failure: string | null = "AUTHORIZATION_UNAVAILABLE";
  try {
    const access=await config(job);
    failure="MEMBER_LOOKUP_UNAVAILABLE";
    const member=await findTokiMember(access,job.shopper);
    if(!member?.email) {
      failure="MEMBER_NOT_VERIFIED";
      throw new Error("Verified Toki user email is unavailable");
    }
    const event={id:job.id,shopper:job.shopper,memberId:member.id,email:member.email,activityId:job.activity_id,
      operation:job.operation_id,ruleKey:job.rule_key,occurredAt:job.occurred_at,subject:job.subject};
    if(!job.verify_only) {
      failure="RULE_NOT_READY";
      if(!await rpc("hommio_toki_event_mark_send",{p_id:job.id,p_lease:job.lease}))throw new Error("Rule changed before completion");
      state="verify";
      failure="WRITE_OUTCOME_UNKNOWN";
      try { receipt=await completeActivity(access,job.shop_domain,event,writeFetch); }
      catch(error){
        if(error instanceof RejectedByToki) {
          // Explicit HTTP rejection is safe to classify. Rate limiting is retryable;
          // an uncertain network outcome stays in read-only verification.
          state=error.code==="HTTP_429"?"queued":"denied";
          failure=error.code;
        }
        throw error;
      }
    }
    failure="RECEIPT_NOT_CONFIRMED";
    let confirmation=await findCompletion(access,job.shop_domain,event);
    const waitingForAmount=confirmation?.id===receipt && confirmation?.verificationStatus==="approved" && confirmation.rewardAmount==null;
    if(!job.verify_only && receipt && job.rule_key.startsWith("survey:") && (!confirmation || waitingForAmount)){
      // The completion ID can be returned just before the verified receipt is readable.
      await new Promise(resolve=>setTimeout(resolve,400));
      const next=await findCompletion(access,job.shop_domain,event).catch(()=>null);
      if(next?.id===receipt) confirmation=next;
    }
    if(confirmation && (!receipt || receipt===confirmation.id)){
      receipt=confirmation.id;
      state={approved:"confirmed",pending:"pending_provider",denied:"denied"}[confirmation.verificationStatus]??"verify";
      if(state==="confirmed" && typeof confirmation.rewardAmount==="number" && Number.isFinite(confirmation.rewardAmount) && confirmation.rewardAmount >= 0) points=confirmation.rewardAmount;
      failure=state==="denied"?"PROVIDER_DENIED":state==="verify"?"RECEIPT_NOT_CONFIRMED":
        state==="confirmed" && points===null?"AMOUNT_NOT_CONFIRMED":null;
    }
  } catch { /* Leave the durable receipt queued, or read-only after an uncertain write. */ }
  const args={p_id:job.id,p_lease:job.lease,p_state:state,p_receipt:receipt,p_reward_amount:points};
  try { await rpc("hommio_finish_toki_event_diagnosed",{...args,p_error:failure}); }
  catch(error) {
    const code=(error as {code?:string}).code;
    if(code!=="PGRST202" && code!=="42883")throw error;
    // While the new database migration is absent, retain the old contract for a
    // definitive HTTP rejection so an older deployment can manage its own queue.
    await rpc("hommio_finish_toki_event",{...args,p_state:state==="denied" && failure?.startsWith("HTTP_")?"queued":state});
  }
  return {state:state==="confirmed" && points===null?"verify":state,points:points ?? 0};
}
export async function backfillTokiRewardAmount() {
  const [job] = await rpc("hommio_claim_toki_reward_backfill", {}) as EventJob[];
  if (!job) return;
  let points: number | null = null;
  try {
    const access = await config(job);
    const member = await findTokiMember(access, job.shopper);
    if (member) {
      const confirmation = await findCompletion(access, job.shop_domain, {
        id: job.id, shopper: job.shopper, memberId: member.id, email: member.email ?? "",
        activityId: job.activity_id, operation: job.operation_id, ruleKey: job.rule_key,
        occurredAt: job.occurred_at, subject: job.subject,
      });
      const amount = confirmation?.rewardAmount;
      if (confirmation?.id === job.receipt && confirmation.verificationStatus === "approved" &&
          typeof amount === "number" && Number.isFinite(amount) && amount >= 0) points = amount;
    }
  } catch { /* A historical lookup failure leaves the confirmed result intact. */ }
  const args={
    p_id: job.id, p_lease: job.lease, p_state: "confirmed", p_receipt: job.receipt, p_reward_amount: points,
  };
  try { await rpc("hommio_finish_toki_event_diagnosed",{...args,p_error:points===null?"AMOUNT_NOT_CONFIRMED":null}); }
  catch(error) {
    const code=(error as {code?:string}).code;
    if(code!=="PGRST202" && code!=="42883")throw error;
    await rpc("hommio_finish_toki_event",args);
  }
}

export function requestTokiRuleSync(customerId:number) {
  void syncNextTokiRule(customerId).catch(()=>console.warn("[toki] Rule remains queued",customerId));
}
export function startTokiActivityDelivery() {
  let stopped=false,running=false,next=0;
  async function tick(){
    if(stopped || running || Date.now()<next)return;
    running=true;
    try {
      // Each committed event/rule gets a lease, so multiple backend instances can share delivery.
      const rules=async()=>{for(let i=0;i<20&&!stopped;i++){if(!await syncNextTokiRule())break;}};
      const events=async()=>{for(let i=0;i<40&&!stopped;i++){if(!await deliverTokiEvent())break;}};
      await Promise.all([rules(),events(),backfillTokiRewardAmount()]);
    } catch {
      next=Date.now()+60_000;
      console.warn("[toki] Could not check pending activity delivery");
    } finally {running=false;}
  }
  const timer=setInterval(()=>void tick(),10_000).unref();
  void tick();
  return ()=>{stopped=true;clearInterval(timer);};
}
