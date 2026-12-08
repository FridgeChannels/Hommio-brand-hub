import {
  addBox,
  addDimension,
  completeAction,
  createConsole,
  metricsFor,
  saveOffer,
  setBoxCapacity,
  setBrandCapacity,
  type Actor,
  type Channel,
  type ConsoleState,
} from "../hommio/brand-console.js";
import { matchQuikr } from "../hommio/engine.js";
import { tokiWalletMount } from "../integrations/toki-storefront.js";

export interface DemoOrderDetails {
  createdAt: string;
  recipientName: string | null;
  updated: string;
  charges: {
    currency: string;
    subtotal: number;
    shipping: number | null;
    tax: number | null;
    total: number;
    lines: { name: string; kind: string | null; count: number; unit: number; amount: number }[];
    payment: { status: string; method: string | null; at: string; paid: number; invoice: string } | null;
  };
  shipment: {
    carrier: string | null; number: string | null; shippedAt: string | null;
    estimatedStart: string | null; estimatedEnd: string | null; deliveredAt: string | null;
  };
  action: { title: string | null; description: string | null; due: string | null } | null;
  productionEvents: { stage: string; at: string }[];
  boxes: { id: string; code: string; createdAt: string }[];
}

export interface OrderRecord {
  id: string;
  orderNumber?: string | null;
  channel: Channel;
  channelRegistrationPending?: true;
  quantity: number;
  amount: string;
  totalAmount?: string | null;
  currency?: string | null;
  modules: string[];
  template: string;
  address: string;
  stage: string;
  designStatus: "in_progress" | "approved";
  designs: { side: "front" | "back"; imageUrl: string }[];
  demo?: DemoOrderDetails;
}

export interface WorkspaceProduct {
  url?: string | null;
  id: string;
  channel: Channel;
  title: string;
  tags: string[];
  handle: string | null;
  productType: string | null;
  vendor: string | null;
  status: string | null;
  imageUrl: string | null;
  price: string | null;
  asin: string | null;
  brand: string | null;
  productTypes: string[];
  classifications: string[];
}

export interface CouponUnlock {
  conditionKey: string;
  audience: string;
  points: number;
  writable: boolean;
}

export interface WorkspaceCoupon {
  id: string;
  channel: Channel;
  enabled: boolean;
  source: "shopify" | "toki" | "amazon";
  externalId: string;
  title: string;
  status: string | null;
  startsAt: string | null;
  endsAt: string | null;
  schedule: string | null;
  claimLimit: number | null;
  asins: string[];
  unlocks: CouponUnlock[];
  promotionId: string | null;
}

export interface Workspace {
  console: ConsoleState;
  orders: OrderRecord[];
  cards: { sn: string; boxId: string }[];
  facts: Record<string, Record<string, string>>;
  surveyEligibility?: {sn: string; ids: Set<string>};
  recipes: { id: string; owner: "hommio" | "brand"; title: string }[];
  pairings: { id: string; owner: "hommio" | "brand"; ingredient: string; recipeId: string }[];
  lists: Record<string, string[]>;
  products: WorkspaceProduct[];
  links: { channel: Channel; purpose: string; title: string; url: string }[];
  coupons: WorkspaceCoupon[];
  promotions: { id: string; channel: Channel; title: string }[];
  responses: { surveyId: string; sn: string; answer: string }[];
  surveys: {
    id: string;
    channel: Channel;
    audience: { kind: "batch" | "dimension"; value: string }[];
    options: string[];
  }[];
  tracking: Record<Channel, string>;
  events: { name: string; channel: Channel }[];
  recharge: { connected: boolean; customerLoggedIn: boolean; customerScope: boolean };
  cancelledSubscriptions: string[];
  globalActions: { key: string; active: boolean }[];
  community: { instagram: boolean; x: boolean };
  shopDomain: string | null;
  membershipDesignId: string | null;
  /** 品牌的 Shopify 店铺已接入。没接上时不能按会员等级圈人。 */
  shopifyConnected: boolean;
  /** Klaviyo 已同步。没接上时，库里 requires = klaviyo 的行不出现。 */
  klaviyoConnected: boolean;
}

