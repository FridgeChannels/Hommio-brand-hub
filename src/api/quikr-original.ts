import type { IncomingMessage } from "node:http";
import { intelligenceEnvironment } from "./intelligence-pilot.js";
import { cardSessionHash } from "./card-loyalty.js";
import { createHash, randomBytes } from "node:crypto";
import { getSupabase } from "../clients/supabase.client.js";
import type { CardContext } from "./registered-card.js";

type Card = Pick<CardContext,"customer_id"|"channel"|"sn">;
type Original = { state:string; analysisState?:string; receiptId?:string; sourceId?:string; objectKey?:string };

async function original(card:Card, turn:string|null, kind:string, text:string|null = null,
  audio?:{ sha:string; size:number; mime:string },confirm=false):Promise<Original> {
  if(intelligenceEnvironment()==="live"){
    const {data,error}=await getSupabase().rpc("hommio_p0a_original",{k:card.customer_id,sn_ref:card.sn,env:"live",turn_ref:turn,
      kind_ref:kind,words:text,sha:audio?.sha??null,bytes:audio?.size??null,mime:audio?.mime??null,confirm_upload:confirm});
    if(error)throw Error("Original storage unavailable");
    return data;
  }
  const { data,error } = await getSupabase().rpc("hommio_quikr_original",{
    p_customer:card.customer_id,p_channel:card.channel,p_sn:card.sn,p_turn:turn,p_kind:kind,p_text:text,
    p_sha:audio?.sha??null,p_size:audio?.size??null,p_mime:audio?.mime??null,p_confirm:confirm,
  });
  if(error) throw new Error("Original storage unavailable");
  return data;
}

export const originalCapability = (card:Card) => original(card,null,"capability");
export const archiveQuikrText = (card:Card,turn:string,text:string) => original(card,turn,"text",text);

export function conversationDigest(req:IncomingMessage,card:Card,token:unknown) {
  if(typeof token!=="string" || !/^[a-f0-9]{64}$/.test(token)) return undefined;
  return createHash("sha256").update(JSON.stringify(["quikr",card.sn,token,cardSessionHash(req,card.sn)])).digest("hex");
}

export async function archiveQuikrAudio(card:Card,turn:string,blob:Blob,req?:IncomingMessage):Promise<Original> {
  const bytes=Buffer.from(await blob.arrayBuffer());
  const digest=(data:Buffer)=>createHash("sha256").update(data).digest("hex");
  const audio={sha:digest(bytes),size:bytes.length,mime:blob.type};
  const live=intelligenceEnvironment()==="live";
  const handle=req && conversationDigest(req,card,req.headers["x-quikr-conversation"]);
  const reserveOrConfirm=async(confirm:boolean):Promise<Original> => {
    if(!live && !handle) return original(card,turn,"audio",null,audio,confirm);
    const {data,error}=await getSupabase().rpc(live?"hommio_first_quikr_audio":confirm?"hommio_quikr_audio_confirm":"hommio_quikr_audio_start",{
      k:card.customer_id,ch:card.channel,card_sn:card.sn,turn_ref:turn,audio_sha:audio.sha,
      byte_count:audio.size,mime_type:audio.mime,handle_hash:handle??null,...(live && {confirm_upload:confirm}),
    });
    if(error) throw new Error("Recording receipt unavailable");
    return data;
  };
  const pending=await reserveOrConfirm(false);
  if(pending.state!=="pending" || !pending.objectKey) return pending;
  const bucket=getSupabase().storage.from(live?"hommio-quikr-originals":"quikr-originals-local");
  const upload=await bucket.upload(pending.objectKey,bytes,{contentType:blob.type,upsert:false});
  // A lost acknowledgement may have left the immutable object at this key.
  const copy=await bucket.download(pending.objectKey);
  if(copy.error || !copy.data || copy.data.size!==audio.size || digest(Buffer.from(await copy.data.arrayBuffer()))!==audio.sha)
    throw new Error(upload.error ? "Original upload unavailable" : "Original verification failed");
  return reserveOrConfirm(true);
}

// A handle belongs to one Quikr page and its current card-account context. Only
// its digest enters SQL. The raw handle is never sent to the brand or stored.
export async function quikrConversation(req:IncomingMessage, card:Card, step:"open"|"close"|"text",
  handle?:unknown, turn?:string, words?:string) {
  const token=step==="open"?randomBytes(32).toString("hex"):handle;
  const hash=conversationDigest(req,card,token);
  if(!hash) return {state:"unavailable"};
  const {data,error}=await getSupabase().rpc(intelligenceEnvironment()==="live"?"hommio_first_quikr_conversation":"hommio_quikr_conversation",{
    k:card.customer_id,ch:card.channel,card_sn:card.sn,handle_hash:hash,step,turn_id:turn??null,words:words??null,
  });
  if(error) throw new Error("Conversation collection unavailable");
  return {...(data as {state:string;receiptId?:string;analysisState?:string}),...(step==="open" && data.state==="open"?{handle:token}:{})};
}

export async function submitQuikrFinal(req:IncomingMessage,card:Card,token:unknown,turn:string,words:string) {
  const handle=conversationDigest(req,card,token);
  if(!handle || intelligenceEnvironment()!=="live")return {state:"unavailable"};
  const {data,error}=await getSupabase().rpc("hommio_first_quikr_final",{
    k:card.customer_id,ch:card.channel,card_sn:card.sn,turn_ref:turn,handle_hash:handle,words,
  });
  if(error)throw new Error("Final transcript unavailable");
  return data as {state:string;analysisState?:string};
}
