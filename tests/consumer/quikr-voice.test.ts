import { expect,it,vi } from "vitest";
import { transcribeVoice, acceptsVoiceType, voiceEnabled } from "../../src/api/quikr-voice.js";
it("requires the selected brand, a configured key and a supported recording type",()=>{
  expect(voiceEnabled(824,"825","key")).toBe(false);
  expect(voiceEnabled(824,"824","")).toBe(false);
  expect(voiceEnabled(824,"824","key")).toBe(true);
  expect(acceptsVoiceType("audio/mp4;codecs=mp4a.40.2")).toBe("mp4");
  expect(acceptsVoiceType("text/html")).toBeNull();
});
it("sends only the recording and returns an editable transcript",async()=>{
  const fetch = vi.fn().mockResolvedValue(Response.json({ text:"  Which bars have more than ten grams of protein?  " }));
  expect(await transcribeVoice(new Blob(["voice"],{type:"audio/webm"}),"webm","key",new AbortController().signal,fetch)).toBe("Which bars have more than ten grams of protein?");
  expect([...fetch.mock.calls[0]![1].body.keys()].sort()).toEqual(["file","model","response_format"]);
});
it("rejects empty transcripts and upstream errors without leaking provider output",async()=>{
  await expect(transcribeVoice(new Blob(["voice"]),"mp4","key",new AbortController().signal,async()=>Response.json({text:""}))).rejects.toThrow("No speech");
  await expect(transcribeVoice(new Blob(["voice"]),"mp4","key",new AbortController().signal,async()=>new Response("sensitive provider error",{status:403}))).rejects.toThrow("unavailable");
});
