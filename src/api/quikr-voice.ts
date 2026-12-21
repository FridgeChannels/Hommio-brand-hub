import type { IncomingMessage, ServerResponse } from "node:http";
import { OPENROUTER_TRANSCRIBE_MODEL, OPENROUTER_TRANSCRIBE_URL, openRouterApiKey } from "../hommio/openrouter.js";
import { localTranscript } from "./quikr-local-asr.js";
import { archiveQuikrAudio } from "./quikr-original.js";
import type { CardContext } from "./registered-card.js";
import { errorJson, json } from "./http.js";

const maxBytes = 1024 * 1024;
const turnWindowMs = 60_000;
const maxTurnsPerCard = 24;
const active = new Set<string>();
const recent = new Map<string,number[]>();
export function acceptsVoiceType(type: string) {
  const base = type.split(";")[0]?.trim().toLowerCase();
  if (base === "audio/webm") return "webm";
  if (base === "audio/mp4") return "mp4";
  if (base === "audio/ogg") return "ogg";
  return null;
}
export async function transcribeVoice(blob: Blob, extension: string, key: string, signal: AbortSignal, send: typeof fetch = fetch) {
  const data = Buffer.from(await blob.arrayBuffer()).toString("base64");
  const reply = await send(OPENROUTER_TRANSCRIBE_URL, {
    method:"POST", redirect:"error",
    headers:{ Authorization:"Bearer " + key, "Content-Type":"application/json" },
    body: JSON.stringify({ model: OPENROUTER_TRANSCRIBE_MODEL, input_audio: { data, format: extension } }),
    signal:AbortSignal.any([signal,AbortSignal.timeout(15_000)]),
  });
  if (!reply.ok) throw new Error("Transcription is temporarily unavailable.");
  const body = await reply.json() as {text?:unknown};
  if (typeof body.text !== "string" || !body.text.trim()) throw new Error("No speech detected.");
  if (body.text.trim().length > 500) throw new Error("Try a shorter request.");
  return body.text.trim();
}

function reserveTurn(sn: string) {
  const now = Date.now();
  let total = 0;
  let oldest = now;
  for (const [card,times] of recent) {
    const current = times.filter(t => now - t < turnWindowMs);
    if (current.length) {
      recent.set(card, current);
      oldest = Math.min(oldest, current[0]);
    } else recent.delete(card);
    total += current.length;
  }
  const times = recent.get(sn) ?? [];
  if (active.has(sn) || active.size >= 8) return 1;
  const secondsRemaining = (first: number) => Math.max(1, Math.ceil((first + turnWindowMs - now) / 1000));
  if (times.length >= maxTurnsPerCard) return secondsRemaining(times[0]);
  if (total >= 40) return secondsRemaining(oldest);
  active.add(sn);
  recent.set(sn,[...times,now]);
  return 0;
}
export async function serveQuikrVoice(req: IncomingMessage, res: ServerResponse, sn: string, card?: CardContext) {
  const key = openRouterApiKey();
  if (req.method === "GET") { json(res,200,{enabled:Boolean(key)}); return; }
  const turn = req.headers["x-quikr-original-turn"];
  const archive = card && typeof turn==="string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(turn);
  if (turn !== undefined && !archive) { errorJson(res,400,"Invalid recording submission."); return; }
  if (!key && !archive) { errorJson(res,503,"Recording transcription is unavailable."); return; }
  const type = req.headers["content-type"] || "";
  const ext = acceptsVoiceType(type);
  if (!ext) { errorJson(res,415,"Unsupported recording format."); return; }
  if (Number(req.headers["content-length"]) > maxBytes) { errorJson(res,413,"Try a shorter recording."); return; }
  const retryAfter = reserveTurn(sn);
  if (retryAfter) {
    req.resume();
    res.setHeader("Retry-After", retryAfter);
    errorJson(res, 429, "Transcription is temporarily busy.");
    return;
  }
  const abort = new AbortController();
  const close = () => abort.abort();
  res.once("close",close);
  const timer = setTimeout(() => { abort.abort(); if (!req.complete && !res.writableEnded) { errorJson(res,408,"Recording upload timed out."); req.destroy(); } },22_000);
  try {
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    let bytes = 0;
    for await (const chunk of req.iterator({destroyOnReturn:false})) {
      bytes += chunk.length;
      if (bytes > maxBytes) { req.resume(); errorJson(res,413,"Try a shorter recording."); return; }
      chunks.push(Uint8Array.from(chunk));
    }
    if (!bytes) { errorJson(res,400,"No recording received."); return; }
    const audio = new Blob(chunks,{type:type.split(";")[0]});
    if (archive) {
      const saved=await archiveQuikrAudio(card,turn as string,audio,req);
      const asr=saved.state==="ready" ? await localTranscript(req,card,turn as string,req.headers["x-quikr-conversation"],false).catch(()=>({state:"unavailable"})) : {state:"unavailable"};
      // Storage confirmation is separate from transcription, including on analysis-enabled cards.
      json(res,saved.state==="ready"?202:saved.state==="conflict"?409:saved.state==="unavailable"?403:503,
        {state:saved.state,receiptId:saved.receiptId,transcription:asr.state});
      return;
    }
    const text = await transcribeVoice(audio,ext,key!,abort.signal);
    if (!res.destroyed && !res.writableEnded) json(res,200,{text});
  } catch (error) {
    if (res.destroyed || res.writableEnded) return;
    const message = error instanceof Error ? error.message : "";
    if (["No speech detected.","Try a shorter request."].includes(message)) errorJson(res,422,message);
    else errorJson(res,503,"Transcription is temporarily unavailable.");
  } finally { clearTimeout(timer); res.off("close",close); active.delete(sn); }
}
