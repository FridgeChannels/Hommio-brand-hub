import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { isUuid } from "../repositories/hommio-brand.repo.js";
import { errorJson,json,readJsonBody } from "./http.js";

import { intelligenceEnvironment } from "./intelligence-pilot.js";

function trustedGroupOrigin(req:IncomingMessage,live:boolean) {
  const origin=req.headers.origin;
  if (!origin) return false;
  if (!live) return ["http://127.0.0.1:4180","http://localhost:4180"].includes(origin) && origin==="http://"+req.headers.host;
  try {
    const site=new URL(process.env.PUBLIC_SITE_URL || process.env.SITE_URL || "");
    return site.protocol==="https:" && site.origin===origin;
  } catch { return false; }
}

export async function cardGroups(req:IncomingMessage,res:ServerResponse,url:URL,customer:number) {
  const live=intelligenceEnvironment()==="live";
  let input:Record<string,unknown>;
  if (req.method==="POST") {
    if (!trustedGroupOrigin(req,live) ||
        req.headers["content-type"]?.split(";")[0]!=="application/json") return errorJson(res,403,"Invalid request.");
    try { input=await readJsonBody(req,8192); } catch { return errorJson(res,400,"Invalid group."); }
    if (!input || !["save","refresh"].includes(String(input.op))) return errorJson(res,400,"Invalid operation.");
  } else {
    input=Object.fromEntries(url.searchParams);
    if (!["stores","list","versions","preview","history"].includes(String(input.op))) return errorJson(res,400,"Invalid operation.");
  }
  const {op,store,id,name,rule}=input;
  const version=input.version==null?null:Number(input.version);
  if ((op!=="stores" && (typeof store!=="string" || !isUuid(store))) ||
      (!["stores","list"].includes(String(op)) && (typeof id!=="string" || !isUuid(id))) ||
      (version!==null && (!Number.isInteger(version) || version<0 || version>2147483646))) return errorJson(res,400,"Invalid store or version.");
  const {data,error}=await getSupabase().rpc(live?"hommio_first_store_groups":"hommio_card_groups",{
    k:customer,sc:store??null,op,g:id??null,expected:version,title:name??null,expression:rule??null
  });
  if (error?.code==="40001") return errorJson(res,409,"The rule changed. Reopen its latest version.");
  if (error?.code==="22023") return errorJson(res,400,"Check the rule conditions.");
  if (error) return errorJson(res,503,"Card groups unavailable.");
  return data==null?errorJson(res,404,"Group or store unavailable."):json(res,200,data);
}
