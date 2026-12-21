import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { readCookie, serializeCookie, appendSetCookies } from "../lib/supabase/cookies.js";
import { cardSessionHash } from "./card-loyalty.js";
import { validKitchenBatch } from "./card-shopping.js";
import { localQuikrTraceEnabled } from "./local-quikr-trace.js";
import type { CardContext } from "./registered-card.js";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const pilot = (card:CardContext) => localQuikrTraceEnabled() && card.channel === "dtc" && !card.toki;
const cookieName = (sn:string) => "hommio_list_device_" + sn;
const sessionHash = (req:IncomingMessage,sn:string,token:string) => createHash("sha256")
  .update(JSON.stringify([sn,token,cardSessionHash(req,sn)])).digest("hex");

async function call(card:CardContext, hash:string, step:string, op:string|null=null, raw:string|null=null, request:unknown=null) {
  const query=getSupabase().rpc("hommio_manual_list_submit",{p_customer:card.customer_id,p_sn:card.sn,p_session:hash,
    p_step:step,p_op:op,p_raw:raw,p_request:request});
  const {data,error}=await query.abortSignal(AbortSignal.timeout(step==="archive"?1500:4000));
  if(error || !data) throw new Error("List submission unavailable.");
  return data as {state:string; captureVersion?:number; archive?:string; receipt?:string; captured?:boolean};
}

export async function openManualList(req:IncomingMessage,res:ServerResponse,card:CardContext) {
  if (!pilot(card)) return false;
  const existing=readCookie(req,cookieName(card.sn));
  if(existing && /^[a-f0-9]{64}$/.test(existing)) {
    const resumed=await call(card,sessionHash(req,card.sn,existing),"resume");
    if(resumed.state==="enabled") return resumed.captureVersion??1;
  }
  const token=randomBytes(32).toString("hex");
  const session=await call(card,sessionHash(req,card.sn,token),"open");
  if(session.state!=="enabled") return false;
  appendSetCookies(res,[serializeCookie(cookieName(card.sn),token,{httpOnly:true,sameSite:"strict",maxAge:86400,
    path:"/api/consumer/cards/"+card.sn+"/shopping"})]);
  return session.captureVersion??1;
}

export async function submitCapturedList(req:IncomingMessage,card:CardContext,v:Record<string,unknown>) {
  const token=readCookie(req,cookieName(card.sn));
  if(!pilot(card) || !token || !/^[a-f0-9]{64}$/.test(token)) return {state:"unavailable"};
  const hash=sessionHash(req,card.sn,token);
  if(typeof v.operationId!=="string" || !uuid.test(v.operationId)) return {state:"invalid"};
  if(v.action==="batch_status") return call(card,hash,"batch_status",v.operationId);
  if(v.action==="list_batch") {
    if(!validKitchenBatch(v,true)) return {state:"invalid"};
    return call(card,hash,"batch",v.operationId,null,{expected:v.expected,changes:v.changes});
  }
  if(v.action==="manual_status") return call(card,hash,"status",v.operationId);
  if(typeof v.original!=="string" || !v.original.trim() || v.original.length>160 ||
    (v.intent!=="add" && v.intent!=="rename") || typeof v.target!=="string" || !uuid.test(v.target) || !Array.isArray(v.changes) ||
    !v.expected || Array.isArray(v.expected) || typeof v.expected!=="object" ||
    !Object.entries(v.expected).every(([id,rev])=>uuid.test(id) && Number.isSafeInteger(rev) && rev>=1)) return {state:"invalid"};
  const change=v.changes[0];
  if(v.changes.length && (v.changes.length!==1 || !validKitchenBatch(v,true) || change.id!==v.target || !["add","edit"].includes(change.action) ||
    change.label.trim()!==v.original.trim() || (v.intent==="rename" && change.action!=="edit"))) return {state:"invalid"};
  const request={expected:v.expected,changes:change ? [{...change,label:change.label.trim()}] : [],target:v.target,intent:v.intent};
  // Archive failure and uncertain business commit have different recovery paths.
  const archive=await call(card,hash,"archive",v.operationId,v.original,request).catch(()=>null);
  if(v.action==="manual_archive") return archive??{state:"pending"};
  if(archive && ["key_conflict","unavailable"].includes(archive.state)) return archive;
  const result=await call(card,hash,"apply",v.operationId,v.original,request);
  return {...result,archive:archive?.archive??"pending"};
}
