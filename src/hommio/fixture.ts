import type { HommioState } from "./types.js";

const duringStart = "2026-11-30T10:00:00.000Z";
const duringEnd = "2026-12-02T10:00:00.000Z";

export function createFixture(): HommioState {
  return {
    fixtureNote: "样例数据，不是工厂装箱清单。一个订单、两个箱子、每箱两张卡。",
    customerId: 1,
    brand: {
      name: "样例品牌",
      logoText: "样例",
      color: "#1f2933",
      font: "Georgia",
      website: "https://brand.example",
      memberUrl: "https://brand.example/account",
    },
    integrations: {
      shopify: "connected",
      klaviyo: "connected",
      toki: "disconnected",
      recharge: "disconnected",
    },
    boxes: [
      { code: "BOX-A", orderId: "ORD-100000", customerId: 1, capacity: 500 },
      { code: "BOX-B", orderId: "ORD-100000", customerId: 1, capacity: 1000 },
    ],
    cards: [
      { sn: "SN-A1", boxCode: "BOX-A", orderId: "ORD-100000", customerId: 1 },
      { sn: "SN-A2", boxCode: "BOX-A", orderId: "ORD-100000", customerId: 1 },
      { sn: "SN-B1", boxCode: "BOX-B", orderId: "ORD-100000", customerId: 1 },
      { sn: "SN-B2", boxCode: "BOX-B", orderId: "ORD-100000", customerId: 1 },
    ],
    defaultContent: {
      heroTitle: "默认首屏",
      heroBody: "没有活动时看到的内容",
      productName: "默认商品",
      productUrl: "https://brand.example/products/default?utm_source=hommio",
      offerText: "默认优惠",
    },
    campaigns: [
      {
        id: "camp-a",
        customerId: 1,
        name: "箱子 A 活动",
        boxCodes: ["BOX-A"],
        startsAt: duringStart,
        endsAt: duringEnd,
        published: true,
        content: {
          heroTitle: "活动首屏",
          heroBody: "只给箱子 A",
          productName: "活动商品",
          productUrl: "https://brand.example/products/campaign?utm_source=hommio&utm_campaign=box-a",
          offerText: "活动优惠",
        },
        dimension: null,
      },
    ],
    shopping: [],
    dimensions: [
      { sn: "SN-A1", key: "box_code", value: "BOX-A", source: "pack", filterable: true },
      { sn: "SN-A2", key: "box_code", value: "BOX-A", source: "pack", filterable: true },
      { sn: "SN-B1", key: "box_code", value: "BOX-B", source: "pack", filterable: true },
      { sn: "SN-B2", key: "box_code", value: "BOX-B", source: "pack", filterable: true },
    ],
    posts: [
      {
        origin: "official",
        author: "品牌官方",
        body: "官方帖子正文",
        imageUrl: "https://brand.example/official.jpg",
        productName: "活动商品",
        productUrl: "https://brand.example/products/campaign",
        postedAt: "2026-11-01T00:00:00.000Z",
        sourceUrl: "https://instagram.example/p/official",
      },
      {
        origin: "unofficial",
        author: "用户甲",
        body: "非官方好评正文",
        imageUrl: null,
        productName: "默认商品",
        productUrl: "https://brand.example/products/default",
        postedAt: "2026-11-02T00:00:00.000Z",
        sourceUrl: "https://social.example/p/review",
      },
    ],
    pages: [
      { purpose: "订阅", title: "订阅页", url: "https://brand.example/subscribe" },
      { purpose: "退订", title: "退订页", url: "https://brand.example/unsubscribe" },
      { purpose: "购物车", title: "购物车", url: "https://brand.example/cart" },
    ],
    questions: [{ id: "q1", prompt: "你最常买哪一类？", required: true }],
    answers: [],
    coupons: [{ id: "c1", title: "样例券", stock: 2, useUrl: "https://brand.example/redeem", claimedBy: [] }],
    pointsRules: [{ action: "survey", points: 10, cap: 10 }],
    points: [
      { sn: "SN-A1", mode: "hommio", balance: 0, earned: {} },
      { sn: "SN-A2", mode: "hommio", balance: 0, earned: {} },
      { sn: "SN-B1", mode: "brand", balance: 80, earned: {} },
      { sn: "SN-B2", mode: "hommio", balance: 0, earned: {} },
    ],
    events: [],
    publishedContent: {},
  };
}

export const DURING = "2026-12-01T00:00:00.000Z";
export const BEFORE = "2026-11-01T00:00:00.000Z";
export const AFTER = "2026-12-20T00:00:00.000Z";
