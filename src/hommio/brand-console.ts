export type Channel = "dtc" | "amazon";
export const MAX_BANNER_POSITIONS = 5;
export type Actor = "hommio" | "brand";

export interface Box {
  id: string;
  code?: string;
  orderId: string;
  capacity: number;
}

export type DimensionRequires = "always" | "shopify_and_toki" | "klaviyo";

export interface DimensionDef {
  key: string;
  label: string;
  channels: Channel[];
  filterable: boolean;
  requires: DimensionRequires;
}

export interface ActionTierReward {
  tier: string;
  points: number;
  maxPoints: number;
}

export interface BrandAction {
  actionKey: string;
  points: number | null;
  /** 问卷页仍用的完成次数。Actions 页用 maxPoints。 */
  cap: number | null;
  /** 同一张卡这个动作最多拿到的分。空表示还没在 Actions 里保存。 */
  maxPoints: number | null;
  enabled: boolean;
  tiers: ActionTierReward[];
}

export interface MetricDef {
  key: string;
  channels: Channel[];
}

export interface LayoutItem {
  channel: Channel;
  metricKey: string;
}

export interface ConsoleState {
  defaultBoxCapacity: number;
  boxes: Box[];
  dimensions: DimensionDef[];
  brandActions: BrandAction[];
  tokiConnected: boolean;
  balances: Record<string, number>;
  reports: { sn: string; actionKey: string }[];
  metrics: MetricDef[];
  layout: LayoutItem[];
}

export interface OfferInput {
  kind: "coupon" | "store_promotion";
  channel: Channel;
  enabled: boolean;
}

const DIMENSION_LIBRARY: DimensionDef[] = [
  { key: "shopping_ingredient", label: "Shopping list ingredient", channels: ["dtc", "amazon"], filterable: true, requires: "always" },
  { key: "city", label: "City", channels: ["dtc", "amazon"], filterable: true, requires: "always" },
  { key: "membership_tier", label: "Membership tier", channels: ["dtc"], filterable: true, requires: "shopify_and_toki" },
  { key: "device", label: "Device", channels: ["dtc", "amazon"], filterable: false, requires: "always" },
  { key: "visited", label: "Visited", channels: ["dtc", "amazon"], filterable: false, requires: "always" },
  { key: "product_click", label: "Product click", channels: ["dtc", "amazon"], filterable: false, requires: "always" },
  { key: "visit_time", label: "Visit time", channels: ["dtc", "amazon"], filterable: false, requires: "always" },
  { key: "hommio_action", label: "Hommio action", channels: ["dtc", "amazon"], filterable: false, requires: "always" },
  { key: "survey_answer", label: "Survey answer", channels: ["dtc", "amazon"], filterable: false, requires: "always" },
];

export function createConsole(): ConsoleState {
  return {
    defaultBoxCapacity: 1000,
    boxes: [],
    dimensions: DIMENSION_LIBRARY.map((item) => ({ ...item, channels: [...item.channels] })),
    brandActions: [{ actionKey: "complete_survey", points: null, cap: null, maxPoints: null, enabled: false, tiers: [] }],
    tokiConnected: false,
    balances: {},
    reports: [],
    metrics: [
      { key: "active_household", channels: ["dtc", "amazon"] },
      { key: "outbound_jump", channels: ["dtc", "amazon"] },
      { key: "cumulative_revenue", channels: ["dtc", "amazon"] },
      { key: "points_issued", channels: ["dtc"] },
    ],
    layout: [],
  };
}

export function setBrandCapacity(state: ConsoleState, capacity: number, actor: Actor): ConsoleState {
  assertHommio(actor);
  state.defaultBoxCapacity = capacity;
  return state;
}

export function addBox(state: ConsoleState, orderId: string): Box {
  const box = { id: `box-${state.boxes.length + 1}`, orderId, capacity: state.defaultBoxCapacity };
  state.boxes.push(box);
  return box;
}

export function setBoxCapacity(state: ConsoleState, boxId: string, capacity: number, actor: Actor): ConsoleState {
  assertHommio(actor);
  const box = state.boxes.find((item) => item.id === boxId);
  if (!box) throw new Error("找不到箱子");
  box.capacity = capacity;
  return state;
}

export function addDimension(
  state: ConsoleState,
  dimension: {
    key: string;
    channels: Channel[];
    filterable: boolean;
    label?: string;
    requires?: DimensionRequires;
  },
): ConsoleState {
  const current = state.dimensions.find((item) => item.key === dimension.key);
  const next: DimensionDef = {
    key: dimension.key,
    label: dimension.label ?? current?.label ?? dimension.key,
    channels: dimension.channels,
    filterable: dimension.filterable,
    requires: dimension.requires ?? current?.requires ?? "always",
  };
  const index = state.dimensions.findIndex((item) => item.key === next.key);
  if (index >= 0) state.dimensions[index] = next;
  else state.dimensions.push(next);
  return state;
}

export function snHitsCampaign(
  state: ConsoleState,
  campaign: { channel: Channel; rules: { dimension: string; value: string }[] },
  sn: Record<string, string>,
): boolean {
  return campaign.rules.every((rule) => {
    const dimension = state.dimensions.find((item) => item.key === rule.dimension);
    if (!dimension?.filterable || !dimension.channels.includes(campaign.channel)) return false;
    return sn[rule.dimension] === rule.value;
  });
}

export function saveOffer(state: ConsoleState, channel: Channel, offer: OfferInput): OfferInput {
  void state;
  if (!offer.enabled || offer.channel !== channel) throw new Error("优惠必须属于这个渠道");
  return offer;
}

export function setSurveyReward(
  state: ConsoleState,
  reward: { points: number; cap: number },
): ConsoleState {
  const action = state.brandActions.find((item) => item.actionKey === "complete_survey");
  if (!action) throw new Error("动作库里没有完成问卷");
  action.points = reward.points;
  action.cap = reward.cap;
  action.enabled = true;
  return state;
}

export function connectToki(state: ConsoleState): ConsoleState {
  state.tokiConnected = true;
  return state;
}

export function completeAction(
  state: ConsoleState,
  input: { sn: string; actionKey: string },
): ConsoleState {
  if (state.tokiConnected) {
    state.reports.push(input);
    return state;
  }
  const action = state.brandActions.find((item) => item.actionKey === input.actionKey);
  const current = state.balances[input.sn] ?? 0;
  state.balances[input.sn] = current + (action?.points ?? 0);
  return state;
}

export function metricsFor(state: ConsoleState, channel: Channel): MetricDef[] {
  return state.metrics.filter((item) => item.channels.includes(channel));
}

export function arrangeMetric(state: ConsoleState, channel: Channel, metricKey: string): ConsoleState {
  if (!metricsFor(state, channel).some((item) => item.key === metricKey)) {
    throw new Error("这个渠道没有该指标");
  }
  state.layout.push({ channel, metricKey });
  return state;
}

function assertHommio(actor: Actor): void {
  if (actor !== "hommio") throw new Error("品牌不能修改箱规");
}