const LOCKED = new Set(["design_approved", "production", "quality_check", "ready_to_ship", "shipped", "delivered", "completed"]);

export function createWorkspace(): Workspace {
  const console = createConsole();
  for (const key of ["open_card", "add_shopping_item", "click_recommended_product", "claim_coupon"]) {
    console.brandActions.push({ actionKey: key, points: null, cap: null, maxPoints: null, enabled: false, tiers: [] });
  }
  const box = addBox(console, "dtc-1");
  const workspace: Workspace = {
    console,
    shopDomain: null,
    membershipDesignId: null,
    shopifyConnected: false,
    klaviyoConnected: false,
    orders: [
      {
        id: "dtc-1",
        channel: "dtc",
        quantity: 100000,
        amount: "50000",
        modules: ["Rewards"],
        template: "Pilot",
        address: "Austin",
        stage: "design_approved",
        designStatus: "approved",
        designs: [
          { side: "front", imageUrl: "https://cdn.example/front.png" },
          { side: "back", imageUrl: "https://cdn.example/back.png" },
        ],
      },
      {
        id: "dtc-2",
        channel: "dtc",
        quantity: 1000,
        amount: "1000",
        modules: ["Rewards"],
        template: "Pilot",
        address: "Austin",
        stage: "design_in_progress",
        designStatus: "in_progress",
        designs: [{ side: "front", imageUrl: "https://cdn.example/draft.png" }],
      },
      {
        id: "amz-1",
        channel: "amazon",
        quantity: 1000,
        amount: "900",
        modules: ["ASIN"],
        template: "Amazon",
        address: "Dallas",
        stage: "shipped",
        designStatus: "approved",
        designs: [{ side: "front", imageUrl: "https://cdn.example/amz.png" }, { side: "back", imageUrl: "https://cdn.example/amz-back.png" }],
      },
    ],
    cards: [
      { sn: "SN-A1", boxId: box.id },
      { sn: "SN-A2", boxId: box.id },
    ],
    facts: { "SN-A1": { batch: box.id }, "SN-A2": { batch: box.id } },
    recipes: [{ id: "recipe-default", owner: "hommio", title: "Yogurt bowl" }],
    pairings: [],
    lists: {},
    products: [{
      id: "p-strawberry",
      channel: "dtc",
      title: "Strawberry bar",
      tags: ["strawberry"],
      handle: "strawberry-bar",
      productType: "Bars",
      vendor: "Brand",
      status: "active",
      imageUrl: "https://cdn.example/strawberry-bar.jpg",
      price: "12.00",
      asin: null,
      brand: null,
      productTypes: [],
      classifications: [],
    }],
    links: [
      { channel: "dtc", purpose: "subscribe", title: "Subscribe", url: "https://brand.example/subscribe" },
      { channel: "dtc", purpose: "unsubscribe", title: "Unsubscribe", url: "https://brand.example/unsubscribe" },
    ],
    coupons: [
      {
        id: "c-dtc",
        channel: "dtc",
        enabled: true,
        source: "shopify",
        externalId: "shopify-welcome",
        title: "Welcome offer",
        status: null,
        startsAt: "2026-01-01T00:00:00.000Z",
        endsAt: "2026-12-31T23:59:59.000Z",
        schedule: null,
        claimLimit: null,
        asins: [],
        unlocks: [],
        promotionId: null,
      },
      {
        id: "c-toki",
        channel: "dtc",
        enabled: true,
        source: "toki",
        externalId: "toki-reward-1",
        title: "Toki reward",
        status: "active",
        startsAt: null,
        endsAt: null,
        schedule: null,
        claimLimit: null,
        asins: [],
        unlocks: [],
        promotionId: null,
      },
      {
        id: "c-amz",
        channel: "amazon",
        enabled: true,
        source: "amazon",
        externalId: "amz-coupon-1",
        title: "Amazon coupon",
        status: "RUNNING",
        startsAt: null,
        endsAt: null,
        schedule: "2026-06-01 – 2026-06-30",
        claimLimit: null,
        asins: ["B0AMZCOUP1"],
        unlocks: [],
        promotionId: "amz-coupon-1",
      },
    ],
    promotions: [{ id: "promo-1", channel: "dtc", title: "Spring launch" }],
    responses: [],
    surveys: [{ id: "survey-1", channel: "dtc", audience: [{ kind: "batch", value: box.id }], options: ["Yes", "No"] }],
    tracking: { dtc: "utm_source=hommio", amazon: "tag=hommio-20" },
    events: [],
    recharge: { connected: false, customerLoggedIn: false, customerScope: false },
    cancelledSubscriptions: [],
    globalActions: [
      { key: "open_card", active: true },
      { key: "complete_survey", active: true },
      { key: "add_shopping_item", active: true },
      { key: "click_recommended_product", active: true },
      { key: "claim_coupon", active: true },
    ],
    community: { instagram: false, x: false },
  };
  return workspace;
}

