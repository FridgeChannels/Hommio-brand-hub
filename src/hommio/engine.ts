import type { CampaignRecord, HommioState, QuikrPage } from "./types.js";
import { tokiWalletMount } from "../integrations/toki-storefront.js";

const FORBIDDEN_CAMPAIGN_KEYS = ["modules", "productTemplate", "功能模块", "产品模板"];

export function lookupBox(state: HommioState, boxCode: string) {
  const box = state.boxes.find((item) => item.code === boxCode);
  if (!box) return null;
  return {
    ...box,
    sns: state.cards.filter((card) => card.boxCode === box.code).map((card) => card.sn),
  };
}

export function lookupSn(state: HommioState, sn: string) {
  const card = state.cards.find((item) => item.sn === sn);
  if (!card) return null;
  return { sn: card.sn, boxCode: card.boxCode, orderId: card.orderId };
}

export function assertCampaignInput(input: Record<string, unknown>) {
  for (const key of FORBIDDEN_CAMPAIGN_KEYS) {
    if (key in input) {
      throw new Error("不能修改已购功能模块或产品模板");
    }
  }
}

function inWindow(campaign: CampaignRecord, at: Date) {
  return at >= new Date(campaign.startsAt) && at <= new Date(campaign.endsAt);
}

function dimensionMatches(state: HommioState, sn: string, campaign: CampaignRecord) {
  if (!campaign.dimension) return false;
  return state.dimensions.some((row) =>
    row.filterable
    && row.sn === sn
    && row.key === campaign.dimension?.key
    && row.value === campaign.dimension?.value
  );
}

export function activeCampaign(state: HommioState, sn: string, at: Date) {
  const card = state.cards.find((item) => item.sn === sn);
  if (!card) return null;
  const matches = state.campaigns.filter((campaign) => {
    if (!campaign.published || !inWindow(campaign, at)) return false;
    if (campaign.dimension) return dimensionMatches(state, sn, campaign);
    return campaign.boxCodes.includes(card.boxCode);
  });
  return matches.sort((a, b) => b.startsAt.localeCompare(a.startsAt))[0] ?? null;
}

export function openCard(state: HommioState, sn: string, at: Date) {
  const located = lookupSn(state, sn);
  if (!located) return null;
  state.events.push({ sn, boxCode: located.boxCode, type: "open", at: at.toISOString() });
  const campaign = activeCampaign(state, sn, at);
  const content = campaign?.content ?? state.defaultContent;
  const points = state.points.find((item) => item.sn === sn);
  return {
    ...located,
    phase: campaign ? "campaign" as const : "default" as const,
    campaignId: campaign?.id ?? null,
    ...content,
    shopping: state.shopping.filter((item) => item.sn === sn),
    points: points?.mode === "brand"
      ? { mode: "brand" as const, balance: null, note: "未连接品牌积分系统，不显示 Hommio 积分" }
      : { mode: "hommio" as const, balance: points?.balance ?? 0, note: null },
    membership: {
      jumpUrl: state.brand.memberUrl,
      badge: null,
      consumer: state.integrations.toki === "connected"
        ? tokiWalletMount({
          shopDomain: state.brand.shopDomain ?? null,
          designId: state.brand.membershipDesignId ?? null,
        })
        : null,
    },
    coupons: state.coupons.map((coupon) => ({
      id: coupon.id,
      title: coupon.title,
      claimed: coupon.claimedBy.includes(sn),
      useUrl: coupon.useUrl,
    })),
    survey: state.questions.map((question) => ({
      ...question,
      answer: state.answers.find((item) => item.sn === sn && item.questionId === question.id)?.answer ?? null,
    })),
    posts: state.posts,
  };
}

export function previewCard(state: HommioState, sn: string, at: Date, campaignId: string) {
  const campaign = state.campaigns.find((item) => item.id === campaignId);
  const located = lookupSn(state, sn);
  if (!campaign || !located) return null;
  const inTime = inWindow(campaign, at);
  const targeted = campaign.dimension
    ? dimensionMatches(state, sn, campaign)
    : campaign.boxCodes.includes(located.boxCode);
  return {
    phase: inTime && targeted ? "campaign" as const : "default" as const,
    content: inTime && targeted ? campaign.content : state.defaultContent,
    published: campaign.published,
  };
}

export function publishCampaign(state: HommioState, campaignId: string) {
  const campaign = state.campaigns.find((item) => item.id === campaignId);
  if (!campaign) return null;
  campaign.published = true;
  return campaign;
}

export function addShoppingItem(state: HommioState, sn: string, label: string) {
  if (!lookupSn(state, sn)) return null;
  const trimmed = label.trim();
  if (!trimmed) throw new Error("清单内容不能为空");
  state.shopping.push({ sn, label: trimmed });
  state.dimensions.push({
    sn,
    key: "shopping_list",
    value: trimmed,
    source: "shopping_list",
    filterable: true,
  });
  return state.shopping.filter((item) => item.sn === sn);
}

