import { describe, expect, it, vi } from "vitest";
import { matchQuikrGuide } from "../../src/hommio/quikr-interpret.js";
import { renderGuide } from "../../src/hommio/quikr-guide.js";
import type { QuikrTrace } from "../../src/hommio/quikr-interpret.js";

const entries = [{ id:"shortcut:products", title:"Browse products", source:"link" as const, url:"/catalog", details:[] }];
const guide = renderGuide("dtc", entries);
describe("Quikr local turn evidence", () => {
  it.each([
    ["cancel my subscription","subscription","destination_unavailable","not_configured"],
    ["order","order","clarify","not_needed"],
    ["show me your products","products","offer_destination","not_needed"],
  ])("records the branch actually taken for %s", async (text,intent,action,model) => {
    const trace: QuikrTrace = {};
    const send = vi.fn();
    const result = await matchQuikrGuide(guide, entries, text, "", send, trace);
    expect(trace).toMatchObject({ ruleIntent:intent, ruleAction:action, model, used:"rules" });
    expect(send).not.toHaveBeenCalled();
    expect(result).toEqual(await matchQuikrGuide(guide, entries, text));
  });

  it("keeps the attempted model and the actually used answer distinct", async () => {
    const trace: QuikrTrace = {};
    const send = vi.fn().mockResolvedValue(Response.json({choices:[{message:{content:'{"intent":"subscription","query":""}'}}]}));
    await matchQuikrGuide(guide, entries, "switch things around", "test", send, trace);
    expect(trace).toMatchObject({model:"destination_unavailable",modelIntent:"subscription",used:"rules"});
    expect(send).toHaveBeenCalledTimes(1);
  });
});

it("records use of a model only when its suggestion resolves against the guide", async () => {
  const trace: QuikrTrace = {};
  const support = { ...entries[0]!, id:"shortcut:support", title:"Help", url:"/help" };
  const send = vi.fn().mockResolvedValue(Response.json({choices:[{message:{content:'{"intent":"support","query":""}'}}]}));
  const result = await matchQuikrGuide(guide,[...entries,support],"can we talk", "test",send,trace);
  expect(result.result?.id).toBe("shortcut:support");
  expect(trace).toMatchObject({model:"used", modelIntent:"support", used:"model_and_guide", modelName:expect.any(String)});
});

it("records a provider failure separately from a question blocked by the privacy guard", async () => {
  const send = vi.fn().mockRejectedValue(new Error("offline"));
  const fallback: QuikrTrace = {};
  const privateInput: QuikrTrace = {};
  await matchQuikrGuide(guide,entries,"can we talk","test",send,fallback);
  await matchQuikrGuide(guide,entries,"tracking number 12345678","test",send,privateInput);
  expect(send).toHaveBeenCalledTimes(1);
  expect(fallback).toMatchObject({model:"request_failed",used:"rules"});
  expect(privateInput).toMatchObject({model:"privacy_guard",rule:"private_input",used:"rules"});
});