export function ordersFor(workspace: Pick<Workspace, "orders">, channel: Channel): OrderRecord[] {
  return workspace.orders.filter((order) => order.channel === channel);
}

export function orderDetail(workspace: Workspace, orderId: string) {
  const order = workspace.orders.find((item) => item.id === orderId);
  if (!order) throw new Error("找不到订单");
  return detailForOrder(order);
}

export function detailForOrder(order: OrderRecord) {
  const locked = order.designStatus === "approved" || LOCKED.has(order.stage);
  return {
    ...order,
    designs: locked && order.designStatus === "approved" ? order.designs : [],
    quantityEditable: false as const,
  };
}

export function setTracking(workspace: Workspace, channel: Channel, tag: string, actor: Actor): Workspace {
  if (actor !== "hommio") throw new Error("品牌不能修改追踪标签");
  workspace.tracking[channel] = tag;
  return workspace;
}

export function addBrandRecipe(workspace: Workspace, title: string): Workspace {
  workspace.recipes.push({ id: `recipe-${workspace.recipes.length + 1}`, owner: "brand", title });
  return workspace;
}

export function addListItem(workspace: Workspace, sn: string, label: string): Workspace {
  workspace.lists[sn] = [...(workspace.lists[sn] ?? []), label];
  workspace.facts[sn] = { ...(workspace.facts[sn] ?? {}), shopping_ingredient: label };
  return workspace;
}

export function visibleActions(workspace: Workspace) {
  const active = new Set(workspace.globalActions.filter((item) => item.active).map((item) => item.key));
  return workspace.console.brandActions.filter((item) => active.has(item.actionKey));
}

export function setGlobalAction(workspace: Workspace, key: string, active: boolean): Workspace {
  const action = workspace.globalActions.find((item) => item.key === key);
  if (!action) throw new Error("动作库里没有这个动作");
  action.active = active;
  return workspace;
}

export function enableBrandAction(workspace: Workspace, key: string): Workspace {
  if (!workspace.globalActions.some((item) => item.key === key && item.active)) {
    throw new Error("品牌不能使用动作库之外的动作");
  }
  if (!workspace.console.brandActions.some((item) => item.actionKey === key)) {
    workspace.console.brandActions.push({ actionKey: key, points: null, cap: null, maxPoints: null, enabled: false, tiers: [] });
  }
  return workspace;
}

export function submitSurvey(workspace: Workspace, surveyId: string, sn: string, answer: string): Workspace {
  const survey = workspace.surveys.find((item) => item.id === surveyId);
  if (!survey) throw new Error("找不到问卷");
  const boxId = workspace.cards.find((card) => card.sn === sn)?.boxId;
  const allowed = survey.audience.every((rule) => {
    if (rule.kind === "batch") return rule.value === boxId;
    return workspace.facts[sn]?.[rule.value] != null;
  });
  if (!allowed) throw new Error("这张卡不在问卷范围内");
  workspace.responses.push({ surveyId, sn, answer });
  return workspace;
}

