import type { Channel } from "../hommio/brand-console.js";
import { MAX_BANNER_POSITIONS, snHitsCampaign } from "../hommio/brand-console.js";
import { couponCatalogSource, dimensionAvailable, publishOffer, syncMembershipTier, type Workspace } from "./workflows.js";
import { campaignSurveyAvailable, surveyAdminView } from "./admin-surveys.js";

export interface CampaignBlock {
  block_type: string;
  payload: unknown;
}

export interface BatchAudience {
  kind: "batch";
  boxId: string;
}

export interface DimensionAudience {
  snFilter?: { filter: string; operator: string; values: string[] };
  kind: "dimension";
  dimensionKey: string;
  value: string;
}

export type AudienceRule = BatchAudience | DimensionAudience;

export interface CampaignRecord {
  id: string;
  channel: Channel;
  name: string;
  startsAt: string;
  endsAt: string;
  priority?: number;
  status: "draft" | "published";
  draft?: Record<string, unknown> | null;
  audience: AudienceRule[];
  blocks: CampaignBlock[];
}

export interface CampaignBanner {
  productIds: string[];
  imageUrl: string;
  alt: string;
  targetUrl: string;
}

export interface CampaignSurveyReward {
  surveyId: string;
  couponId: string;
}

function content<T>(campaign: CampaignRecord, type: string): T | undefined {
  return campaign.blocks.find(block => block.block_type === type)?.payload as T | undefined;
}

export function httpCampaignUrl(value: unknown): string {
  if (typeof value !== "string") return "";
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}

const PURCHASED_KEYS = new Set([
  "modules",
  "featureModules",
  "feature_modules",
  "template",
  "productTemplate",
  "product_template",
]);

const DEFAULT_BLOCKS: CampaignBlock[] = [
  { block_type: "hero", payload: { title: "Default" } },
  { block_type: "recommended_products", payload: { products: [] } },
  { block_type: "offer", payload: null },
];

const campaignsByWorkspace = new WeakMap<Workspace, CampaignRecord[]>();

function campaignsOf(workspace: Workspace): CampaignRecord[] {
  let rows = campaignsByWorkspace.get(workspace);
  if (!rows) {
    rows = [];
    campaignsByWorkspace.set(workspace, rows);
  }
  return rows;
}

function copyBlocks(blocks: CampaignBlock[]): CampaignBlock[] {
  return blocks.map((block) => ({
    block_type: block.block_type,
    payload: structuredClone(block.payload),
  }));
}

function copyAudience(rules: AudienceRule[]): AudienceRule[] {
  return rules.map((rule) => (
    rule.kind === "batch"
      ? { kind: "batch", boxId: rule.boxId }
      : { kind: "dimension", dimensionKey: rule.dimensionKey, value: rule.value }
  ));
}

function present(campaign: CampaignRecord): CampaignRecord {
  return {
    id: campaign.id,
    channel: campaign.channel,
    name: campaign.name,
    startsAt: campaign.startsAt,
    endsAt: campaign.endsAt,
    priority: campaign.priority ?? 3,
    status: campaign.status,
    ...(campaign.draft ? { draft: structuredClone(campaign.draft) } : {}),
    audience: copyAudience(campaign.audience),
    blocks: copyBlocks(campaign.blocks),
  };
}

function rejectPurchasedEdits(value: unknown): void {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const item of value) rejectPurchasedEdits(item);
    return;
  }
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (PURCHASED_KEYS.has(key)) {
      throw new Error("Purchased modules and the product template cannot be changed");
    }
    rejectPurchasedEdits(child);
  }
}

function asRecord(input: object): Record<string, unknown> {
  return input as Record<string, unknown>;
}

function requireTime(value: unknown, label: string): string {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
    throw new Error(`Campaign ${label} is invalid`);
  }
  return new Date(value).toISOString();
}

function orderChannel(workspace: Workspace, orderId: string): Channel | null {
  return workspace.orders.find((order) => order.id === orderId)?.channel ?? null;
}

