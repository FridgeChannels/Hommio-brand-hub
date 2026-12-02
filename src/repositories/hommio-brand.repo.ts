import { getSupabase } from "../clients/supabase.client.js";
import type { CampaignRecord } from "../brand-console/admin-campaigns.js";
import type { CommunityMode, CommunitySource } from "../brand-console/admin-community.js";
import type { Channel } from "../hommio/brand-console.js";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

function fail(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

export async function saveCampaignRow(customerId: number, campaign: CampaignRecord): Promise<CampaignRecord> {
  const supabase = getSupabase();
  const fields = {
    customer_id: customerId,
    channel: campaign.channel,
    name: campaign.name,
    starts_at: campaign.startsAt,
    ends_at: campaign.endsAt,
    status: campaign.status,
  };
  let id = campaign.id;
  if (isUuid(id)) {
    const { error } = await supabase.from("hommio_campaign").update(fields).eq("id", id).eq("customer_id", customerId);
    fail(error);
  } else {
    const { data, error } = await supabase.from("hommio_campaign").insert(fields).select("id").single();
    fail(error);
    id = String(data?.id ?? "");
    if (!isUuid(id)) throw new Error("Campaign was not stored");
  }
  const { error: dropAudience } = await supabase.from("hommio_audience_rule").delete().eq("customer_id", customerId).eq("owner_id", id);
  fail(dropAudience);
  const { error: dropBlocks } = await supabase.from("hommio_content_block").delete().eq("customer_id", customerId).eq("owner_id", id);
  fail(dropBlocks);
  if (campaign.audience.length) {
    const { error } = await supabase.from("hommio_audience_rule").insert(campaign.audience.map((rule) => {
      if (rule.kind === "batch" && !isUuid(rule.boxId)) throw new Error("箱子还没有入库");
      return {
        customer_id: customerId,
        owner_type: "campaign",
        owner_id: id,
        kind: rule.kind,
        box_id: rule.kind === "batch" ? rule.boxId : null,
        dimension_key: rule.kind === "dimension" ? rule.dimensionKey : null,
        operator: "eq",
        value: rule.kind === "dimension" ? rule.value : null,
      };
    }));
    fail(error);
  }
  if (campaign.blocks.length) {
    const { error } = await supabase.from("hommio_content_block").insert(campaign.blocks.map((block, index) => ({
      customer_id: customerId,
      owner_type: "campaign",
      owner_id: id,
      block_type: block.block_type,
      payload: block.payload ?? {},
      sort: index,
    })));
    fail(error);
  }
  return { ...campaign, id };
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

export async function saveSurveyRow(customerId: number, survey: StoredSurveyRow): Promise<StoredSurveyRow> {
  const supabase = getSupabase();
  const fields = {
    customer_id: customerId,
    channel: survey.channel,
    title: survey.title,
    starts_at: survey.startsAt,
    ends_at: survey.endsAt,
    points: survey.channel === "amazon" ? null : survey.points,
    max_points: survey.channel === "amazon" ? null : survey.maxPoints,
    repeat_days: survey.repeatDays,
  };
  let id = survey.id;
  if (isUuid(id)) {
    const { error } = await supabase.from("hommio_survey").update(fields).eq("id", id).eq("customer_id", customerId);
    fail(error);
  } else {
    const { data, error } = await supabase.from("hommio_survey").insert(fields).select("id").single();
    fail(error);
    id = String(data?.id ?? "");
    if (!isUuid(id)) throw new Error("Survey was not stored");
  }
  const { error: dropAudience } = await supabase.from("hommio_audience_rule").delete().eq("customer_id", customerId).eq("owner_id", id);
  fail(dropAudience);
  const { error: dropQuestions } = await supabase.from("hommio_survey_question").delete().eq("survey_id", id);
  fail(dropQuestions);
  if (survey.audience.length) {
    const { error } = await supabase.from("hommio_audience_rule").insert(survey.audience.map((rule) => {
      if (rule.kind === "batch" && !isUuid(rule.boxId)) throw new Error("箱子还没有入库");
      return {
        customer_id: customerId,
        owner_type: "survey",
        owner_id: id,
        kind: rule.kind,
        box_id: rule.kind === "batch" ? rule.boxId : null,
        dimension_key: rule.kind === "dimension" ? rule.dimensionKey : null,
        operator: "eq",
        value: rule.kind === "dimension" ? rule.value : null,
      };
    }));
    fail(error);
  }
  let questions = survey.questions;
  if (survey.questions.length) {
    const { data, error } = await supabase.from("hommio_survey_question").insert(survey.questions.map((question, index) => ({
      survey_id: id,
      prompt: question.prompt,
      required: question.required,
      position: index,
      options: question.options,
    }))).select("id, position");
    fail(error);
    const ids = new Map((data ?? []).map((row) => [Number(row.position), String(row.id)]));
    questions = survey.questions.map((question, index) => ({ ...question, id: ids.get(index) || question.id }));
  }
  return { ...survey, id, questions };
}

export async function saveSurveySubmission(
  surveyId: string,
  sn: string,
  answers: { questionId: string; option: string }[],
  at: string,
): Promise<void> {
  if (!answers.length) return;
  const submissionId = crypto.randomUUID();
  const { error } = await getSupabase().from("hommio_survey_response").insert(answers.map((answer) => ({
    survey_id: surveyId,
    question_id: answer.questionId,
    sn,
    answer: answer.option,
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
      enabled: state.enabled,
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

export async function saveBrandCapacity(customerId: number, capacity: number): Promise<void> {
  const { error } = await getSupabase().from("hommio_brand_setting").upsert({
    customer_id: customerId,
    default_box_capacity: capacity,
  }, { onConflict: "customer_id" });
  fail(error);
}

export async function saveBoxCapacity(customerId: number, boxId: string, capacity: number): Promise<void> {
  if (!isUuid(boxId)) throw new Error("箱子还没有入库");
  const { error } = await getSupabase()
    .from("hommio_box")
    .update({ capacity })
    .eq("customer_id", customerId)
    .eq("id", boxId);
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

export async function insertBox(customerId: number, orderId: string, capacity: number): Promise<{ id: string; boxCode: string }> {
  if (!/^\d+$/.test(orderId)) throw new Error("订单还没有入库");
  const boxCode = `BOX-${Date.now().toString(36).toUpperCase()}`;
  const { data, error } = await getSupabase().from("hommio_box").insert({
    customer_id: customerId,
    order_id: Number(orderId),
    box_code: boxCode,
    capacity,
  }).select("id, box_code").single();
  fail(error);
  return { id: String(data?.id ?? ""), boxCode: String(data?.box_code ?? boxCode) };
}
