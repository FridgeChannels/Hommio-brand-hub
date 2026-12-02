import { listCampaigns, replacePublishedCampaigns, type CampaignRecord } from "../brand-console/admin-campaigns.js";
import { createAdminCommunity, type CommunityState } from "../brand-console/admin-community.js";
import {
  AMAZON_AUTHORIZED_CATALOG,
  rememberProductUrl,
  SHOPIFY_PRODUCT_SEED,
} from "../brand-console/admin-products.js";
import {
  replaceStoredResponses,
  replaceStoredSurveys,
  surveyAdminView,
} from "../brand-console/admin-surveys.js";
import { createWorkspace, type Workspace, type WorkspaceProduct } from "../brand-console/workflows.js";
import { getSupabase } from "../clients/supabase.client.js";
import type { Channel } from "../hommio/brand-console.js";
import {
  listFulfillmentsByCustomerAndOrderIds,
  listOrderItemsByOrderIds,
  listOrdersByCustomerId,
} from "../repositories/fc-order.repo.js";
import {
  insertBrandRecipe,
  saveCampaignRow,
  saveSurveyRow,
  upsertProductRows,
  type ProductWrite,
  type StoredSurveyRow,
} from "../repositories/hommio-brand.repo.js";
import { loadCouponCatalog } from "./coupon-catalog.js";
import { loadDimensionLibrary } from "./dimension-library.js";
import { bindMembershipPremises } from "./membership-premises.js";
import { loadQuikrLibrary, storeQuikrDocument } from "./quikr-library.js";

export { saveTokiConnection } from "../repositories/hommio-brand.repo.js";

const LOCKED = new Set(["design_approved", "production", "quality_check", "ready_to_ship", "shipped", "delivered", "completed"]);

