import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { isUuid } from "../repositories/hommio-brand.repo.js";
import { errorJson, json, readJsonBody } from "./http.js";
import { localQuikrTraceEnabled } from "./local-quikr-trace.js";
import type { CardContext } from "./registered-card.js";

export function intelligenceEnvironment() {
  if (localQuikrTraceEnabled()) return "demo";
  return process.env.HOMMIO_P0A_ENABLED === "1" ? "live" : undefined;
}

export function pilotWorkspaceEnabled(customer:number) {
  const mode=intelligenceEnvironment();
  return mode==="demo" || (mode==="live" && String(customer)===process.env.HOMMIO_P0A_CUSTOMER_ID);
}

export async function captureObservation(req:IncomingMessage,res:ServerResponse,card:CardContext) {
  const env=intelligenceEnvironment();
  if(!env || card.channel!=="dtc") return json(res,200,{enabled:false});
  let value:Record<string,unknown>={};
  if(req.method==="POST"){
    try {value=await readJsonBody(req,3072);} catch {return errorJson(res,400,"Invalid observation.");}
    if(!value || typeof value.id!=="string" || !isUuid(value.id) || typeof value.name!=="string" ||
      typeof value.time!=="string" || !Number.isFinite(Date.parse(value.time)) || !value.properties || typeof value.properties!=="object") {
      return errorJson(res,400,"Invalid observation.");
    }
  }
  const {data,error}=await getSupabase().rpc("hommio_p0a_observe",{k:card.customer_id,card_sn:card.sn,sc:null,env,
    action:value.id??null,event_name:value.name??null,stamp:value.time??null,props:value.properties??null});
  if(error?.code==="22023") return errorJson(res,400,"Unsupported observation.");
  if(error) return errorJson(res,503,"Observation unavailable.");
  return data?.conflict?errorJson(res,409,"Event already recorded with different details."):json(res,200,data);
}

export async function readFirstProfile(res:ServerResponse,url:URL,brand:number) {
  const env=intelligenceEnvironment();if(!env)return errorJson(res,404,"Unavailable.");
  const q=url.searchParams;
  if(q.size===1 && q.get("view")==="stores"){
    const {data,error}=await getSupabase().rpc("hommio_p0a_stores",{k:brand,env});
    return error?errorJson(res,503,"Stores unavailable."):json(res,200,data);
  }
  const store=q.get("store")||"",kind=q.get("kind")||"",ref=q.get("ref")||"",time=q.get("before"),id=q.get("beforeId");
  if(!isUuid(store)||!["card","person","product"].includes(kind) ||
    !(kind==="card"?/^[A-Za-z0-9-]{4,80}$/.test(ref):isUuid(ref)) ||
    (time===null)!==(id===null) || (time!==null && (!Number.isFinite(Date.parse(time))||!isUuid(id!))) || q.size!==(time===null?3:5))
    return errorJson(res,400,"Choose a store, type and valid reference.");
  const {data,error}=await getSupabase().rpc("hommio_first_profile",{k:brand,sc:store,unit:kind,ref:kind==="card"?ref.toUpperCase():ref,env,cursor_key:time===null?null:{id,time}});
  return error?errorJson(res,503,"Profile unavailable."):data?json(res,200,data):errorJson(res,404,"No matching profile in this store.");
}
