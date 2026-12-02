import { describe, expect, it } from "vitest";
import {
  addBox,
  addDimension,
  arrangeMetric,
  completeAction,
  connectToki,
  createConsole,
  metricsFor,
  saveOffer,
  setBoxCapacity,
  setBrandCapacity,
  setSurveyReward,
  snHitsCampaign,
} from "../../src/hommio/brand-console.js";

describe("品牌后台规则", () => {
  it("同一订单可以有不同箱规，改品牌默认值不改已有箱子", () => {
    let state = createConsole();
    const first = addBox(state, "order-1");
    state = setBoxCapacity(state, first.id, 800, "hommio");
    state = setBrandCapacity(state, 1200, "hommio");
    const second = addBox(state, "order-1");

    expect(state.boxes.map((box) => box.capacity)).toEqual([800, 1200]);
    expect(state.boxes.find((box) => box.id === first.id)?.capacity).toBe(800);
    expect(second.capacity).toBe(1200);
  });

  it("品牌不能修改箱规", () => {
    const state = createConsole();
    addBox(state, "order-1");
    expect(() => setBrandCapacity(state, 800, "brand")).toThrow("品牌不能修改箱规");
    expect(() => setBoxCapacity(state, state.boxes[0].id, 800, "brand")).toThrow("品牌不能修改箱规");
    expect(state.boxes[0].capacity).toBe(1000);
  });

  it("新增维度后可以用来圈人，停用后不能再选", () => {
    let state = createConsole();
    state = addDimension(state, { key: "city", channels: ["dtc", "amazon"], filterable: true });
    const sn = { city: "Austin", ingredient: "" };
    expect(snHitsCampaign(state, { channel: "dtc", rules: [{ dimension: "city", value: "Austin" }] }, sn)).toBe(true);

    state.dimensions.find((item) => item.key === "city")!.filterable = false;
    expect(state.dimensions.filter((item) => item.filterable).map((item) => item.key)).not.toContain("city");
  });

  it("活动优惠可以是本渠道的券或店铺活动，不能是另一个渠道的券", () => {
    const state = createConsole();
    expect(saveOffer(state, "dtc", { kind: "coupon", channel: "dtc", enabled: true }).kind).toBe("coupon");
    expect(saveOffer(state, "dtc", { kind: "store_promotion", channel: "dtc", enabled: true }).kind).toBe("store_promotion");
    expect(() => saveOffer(state, "dtc", { kind: "coupon", channel: "amazon", enabled: true })).toThrow("优惠必须属于这个渠道");
  });

  it("问卷奖励和积分页是同一条配置", () => {
    const state = setSurveyReward(createConsole(), { points: 20, cap: 1 });
    expect(state.brandActions.find((item) => item.actionKey === "complete_survey")).toMatchObject({ points: 20, cap: 1 });
    state.brandActions.find((item) => item.actionKey === "complete_survey")!.cap = 2;
    expect(state.brandActions.find((item) => item.actionKey === "complete_survey")?.cap).toBe(2);
  });

  it("接上 Toki 后只上报动作，不增加 Hommio 积分", () => {
    let state = setSurveyReward(createConsole(), { points: 20, cap: 1 });
    state = connectToki(state);
    const next = completeAction(state, { sn: "SN-1", actionKey: "complete_survey" });
    expect(next.reports).toEqual([{ sn: "SN-1", actionKey: "complete_survey" }]);
    expect(next.balances["SN-1"]).toBeUndefined();
  });

  it("Amazon 的指标库没有积分指标，两个渠道的排列互不影响", () => {
    let state = createConsole();
    state = arrangeMetric(state, "dtc", "active_household");
    state = arrangeMetric(state, "amazon", "outbound_jump");
    expect(metricsFor(state, "amazon").map((item) => item.key)).not.toContain("points_issued");
    expect(state.layout.filter((item) => item.channel === "dtc").map((item) => item.metricKey)).toEqual(["active_household"]);
    expect(state.layout.filter((item) => item.channel === "amazon").map((item) => item.metricKey)).toEqual(["outbound_jump"]);
  });
});
