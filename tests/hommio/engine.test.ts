import { describe, expect, it } from "vitest";
import {
  activeCampaign,
  addShoppingItem,
  analytics,
  answerSurvey,
  assertCampaignInput,
  claimCoupon,
  completeAction,
  disconnectIntegration,
  lookupBox,
  lookupSn,
  matchQuikr,
  openCard,
  previewCard,
  publishCampaign,
  recordPurchaseClick,
  saveBrand,
} from "../../src/hommio/engine.js";
import { AFTER, BEFORE, createFixture, DURING } from "../../src/hommio/fixture.js";

const at = (value: string) => new Date(value);

describe("箱子和 SN", () => {
  it("箱子只列出自己的 SN，SN 不会指到另一箱", () => {
    const state = createFixture();
    expect(lookupBox(state, "BOX-A")?.sns).toEqual(["SN-A1", "SN-A2"]);
    expect(lookupSn(state, "SN-A1")).toMatchObject({ boxCode: "BOX-A", orderId: "ORD-100000" });
    expect(lookupBox(state, "BOX-B")?.sns).not.toContain("SN-A1");
  });
});

describe("Campaign", () => {
  it("活动中只有被选中的箱子看到活动内容", () => {
    const state = createFixture();
    const a = openCard(state, "SN-A1", at(DURING));
    const b = openCard(state, "SN-B1", at(DURING));
    expect(a).toMatchObject({ phase: "campaign", heroTitle: "活动首屏", productName: "活动商品", offerText: "活动优惠" });
    expect(b).toMatchObject({ phase: "default", heroTitle: "默认首屏" });
  });

  it("活动前和活动后都是默认内容", () => {
    const state = createFixture();
    expect(openCard(state, "SN-A1", at(BEFORE))?.phase).toBe("default");
    expect(openCard(state, "SN-A1", at(DURING))?.phase).toBe("campaign");
    expect(openCard(state, "SN-A1", at(AFTER))?.phase).toBe("default");
  });

  it("不能写入功能模块或产品模板", () => {
    expect(() => assertCampaignInput({ modules: ["survey"] })).toThrow(/功能模块或产品模板/);
    expect(() => assertCampaignInput({ 产品模板: "t1" })).toThrow(/功能模块或产品模板/);
  });

  it("未发布的活动不影响真实打开，发布后与预览一致", () => {
    const state = createFixture();
    state.campaigns[0].published = false;
    state.campaigns[0].content.heroTitle = "未发布首屏";
    expect(openCard(state, "SN-A1", at(DURING))?.heroTitle).toBe("默认首屏");
    expect(previewCard(state, "SN-A1", at(DURING), "camp-a")?.content.heroTitle).toBe("未发布首屏");
    publishCampaign(state, "camp-a");
    expect(openCard(state, "SN-A1", at(DURING))?.heroTitle).toBe("未发布首屏");
  });

  it("按购物清单圈人时只有填过的卡看到活动", () => {
    const state = createFixture();
    state.campaigns[0].published = false;
    addShoppingItem(state, "SN-A1", "牛奶");
    state.campaigns.push({
      id: "camp-milk",
      customerId: 1,
      name: "牛奶",
      boxCodes: [],
      startsAt: "2026-11-30T10:00:00.000Z",
      endsAt: "2026-12-02T10:00:00.000Z",
      published: true,
      content: {
        heroTitle: "牛奶首屏",
        heroBody: "只给写过牛奶的人",
        productName: "牛奶",
        productUrl: "https://brand.example/milk",
        offerText: "牛奶优惠",
      },
      dimension: { key: "shopping_list", value: "牛奶" },
    });
    expect(openCard(state, "SN-A1", at(DURING))?.heroTitle).toBe("牛奶首屏");
    expect(openCard(state, "SN-A2", at(DURING))?.phase).toBe("default");
    expect(state.dimensions.some((row) => row.key === "survey:q1" && row.filterable)).toBe(false);
  });
});

