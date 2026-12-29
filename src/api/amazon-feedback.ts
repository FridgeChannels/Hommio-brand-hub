import { createHash } from "node:crypto";
import type { ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { surveyAnswerValues, validateSurveyAnswer, type SurveyQuestionContent } from "../brand-console/survey-answers.js";
import type { CardContext } from "./registered-card.js";
import { errorJson, json } from "./http.js";

export function eligibleCard(card: {channel:string;sn:string;box_id:string|null}) {
  return card.channel === "amazon" && !!card.box_id && !/^(QTEST-|PREVIEW-|sample-)/i.test(card.sn);
}

export function canMeasure(model: {products?:{id:string}[];banners?:{destinationType:string;productId?:string}[]},
  product:string, placement:string) {
  return placement === "banner"
    ? !!model.banners?.some(b=>b.destinationType==="product" && b.productId===product)
    : placement==="product_list" && !!model.products?.some(p=>p.id===product);
}

export function checkAnswers(questions: SurveyQuestionContent[], entries:unknown) {
  if (!Array.isArray(entries) || !entries.length || entries.length>questions.length) throw Error("Invalid answers");
  const seen = new Set<string>();
  const answers = entries.map(entry=>{
    const q=questions.find(question=>question.id===entry?.questionId);
    if (!q || seen.has(q.id)) throw Error("Invalid question");
    seen.add(q.id);
    return validateSurveyAnswer(q,entry);
  });
  if (questions.some(q=>q.required && !seen.has(q.id))) throw Error("Missing required answer");
  return answers;
}

async function loadSurveys(card:CardContext,id?:string) {
  const db=getSupabase();
  const now=new Date().toISOString();
  let query=db.from("hommio_survey")
    .select("id,title,revision,repeat_days,hommio_survey_response(created_at,submission_id),hommio_survey_question(id,prompt,required,options,question_type,rating_scale,position)")
    .eq("customer_id",card.customer_id).eq("channel","amazon").eq("lifecycle_state","scheduled")
    .lte("starts_at",now).gt("ends_at",now).is("points",null).is("reward_coupon_id",null)
    .eq("hommio_survey_response.sn",card.sn)
    .order("created_at",{referencedTable:"hommio_survey_response",ascending:false})
    .limit(1,{referencedTable:"hommio_survey_response"})
    .order("ends_at").order("id");
  if (id) query=query.eq("id",id);
  const {data:forms,error}=await query;
  if (error) throw error;
  const ids=forms.map(f=>f.id);
  const eligible=await db.rpc("hommio_sn_reward_surveys",{
    p_customer:card.customer_id,p_channel:"amazon",p_sn:card.sn,p_ids:ids
  });
  if (eligible.error) throw eligible.error;
  const surveys=forms.flatMap(f=>{
    const last=f.hommio_survey_response[0];
    if (!eligible.data?.includes(f.id) || (last && (!f.repeat_days ||
        Date.parse(last.created_at)+f.repeat_days*86400000>Date.now()))) return [];
    const questions:SurveyQuestionContent[]=f.hommio_survey_question.sort((a,b)=>a.position-b.position)
      .map(q=>({id:q.id,prompt:q.prompt,required:q.required,options:q.options??[],
        questionType:q.question_type,ratingScale:q.rating_scale}));
    return questions.length ? [{id:f.id,title:f.title,revision:f.revision,questions}] : [];
  });
  return {surveys,previous:forms[0]?.hommio_survey_response[0]};
}

// Overlap the survey read with rendering the registered Amazon home. Share
// only ongoing work, never a completed eligibility decision or a POST.
const pending=new Map<string,ReturnType<typeof loadSurveys>>();
const key=(card:CardContext)=>JSON.stringify([card.customer_id,card.channel,card.box_id,card.sn]);
export function warmAmazonSurveys(card:CardContext) {
  if (!eligibleCard(card) || pending.has(key(card)) || pending.size>=100) return;
  const read=loadSurveys(card);
  pending.set(key(card),read);
  const clear=()=>pending.delete(key(card));
  void read.then(clear,clear);
}

export async function amazonSurveys(card:CardContext,res:ServerResponse,input?:Record<string,unknown>) {
  if (!eligibleCard(card)) return errorJson(res,404,"Survey unavailable.");
  if (!input) {
    const {surveys}=await (pending.get(key(card)) ?? loadSurveys(card));
    return json(res,200,{surveys});
  }
  const db=getSupabase();
  if (typeof input.id!=="string" || !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(input.id))
      return errorJson(res,400,"Invalid survey.");
  const {surveys,previous:last}=await loadSurveys(card,input.id);
  const form=surveys[0];
  if (!form || form.revision!==input.revision) return errorJson(res,409,"Survey changed or already completed.");
  let answers;
  try { answers=checkAnswers(form.questions,input.answers); }
  catch { return errorJson(res,400,"Check your answers."); }

  // One primary key for the first answer in this eligibility window. Concurrent
  // submissions collide even if they answer different optional questions.
  const submission=createHash("sha256").update(JSON.stringify(["amazon",card.sn,form.id,
    last?.submission_id??last?.created_at??null])).digest("hex").slice(0,32);
  const {error:write}=await db.from("hommio_survey_response").insert(answers.map((answer,index)=>({
    ...(index===0?{id:submission}:{}),submission_id:submission,sn:card.sn,survey_id:form.id,
    question_id:answer.questionId,...("options" in answer ? {answer:null,selected_options:answer.options}
      : {answer:surveyAnswerValues(answer)[0]})
  })));
  if (write?.code==="23505") return errorJson(res,409,"Already submitted.");
  if (write) throw write;
  json(res,200,{submitted:true});
}
