import type { DimensionAudience } from "../brand-console/admin-campaigns.js";
import { listCampaigns, replacePublishedCampaigns, type CampaignRecord } from "../brand-console/admin-campaigns.js";
import { createAdminCommunity, type CommunityState } from "../brand-console/admin-community.js";
import {
  AMAZON_AUTHORIZED_CATALOG,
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
import { listOrdersByCustomerId } from "../repositories/fc-order.repo.js";
import {
  insertBrandRecipe,
  saveCampaignRow,
  saveSurveyRow,
  upsertProductRows,
  type ProductWrite,
  type StoredSurveyRow,
} from "../repositories/hommio-brand.repo.js";

export { saveTokiConnection } from "../repositories/hommio-brand.repo.js";


function fail(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

function channelOf(value: unknown): Channel {
  return value === "amazon" ? "amazon" : "dtc";
}

function audienceFrom(
  rule: { owner_id?: unknown; kind?: unknown; box_id?: unknown; dimension_key?: unknown; value?: unknown; sn_filter?: DimensionAudience["snFilter"] },
  ownerId: string,
): CampaignRecord["audience"] {
  if (String(rule.owner_id) !== ownerId) return [];
  if (rule.kind === "batch" && rule.box_id) return [{ kind: "batch", boxId: String(rule.box_id) }];
  if (rule.kind === "dimension" && rule.dimension_key) {
    return [{ kind: "dimension", dimensionKey: String(rule.dimension_key), value: String(rule.value ?? ""), ...(rule.sn_filter && {snFilter:rule.sn_filter}) }];
  }
  return [];
}

type WorkspaceLoader = (workspace: Workspace, customerId: number) => Promise<void>;

export async function freshWorkspace(customerId: number, ...loaders: [WorkspaceLoader, ...WorkspaceLoader[]]): Promise<Workspace> {
  const workspace = createWorkspace();
  await Promise.all(loaders.map((load) => load(workspace, customerId)));
  return workspace;
}

export async function loadCommunity(customerId: number): Promise<{ workspace: Workspace; state: CommunityState }> {
  const workspace = createWorkspace();
  const supabase = getSupabase();
  const [settingsResult, postsResult] = await Promise.all([
    supabase.from("hommio_community_setting")
      .select("channel, enabled, sync_enabled, mode, sources, tags").eq("customer_id", customerId),
    supabase.from("hommio_community_post")
      .select("channel, source, kind, author, body, image_url, product_url, posted_at, source_url, rating, product:hommio_product(title, customer_id)")
      .eq("customer_id", customerId),
    loadProducts(workspace, customerId),
  ]);
  const { data: settings, error } = settingsResult;
  const { data: posts, error: postError } = postsResult;
  fail(error);
  fail(postError);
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
      productTitle: (row.product as unknown as { title?: string; customer_id?: number } | null)?.customer_id === customerId
        ? String((row.product as unknown as { title: string }).title) : "",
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
  replacePublishedCampaigns(workspace, [...listCampaigns(workspace, "dtc", { includeDrafts: true }), ...listCampaigns(workspace, "amazon", { includeDrafts: true })].map((row) => (
    row.id === campaign.id && row.channel === campaign.channel ? stored : row
  )));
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

async function loadBatchOrders(workspace: Workspace, customerId: number): Promise<void> {
  const supabase = getSupabase();
  const [orders, channels] = await Promise.all([
    listOrdersByCustomerId(customerId),
    supabase.from("hommio_order_channel").select("order_id, channel").eq("customer_id", customerId),
  ]);
  fail(channels.error);
  const channelByOrder = new Map((channels.data ?? []).map((row) => [Number(row.order_id), channelOf(row.channel)]));
  workspace.orders = orders.filter(order => channelByOrder.has(order.id)).map((order) => ({
    id: String(order.id),
    channel: channelByOrder.get(order.id)!,
    quantity: Number(order.quantity) || 0,
    amount: String(order.amount ?? ""),
    modules: [],
    template: "",
    address: order.shipping_address ?? "",
    stage: "design_in_progress",
    designStatus: "in_progress",
    designs: [],
  }));
}

export async function loadAudienceBatches(workspace: Workspace, customerId: number): Promise<void> {
  const [boxes] = await Promise.all([
    getSupabase().from("hommio_box").select("id, order_id, capacity").eq("customer_id", customerId),
    loadBatchOrders(workspace, customerId),
  ]);
  fail(boxes.error);
  workspace.console.boxes = (boxes.data ?? []).map((row) => ({
    id: String(row.id),
    orderId: String(row.order_id),
    capacity: Number(row.capacity),
  }));
}

export async function loadCards(workspace: Workspace, customerId: number): Promise<void> {
  const cards = await getSupabase().from("hommio_card").select("sn, box_id").eq("customer_id", customerId);
  fail(cards.error);
  workspace.cards = (cards.data ?? []).map((row) => ({ sn: String(row.sn), boxId: String(row.box_id) }));
  workspace.facts = {};
  for (const card of workspace.cards) workspace.facts[card.sn] = { batch: card.boxId };
}

export async function loadBoxSetting(workspace: Workspace, customerId: number): Promise<void> {
  const setting = await getSupabase().from("hommio_brand_setting").select("default_box_capacity").eq("customer_id", customerId).maybeSingle();
  fail(setting.error);
  if (typeof setting.data?.default_box_capacity === "number") {
    workspace.console.defaultBoxCapacity = setting.data.default_box_capacity;
  }
}

export async function loadProducts(workspace: Workspace, customerId: number): Promise<void> {
  const rows = await readProducts(customerId);
  if (!rows.length) {
    await seedProducts(customerId);
  }
  workspace.products = rows.length ? rows : await readProducts(customerId);
}

interface ProductCatalogRow {
  external_id: string;
  channel: string;
  title: string;
  tags: string[] | null;
  url: string | null;
  handle: string | null;
  product_type: string | null;
  vendor: string | null;
  status: string | null;
  image_url: string | null;
  price: string | null;
  asin: string | null;
  brand: string | null;
  product_types: string[] | null;
  classifications: string[] | null;
  shopify_sku?: string | null;
  catalog_saved_at?: string | null;
  amazon_marketplace?: string | null;
  amazon_seller_id?: string | null;
}

export async function readProducts(customerId: number, channel?: Channel, catalogMetadata = false): Promise<(WorkspaceProduct & {
  sku?: string | null; updated?: string | null; marketplace?: string | null; sellerId?: string | null;
})[]> {
  const db = getSupabase();
  const fields = "external_id, channel, title, tags, url, handle, product_type, vendor, status, image_url, price, asin, brand, product_types, classifications";
  const query = (columns: string) => {
    const request = db.from("hommio_product").select(columns).eq("customer_id", customerId);
    if (channel) request.eq("channel", channel);
    if (catalogMetadata && channel === "dtc") request.or("status.is.null,status.neq.draft");
    return request.returns<ProductCatalogRow[]>();
  };
  // During schema rollout the directory can read its own row fields in one request.
  // Only the fields mapped below reach the API response.
  const rows: ProductCatalogRow[] = [];
  if (catalogMetadata && channel) {
    for (let start = 0; ; start += 1000) {
      const { data, error } = await query("*").order("external_id").range(start, start + 999);
      fail(error);
      rows.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
  } else {
    const { data, error } = await query(catalogMetadata ? "*" : fields);
    fail(error);
    rows.push(...(data ?? []));
  }
  return rows.flatMap((row) => {
    if (row.channel !== "dtc" && row.channel !== "amazon") return [];
    return [{
      url: row.url ? String(row.url) : null,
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
      ...(catalogMetadata && { sku: row.shopify_sku ?? null, updated: row.catalog_saved_at ?? null }),
      ...(catalogMetadata && row.channel === "amazon" && {
        marketplace: row.amazon_marketplace ?? null, sellerId: row.amazon_seller_id ?? null,
      }),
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

export async function loadTracking(workspace: Workspace, customerId: number): Promise<void> {
  const supabase = getSupabase();
  const { data, error } = await supabase.from("hommio_tracking")
    .select("channel, tag").eq("customer_id", customerId);
  fail(error);
  workspace.tracking.dtc = "";
  workspace.tracking.amazon = "";
  for (const row of data ?? []) {
    if (row.channel === "dtc" || row.channel === "amazon") {
      const channel: Channel = row.channel;
      workspace.tracking[channel] = String(row.tag ?? "");
    }
  }
}

export async function loadCampaigns(workspace: Workspace, customerId: number, delivery?: { channel: Channel; at: string }): Promise<void> {
  const supabase = getSupabase();
  let query = supabase
    .from("hommio_campaign")
    // Draft metadata may not be present until the delivery migration is installed.
    .select("*")
    .eq("customer_id", customerId);
  if (delivery) query = query.eq("channel", delivery.channel).eq("status", "published").lte("starts_at", delivery.at).gte("ends_at", delivery.at);
  const { data, error } = await query;
  fail(error);
  const ids = (data ?? []).map((row) => String(row.id));
  const [audience, blocks] = await Promise.all([
    ids.length ? supabase.from("hommio_audience_rule").select("owner_id, kind, box_id, dimension_key, value").eq("customer_id", customerId).eq("owner_type", "campaign").in("owner_id", ids) : { data: [], error: null },
    ids.length ? supabase.from("hommio_content_block").select("owner_id, block_type, payload, sort").eq("customer_id", customerId).eq("owner_type", "campaign").in("owner_id", ids) : { data: [], error: null },
  ]);
  fail(audience.error);
  fail(blocks.error);
  const records: CampaignRecord[] = (data ?? []).flatMap((row) => {
    if (row.channel !== "dtc" && row.channel !== "amazon") return [];
    if (row.status !== "published" && row.status !== "draft") return [];
    return [{
      id: String(row.id),
      channel: row.channel,
      name: String(row.name),
      priority: Number(row.priority) || 0,
      startsAt: String(row.starts_at),
      endsAt: String(row.ends_at),
      status: row.status,
      draft: row.draft_payload,
      audience: (audience.data ?? []).flatMap((rule) => audienceFrom(rule, String(row.id))),
      blocks: (blocks.data ?? [])
        .filter((block) => String(block.owner_id) === String(row.id))
        .sort((a, b) => Number(a.sort) - Number(b.sort))
        .map((block) => ({ block_type: String(block.block_type), payload: block.payload })),
    }];
  });
  replacePublishedCampaigns(workspace, records);
}

const surveyAnswerFields = "question_id,sn,answer,created_at,submission_id";
type SurveyAnswerRow = { question_id: string; sn: string; answer: string; created_at: string; submission_id: string | null };
type SurveyDatabaseRow = {
  id: string; channel: string; title: string; starts_at: string | null; ends_at: string | null;
  points: number | null; max_points: number | null; repeat_days: number;
  lifecycle_state?: "draft" | "scheduled" | "paused" | null; revision?: number; updated_at?: string | null;
  purpose?: string | null; internal_notes?: string | null;
  hommio_survey_question: { audience_key?: string; id: string; prompt: string; required: boolean; position: number; options: string[] | null }[];
  hommio_survey_response: SurveyAnswerRow[];
};

async function readChannelSurveyAnswers(customerId: number, channel: Channel) {
  const answers = getSupabase().from("hommio_survey_response")
    .select(`survey_id,${surveyAnswerFields},hommio_survey!inner(customer_id,channel)`)
    .eq("hommio_survey.customer_id", customerId).eq("hommio_survey.channel", channel)
    .order("created_at").order("id");
  const pageSize = 500;
  const first = await answers.range(0, pageSize - 1);
  fail(first.error);
  const rows = first.data ?? [];
  let size = rows.length;
  while (size === pageSize) {
    const page = await answers.range(rows.length, rows.length + pageSize - 1);
    fail(page.error);
    const next = page.data ?? [];
    rows.push(...next);
    size = next.length;
  }
  return rows;
}

export async function loadSurveys(workspace: Workspace, customerId: number, scope?: { ids: string[]; sn?: string } | { channel: Channel }): Promise<void> {
  const supabase = getSupabase();
  const selection = scope && "ids" in scope ? scope : null;
  const channel = scope && "channel" in scope ? scope.channel : null;
  if (selection && !selection.ids.length) {
    replaceStoredSurveys(workspace, []);
    replaceStoredResponses(workspace, []);
    return;
  }
  let surveyQuery = supabase.from("hommio_survey")
    .select(`*, hommio_survey_question(*), hommio_survey_response(${surveyAnswerFields})`)
    .eq("customer_id", customerId);
  let audienceQuery = supabase.from("hommio_audience_rule").select("*")
    .eq("customer_id", customerId).eq("owner_type", "survey");
  if (selection) {
    surveyQuery = surveyQuery.in("id", selection.ids);
    surveyQuery = selection.sn ? surveyQuery.eq("hommio_survey_response.sn", selection.sn) : surveyQuery.limit(0, { referencedTable: "hommio_survey_response" });
    audienceQuery = audienceQuery.in("owner_id", selection.ids);
  }
  if (channel) {
    surveyQuery = surveyQuery.eq("channel", channel).order("starts_at", { ascending: false, nullsFirst: false }).order("id")
      .limit(0, { referencedTable: "hommio_survey_response" });
  }
  const [surveys, audience, liveAnswers] = await Promise.all([
    surveyQuery.returns<SurveyDatabaseRow[]>(), audienceQuery, channel ? readChannelSurveyAnswers(customerId, channel) : null,
  ]);
  fail(surveys.error);
  fail(audience.error);
  const data = surveys.data ?? [];
  const responses = liveAnswers ?? data.flatMap(survey => survey.hommio_survey_response.map(answer => ({ ...answer, survey_id: survey.id })));
  const samples = new Set<string>();
  const answered = new Set<string>();
  if (channel) for (const answer of responses) {
    (answer.sn.startsWith("sample-") ? samples : answered).add(answer.survey_id);
  }
  replaceStoredSurveys(workspace, data.flatMap((row) => {
    if (row.channel !== "dtc" && row.channel !== "amazon") return [];
    if (!channel && (!row.starts_at || !row.ends_at)) return [];
    if (channel && row.title === "Sample survey" && !row.starts_at && !row.ends_at && samples.has(row.id) && !answered.has(row.id)) return [];
    return [{
      id: String(row.id),
      channel: row.channel as Channel,
      title: String(row.title),
      startsAt: row.starts_at ?? "",
      endsAt: row.ends_at ?? "",
      points: typeof row.points === "number" ? row.points : null,
      maxPoints: typeof row.max_points === "number" ? row.max_points : null,
      repeatDays: typeof row.repeat_days === "number" ? row.repeat_days : 0,
      ...("lifecycle_state" in row && {
        lifecycleState: row.lifecycle_state ?? undefined, revision: row.revision,
        updatedAt: row.updated_at ?? undefined, purpose: row.purpose ?? undefined, notes: row.internal_notes ?? undefined,
      }),
      audience: (audience.data ?? []).flatMap((rule) => audienceFrom(rule, String(row.id))),
      questions: row.hommio_survey_question
        .sort((a, b) => Number(a.position) - Number(b.position))
        .map((question) => ({
          id: String(question.id),
          prompt: String(question.prompt),
          ...(question.audience_key && { audienceKey: question.audience_key }),
          required: question.required !== false,
          options: Array.isArray(question.options) ? question.options.map((option: unknown) => String(option)) : [],
        })),
    }];
  }));
  const grouped = new Map<string, { surveyId: string; sn: string; submittedAt: string; answers: { questionId: string; option: string }[] }>();
  for (const row of responses) {
    if (channel && row.sn.startsWith("sample-")) continue;
    const key = `${row.survey_id}:${row.sn}:${row.submission_id ?? row.created_at}`;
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

export async function loadActions(workspace: Workspace, customerId: number): Promise<void> {
  const supabase = getSupabase();
  const [actions, tierRewards] = await Promise.all([
    supabase.from("hommio_brand_action").select("action_key, points, max_points, enabled").eq("customer_id", customerId),
    supabase.from("hommio_action_tier_reward").select("action_key, tier, points, max_points").eq("customer_id", customerId),
  ]);
  fail(actions.error);
  fail(tierRewards.error);
  for (const row of actions.data ?? []) {
    const action = workspace.console.brandActions.find((item) => item.actionKey === row.action_key);
    if (!action) continue;
    action.points = typeof row.points === "number" ? row.points : null;
    action.maxPoints = typeof row.max_points === "number" ? row.max_points : null;
    action.enabled = row.enabled === true;
    action.tiers = (tierRewards.data ?? []).flatMap((tier) => (
      tier.action_key === row.action_key
        ? [{ tier: String(tier.tier), points: Number(tier.points), maxPoints: Number(tier.max_points) }]
        : []
    ));
  }
}

export async function loadRecipes(workspace: Workspace, customerId: number): Promise<void> {
  const supabase = getSupabase();
  const read = () => supabase.from("hommio_recipe")
    .select("id, owner, title, hommio_pairing(id,customer_id,owner,ingredient_name,recipe_id)").eq("customer_id", customerId)
    .eq("hommio_pairing.customer_id", customerId);
  let { data, error } = await read();
  fail(error);
  if (!data?.length) {
    const { error: seedError } = await supabase.from("hommio_recipe").insert({
      customer_id: customerId, owner: "hommio", title: "Yogurt bowl", body: "Yogurt bowl",
    });
    fail(seedError);
    ({ data, error } = await read());
    fail(error);
  }
  const recipes = data ?? [];
  workspace.recipes = recipes.flatMap((row) => (
    row.owner === "hommio" || row.owner === "brand"
      ? [{ id: String(row.id), owner: row.owner, title: String(row.title) }]
      : []
  ));
  workspace.pairings = recipes.flatMap(recipe => recipe.hommio_pairing).flatMap((row) => (
    row.owner === "hommio" || row.owner === "brand"
      ? [{ id: String(row.id), owner: row.owner, ingredient: String(row.ingredient_name), recipeId: String(row.recipe_id) }]
      : []
  ));
}

export async function loadPromotions(workspace: Workspace, customerId: number): Promise<void> {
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