function parseAudience(workspace: Workspace, channel: Channel, value: unknown): AudienceRule[] {
  syncMembershipTier(workspace);
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error("Campaign needs a batch or a dimension");
  }
  return value.map((rule) => {
    if (!rule || typeof rule !== "object") throw new Error("Audience rule is not a batch or a dimension");
    const record = rule as Record<string, unknown>;
    if (record.kind === "batch") {
      const boxId = typeof record.boxId === "string" ? record.boxId : "";
      const box = workspace.console.boxes.find((item) => item.id === boxId);
      if (!box || orderChannel(workspace, box.orderId) !== channel) {
        throw new Error("Audience batch is not in this channel");
      }
      return { kind: "batch", boxId };
    }
    if (record.kind === "dimension") {
      const dimensionKey = typeof record.dimensionKey === "string" ? record.dimensionKey : "";
      let ruleValue = typeof record.value === "string" ? record.value.trim() : "";
      const dimension = workspace.console.dimensions.find((item) => item.key === dimensionKey);
      if (!dimension || !dimensionAvailable(workspace, dimension, channel) || !ruleValue) {
        throw new Error("Audience dimension is not available");
      }
      if (dimensionKey === "amazon_asin") {
        if (channel !== "amazon" || !/^[a-z0-9]{10}$/i.test(ruleValue)) {
          throw new Error("Enter a valid Amazon ASIN");
        }
        ruleValue = ruleValue.toUpperCase();
      }
      return { kind: "dimension", dimensionKey, value: ruleValue };
    }
    throw new Error("Audience rule is not a batch or a dimension");
  });
}

function parseBlocks(workspace: Workspace, channel: Channel, value: unknown, requireDestination: boolean): CampaignBlock[] {
  if (!Array.isArray(value)) throw new Error("Campaign needs content blocks");
  const blocks: CampaignBlock[] = value.map((block) => {
    if (!block || typeof block !== "object") throw new Error("Campaign block needs a block_type");
    const blockType = (block as { block_type?: unknown }).block_type;
    if (typeof blockType !== "string" || !blockType.trim()) throw new Error("Campaign block needs a block_type");
    const payload = "payload" in block ? (block as { payload: unknown }).payload : null;
    return { block_type: blockType.trim(), payload };
  });
  if (blocks.some(block => block.block_type === "banner" || block.block_type === "survey_coupon_reward")) {
    const banner = blocks.find(block => block.block_type === "banner")?.payload as CampaignBanner | undefined;
    const reward = blocks.find(block => block.block_type === "survey_coupon_reward")?.payload as CampaignSurveyReward | undefined;
    if (blocks.length !== (reward ? 2 : 1) || !banner || !Array.isArray(banner.productIds) ||
      new Set(banner.productIds).size !== banner.productIds.length ||
      !banner.productIds.every(id => workspace.products.some(product => product.channel === channel && product.id === id)) ||
      !httpCampaignUrl(banner.imageUrl) || !httpCampaignUrl(banner.targetUrl) || typeof banner.alt !== "string" || !banner.alt.trim()) {
      throw new Error("Campaign needs one Banner image and one link");
    }
    if (reward && (!surveyAdminView(workspace, channel).surveys.some(survey => survey.id === reward.surveyId) ||
      !workspace.coupons.some(coupon => coupon.id === reward.couponId && coupon.channel === channel && coupon.enabled))) {
      throw new Error("Choose both a survey and an available coupon");
    }
    return copyBlocks(blocks);
  }
  const banners = blocks.filter(block => block.block_type === "hero");
  if (banners.length !== 1) throw new Error("Campaign needs exactly one banner");
  for (const block of blocks) {
    if (block.block_type !== "offer") continue;
    const payload = block.payload;
    if (!payload || typeof payload !== "object") throw new Error("Offer must belong to this channel");
    const kind = (payload as { kind?: unknown }).kind;
    const id = (payload as { id?: unknown }).id;
    if ((kind !== "coupon" && kind !== "store_promotion") || typeof id !== "string" || !id) {
      throw new Error("Offer must belong to this channel");
    }
    try {
      publishOffer(workspace, channel, { kind, id });
    } catch {
      throw new Error("Offer must belong to this channel");
    }
  }
  const payload = banners[0]!.payload;
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new Error("Campaign needs a banner title");
  }
  const hero = asRecord(payload);
  if (typeof hero.title !== "string" || !hero.title.trim()) throw new Error("Campaign needs a banner title");
  if (hero.destinationType === "product") {
    if (typeof hero.productId !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(hero.productId) || hero.url) {
      throw new Error("Choose one product from this channel");
    }
  } else if (hero.destinationType === "activity") {
    const url = typeof hero.url === "string" ? URL.parse(hero.url.trim()) : null;
    if (url?.protocol !== "https:" || url.username || url.password || hero.productId) {
      throw new Error("Enter one public HTTPS activity destination");
    }
    banners[0]!.payload = { ...hero, url: url.href };
  } else if (requireDestination || hero.destinationType !== undefined) {
    throw new Error("Choose a product or an activity page as the banner destination");
  }
  return copyBlocks(blocks);
}