describe("购物清单、问卷、券、积分", () => {
  it("清单只记在填写的那张卡上", () => {
    const state = createFixture();
    addShoppingItem(state, "SN-A1", "牛排");
    expect(openCard(state, "SN-A1", at(DURING))?.shopping.map((item) => item.label)).toEqual(["牛排"]);
    expect(openCard(state, "SN-A2", at(DURING))?.shopping).toEqual([]);
  });

  it("必答题不能空提交，答案不出现在另一张卡", () => {
    const state = createFixture();
    expect(answerSurvey(state, "SN-A1", "q1", "  ")).toEqual({ error: "必答题不能为空" });
    expect(answerSurvey(state, "SN-A1", "q1", "乳制品")).toEqual({ ok: true });
    expect(openCard(state, "SN-A1", at(DURING))?.survey[0].answer).toBe("乳制品");
    expect(openCard(state, "SN-A2", at(DURING))?.survey[0].answer).toBeNull();
  });

  it("同一张卡不能把同一张券领两次", () => {
    const state = createFixture();
    expect(claimCoupon(state, "SN-A1", "c1")).toMatchObject({ code: "c1-SN-A1" });
    expect(claimCoupon(state, "SN-A1", "c1")).toEqual({ error: "不能重复领取" });
  });

  it("Hommio 积分达到上限后不再增加，品牌模式不显示 Hommio 积分", () => {
    const state = createFixture();
    expect(completeAction(state, "SN-A1", "survey")).toMatchObject({ added: 10, balance: 10 });
    expect(completeAction(state, "SN-A1", "survey")).toMatchObject({ added: 0, balance: 10 });
    expect(openCard(state, "SN-B1", at(DURING))?.points).toEqual({
      mode: "brand",
      balance: null,
      note: "未连接品牌积分系统，不显示 Hommio 积分",
    });
  });
});

describe("社区、Quikr、会员、分析、设置", () => {
  it("官方和非官方帖子都有正文字段，非官方可以没有图片", () => {
    const state = createFixture();
    const posts = openCard(state, "SN-A1", at(DURING))?.posts ?? [];
    expect(posts.map((post) => post.origin)).toEqual(["official", "unofficial"]);
    expect(posts[1].imageUrl).toBeNull();
    expect(posts[1].body).toBe("非官方好评正文");
  });

  it("Quikr 只返回页面库里的页，库外意图不产生跳转", () => {
    const state = createFixture();
    const hit = matchQuikr(state.pages, "我要订阅");
    expect(hit.autoNavigate).toBe(false);
    expect(hit.candidates.map((page) => page.url)).toEqual(["https://brand.example/subscribe"]);
    expect(matchQuikr(state.pages, "退款到月球").candidates).toEqual([]);
  });

  it("会员只有跳转，没有徽章", () => {
    const state = createFixture();
    expect(openCard(state, "SN-A1", at(DURING))?.membership).toEqual({
      jumpUrl: "https://brand.example/account",
      badge: null,
      consumer: null,
    });
    state.integrations.toki = "connected";
    state.brand.shopDomain = "brand.myshopify.com";
    state.brand.membershipDesignId = "dc20a630-d11d-4df7-9c1d-677f83ea9ca4";
    expect(openCard(state, "SN-A1", at(DURING))?.membership.consumer).toMatchObject({
      shopDomain: "brand.myshopify.com",
      designId: "dc20a630-d11d-4df7-9c1d-677f83ea9ca4",
      rootId: "toki-shopify-integration-embed-wallet-v2-root",
      settingsId: "toki-shopify-integration-embed-wallet-v2-settings",
      configUrl: "https://api.buildwithtoki.com/integrations/shopify/config",
      configHeader: "x-shopify-shop-domain",
    });
  });

  it("分析按箱子计家庭，并标明是推算", () => {
    const state = createFixture();
    openCard(state, "SN-A1", at(DURING));
    recordPurchaseClick(state, "SN-A1", at(DURING), 1200);
    const a = analytics(state, "BOX-A", at("2026-11-01T00:00:00.000Z"), at(AFTER));
    const b = analytics(state, "BOX-B", at("2026-11-01T00:00:00.000Z"), at(AFTER));
    expect(a.activeHouseholds).toBe(1);
    expect(a.revenueHouseholds).toBe(1);
    expect(a.revenueLabel).toContain("推算");
    expect(a.note).toContain("一张卡算一个家庭");
    expect(b.activeHouseholds).toBe(0);
  });

  it("品牌资料可保存，只展示已支持的连接", () => {
    const state = createFixture();
    expect(saveBrand(state, { website: "https://brand.example/new" }).website).toBe("https://brand.example/new");
    expect(disconnectIntegration(state, "shopify").shopify).toBe("disconnected");
    expect(state.integrations.toki).toBe("disconnected");
    const oldRequest = JSON.parse('{"disconnect":"retired-service"}');
    expect(() => disconnectIntegration(state, oldRequest.disconnect)).toThrow();
    expect(Object.keys(state.integrations).sort()).toEqual(["klaviyo","shopify","toki"]);
  });

  it("不可筛选的问卷字段不能单独成为活动条件", () => {
    const state = createFixture();
    answerSurvey(state, "SN-A1", "q1", "乳制品");
    state.campaigns.push({
      id: "camp-survey",
      customerId: 1,
      name: "问卷",
      boxCodes: [],
      startsAt: "2026-11-30T10:00:00.000Z",
      endsAt: "2026-12-02T10:00:00.000Z",
      published: true,
      content: state.defaultContent,
      dimension: { key: "survey:q1", value: "乳制品" },
    });
    expect(activeCampaign(state, "SN-A1", at(DURING))?.id).not.toBe("camp-survey");
  });
});
