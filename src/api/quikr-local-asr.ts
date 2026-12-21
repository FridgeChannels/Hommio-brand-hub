import type { IncomingMessage } from "node:http";
import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { getSupabase } from "../clients/supabase.client.js";
import { conversationDigest } from "./quikr-original.js";
import type { CardContext } from "./registered-card.js";
import { localQuikrTraceEnabled } from "./local-quikr-trace.js";

let workers=0;
async function speech(bytes:Buffer):Promise<string> {
  return new Promise((resolveText,reject)=>{
    const child=spawn("/usr/bin/python3",[resolve("scripts/quikr-transcribe-local.py")],{
      stdio:["pipe","pipe","ignore"],timeout:35000,killSignal:"SIGKILL"
    });
    let output="";
    child.stdout.setEncoding("utf8").on("data",s=>{output+=s;if(output.length>2000)child.kill("SIGKILL");});
    child.once("error",reject);
    child.once("close",code=>code===0?resolveText(output.trim()):reject(Error("Decoder unavailable")));
    child.stdin.on("error",()=>{});child.stdin.end(bytes);
  });
}

export async function localTranscript(req:IncomingMessage,card:Pick<CardContext,"customer_id"|"channel"|"sn">,turn:string,handle:unknown,start:boolean) {
  const hash=conversationDigest(req,card,handle);
  if(!localQuikrTraceEnabled() || !hash || card.customer_id!==9017) return {state:"unavailable"};
  const lease=randomUUID();
  async function rpc(step:string,words:string|null=null,error:string|null=null){
    const r=await getSupabase().rpc("hommio_quikr_asr",{
      k:card.customer_id,ch:card.channel,card_sn:card.sn,turn,handle_hash:hash,step,lease,words,error
    });
    if(r.error) throw Error("Transcription check unavailable");
    return r.data;
  }
  if(!start || workers>=2) return rpc("poll");
  workers++;
  let delegated=false;
  try {
    const result=await rpc("claim");
    if(result.state!=="claimed") return result;
    delegated=true;
    void (async()=>{
      let words:string|null=null;
      try {
        const file=await getSupabase().storage.from("quikr-originals-local").download(result.key);
        if(file.error || !file.data || file.data.size!==result.size) throw Error("Recording unavailable");
        const bytes=Buffer.from(await file.data.arrayBuffer());
        if(createHash("sha256").update(bytes).digest("hex")===result.sha) words=await speech(bytes);
      }finally{ await rpc("finish",words,words?null:"no_transcript"); }
    })().catch(()=>{}).finally(()=>{workers--;});
    return {state:"pending"};
  }finally{if(!delegated) workers--;}
}
