import { expect, test } from "vitest";
import { checkPlan, reminder, opportunityKey, parseBrief } from "../src/services/banner-ai.js";

const brief = {
  goal: "Promote berries",
  startsAt: "2031-04-08T00:00Z",
  endsAt: "2031-04-12T00:00Z",
  prepareAt: "2031-04-01T00:00Z",
  validUntil: "2031-04-09T00:00Z",
};
const plan = {
  product: "p",
  audience: "a",
  name: "Season",
  objective: "Introduce berries",
  title: "Berry season",
  detail: "Our newest flavor",
  cta: "Explore",
};
test("model output cannot inject products, URLs, offers or a wider audience", () => {
  const check = (changes = {}) => checkPlan({ ...plan, ...changes }, ["p"], ["a"]);
  expect(check()).toMatchObject(plan);
  for (const change of [
    { product: "absent" },
    { audience: "all" },
    { audience: null },
    { cta: "50% off" },
    { title: "https://example.org" },
  ])
    expect(() => check(change)).toThrow();
});
test("date windows and normalized opportunities", () => {
  const b = parseBrief(brief);
  expect(opportunityKey(b)).toBe(opportunityKey(parseBrief({ ...brief, goal: " Promote   BERRIES " })));
  expect(() => parseBrief({ ...brief, goal: " " })).toThrow();
  expect(() => parseBrief({ ...brief, validUntil: brief.prepareAt })).toThrow();
  expect(() => parseBrief({ ...brief, endsAt: brief.startsAt })).toThrow();
});
test("snooze cannot revive ignored, premature, or expired recommendations", () => {
  const now = Date.parse("2031-04-04T00:00Z");
  const at = "2031-04-05T00:00Z";
  expect(reminder("pending", brief.validUntil, at, now)).toMatchObject({ state: "snoozed" });
  expect(() => reminder("ignored", brief.validUntil, at, now)).toThrow();
  expect(() => reminder("pending", brief.validUntil, brief.endsAt, now)).toThrow();
  expect(() => reminder("pending", brief.validUntil, brief.prepareAt, now)).toThrow();
});

test("review detects current catalog and placement issues without misreporting unknown reach", async () => {
  const { reviewResults } = await import("../src/services/banner-ai.js");
  const results = reviewResults({
    reach: null,
    products: false,
    asset: false,
    overlaps: 5,
    placement: true,
  });
  expect(results.filter((r) => r.status === "Blocked").map((r) => r.label)).toEqual([
    "Products and destination",
    "Audience eligibility",
    "Banner image",
  ]);
  expect(results[1].message).toMatch(/unknown/i);
  expect(results.find((r) => r.label === "Existing campaigns")?.status).toBe("Needs Attention");
  const clear = reviewResults({ reach: 2, products: true, asset: true, overlaps: 0, placement: true });
  expect(clear.some(r => r.label === "Offer validity")).toBe(false);
  expect(clear.every((r) => r.status === "Passed")).toBe(true);
});
test("AI schedule resolves workspace dates and never changes confirmed dates", async () => {
  const { suggestedSchedule } = await import("../src/services/banner-ai.js");
  const manual = parseBrief(brief);
  const proposed = { startLocal: "2031-07-10T12:00", endLocal: "2031-07-17T12:00" };
  expect(suggestedSchedule(manual, proposed)).toMatchObject({ startsAt: manual.startsAt, endsAt: manual.endsAt });
  const open = parseBrief({ goal: "Run a July campaign" });
  expect(suggestedSchedule(open, proposed)).toEqual({
    startsAt: "2031-07-10T16:00:00.000Z",
    endsAt: "2031-07-17T16:00:00.000Z",
  });
  expect(() => suggestedSchedule(open, { ...proposed, startLocal: "2031-03-09T02:30" })).toThrow();
});
