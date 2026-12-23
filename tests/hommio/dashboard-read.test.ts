import { describe, expect, it } from "vitest";
import { buildSampleFacts, readDashboardFacts, type DashboardFacts } from "../../src/hommio/dashboard-facts.js";

const at = new Date("2026-12-15T12:00:00.000Z");
const range = { from: "2026-12-01T05:00:00.000Z", to: "2027-01-01T04:59:59.999Z" };

function emptyFacts(): DashboardFacts {
  return {
    events: [],
    reports: [],
    surveyAnswers: [],
    posts: [],
    points: [],
    actionReports: [],
    tokiConnected: false,
  };
}

function reading(facts: DashboardFacts, channel: "dtc" | "amazon", key: string, boxCode?: string) {
  return readDashboardFacts({ channel, ...range, boxCode, facts }).find((item) => item.key === key);
}

describe("dashboard readings", () => {
  it("counts separate opens by event and distinguishes them from unique active magnets", () => {
    const facts = emptyFacts();
    const event = { id: "open-1", sn: "card-a", channel: "dtc" as const, name: "open_card", occurredAt: at.toISOString(), properties: {} };
    facts.events.push(event, event, { ...event, id: "open-2" }, { ...event, id: "open-3", sn: "card-b" },
      { ...event, id: "open-4", channel: "amazon" });
    expect(reading(facts, "dtc", "total_card_opens")).toMatchObject({ display: "3", basis: "event" });
    expect(reading(facts, "dtc", "active_household")?.display).toBe("2");
    expect(reading(facts, "amazon", "total_card_opens")?.display).toBe("1");
  });
  it("leaves household and revenue empty instead of zero", () => {
    const facts = emptyFacts();
    expect(reading(facts, "dtc", "active_household")).toMatchObject({ state: "no_activity", display: null, series: null });
    expect(reading(facts, "dtc", "cumulative_revenue")).toMatchObject({ state: "no_report", display: null });
    expect(reading(facts, "dtc", "cumulative_revenue")?.display).not.toBe("0");
  });

  it("counts one opened card in its box and does not call that an estimate", () => {
    const facts = emptyFacts();
    facts.events.push({
      sn: "sample-a",
      channel: "dtc",
      name: "open_card",
      occurredAt: at.toISOString(),
      properties: { box_code: "BOX-A", sample: true },
    });
    const active = reading(facts, "dtc", "active_household", "BOX-A");
    expect(active).toMatchObject({ basis: "event", state: "value", display: "1" });
    expect(active?.note.toLowerCase()).not.toContain("estimate");
    expect(active?.series).toHaveLength(31);
    expect(active?.series?.find((point) => point.date === "2026-12-15")?.value).toBe(1);
    expect(active?.series?.find((point) => point.date === "2026-12-01")?.value).toBe(0);
    expect(reading(facts, "dtc", "active_household", "BOX-B")?.state).toBe("no_activity");
    expect(reading(facts, "dtc", "active_household", "BOX-B")?.series).toBeNull();
  });

  it("estimates a repurchase household only after a coupon claim and a later jump", () => {
    const facts = emptyFacts();
    facts.events.push(
      { sn: "sample-a", channel: "dtc", name: "open_card", occurredAt: "2026-12-15T10:00:00.000Z", properties: {} },
      { sn: "sample-a", channel: "dtc", name: "outbound_jump", occurredAt: "2026-12-15T10:05:00.000Z", properties: { tag: "utm" } },
      { sn: "sample-b", channel: "dtc", name: "open_card", occurredAt: "2026-12-15T11:00:00.000Z", properties: {} },
      { sn: "sample-b", channel: "dtc", name: "claim_coupon", occurredAt: "2026-12-15T11:01:00.000Z", properties: { coupon_id: "c1" } },
      { sn: "sample-b", channel: "dtc", name: "outbound_jump", occurredAt: "2026-12-15T11:02:00.000Z", properties: { tag: "utm", coupon_id: "c1" } },
    );
    expect(reading(facts, "dtc", "active_household")?.display).toBe("2");
    const repurchase = reading(facts, "dtc", "revenue_household");
    expect(repurchase).toMatchObject({ basis: "estimate", state: "value", display: "1" });
    expect(repurchase?.note.toLowerCase()).toContain("estimate");
  });

  it("changes the overview when the sample sync writes a later snapshot", () => {
    const first = buildSampleFacts(1, at);
    const second = buildSampleFacts(2, at);
    expect(reading(first, "dtc", "active_household")?.display).toBe("2");
    expect(reading(first, "dtc", "revenue_household")?.display).toBe("1");
    expect(reading(first, "dtc", "cumulative_revenue")).toMatchObject({
      basis: "report",
      display: "USD 128.40",
    });
    expect(reading(first, "dtc", "cumulative_revenue")?.note.toLowerCase()).toContain("not tied to a card");
    expect(reading(second, "dtc", "active_household")?.display).toBe("3");
    expect(reading(second, "dtc", "revenue_household")?.display).toBe("2");
    expect(reading(second, "dtc", "cumulative_revenue")?.display).toBe("USD 240.00");
    expect(reading(first, "amazon", "cumulative_revenue")?.display).toBe("USD 80.00");
    expect(reading(second, "amazon", "cumulative_revenue")?.display).toBe("USD 150.00");
    expect(readDashboardFacts({ channel: "amazon", ...range, facts: first }).map((item) => item.key)).not.toContain("points_issued");
  });
});

it("groups a full year of daily opens and first post-claim visits without rescanning each day", () => {
  const facts=emptyFacts();
  const open={sn:"first",channel:"dtc" as const,name:"open_card",occurredAt:at.toISOString(),properties:{}};
  for(let n=0;n<3000;n++)facts.events.push({...open,sn:String(n)});
  const visit={...open,name:"outbound_jump"};
  facts.events.push(open, open, {...visit,occurredAt:"2026-12-17T05:00:00.000Z"},
    {...visit,occurredAt:"2026-12-16T04:59:59.999Z"}, {...visit,occurredAt:"2026-12-10T05:00:00.000Z"},
    {...open,name:"claim_coupon"}, {...open,name:"claim_coupon",occurredAt:"2026-12-17T05:00:00.000Z"});
  const start=performance.now();
  const result=readDashboardFacts({channel:"dtc",facts,from:"2026-01-01T05:00:00.000Z",to:range.to});
  const elapsed=performance.now()-start;
  const active=result.find(row=>row.key==="active_household");
  const visited=result.find(row=>row.key==="revenue_household");
  expect(active?.series).toContainEqual({date:"2026-12-15",value:3001});
  expect(visited?.display).toBe("1");
  expect(visited?.series?.filter(day=>day.value)).toEqual([{date:"2026-12-15",value:1}]);
  expect(elapsed).toBeLessThan(1000);
});