export function surveySummary(workspace: Workspace, surveyId: string) {
  const survey = workspace.surveys.find((item) => item.id === surveyId);
  const rows = workspace.responses.filter((item) => item.surveyId === surveyId);
  return {
    filled: new Set(rows.map((item) => item.sn)).size,
    options: (survey?.options ?? []).map((option) => ({
      answer: option,
      count: rows.filter((item) => item.answer === option).length,
    })),
  };
}

export function publishOffer(
  workspace: Workspace,
  channel: Channel,
  offer: { kind: "coupon" | "store_promotion"; id: string },
) {
  if (offer.kind === "coupon") {
    const coupon = workspace.coupons.find((item) => item.id === offer.id);
    if (!coupon?.enabled) throw new Error("优惠必须属于这个渠道");
    return saveOffer(workspace.console, channel, { kind: "coupon", channel: coupon.channel, enabled: coupon.enabled });
  }
  const promotion = workspace.promotions.find((item) => item.id === offer.id);
  if (!promotion) throw new Error("优惠必须属于这个渠道");
  return saveOffer(workspace.console, channel, { kind: "store_promotion", channel: promotion.channel, enabled: true });
}

export function communityAuthorizeUrl(
  provider: "instagram" | "x",
  app: { clientId: string; redirectUri: string },
): string {
  if (provider === "instagram") {
    const url = new URL("https://www.instagram.com/oauth/authorize");
    url.searchParams.set("client_id", app.clientId);
    url.searchParams.set("redirect_uri", app.redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "instagram_business_basic");
    return url.toString();
  }
  const url = new URL("https://x.com/i/oauth2/authorize");
  url.searchParams.set("client_id", app.clientId);
  url.searchParams.set("redirect_uri", app.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "tweet.read users.read");
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

export function unofficialPost(input: { commentary: string; sourceUrl: string; previewUrl: string; productUrl: string }) {
  return input;
}

export function importKlaviyoEvent(workspace: Workspace, eventName: string): Workspace {
  const label = eventName.trim();
  const key = `klaviyo_${label.toLowerCase().replace(/\s+/g, "_")}`;
  addDimension(workspace.console, {
    key,
    label,
    channels: ["dtc", "amazon"],
    filterable: true,
    requires: "klaviyo",
  });
  workspace.klaviyoConnected = true;
  return workspace;
}

export function metricReading(workspace: Workspace, channel: Channel, key: string) {
  const metric = metricsFor(workspace.console, channel).find((item) => item.key === key);
  if (!metric) throw new Error("这个渠道没有该指标");
  if (key === "cumulative_revenue" && !workspace.events.some((event) => event.name === "purchase" && event.channel === channel)) {
    return { state: "no_purchase_data" as const };
  }
  return { state: "ready" as const };
}

export const MEMBERSHIP_TIER_KEY = "membership_tier";

/** Shopify 已绑定，并且 Toki 已接上，DTC 才能按会员等级圈人。 */
export function membershipTierReady(workspace: Workspace, channel: Channel): boolean {
  return channel === "dtc" && workspace.shopifyConnected && workspace.console.tokiConnected;
}

export function couponCatalogSource(workspace: Workspace, channel: Channel): "shopify" | "toki" | "amazon" {
  if (channel === "amazon") return "amazon";
  return workspace.console.tokiConnected ? "toki" : "shopify";
}

export function everyonePoints(coupon: WorkspaceCoupon): number | null {
  const row = coupon.unlocks.find((item) => item.conditionKey === "points" && item.audience === "everyone");
  return row ? row.points : null;
}

export interface CouponCatalogRow {
  id: string;
  channel: string;
  source: string;
  externalId: string;
  campaignId?: string | null;
  title: string;
  status: string | null;
  startsAt: string | null;
  endsAt: string | null;
  schedule: string | null;
  enabled: boolean | null;
  claimLimit: number | null;
  asins: string[];
  unlocks: CouponUnlock[];
}

/** Coupons 页的清单以 hommio_coupon 为准，替换内存里的券。 */
export function applyCouponCatalog(workspace: Workspace, rows: CouponCatalogRow[]): void {
  workspace.coupons = rows.flatMap((row) => {
    if ((row.channel !== "dtc" && row.channel !== "amazon") || !row.id.trim() || !row.externalId.trim()) return [];
    if (row.source !== "shopify" && row.source !== "toki" && row.source !== "amazon") return [];
    if (row.source === "amazon" ? row.channel !== "amazon" : row.channel !== "dtc") return [];
    const unlocks = row.unlocks.filter((item) =>
      item.conditionKey.trim()
      && item.audience.trim()
      && Number.isInteger(item.points)
      && item.points >= 0
      && typeof item.writable === "boolean",
    );
    return [{
      id: row.id,
      channel: row.channel,
      enabled: row.source === "shopify" ? row.enabled !== false : true,
      source: row.source,
      externalId: row.externalId,
      title: row.title.trim() || row.externalId,
      status: row.status,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      schedule: row.schedule,
      claimLimit: row.source === "shopify" && Number.isInteger(row.claimLimit) ? row.claimLimit : null,
      asins: row.source === "amazon" ? row.asins.map((asin) => asin.trim()).filter(Boolean) : [],
      unlocks: row.source === "shopify" ? unlocks : [],
      promotionId: row.source === "amazon" ? row.externalId : null,
    }];
  });
}

export function applyDimensionLibrary(
  workspace: Workspace,
  rows: {
    key: string;
    label: string;
    channels: string[];
    filterable: boolean;
    requires: string;
    grain?: string;
  }[],
): void {
  workspace.console.dimensions = rows.flatMap((row) => {
    if (row.grain === "box") return [];
    if (row.requires !== "always" && row.requires !== "shopify_and_toki" && row.requires !== "klaviyo") return [];
    const channels = row.channels.filter((channel): channel is Channel => channel === "dtc" || channel === "amazon");
    if (!row.key.trim() || channels.length === 0) return [];
    return [{
      key: row.key,
      label: row.label.trim() || row.key,
      channels,
      filterable: row.filterable,
      requires: row.requires,
    }];
  });
}

export function dimensionAvailable(
  workspace: Workspace,
  dimension: { filterable: boolean; channels: Channel[]; requires?: "always" | "shopify_and_toki" | "klaviyo" },
  channel: Channel,
): boolean {
  if (!dimension.filterable || !dimension.channels.includes(channel)) return false;
  if (dimension.requires === "shopify_and_toki") return membershipTierReady(workspace, channel);
  if (dimension.requires === "klaviyo") return workspace.klaviyoConnected;
  return true;
}

export function syncMembershipTier(workspace: Workspace): void {
  if (workspace.console.dimensions.some((item) => item.key === MEMBERSHIP_TIER_KEY)) return;
  addDimension(workspace.console, {
    key: MEMBERSHIP_TIER_KEY,
    label: "Membership tier",
    channels: ["dtc"],
    filterable: true,
    requires: "shopify_and_toki",
  });
}

export function membership(workspace: Workspace, channel: Channel) {
  if (channel === "amazon") return null;
  if (!workspace.console.tokiConnected) return { shopifyLogin: true as const, tier: null, consumer: null };
  return {
    source: "toki" as const,
    tier: null,
    consumer: tokiWalletMount({
      shopDomain: workspace.shopDomain,
      designId: workspace.membershipDesignId,
    }),
  };
}

const SHOP_DOMAIN = /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/;
const DESIGN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function setMembershipMount(
  workspace: Workspace,
  input: { shopDomain: string; designId: string | null },
): Workspace {
  if (!workspace.console.tokiConnected) throw new Error("Connect Toki before saving the wallet");
  const shopDomain = input.shopDomain.trim().toLowerCase();
  if (!SHOP_DOMAIN.test(shopDomain)) throw new Error("Shop domain must be a myshopify.com domain");
  const designId = input.designId?.trim() || null;
  if (designId && !DESIGN_ID.test(designId)) throw new Error("Design ID must be the published Toki id");
  workspace.shopDomain = shopDomain;
  workspace.membershipDesignId = designId;
  return workspace;
}

export function pointsPage(workspace: Workspace, channel: Channel) {
  if (channel === "amazon") return null;
  return visibleActions(workspace);
}

export function quikrMatch(
  workspace: Workspace,
  channel: Channel,
  text: string,
): { title: string; url: string }[] {
  const pages = workspace.links
    .filter((link) => link.channel === channel)
    .map((link) => ({ purpose: link.purpose, title: link.title, url: link.url }));
  const productHits = workspace.products
    .filter((product) => product.channel === channel && productMatchesIntent(product, text))
    .map((product) => ({ title: product.title, url: `product:${product.id}` }));
  const matched = [
    ...matchQuikr(pages, text).candidates.map((page) => ({ title: page.title, url: page.url })),
    ...productHits,
  ];
  return matched;
}

function productMatchesIntent(product: WorkspaceProduct, text: string): boolean {
  const query = text.trim().toLowerCase();
  if (!query) return false;
  if (product.title.toLowerCase().includes(query)) return true;
  const terms = product.channel === "amazon"
    ? [...(product.productTypes || []), ...(product.classifications || [])]
    : [...(product.tags || []), product.productType || ""];
  return terms
    .map((term) => term.trim().toLowerCase())
    .filter(Boolean)
    .some((term) => query.includes(term) || term.includes(query));
}

export function changeBox(workspace: Workspace, boxId: string, capacity: number, actor: Actor): Workspace {
  setBoxCapacity(workspace.console, boxId, capacity, actor);
  return workspace;
}

export function changeBrandCapacity(workspace: Workspace, capacity: number, actor: Actor): Workspace {
  setBrandCapacity(workspace.console, capacity, actor);
  return workspace;
}

export function brandView(workspace: Workspace, channel: Channel) {
  return {
    channel,
    orders: ordersFor(workspace, channel).map((order) => orderDetail(workspace, order.id)),
    boxes: workspace.console.boxes.map((box) => ({
      ...box,
      sns: workspace.cards.filter((card) => card.boxId === box.id).map((card) => card.sn),
      capacityEditable: false,
    })),
    defaultBoxCapacity: workspace.console.defaultBoxCapacity,
    tracking: workspace.tracking[channel],
    trackingEditable: false,
    recipes: workspace.recipes,
    products: workspace.products.filter((product) => product.channel === channel),
    coupons: workspace.coupons.filter((coupon) => coupon.channel === channel).map((coupon) => ({
      ...coupon,
      points: everyonePoints(coupon),
      stock: coupon.source === "shopify" ? coupon.claimLimit : null,
      pointsEditable: coupon.source === "shopify" && !workspace.console.tokiConnected,
    })),
    promotions: workspace.promotions.filter((item) => item.channel === channel),
    links: workspace.links.filter((link) => link.channel === channel),
    survey: workspace.surveys.filter((survey) => survey.channel === channel).map((survey) => ({
      ...survey,
      summary: surveySummary(workspace, survey.id),
    })),
    points: pointsPage(workspace, channel),
    membership: membership(workspace, channel),
    metrics: metricsFor(workspace.console, channel).map((metric) => ({
      key: metric.key,
      reading: metricReading(workspace, channel, metric.key),
    })),
    dimensions: workspace.console.dimensions.filter((item) => dimensionAvailable(workspace, item, channel)),
    community: {
      ...workspace.community,
      instagramUrl: communityAuthorizeUrl("instagram", { clientId: "instagram-app", redirectUri: "https://app.hommio.com/community/instagram" }),
      xUrl: communityAuthorizeUrl("x", { clientId: "x-app", redirectUri: "https://app.hommio.com/community/x" }),
    },
    analyticsTool: "posthog",
  };
}

export function reportAction(workspace: Workspace, sn: string, actionKey: string): Workspace {
  const before = workspace.console.balances[sn];
  completeAction(workspace.console, { sn, actionKey });
  if (workspace.console.tokiConnected && workspace.console.balances[sn] !== before) {
    throw new Error("Toki 模式下不能写入 Hommio 积分");
  }
  return workspace;
}