function fail(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

function channelOf(value: unknown): Channel {
  return value === "amazon" ? "amazon" : "dtc";
}

function audienceFrom(
  rule: { owner_id?: unknown; kind?: unknown; box_id?: unknown; dimension_key?: unknown; value?: unknown },
  ownerId: string,
): CampaignRecord["audience"] {
  if (String(rule.owner_id) !== ownerId) return [];
  if (rule.kind === "batch" && rule.box_id) return [{ kind: "batch", boxId: String(rule.box_id) }];
  if (rule.kind === "dimension" && rule.dimension_key) {
    return [{ kind: "dimension", dimensionKey: String(rule.dimension_key), value: String(rule.value ?? "") }];
  }
  return [];
}

export async function freshWorkspace(customerId: number): Promise<Workspace> {
  const workspace = createWorkspace();
  await bindMembershipPremises(workspace, customerId);
  await loadDimensionLibrary(workspace);
  await loadCouponCatalog(workspace, customerId);
  await loadOrders(workspace, customerId);
  await loadProducts(workspace, customerId);
  await loadTracking(workspace, customerId);
  await loadCampaigns(workspace, customerId);
  await loadSurveys(workspace, customerId);
  await loadActions(workspace, customerId);
  await loadRecipes(workspace, customerId);
  await loadPromotions(workspace, customerId);
  return workspace;
}

export async function loadCommunity(customerId: number): Promise<{ workspace: Workspace; state: CommunityState }> {
  const workspace = await freshWorkspace(customerId);
  const supabase = getSupabase();
  const { data: settings, error } = await supabase
    .from("hommio_community_setting")
    .select("channel, enabled, sync_enabled, mode, sources, tags")
    .eq("customer_id", customerId);
  fail(error);
  const { data: posts, error: postError } = await supabase
    .from("hommio_community_post")
    .select("channel, source, kind, author, body, image_url, product_url, posted_at, source_url, rating, product_id")
    .eq("customer_id", customerId);
  fail(postError);
  const productIds = [...new Set((posts ?? []).map((row) => row.product_id).filter(Boolean))];
  const titles = new Map<string, string>();
  if (productIds.length) {
    const { data: products, error: productError } = await supabase
      .from("hommio_product")
      .select("id, title")
      .in("id", productIds);
    fail(productError);
    for (const product of products ?? []) titles.set(String(product.id), String(product.title ?? ""));
  }
  const base = createAdminCommunity({ enabled: false, posts: [] });
  const state = base.state;
  const rows = settings ?? [];
  state.enabled = rows.some((row) => row.enabled === true);
  for (const row of rows) {
    const channel = channelOf(row.channel);
    state.settings[channel] = {
      sync: row.sync_enabled === true,
      mode: row.mode === "custom" ? "custom" : "default",
      sources: Array.isArray(row.sources) ? row.sources.filter((item: unknown): item is CommunityState["settings"]["dtc"]["sources"][number] => (
        item === "instagram" || item === "x" || item === "product_review" || item === "amazon_review"
      )) : [],
      tags: Array.isArray(row.tags) ? row.tags.map((tag: unknown) => String(tag)) : [],
    };
  }
  state.posts = (posts ?? []).flatMap((row) => {
    const source = row.source;
    if (source !== "instagram" && source !== "x" && source !== "product_review" && source !== "amazon_review") return [];
    if (row.kind !== "post" && row.kind !== "review") return [];
    return [{
      channel: channelOf(row.channel),
      source,
      kind: row.kind,
      author: String(row.author ?? ""),
      body: String(row.body ?? ""),
      imageUrl: row.image_url ? String(row.image_url) : null,
      productTitle: titles.get(String(row.product_id ?? "")) || "",
      productUrl: String(row.product_url ?? ""),
      postedAt: String(row.posted_at ?? row.source_url ?? ""),
      sourceUrl: String(row.source_url ?? ""),
      rating: row.rating === 4 || row.rating === 5 ? row.rating : null,
    }];
  });
  return { workspace, state };
}

export async function persistCampaign(customerId: number, workspace: Workspace, campaign: CampaignRecord): Promise<CampaignRecord> {
  const stored = await saveCampaignRow(customerId, campaign);
  replacePublishedCampaigns(workspace, [...listCampaigns(workspace, "dtc"), ...listCampaigns(workspace, "amazon")].map((row) => (
    row.id === campaign.id && row.channel === campaign.channel ? stored : row
  )));
  await loadQuikrLibrary(workspace, customerId);
  await storeQuikrDocument(workspace, customerId, campaign.channel);
  return stored;
}

export async function persistSurvey(customerId: number, workspace: Workspace, survey: StoredSurveyRow): Promise<StoredSurveyRow> {
  const stored = await saveSurveyRow(customerId, survey);
  const current = [...surveyAdminView(workspace, "dtc").surveys, ...surveyAdminView(workspace, "amazon").surveys];
  replaceStoredSurveys(workspace, current.map((row) => (
    row.id === survey.id && row.channel === survey.channel ? stored : {
      id: row.id,
      channel: row.channel,
      title: row.title,
      startsAt: row.startsAt,
      endsAt: row.endsAt,
      points: row.points,
      maxPoints: row.maxPoints,
      repeatDays: row.repeatDays,
      audience: row.audience,
      questions: row.questions,
    }
  )));
  return stored;
}

export async function persistRecipe(customerId: number, workspace: Workspace, title: string, mate: string): Promise<void> {
  const saved = await insertBrandRecipe(customerId, title, mate);
  const recipe = workspace.recipes[workspace.recipes.length - 1];
  const pairing = workspace.pairings[workspace.pairings.length - 1];
  if (recipe) recipe.id = saved.recipeId;
  if (pairing) {
    pairing.id = saved.pairingId;
    pairing.recipeId = saved.recipeId;
  }
}

async function loadOrders(workspace: Workspace, customerId: number): Promise<void> {
  const supabase = getSupabase();
  const orders = await listOrdersByCustomerId(customerId);
  const ids = orders.map((order) => order.id);
  const [channels, designs, boxes, cards, setting, items, fulfillments] = await Promise.all([
    supabase.from("hommio_order_channel").select("order_id, channel").eq("customer_id", customerId),
    ids.length
      ? supabase.from("hommio_order_design").select("order_id, side, image_url").eq("customer_id", customerId).in("order_id", ids)
      : Promise.resolve({ data: [], error: null }),
    supabase.from("hommio_box").select("id, order_id, capacity").eq("customer_id", customerId),
    supabase.from("hommio_card").select("sn, box_id").eq("customer_id", customerId),
    supabase.from("hommio_brand_setting").select("default_box_capacity").eq("customer_id", customerId).maybeSingle(),
    listOrderItemsByOrderIds(ids),
    listFulfillmentsByCustomerAndOrderIds(customerId, ids),
  ]);
  fail(channels.error);
  fail(designs.error);
  fail(boxes.error);
  fail(cards.error);
  fail(setting.error);
  const channelByOrder = new Map((channels.data ?? []).map((row) => [Number(row.order_id), channelOf(row.channel)]));
  const stageByOrder = new Map(fulfillments.map((row) => [row.order_id, row.status]));
  workspace.orders = orders.map((order) => {
    const stage = stageByOrder.get(order.id) ?? "design_in_progress";
    const approved = LOCKED.has(stage);
    return {
      id: String(order.id),
      channel: channelByOrder.get(order.id) ?? "dtc",
      quantity: Number(order.quantity) || 0,
      amount: String(order.amount ?? ""),
      modules: items.filter((item) => item.order_id === order.id).map((item) => item.item_name),
      template: items.find((item) => item.order_id === order.id)?.item_type ?? "",
      address: order.shipping_address ?? "",
      stage,
      designStatus: approved ? "approved" as const : "in_progress" as const,
      designs: approved
        ? (designs.data ?? []).flatMap((row) => (
          Number(row.order_id) === order.id && (row.side === "front" || row.side === "back")
            ? [{ side: row.side, imageUrl: String(row.image_url) }]
            : []
        ))
        : [],
    };
  });
  workspace.console.boxes = (boxes.data ?? []).map((row) => ({
    id: String(row.id),
    orderId: String(row.order_id),
    capacity: Number(row.capacity),
  }));
  workspace.cards = (cards.data ?? []).map((row) => ({ sn: String(row.sn), boxId: String(row.box_id) }));
  workspace.facts = {};
  for (const card of workspace.cards) workspace.facts[card.sn] = { batch: card.boxId };
  if (typeof setting.data?.default_box_capacity === "number") {
    workspace.console.defaultBoxCapacity = setting.data.default_box_capacity;
  }
}

async function loadProducts(workspace: Workspace, customerId: number): Promise<void> {
  const rows = await readProducts(customerId);
  if (!rows.length) {
    await seedProducts(customerId);
  }
  const loaded = rows.length ? rows : await readProducts(customerId);
  workspace.products = loaded.map((row) => row.product);
  for (const row of loaded) {
    if (row.url) rememberProductUrl(row.product.id, row.url);
  }
}

async function readProducts(customerId: number): Promise<{ product: WorkspaceProduct; url: string | null }[]> {
  const { data, error } = await getSupabase()
    .from("hommio_product")
    .select("external_id, channel, title, tags, url, handle, product_type, vendor, status, image_url, price, asin, brand, product_types, classifications")
    .eq("customer_id", customerId);
  fail(error);
  return (data ?? []).flatMap((row) => {
    if (row.channel !== "dtc" && row.channel !== "amazon") return [];
    return [{
      url: row.url ? String(row.url) : null,
      product: {
        id: String(row.external_id),
        channel: row.channel,
        title: String(row.title ?? ""),
        tags: Array.isArray(row.tags) ? row.tags.map((tag: unknown) => String(tag)) : [],
        handle: row.handle ? String(row.handle) : null,
        productType: row.product_type ? String(row.product_type) : null,
        vendor: row.vendor ? String(row.vendor) : null,
        status: row.status ? String(row.status) : null,
        imageUrl: row.image_url ? String(row.image_url) : null,
        price: row.price ? String(row.price) : null,
        asin: row.asin ? String(row.asin) : null,
        brand: row.brand ? String(row.brand) : null,
        productTypes: Array.isArray(row.product_types) ? row.product_types.map((item: unknown) => String(item)) : [],
        classifications: Array.isArray(row.classifications) ? row.classifications.map((item: unknown) => String(item)) : [],
      },
    }];
  });
}

async function seedProducts(customerId: number): Promise<void> {
  const writes: ProductWrite[] = [
    ...SHOPIFY_PRODUCT_SEED.filter((item) => item.status === "active").map((item) => ({
      id: item.id,
      channel: "dtc" as const,
      title: item.title,
      tags: [...item.tags],
      handle: item.handle,
      productType: item.productType,
      vendor: item.vendor,
      status: item.status,
      imageUrl: item.imageUrl,
      price: item.price,
      asin: null,
      brand: null,
      productTypes: [],
      classifications: [],
      url: item.url,
    })),
    ...AMAZON_AUTHORIZED_CATALOG.map((item) => ({
      id: item.id,
      channel: "amazon" as const,
      title: item.title,
      tags: [],
      handle: null,
      productType: null,
      vendor: null,
      status: null,
      imageUrl: item.imageUrl,
      price: null,
      asin: item.asin,
      brand: item.brand,
      productTypes: [...item.productTypes],
      classifications: [...item.classifications],
      url: item.url,
    })),
  ];
  await upsertProductRows(customerId, writes);
}

async function loadTracking(workspace: Workspace, customerId: number): Promise<void> {
  const supabase = getSupabase();
  const { error: seedError } = await supabase.from("hommio_tracking").upsert([
    { customer_id: customerId, channel: "dtc", tag: "utm_source=hommio" },
    { customer_id: customerId, channel: "amazon", tag: "tag=hommio-20" },
  ], { onConflict: "customer_id,channel", ignoreDuplicates: true });
  fail(seedError);
  const { data, error } = await supabase.from("hommio_tracking").select("channel, tag").eq("customer_id", customerId);
  fail(error);
  for (const row of data ?? []) {
    if (row.channel === "dtc" || row.channel === "amazon") {
      const channel: Channel = row.channel;
      workspace.tracking[channel] = String(row.tag ?? "");
    }
  }
}

async function loadCampaigns(workspace: Workspace, customerId: number): Promise<void> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("hommio_campaign")
    .select("id, channel, name, starts_at, ends_at, status")
    .eq("customer_id", customerId);
  fail(error);
  const ids = (data ?? []).map((row) => String(row.id));
  const audience = ids.length
    ? await supabase.from("hommio_audience_rule").select("owner_id, kind, box_id, dimension_key, value").eq("customer_id", customerId).eq("owner_type", "campaign").in("owner_id", ids)
    : { data: [], error: null };
  const blocks = ids.length
    ? await supabase.from("hommio_content_block").select("owner_id, block_type, payload, sort").eq("customer_id", customerId).eq("owner_type", "campaign").in("owner_id", ids)
    : { data: [], error: null };
  fail(audience.error);
  fail(blocks.error);
  const records: CampaignRecord[] = (data ?? []).flatMap((row) => {
    if (row.channel !== "dtc" && row.channel !== "amazon") return [];
    if (row.status !== "published") return [];
    return [{
      id: String(row.id),
      channel: row.channel,
      name: String(row.name),
      startsAt: String(row.starts_at),
      endsAt: String(row.ends_at),
      status: "published" as const,
      audience: (audience.data ?? []).flatMap((rule) => audienceFrom(rule, String(row.id))),
      blocks: (blocks.data ?? [])
        .filter((block) => String(block.owner_id) === String(row.id))
        .sort((a, b) => Number(a.sort) - Number(b.sort))
        .map((block) => ({ block_type: String(block.block_type), payload: block.payload })),
    }];
  });
  replacePublishedCampaigns(workspace, records);
}