export function audienceOptions(workspace: Workspace, channel: Channel) {
  syncMembershipTier(workspace);
  const orderIds = new Set(
    workspace.orders.filter((order) => order.channel === channel).map((order) => order.id),
  );
  return {
    channel,
    batches: workspace.console.boxes
      .filter((box) => orderIds.has(box.orderId))
      .map((box) => ({ id: box.id, orderId: box.orderId })),
    dimensions: workspace.console.dimensions
      .filter((item) => dimensionAvailable(workspace, item, channel))
      .map((item) => ({
        key: item.key,
        label: item.label || item.key,
      })),
    coupons: workspace.coupons
      .filter((item) => item.channel === channel && item.enabled && item.source === couponCatalogSource(workspace, channel))
      .map((item) => ({ id: item.id })),
    promotions: workspace.promotions
      .filter((item) => item.channel === channel)
      .map((item) => ({ id: item.id, title: item.title })),
  };
}

export function listCampaigns(workspace: Workspace, channel: Channel, { includeDrafts = false } = {}): CampaignRecord[] {
  return campaignsOf(workspace)
    .filter((item) => item.channel === channel && (includeDrafts || item.status === "published"))
    .map(present);
}

export function replacePublishedCampaigns(workspace: Workspace, records: CampaignRecord[]): void {
  const rows = campaignsOf(workspace);
  rows.splice(0, rows.length, ...records.map(present));
}

export function saveCampaign(workspace: Workspace, channel: Channel, input: object, { requireDestination = false } = {}): CampaignRecord {
  rejectPurchasedEdits(input);
  const body = asRecord(input);
  if (typeof body.name !== "string" || !body.name.trim()) throw new Error("Campaign needs a name");
  const startsAt = requireTime(body.startsAt, "start");
  const endsAt = requireTime(body.endsAt, "end");
  if (Date.parse(endsAt) < Date.parse(startsAt)) throw new Error("Campaign end is before the start");
  const audience = parseAudience(workspace, channel, body.audience);
  const blocks = parseBlocks(workspace, channel, body.blocks, requireDestination);
  const usesNewBanner = blocks.some(block => block.block_type === "banner");
  const priority = body.priority ?? (usesNewBanner ? 3 : 0);
  if (typeof priority !== "number" || !Number.isSafeInteger(priority) ||
      (usesNewBanner ? priority < 1 || priority > 99 : Math.abs(priority) > 1_000_000)) {
    throw new Error(usesNewBanner ? "Priority must be between 1 and 99" : "Invalid priority");
  }
  const rows = campaignsOf(workspace);
  const requestedId = typeof body.id === "string" ? body.id : "";
  const reward = blocks.find(block => block.block_type === "survey_coupon_reward")?.payload as CampaignSurveyReward | undefined;
  const conflict = reward && rows.find(row => row.id !== requestedId && row.channel === channel && row.status === "published" &&
    row.startsAt <= endsAt && row.endsAt >= startsAt && content<CampaignSurveyReward>(row, "survey_coupon_reward")?.surveyId === reward.surveyId);
  if (conflict) throw new Error(`This survey is already linked to ${conflict.name} during this window`);
  if (requestedId) {
    const existing = rows.find((item) => item.id === requestedId);
    if (!existing || existing.channel !== channel) throw new Error("Campaign is not on this channel");
    if (existing.blocks.filter((block) => block.block_type === "hero").length > 1) {
      throw new Error("Split this older campaign before editing its banners");
    }
    existing.name = body.name.trim();
    existing.startsAt = startsAt;
    existing.endsAt = endsAt;
    existing.priority = priority;
    existing.draft = null;
    existing.audience = audience;
    existing.blocks = blocks;
    existing.status = "published";
    return present(existing);
  }
  const created: CampaignRecord = {
    id: `camp-${rows.length + 1}`,
    channel,
    name: body.name.trim(),
    startsAt,
    endsAt,
    priority,
    status: "published",
    audience,
    blocks,
  };
  rows.push(created);
  return present(created);
}

