import { describe, expect, it } from "vitest";
import {
  addBrandRecipe,
  addListItem,
  changeBox,
  changeBrandCapacity,
  communityAuthorizeUrl,
  createWorkspace,
  enableBrandAction,
  importKlaviyoEvent,
  membership,
  metricReading,
  orderDetail,
  ordersFor,
  pointsPage,
  publishOffer,
  quikrMatch,
  reportAction,
  setGlobalAction,
  setTracking,
  submitSurvey,
  surveySummary,
  unofficialPost,
  visibleActions,
} from "../../src/brand-console/workflows.js";
import { addBox, connectToki } from "../../src/hommio/brand-console.js";

describe("品牌后台 17 项", () => {
  it("DTC 只看到本渠道订单，锁定设计才显示正反面，数量不能改", () => {
    const workspace = createWorkspace();
    expect(ordersFor(workspace, "dtc").map((order) => order.id)).toEqual(["dtc-1", "dtc-2"]);
    expect(orderDetail(workspace, "dtc-1").designs.map((item) => item.side)).toEqual(["front", "back"]);
    expect(orderDetail(workspace, "dtc-2").designs).toEqual([]);
    expect(orderDetail(workspace, "dtc-1").quantityEditable).toBe(false);
  });

  it("品牌不能改箱规和追踪标签", () => {
    const workspace = createWorkspace();
    expect(() => changeBox(workspace, workspace.console.boxes[0].id, 800, "brand")).toThrow("品牌不能修改箱规");
    expect(() => setTracking(workspace, "dtc", "utm_source=brand", "brand")).toThrow("品牌不能修改追踪标签");
  });

  it("Hommio 改一只箱子后再改默认值，旧箱子不变", () => {
    const workspace = createWorkspace();
    const first = workspace.console.boxes[0];
    changeBox(workspace, first.id, 800, "hommio");
    changeBrandCapacity(workspace, 1200, "hommio");
    const second = addBox(workspace.console, "dtc-1");
    expect(first.capacity).toBe(800);
    expect(second.capacity).toBe(1200);
  });

  it("活动优惠接受本渠道的券和店铺活动，拒绝另一个渠道的券", () => {
    const workspace = createWorkspace();
    expect(publishOffer(workspace, "dtc", { kind: "coupon", id: "c-dtc" }).kind).toBe("coupon");
    expect(publishOffer(workspace, "dtc", { kind: "store_promotion", id: "promo-1" }).kind).toBe("store_promotion");
    expect(() => publishOffer(workspace, "dtc", { kind: "coupon", id: "c-amz" })).toThrow("优惠必须属于这个渠道");
  });

  it("问卷和 Campaign 用同一套箱子范围，品牌只看汇总", () => {
    const workspace = createWorkspace();
    submitSurvey(workspace, "survey-1", "SN-A1", "Yes");
    expect(() => submitSurvey(workspace, "survey-1", "SN-OTHER", "Yes")).toThrow("这张卡不在问卷范围内");
    expect(surveySummary(workspace, "survey-1")).toEqual({
      filled: 1,
      options: [
        { answer: "Yes", count: 1 },
        { answer: "No", count: 0 },
      ],
    });
    expect(surveySummary(workspace, "survey-1")).not.toHaveProperty("responses");
  });

  it("购物清单默认开启，品牌可加菜谱，清单写入可筛选维度", () => {
    const workspace = createWorkspace();
    expect(workspace.recipes.some((item) => item.owner === "hommio")).toBe(true);
    addBrandRecipe(workspace, "Brand bar recipe");
    addListItem(workspace, "SN-A1", "yogurt");
    expect(workspace.recipes.map((item) => item.title)).toContain("Brand bar recipe");
    expect(workspace.facts["SN-A1"].shopping_ingredient).toBe("yogurt");
    expect(workspace.lists["SN-A2"]).toBeUndefined();
  });

  it("官方社区走 Instagram 和 X 的授权地址，非官方只保留三条结构", () => {
    const instagram = new URL(communityAuthorizeUrl("instagram", { clientId: "ig", redirectUri: "https://app.example/ig" }));
    const x = new URL(communityAuthorizeUrl("x", { clientId: "x", redirectUri: "https://app.example/x" }));
    expect(instagram.origin).toBe("https://www.instagram.com");
    expect(x.origin).toBe("https://x.com");
    expect(unofficialPost({
      commentary: "A customer favorite",
      sourceUrl: "https://social.example/post",
      previewUrl: "https://social.example/preview",
      productUrl: "https://brand.example/p?utm_source=hommio",
    }).productUrl).toContain("utm_source=hommio");
  });

  it("动作库由 Hommio 开关，品牌不能自造动作；Toki 只上报", () => {
    const workspace = createWorkspace();
    setGlobalAction(workspace, "claim_coupon", false);
    expect(visibleActions(workspace).map((item) => item.actionKey)).not.toContain("claim_coupon");
    expect(() => enableBrandAction(workspace, "custom_action")).toThrow("品牌不能使用动作库之外的动作");
    connectToki(workspace.console);
    reportAction(workspace, "SN-A1", "complete_survey");
    expect(workspace.console.reports).toEqual([{ sn: "SN-A1", actionKey: "complete_survey" }]);
    expect(workspace.console.balances["SN-A1"]).toBeUndefined();
  });

  it("Quikr 找到商品和品牌链接，未登录不取消 Recharge 订阅", () => {
    const workspace = createWorkspace();
    expect(quikrMatch(workspace, "dtc", "strawberry").map((item) => item.title)).toContain("Strawberry bar");
    workspace.recharge.connected = true;
    expect(quikrMatch(workspace, "dtc", "unsubscribe").some((item) => item.url.includes("recharge"))).toBe(false);
    expect(workspace.cancelledSubscriptions).toEqual([]);
    workspace.recharge.customerLoggedIn = true;
    workspace.recharge.customerScope = true;
    expect(quikrMatch(workspace, "dtc", "unsubscribe").some((item) => item.title === "Manage subscription" || item.url.includes("recharge"))).toBe(false);
    expect(workspace.cancelledSubscriptions).toEqual([]);
  });

  it("Klaviyo 事件变成可筛选维度；Amazon 没有积分和会员；没有购买事件时不把收入显示成 0", () => {
    const workspace = createWorkspace();
    importKlaviyoEvent(workspace, "Opened Email");
    expect(workspace.console.dimensions.some((item) => item.key === "klaviyo_opened_email" && item.filterable)).toBe(true);
    expect(pointsPage(workspace, "amazon")).toBeNull();
    expect(membership(workspace, "amazon")).toBeNull();
    expect(membership(workspace, "dtc")).toEqual({ shopifyLogin: true, tier: null, consumer: null });
    expect(metricReading(workspace, "dtc", "cumulative_revenue")).toEqual({ state: "no_purchase_data" });
    expect(metricsForSafe(workspace)).not.toContain("points_issued");
  });
});

function metricsForSafe(workspace: ReturnType<typeof createWorkspace>) {
  return workspace.console.metrics.filter((item) => item.channels.includes("amazon")).map((item) => item.key);
}