async function loadSurveys(workspace: Workspace, customerId: number): Promise<void> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("hommio_survey")
    .select("id, channel, title, starts_at, ends_at, points, max_points, repeat_days")
    .eq("customer_id", customerId);
  fail(error);
  const ids = (data ?? []).map((row) => String(row.id));
  const audience = ids.length
    ? await supabase.from("hommio_audience_rule").select("owner_id, kind, box_id, dimension_key, value").eq("customer_id", customerId).eq("owner_type", "survey").in("owner_id", ids)
    : { data: [], error: null };
  const questions = ids.length
    ? await supabase.from("hommio_survey_question").select("id, survey_id, prompt, required, position, options").in("survey_id", ids)
    : { data: [], error: null };
  const responses = ids.length
    ? await supabase.from("hommio_survey_response").select("survey_id, question_id, sn, answer, created_at, submission_id").in("survey_id", ids)
    : { data: [], error: null };
  fail(audience.error);
  fail(questions.error);
  fail(responses.error);
  replaceStoredSurveys(workspace, (data ?? []).flatMap((row) => {
    if ((row.channel !== "dtc" && row.channel !== "amazon") || !row.starts_at || !row.ends_at) return [];
    return [{
      id: String(row.id),
      channel: row.channel as Channel,
      title: String(row.title),
      startsAt: String(row.starts_at),
      endsAt: String(row.ends_at),
      points: typeof row.points === "number" ? row.points : null,
      maxPoints: typeof row.max_points === "number" ? row.max_points : null,
      repeatDays: typeof row.repeat_days === "number" ? row.repeat_days : 0,
      audience: (audience.data ?? []).flatMap((rule) => audienceFrom(rule, String(row.id))),
      questions: (questions.data ?? [])
        .filter((question) => String(question.survey_id) === String(row.id))
        .sort((a, b) => Number(a.position) - Number(b.position))
        .map((question) => ({
          id: String(question.id),
          prompt: String(question.prompt),
          required: question.required !== false,
          options: Array.isArray(question.options) ? question.options.map((option: unknown) => String(option)) : [],
        })),
    }];
  }));
  const grouped = new Map<string, { surveyId: string; sn: string; submittedAt: string; answers: { questionId: string; option: string }[] }>();
  for (const row of responses.data ?? []) {
    const key = String(row.submission_id ?? `${row.survey_id}:${row.sn}:${row.created_at}`);
    const current = grouped.get(key) ?? {
      surveyId: String(row.survey_id),
      sn: String(row.sn),
      submittedAt: String(row.created_at),
      answers: [],
    };
    current.answers.push({ questionId: String(row.question_id), option: String(row.answer) });
    grouped.set(key, current);
  }
  replaceStoredResponses(workspace, [...grouped.values()]);
}