export function answerSurvey(state: HommioState, sn: string, questionId: string, answer: string) {
  const question = state.questions.find((item) => item.id === questionId);
  if (!question || !lookupSn(state, sn)) return { error: "题目不存在" };
  if (question.required && !answer.trim()) return { error: "必答题不能为空" };
  state.answers.push({ sn, questionId, answer: answer.trim() });
  state.dimensions.push({
    sn,
    key: `survey:${questionId}`,
    value: answer.trim(),
    source: "survey",
    filterable: false,
  });
  return { ok: true };
}

export function claimCoupon(state: HommioState, sn: string, couponId: string) {
  const coupon = state.coupons.find((item) => item.id === couponId);
  if (!coupon || !lookupSn(state, sn)) return { error: "券不存在" };
  if (coupon.claimedBy.includes(sn)) return { error: "不能重复领取" };
  if (coupon.claimedBy.length >= coupon.stock) return { error: "没有库存" };
  coupon.claimedBy.push(sn);
  return { code: `${coupon.id}-${sn}`, useUrl: coupon.useUrl };
}

export function completeAction(state: HommioState, sn: string, action: string) {
  const account = state.points.find((item) => item.sn === sn);
  const rule = state.pointsRules.find((item) => item.action === action);
  if (!account || !rule) return { error: "没有这个动作" };
  if (account.mode === "brand") {
    return { mode: "brand" as const, balance: null, added: 0 };
  }
  const already = account.earned[action] ?? 0;
  if (already + rule.points > rule.cap) return { mode: "hommio" as const, balance: account.balance, added: 0 };
  account.earned[action] = already + rule.points;
  account.balance += rule.points;
  return { mode: "hommio" as const, balance: account.balance, added: rule.points };
}

export function matchQuikr(pages: QuikrPage[], text: string) {
  const query = text.trim().toLowerCase();
  const matches = (term: string) => {
    const key = term.trim().toLowerCase();
    const text = key === "subscribe" ? query.replace(/unsubscribe/g, " ") : query;
    return key.length > 0 && text.includes(key);
  };
  const candidates = pages.filter((page) => matches(page.purpose) || matches(page.title));
  return { candidates, autoNavigate: false as const };
}

export function analytics(state: HommioState, boxCode: string, from: Date, to: Date) {
  const inRange = state.events.filter((event) => {
    const at = new Date(event.at);
    return event.boxCode === boxCode && at >= from && at <= to;
  });
  const active = new Set(inRange.filter((event) => event.type === "open").map((event) => event.sn));
  const revenue = new Set(inRange.filter((event) => event.type === "purchase_click").map((event) => event.sn));
  const cents = inRange.reduce((sum, event) => sum + (event.cents ?? 0), 0);
  return {
    activeHouseholds: active.size,
    revenueHouseholds: revenue.size,
    revenueLabel: `推算 ${(cents / 100).toFixed(2)}，不是精确归因`,
    note: "一张卡算一个家庭。Active Household 是范围内打开过卡片的 SN 数。Revenue Household 是范围内点过购买链接的 SN 数。",
  };
}

export function recordPurchaseClick(state: HommioState, sn: string, at: Date, cents: number) {
  const located = lookupSn(state, sn);
  if (!located) return null;
  state.events.push({ sn, boxCode: located.boxCode, type: "purchase_click", at: at.toISOString(), cents });
  return located;
}

export function saveBrand(state: HommioState, patch: Partial<HommioState["brand"]>) {
  state.brand = { ...state.brand, ...patch };
  return state.brand;
}

export function disconnectIntegration(state: HommioState, name: "shopify" | "klaviyo") {
  if (name !== "shopify" && name !== "klaviyo") throw new Error("不支持断开此服务");
  state.integrations[name] = "disconnected";
  return state.integrations;
}

export function reviewState(state: HommioState, at = new Date(DURING_FALLBACK)) {
  const boxA = lookupBox(state, "BOX-A");
  return {
    fixtureNote: state.fixtureNote,
    order: {
      id: "ORD-100000",
      boxes: state.boxes.map((box) => ({
        code: box.code,
        capacity: box.capacity,
        sns: state.cards.filter((card) => card.boxCode === box.code).map((card) => card.sn),
      })),
    },
    brand: state.brand,
    integrations: state.integrations,
    campaigns: state.campaigns.map((campaign) => ({
      id: campaign.id,
      name: campaign.name,
      published: campaign.published,
      boxCodes: campaign.boxCodes,
      startsAt: campaign.startsAt,
      endsAt: campaign.endsAt,
      heroTitle: campaign.content.heroTitle,
      productName: campaign.content.productName,
      offerText: campaign.content.offerText,
      dimension: campaign.dimension,
    })),
    posts: state.posts,
    pages: state.pages,
    questions: state.questions,
    analytics: analytics(state, boxA?.code ?? "BOX-A", new Date("2026-11-01T00:00:00.000Z"), at),
  };
}

const DURING_FALLBACK = "2026-12-01T12:00:00.000Z";