function boxForSn(workspace: Workspace, sn: string) {
  const cards = workspace.cards.filter((card) => card.sn === sn);
  if (cards.length !== 1) return null;
  return workspace.console.boxes.find((box) => box.id === cards[0]?.boxId) ?? null;
}

function matches(workspace: Workspace, campaign: CampaignRecord, sn: string, boxId: string | null): boolean {
  if (!boxId || orderChannel(workspace, workspace.console.boxes.find((box) => box.id === boxId)?.orderId ?? "") !== campaign.channel) {
    return false;
  }
  const batchRules = campaign.audience.filter((rule): rule is BatchAudience => rule.kind === "batch");
  if (batchRules.length && !batchRules.some((rule) => rule.boxId === boxId)) return false;
  const dimensionRules = campaign.audience
    .filter((rule): rule is DimensionAudience => rule.kind === "dimension")
    .map((rule) => ({ dimension: rule.dimensionKey, value: rule.value }));
  if (dimensionRules.some((rule) => {
    const dimension = workspace.console.dimensions.find((item) => item.key === rule.dimension);
    return !dimension || !dimensionAvailable(workspace, dimension, campaign.channel);
  })) return false;
  return snHitsCampaign(
    workspace.console,
    { channel: campaign.channel, rules: dimensionRules },
    workspace.facts[sn] ?? {},
  );
}

function inWindow(campaign: CampaignRecord, at: Date): boolean {
  const time = at.getTime();
  if (Number.isNaN(time)) return false;
  return time >= Date.parse(campaign.startsAt) && time <= Date.parse(campaign.endsAt);
}

export function matchingCampaignsForCard(workspace: Workspace, sn: string, at: Date) {
  const box = boxForSn(workspace, sn);
  return campaignsOf(workspace).filter(campaign => campaign.status === "published" && inWindow(campaign, at) && matches(workspace, campaign, sn, box?.id ?? null));
}

export function campaignBannersForCard(workspace: Workspace, sn: string, at: Date) {
  return matchingCampaignsForCard(workspace, sn, at).flatMap(campaign => {
    const banner = content<CampaignBanner>(campaign, "banner");
    return banner ? [{ ...banner, campaignId: campaign.id, priority: campaign.priority ?? 3 }] : [];
  }).sort((a, b) => a.priority - b.priority || a.campaignId.localeCompare(b.campaignId)).slice(0, MAX_BANNER_POSITIONS);
}

export function campaignSurveyReward(campaign: CampaignRecord) {
  return content<CampaignSurveyReward>(campaign, "survey_coupon_reward");
}

export function campaignSurveyForCard(workspace: Workspace, sn: string, at: Date) {
  return matchingCampaignsForCard(workspace, sn, at).flatMap(campaign => {
    const reward = campaignSurveyReward(campaign);
    return reward && campaignSurveyAvailable(workspace, reward.surveyId, sn, at) ? [{ ...reward, campaignId: campaign.id }] : [];
  });
}

export function openCampaignCard(workspace: Workspace, sn: string, at: Date) {
  const box = boxForSn(workspace, sn);
  const hits = campaignsOf(workspace).filter((campaign) => (
    campaign.status === "published"
    && inWindow(campaign, at)
    && matches(workspace, campaign, sn, box?.id ?? null)
  ));
  const ordered = hits.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || a.id.localeCompare(b.id));
  const campaign = ordered[0];
  if (!campaign) {
    return { phase: "default" as const, campaignId: null, blocks: copyBlocks(DEFAULT_BLOCKS) };
  }
  return { phase: "campaign" as const, campaignId: campaign.id, campaignIds: ordered.map(row=>row.id), blocks: copyBlocks(campaign.blocks) };
}
