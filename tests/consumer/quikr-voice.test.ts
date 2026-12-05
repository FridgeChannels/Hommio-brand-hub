import { once } from "node:events";
import { createServer } from "node:http";
import { expect,it,vi } from "vitest";
import { transcribeVoice, acceptsVoiceType, serveQuikrVoice, voiceEnabled } from "../../src/api/quikr-voice.js";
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

it("supports continuous turns on one card and tells the client when to retry", async () => {
  const localFetch = globalThis.fetch;
  const provider = vi.fn(async () => Response.json({ text: "Find my coupons." }));
  const now = Date.now();
  const clock = vi.spyOn(Date, "now").mockReturnValue(now);
  vi.stubEnv("GROQ_API_KEY", "test-key");
  vi.stubEnv("QUIKR_VOICE_BRANDS", "824");
  vi.stubGlobal("fetch", provider);
  const server = createServer((request, response) => {
    void serveQuikrVoice(request, response, 824, "QUIKR-CONTINUOUS-TEST");
  }).listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("No local server address.");
    const submit = () => localFetch("http://127.0.0.1:" + address.port, {
      method: "POST",
      headers: { "Content-Type": "audio/webm" },
      body: "fixture recording",
    });
    for (let turn = 0; turn < 24; turn++) {
      const response = await submit();
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ text: "Find my coupons." });
    }
    const limited = await submit();
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBe("60");
    await limited.json();
    expect(provider).toHaveBeenCalledTimes(24);

    clock.mockReturnValue(now + 60_000);
    const resumed = await submit();
    expect(resumed.status).toBe(200);
    await resumed.json();
    expect(provider).toHaveBeenCalledTimes(25);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    clock.mockRestore();
  }
});