async function loadActions(workspace: Workspace, customerId: number): Promise<void> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("hommio_brand_action")
    .select("action_key, points, max_points, enabled")
    .eq("customer_id", customerId);
  fail(error);
  const { data: tiers, error: tierError } = await supabase
    .from("hommio_action_tier_reward")
    .select("action_key, tier, points, max_points")
    .eq("customer_id", customerId);
  fail(tierError);
  for (const row of data ?? []) {
    const action = workspace.console.brandActions.find((item) => item.actionKey === row.action_key);
    if (!action) continue;
    action.points = typeof row.points === "number" ? row.points : null;
    action.maxPoints = typeof row.max_points === "number" ? row.max_points : null;
    action.enabled = row.enabled === true;
    action.tiers = (tiers ?? []).flatMap((tier) => (
      tier.action_key === row.action_key
        ? [{ tier: String(tier.tier), points: Number(tier.points), maxPoints: Number(tier.max_points) }]
        : []
    ));
  }
}

async function loadRecipes(workspace: Workspace, customerId: number): Promise<void> {
  const supabase = getSupabase();
  const { data, error } = await supabase.from("hommio_recipe").select("id, owner, title").eq("customer_id", customerId);
  fail(error);
  if (!data?.length) {
    const { error: seedError } = await supabase.from("hommio_recipe").insert({
      customer_id: customerId,
      owner: "hommio",
      title: "Yogurt bowl",
      body: "Yogurt bowl",
    });
    fail(seedError);
  }
  const recipes = data?.length
    ? data
    : (await supabase.from("hommio_recipe").select("id, owner, title").eq("customer_id", customerId)).data ?? [];
  const ids = recipes.map((row) => String(row.id));
  const pairings = ids.length
    ? await supabase.from("hommio_pairing").select("id, owner, ingredient_name, recipe_id").eq("customer_id", customerId).in("recipe_id", ids)
    : { data: [], error: null };
  fail(pairings.error);
  workspace.recipes = recipes.flatMap((row) => (
    row.owner === "hommio" || row.owner === "brand"
      ? [{ id: String(row.id), owner: row.owner, title: String(row.title) }]
      : []
  ));
  workspace.pairings = (pairings.data ?? []).flatMap((row) => (
    row.owner === "hommio" || row.owner === "brand"
      ? [{ id: String(row.id), owner: row.owner, ingredient: String(row.ingredient_name), recipeId: String(row.recipe_id) }]
      : []
  ));
}

async function loadPromotions(workspace: Workspace, customerId: number): Promise<void> {
  const supabase = getSupabase();
  const { data, error } = await supabase.from("hommio_store_promotion").select("id, channel, title").eq("customer_id", customerId);
  fail(error);
  let rows = data ?? [];
  if (!rows.length) {
    const { data: seeded, error: seedError } = await supabase.from("hommio_store_promotion").insert({
      customer_id: customerId,
      channel: "dtc",
      title: "Spring launch",
      url: "https://brand.example/spring",
    }).select("id, channel, title");
    fail(seedError);
    rows = seeded ?? [];
  }
  workspace.promotions = rows.flatMap((row) => (
    row.channel === "dtc" || row.channel === "amazon"
      ? [{ id: String(row.id), channel: row.channel, title: String(row.title) }]
      : []
  ));
}
