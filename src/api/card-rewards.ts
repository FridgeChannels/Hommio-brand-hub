import { getSupabase } from "../clients/supabase.client.js";
import { deliverTokiEvent } from "../integrations/toki-activity-delivery.js";
import type { verifiedMember } from "./card-loyalty.js";
import type { CardContext } from "./registered-card.js";

type Receipt = {operation_id:string; state:string; reward_amount:number|null};
type Award = {key:string; operation:string};

export function rewardSummary(operations:string[], rows:Receipt[]) {
  let points=0;
  for (const operation of new Set(operations)) {
    const row=rows.find(item=>item.operation_id===operation);
    if (row?.state==="denied") continue;
    if (row?.state!=="confirmed" || typeof row.reward_amount!=="number" ||
        !Number.isFinite(row.reward_amount) || row.reward_amount<0) return {state:"pending"};
    points+=row.reward_amount;
  }
  return points>0 ? {state:"credited",points} : {state:"none"};
}

async function session(card:CardContext, hash:string|null) {
  if (!hash || !card.toki) return null;
  const {data,error}=await getSupabase().rpc("hommio_toki_identity",{
    p_customer:card.customer_id,p_sn:card.sn,p_hash:hash,
  });
  if(error) throw error;
  return data?.shop && data.shopper && !data.reauthorizationRequired ? data : null;
}

// Start the clock while Toki checks the account. Only members see the offer.
export async function startRecipe(card:CardContext, hash:string|null, recipeId:string, verify:typeof verifiedMember) {
  const identity=await session(card,hash);
  if(!identity || !hash) return {};
  const db=getSupabase();
  const [started,rule,member]=await Promise.all([
    db.rpc("hommio_toki_native_card_action",{p_sn:card.sn,p_hash:hash,p_shopper:identity.shopper,
      p_kind:"recipe-read",p_data:{recipeId}}),
    db.from("hommio_toki_activity_rule").select("desired,sync_status,version,synced_version")
      .eq("customer_id",card.customer_id).eq("shop_domain",identity.shop).eq("rule_key","complete_recipe").maybeSingle(),
    verify(card,hash,identity),
  ]);
  if(started.error || rule.error) throw started.error ?? rule.error;
  const attempt=started.data?.result?.attempt;
  const r=rule.data;
  if (member.state!=="member" || !attempt || r?.sync_status!=="ready" || r.version!==r.synced_version ||
    r.desired?.enabled!==true || Number(r.desired.points)<=0) return {};
  const eligibility=await db.rpc("hommio_member_earn_actions",{p_sn:card.sn,p_hash:hash,p_shopper:identity.shopper});
  if (eligibility.error && eligibility.error.code!=="PGRST202" && eligibility.error.code!=="42883")throw eligibility.error;
  if (!eligibility.error && (!Array.isArray(eligibility.data?.tasks) ||
      !eligibility.data.tasks.some((task:{key:string;state:string})=>task.key==="complete_recipe" && task.state==="available")))return {};
  return {attempt,points:Number(r.desired.points)};
}

// The durable queue owns delivery. A slow provider must not block a list edit.
export function submitAwards(customerId:number,awards:Award[]) {
  if(!awards.length) return undefined;
  for(const {key,operation} of awards) {
    void deliverTokiEvent({customerId,ruleKey:key,operation}).catch(()=>{/* leased job is retried by the worker */});
  }
  return {state:"pending",operations:awards.map(a=>a.operation)};
}

export async function rewardStatus(card:CardContext,hash:string|null,operations:string[],surveyId?:string) {
  const identity=await session(card,hash);
  if(!identity) return {state:"none"};
  const query=getSupabase().from("hommio_toki_activity_event")
    .select("operation_id,state,reward_amount,rule:hommio_toki_activity_rule!inner(rule_key)")
    .eq("rule.customer_id",card.customer_id).eq("rule.shop_domain",identity.shop)
    .eq("shopper",identity.shopper)
    .in("operation_id",operations);
  const {data,error}=await (surveyId ? query.eq("rule.rule_key","survey:"+surveyId)
    : query.in("rule.rule_key",["complete_recipe","add_shopping_item"]));
  if(error) throw error;
  if(surveyId && data?.[0]?.state==="denied") return {state:"denied"};
  if(surveyId && (!data?.length || data[0].state==="rule_changed")) return {state:"none"};
  return rewardSummary(operations,data??[]);
}

// A background worker can own or finish the operation before the submit handler claims it.
export async function surveyReward(card:CardContext,hash:string|null,surveyId:string,operation:string,requested:boolean) {
  if(requested){
    const result=await deliverTokiEvent({customerId:card.customer_id,ruleKey:"survey:"+surveyId,operation}).catch(()=>null);
    if(result?.state==="confirmed") return {state:"credited",points:result.points};
    if(result?.state==="denied") return {state:"denied"};
    if(result) return {state:"pending"};
  }
  return rewardStatus(card,hash,[operation],surveyId).catch(()=>({state:"pending"}));
}
