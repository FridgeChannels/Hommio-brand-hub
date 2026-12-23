import { getSupabase } from "../clients/supabase.client.js";
import type { CampaignRecord } from "../brand-console/admin-campaigns.js";
import type { CommunityMode, CommunitySource } from "../brand-console/admin-community.js";
import type { Channel } from "../hommio/brand-console.js";
import { surveyAnswerValues, type SurveyAnswer } from "../brand-console/survey-answers.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

function fail(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

export async function listCampaignProducts(customerId: number, channel: Channel, includeImage = false) {
  const table = getSupabase().from("hommio_product");
  const query = includeImage ? table.select("id,title,asin,image_url") : table.select("id,title,asin");
  const { data, error } = await query
    .eq("customer_id", customerId)
    .eq("channel", channel)
    .or("status.is.null,status.not.in.(draft,archived)")
    .ilike("url", "https://%")
    .order("title")
    .order("id");
  fail(error);
  return data ?? [];
}

export async function listActiveCatalogProducts(customerId: number, channel: Channel, productIds?: string[], includePackSize = false, includeBannerDetails = false) {
  if (productIds?.length === 0) return [];
  const db = getSupabase();
  const pageSize = 1000;
  const products = [];
  const readPage = (offset: number, withPackSize: boolean) => {
    const table = db.from("hommio_product");
    const query = (includeBannerDetails
      ? withPackSize ? table.select("id,title,asin,image_url,url,price,shopify_pack_size,quikr_source,quikr_details")
        : table.select("id,title,asin,image_url,url,price")
      : withPackSize ? table.select("id,title,asin,image_url,url,shopify_pack_size") : table.select("id,title,asin,image_url,url"))
      .eq("customer_id", customerId)
      .eq("channel", channel)
      .or("status.is.null,status.not.in.(draft,archived)");
    if (productIds) query.in("id", productIds);
    return query.order("title").order("id").range(offset, offset + pageSize - 1);
  };
  let withPackSize = includePackSize;
  for (let offset = 0; ; offset += pageSize) {
    let result = await readPage(offset, withPackSize);
    if (withPackSize && result.error && ["42703", "PGRST204"].includes(result.error.code)) {
      withPackSize = false;
      result = await readPage(offset, withPackSize);
    }
    const { data, error } = result;
    fail(error);
    if (!data) break;
    products.push(...data);
    if (data.length < pageSize) break;
  }
  return products;
}

export async function saveCampaignRow(customerId: number, campaign: CampaignRecord): Promise<CampaignRecord> {
  const banner = campaign.blocks.find(block => block.block_type === "banner");
  const blocks = [...campaign.blocks];
  if (banner && !blocks.some(block => block.block_type === "hero")) {
    const payload = banner.payload as { imageUrl: string; alt: string; targetUrl: string };
    blocks.push({
      block_type: "hero",
      payload: { title: campaign.name, imageUrl: payload.imageUrl, alt: payload.alt, destinationType: "activity", url: payload.targetUrl },
    });
  }
  const { data, error } = await getSupabase().rpc("hommio_save_campaign", {
    p_customer_id: customerId,
    p_id: isUuid(campaign.id) ? campaign.id : null,
    p_channel: campaign.channel,
    p_name: campaign.name,
    p_starts_at: campaign.startsAt,
    p_ends_at: campaign.endsAt,
    p_priority: campaign.priority ?? 3,
    p_audience: campaign.audience,
    p_blocks: blocks,
    p_draft: campaign.draft ?? null,
  });
  fail(error);
  if (typeof data !== "string" || !isUuid(data)) throw new Error("Campaign was not stored");
  return { ...campaign, id: data };
}

export interface StoredSurveyRow {
  id: string;
  channel: Channel;
  title: string;
  startsAt: string;
  endsAt: string;
  points: number | null;
  maxPoints: number | null;
  repeatDays: number;
  audience: CampaignRecord["audience"];
  questions: { id: string; prompt: string; required: boolean; options: string[] }[];
}

export class SurveyHistoryConflict extends Error {}
export class SurveySaveUnavailable extends Error {}

export async function saveSurveyRow(customerId: number, survey: StoredSurveyRow): Promise<StoredSurveyRow> {
  if (survey.audience.some((rule) => rule.kind === "batch" && !isUuid(rule.boxId))) {
    throw new Error("箱子还没有入库");
  }
  const { data, error } = await getSupabase().rpc("hommio_save_survey", {
    p_customer_id: customerId,
    p_id: isUuid(survey.id) ? survey.id : null,
    p_channel: survey.channel,
    p_title: survey.title,
    p_starts_at: survey.startsAt,
    p_ends_at: survey.endsAt || null,
    p_points: survey.channel === "amazon" ? null : survey.points,
    p_max_points: survey.channel === "amazon" ? null : survey.maxPoints,
    p_repeat_days: survey.repeatDays,
    p_audience: survey.audience,
    p_questions: survey.questions.map(({ prompt, required, options }) => ({ prompt, required, options })),
  });
  if (error?.code === "55000") throw new SurveyHistoryConflict(error.message);
  if (error?.code === "PGRST202") {
    throw new SurveySaveUnavailable("Survey saving is unavailable until the database update is installed.");
  }
  fail(error);
  const saved = data as Pick<StoredSurveyRow, "id" | "questions"> | null;
  if (typeof saved?.id !== "string" || !isUuid(saved.id) || !Array.isArray(saved.questions)) {
    throw new Error("Survey was not stored");
  }
  return { ...survey, id: saved.id, questions: saved.questions };
}

export async function saveSurveySubmission(
  surveyId: string,
  sn: string,
  answers: SurveyAnswer[],
  at: string,
): Promise<void> {
  if (!answers.length) return;
  const submissionId = crypto.randomUUID();
  const { error } = await getSupabase().from("hommio_survey_response").insert(answers.map((answer) => ({
    survey_id: surveyId,
    question_id: answer.questionId,
    sn,
    ...("options" in answer ? {answer:null,selected_options:answer.options}
      : {answer:"text" in answer ? answer.text.trim() : surveyAnswerValues(answer)[0]}),
    created_at: at,
    submission_id: submissionId,
  })));
  fail(error);
}

export async function saveBrandActionRow(
  customerId: number,
  action: {
    key: string;
    points: number | null;
    maxPoints: number | null;
    enabled: boolean;
    tiers: { tier: string; points: number; maxPoints: number }[];
  },
): Promise<void> {
  const supabase = getSupabase();
  const { error } = await supabase.from("hommio_brand_action").upsert({
    customer_id: customerId,
    action_key: action.key,
    points: action.points,
    max_points: action.maxPoints,
    enabled: action.enabled,
  }, { onConflict: "customer_id,action_key" });
  fail(error);
  const { error: dropTiers } = await supabase
    .from("hommio_action_tier_reward")
    .delete()
    .eq("customer_id", customerId)
    .eq("action_key", action.key);
  fail(dropTiers);
  if (!action.tiers.length) return;
  const { error: insertTiers } = await supabase.from("hommio_action_tier_reward").insert(action.tiers.map((tier) => ({
    customer_id: customerId,
    action_key: action.key,
    tier: tier.tier,
    points: tier.points,
    max_points: tier.maxPoints,
  })));
  fail(insertTiers);
}

export async function saveCommunityState(
  customerId: number,
  state: {
    enabled: boolean;
    settings: Record<Channel, { sync: boolean; mode: CommunityMode; sources: CommunitySource[]; tags: string[] }>;
  },
): Promise<void> {
  const { error } = await getSupabase().from("hommio_community_setting").upsert(["dtc", "amazon"].map((channel) => {
    const setting = state.settings[channel as Channel];
    return {
      customer_id: customerId,
      channel,
      // Configuration saves may race an administrator turning Community off.
      sync_enabled: setting.sync,
      mode: setting.mode,
      sources: setting.sources,
      tags: setting.tags,
    };
  }), { onConflict: "customer_id,channel" });
  fail(error);
}

export interface ProductWrite {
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
  url: string | null;
  sku?: string | null;
  packSize?: number | null;
  catalogSavedAt?: string;
  quikrDetails?: string[];
  quikrSource?: string;
  shopifySourceFields?: { url: string | null };
}

export async function upsertProductRows(customerId: number, products: ProductWrite[]): Promise<void> {
  if (!products.length) return;
  const { error } = await getSupabase().from("hommio_product").upsert(products.map((product) => ({
    customer_id: customerId,
    channel: product.channel,
    external_id: product.id,
    title: product.title,
    tags: product.tags,
    url: product.url,
    handle: product.handle,
    product_type: product.productType,
    vendor: product.vendor,
    status: product.status,
    image_url: product.imageUrl,
    price: product.price,
    asin: product.asin,
    brand: product.brand,
    product_types: product.productTypes,
    classifications: product.classifications,
    ...(product.sku !== undefined && { shopify_sku: product.sku }),
    ...(product.packSize !== undefined && { shopify_pack_size: product.packSize }),
    ...(product.quikrDetails !== undefined && { quikr_details: product.quikrDetails, quikr_source: product.quikrSource }),
    ...(product.shopifySourceFields && { shopify_source_fields: product.shopifySourceFields }),
    ...(product.catalogSavedAt && { catalog_saved_at: product.catalogSavedAt }),
  })), { onConflict: "customer_id,channel,external_id" });
  fail(error);
}

export async function saveTokiConnection(customerId: number, status: "ready" | "missing_secret" | "rejected"): Promise<void> {
  const { error } = await getSupabase().from("hommio_integration").upsert({
    customer_id: customerId,
    provider: "toki",
    status,
    secret_ref: status === "ready" ? "toki" : null,
    checked_at: new Date().toISOString(),
  }, { onConflict: "customer_id,provider" });
  fail(error);
}

export async function insertBrandRecipe(
  customerId: number,
  title: string,
  mate: string,
): Promise<{ recipeId: string; pairingId: string }> {
  const supabase = getSupabase();
  const { data, error } = await supabase.from("hommio_recipe").insert({
    customer_id: customerId,
    owner: "brand",
    title,
    body: title,
  }).select("id").single();
  fail(error);
  const recipeId = String(data?.id ?? "");
  const { data: pairing, error: pairingError } = await supabase.from("hommio_pairing").insert({
    customer_id: customerId,
    owner: "brand",
    ingredient_name: mate,
    recipe_id: recipeId,
  }).select("id").single();
  fail(pairingError);
  return { recipeId, pairingId: String(pairing?.id ?? "") };
}
