import type { IncomingMessage, ServerResponse } from "node:http";
import { AMAZON_AUTHORIZED_CATALOG, SHOPIFY_PRODUCT_SEED } from "../brand-console/admin-products.js";
import { hasSecret } from "../clients/secrets.client.js";
import { vaultHasSecret } from "../clients/vault.client.js";
import { getSupabase } from "../clients/supabase.client.js";
import { isTokiBound, membershipSyncTime } from "../integrations/toki-binding.js";
import type { Channel } from "../hommio/brand-console.js";
import { deriveConditionalTasks, deriveSetupChecklist, parseSetupTask, type ChecklistFacts, type SetupTask } from "../hommio/setup-checklist.js";
import type { CurrentCustomer } from "../lib/auth/types.js";
import { getShopifyConfigByCustomerId } from "../repositories/customer-shopify-config.repo.js";
import { isUuid, listActiveCatalogProducts } from "../repositories/hommio-brand.repo.js";
import { createSetupReturn, latestSetupReturn, markSetupReturn, readSetupProgress, readSetupReturn, saveSetupBatch, saveSetupChoice, startSetupAttempt } from "../repositories/setup-progress.repo.js";
import { listAmazonCatalogSources } from "../services/amazon-catalog.service.js";
import { readKlaviyoConnection } from "./admin-integration-status.js";
import { getCardQuikrShortcuts, quikrDeliveryUrl } from "./card-quikr-shortcuts.js";
import { customerSecretRef, customerSignIn } from "../services/customer-sign-in.js";
import { customerAccountTask, klaviyoChecks, repurchaseReadiness } from "./repurchase-readiness.js";
import { defaultBannerForChannel, readWorkspaceDefault } from "../repositories/default-banner.repo.js";
import { hasCampaignBanner, includeBrandDefault } from "./for-you-data.js";
import { publicUrl } from "./card-outbound.js";
import { errorJson, json, readJsonBody } from "./http.js";
import { requireCurrentCustomer } from "./tenant-context.js";

const array = (value: unknown): Record<string, unknown>[] =>
  Array.isArray(value) ? value.filter(item => item && typeof item === "object") : [];
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};

function checked<T>({ data, error }: { data: T; error: unknown }) {
  if (error) throw error;
  return data;
}

async function read<T>(operation: PromiseLike<T>): Promise<T | null> {
  try { return await operation; } catch { return null; }
}

function scoped<F extends string>(table: string, fields: F, customerId: number, channel: Channel) {
  return getSupabase().from(table).select(fields).eq("customer_id", customerId).eq("channel", channel).retry(false);
}

function batches(customerId: number, channel: Channel, withCards: boolean, ids: string[] = []) {
  const relation = channel === "amazon" ? "hommio_order_channel!inner()" : "hommio_order_channel()";
  const columns = withCards ? "id,box_code,hommio_card!inner()" : "id,box_code";
  let request = getSupabase().from("order").select("hommio_box!inner(" + columns + "),lane:" + relation)
    .eq("customer_id", customerId).eq("lane.channel", "amazon").retry(false);
  if (channel === "dtc") request = request.is("lane", null);
  return ids.length ? request.in("hommio_box.id", ids).limit(ids.length) : request.limit(1);
}

async function batchState(customerId: number, channel: Channel): Promise<ChecklistFacts["batch"]> {
  const [ready, existing] = await Promise.all([
    batches(customerId, channel, true), batches(customerId, channel, false),
  ]);
  return checked(ready)?.length ? "configured" : checked(existing)?.length ? "draft" : "empty";
}

async function productsSaved(customerId: number, channel: Channel) {
  const samples = channel === "dtc" ? SHOPIFY_PRODUCT_SEED : AMAZON_AUTHORIZED_CATALOG;
  const data = checked(await scoped("hommio_product", "id,catalog_saved_at", customerId, channel)
    .not("external_id", "in", "(" + samples.map(item => JSON.stringify(item.id)).join(",") + ")")
    .or("status.is.null,status.not.in.(draft,archived)")
    .order("catalog_saved_at", { ascending: false, nullsFirst: false }).limit(1));
  return { available: Boolean(data?.length), updatedAt: Date.parse(data?.[0]?.catalog_saved_at ?? "") };
}

async function couponsSaved(customerId: number, channel: Channel) {
  const db = getSupabase();
  const [catalog, alternate] = await Promise.all([
    scoped("hommio_coupon", "id,synced_at", customerId, channel)
      .not("external_id", "in", "(shopify-welcome,toki-reward-1,amz-coupon-1)").order("synced_at", { ascending: false }).limit(1),
    channel === "amazon" ? db.from("reorder_discount").select("created_at").eq("customer_id", customerId)
      .eq("discount_kind", "amazon_coupon").not("source_import_id", "is", null).order("created_at", { ascending: false }).limit(1).retry(false)
      : null,
  ]);
  if (catalog.error && (!alternate || alternate.error)) throw catalog.error;
  const times = [catalog.data?.[0]?.synced_at, alternate?.data?.[0]?.created_at]
    .map(time => Date.parse(String(time))).filter(Number.isFinite);
  return { available: Boolean(catalog.data?.length || alternate?.data?.length), updatedAt: Math.max(...times) };
}

async function storeStatus(customerId: number, channel: Channel, includeLogin: boolean) {
  if (channel === "amazon") {
    const accounts = await listAmazonCatalogSources(customerId);
    const state = accounts.some(row => row.connected) ? "connected" : accounts.some(row => row.sellerId) ? "attention" : "disconnected";
    return { state, shop: null, signIn:undefined } as const;
  }
  const config = await getShopifyConfigByCustomerId(customerId);
  const ref = includeLogin && config && customerSecretRef(config);
  const [valid, secret] = await Promise.all([
    config?.status === "active" && config.shop_domain && config.access_token_ref && hasSecret(config.access_token_ref),
    ref ? hasSecret(ref).catch(()=>false) : false,
  ]);
  return { state: valid ? "connected" : config?.shop_domain && (config.status === "revoked" || config.access_token_ref) ? "attention" : "disconnected",
    signIn:includeLogin && config ? customerSignIn(config,Boolean(valid),secret) : undefined,
    shop: config?.shop_domain?.toLowerCase() ?? null } as const;
}

type LoginUpdate = {customerSignIn?:ReturnType<typeof customerAccountTask>};
type ShowStore = (saved: LoginUpdate & {brand?:string; klaviyo?:{status:string;complete:boolean}}) => void;
type ShowConnections = (saved: LoginUpdate & {shopifyState:string} | {klaviyo:{status:string;complete:boolean}}) => void;

async function publishedHome(customerId: number, channel: Channel, separateStore: boolean) {
  const [scene, fallback] = await Promise.all([
    getSupabase().rpc(separateStore ? "hommio_profile_preview" : "hommio_profile_for_you_read", {
      p_customer: customerId, p_channel: channel, p_box: null, p_facts: {}, p_at: null, p_draft: null,
    }),
    read(readWorkspaceDefault(customerId)),
  ]);
  const {published, presentation} = checked(scene);
  const matched = hasCampaignBanner(published);
  const banners = matched ? array(published.banners) : [];
  if (!matched || includeBrandDefault(banners)) {
    if (!fallback) return {presentation, home:null};
    const banner = defaultBannerForChannel(fallback, channel);
    if (banner.destinationType === "product" && typeof banner.productId === "string" && isUuid(banner.productId)) {
      const [product] = await listActiveCatalogProducts(customerId, channel, [banner.productId]);
      banner.url = product?.url;
    }
    banners.push(banner);
  }
  return {presentation, home:{products:array(published.products), banners}};
}

async function readRepurchase(customerId: number, channel: Channel, storeRead: Promise<Awaited<ReturnType<typeof storeStatus>> | null>,
  experienceOnly = false, {showStore,showConnections}: {showStore?:ShowStore;showConnections?:ShowConnections} = {}) {
  const amazon = channel === "amazon";
  const connectionRead = storeRead.then(value=>{
    const login = value?.state==="connected" && !amazon ? customerAccountTask(true,value.signIn) : undefined;
    if (login) showStore?.({customerSignIn:login});
    showConnections?.({shopifyState:value?.state ?? "unknown",customerSignIn:login});
    return value;
  });
  const klaviyoRead = amazon || experienceOnly ? null : read(readKlaviyoConnection(customerId)).then(connection=>{
    const status = connection?.status ?? "unknown";
    (showStore ?? showConnections)?.({klaviyo:klaviyoChecks[status]});
    return status;
  });
  const registered = () => {
    const relation = amazon ? "hommio_order_channel!inner()" : "hommio_order_channel()";
    let query = getSupabase().from("order").select("hommio_box!inner(id,hommio_card!inner()),lane:" + relation)
      .eq("customer_id", customerId).eq("lane.channel", "amazon").retry(false);
    if (!amazon) query = query.is("lane", null);
    return query.then(checked);
  };
  // Show the saved brand and connection independently of each other and of slower card checks.
  const saved = showStore ? await read(getSupabase().rpc("hommio_for_you_presentation",
    {p_customer:customerId, p_channel:channel}).then(checked)) : null;
  const first = saved && !Array.isArray(saved) ? saved : null;
  const show = (data: {appearance?:{name?:string}}) => showStore?.({
    brand:data.appearance?.name,
  });
  if (first) show(first);
  const homeRead = read(publishedHome(customerId, channel, !!first)).then(scene => {
    if (!first && scene?.presentation) show(scene.presentation);
    return scene;
  });
  const [store, scene, catalog, links, orders, klaviyo] = await Promise.all([
    connectionRead,
    homeRead, read(productsSaved(customerId, channel)),
    read(scoped("hommio_quikr_link", "url", customerId, channel).not("url", "is", null).order("id").then(checked)),
    experienceOnly ? null : read(registered()),
    klaviyoRead,
  ]);
  const presentation = first ?? scene?.presentation;
  return repurchaseReadiness({
    klaviyo:klaviyo ?? "unknown",
    channel,customerSignIn:store?.signIn,shop:store?.shop ?? null, connected:store ? store.state === "connected" : null, synced:catalog?.available ?? null,
    tag:amazon ? presentation?.amazonTag : presentation?.dtcTag, amazonOffers:presentation?.amazonOffers, storefront:presentation?.storefront, brand:presentation?.appearance?.name,
    home:scene?.home ?? null, links:links?.map(row=>row.url).filter(Boolean) ?? null,
    boxes:orders ? array(orders).flatMap(row=>array(row.hommio_box).map(box=>String(box.id))).sort() : null,
  });
}

async function loyaltyStatus(customerId: number) {
  return checked(await getSupabase().from("hommio_integration").select("status,toki_shop_domain,secret_ref,toki_reauthorization_required,toki_memberships_synced_at,checked_at")
    .eq("customer_id", customerId).eq("provider", "toki").maybeSingle().retry(false));
}

async function readConditionalConfiguration(customerId: number, storeRead: Promise<Awaited<ReturnType<typeof storeStatus>> | null>) {
  const integrationRead = read(loyaltyStatus(customerId).then(async toki => ({
    toki,
    credentialExists: toki?.status === "ready" && toki.secret_ref ? await read(vaultHasSecret(toki.secret_ref)) : false,
  })));
  const [store, shortcuts, integration] = await Promise.all([
    storeRead,
    read(getCardQuikrShortcuts(customerId, "dtc")),
    integrationRead,
  ]);
  const toki = integration?.toki;
  const loyaltyReady = toki?.status === "ready";
  const sameShop = Boolean(store?.shop && toki?.toki_shop_domain?.toLowerCase() === store.shop);
  const credentialExists = sameShop ? integration?.credentialExists : false;
  const loyalty = credentialExists === true;
  const subscription = shortcuts && shortcuts.some(item => item.id === "subscription" && quikrDeliveryUrl(item.url));
  const unavailable: SetupTask[] = [];
  if (subscription === null) unavailable.push("subscription");
  if (!integration || (loyaltyReady && !store) || credentialExists === null) unavailable.push("loyalty");
  const tokiHealth = {
    status: !integration || credentialExists === null ? "unknown"
      : !isTokiBound(toki) ? "disconnected"
      : !loyalty || toki?.toki_reauthorization_required ? "refresh_required" : "connected",
    syncedAt: sameShop && toki && isTokiBound(toki) ? membershipSyncTime(toki, customerId) : null,
  };
  return { subscription, loyalty, loyaltyReady, tokiBound: isTokiBound(toki), unavailable, tokiHealth };
}

function draftBatchIds(draft: Record<string, unknown>) {
  const legacy = array(draft.audience).filter(rule => rule.kind === "batch").map(rule => rule.boxId);
  const grouped = array(draft.audienceGroups).flatMap(group => {
    if (group.cardScope === "batches" && Array.isArray(group.batchIds)) return group.batchIds;
    const rules = Array.isArray(group.filters) ? array(group.filters.flat()) : [];
    return rules.flatMap(rule => rule.filter === "batch" && rule.operator === "is" && Array.isArray(rule.values) ? rule.values : []);
  });
  return [...new Set([...legacy, ...grouped].filter((value): value is string => typeof value === "string" && isUuid(value)))];
}

export async function assertGuidedBatchTargets(customerId: number, channel: Channel, data: unknown) {
  const ids = draftBatchIds(record(data));
  if (!ids.length) return;
  const result = checked(await batches(customerId, channel, true, ids));
  const ready = new Set(array(result).flatMap(row => array(row.hommio_box).map(box => box.id)));
  if (ids.some(id => !ready.has(id))) throw new Error("The selected batch needs registered cards before you can publish.");
}

async function draftReadiness(customerId: number, channel: Channel, campaign: { id: string; name: string; draft_payload: unknown },
  subscription: boolean | null, loyalty: boolean | null): Promise<NonNullable<ChecklistFacts["campaign"]>> {
  const draft = record(campaign.draft_payload), banner = record(draft.banner);
  const ids = draftBatchIds(draft);
  const boxes = ids.length ? checked(await batches(customerId, channel, true, ids)) : [];
  const registered = new Map(array(boxes).flatMap(row => array(row.hommio_box).map(box => [box.id, box.box_code])));
  const blocked = ids.find(id => !registered.has(id));
  let batchId: string | undefined;
  if (blocked) {
    const found = checked(await batches(customerId, channel, false, [blocked]));
    const [box] = array(array(found)[0]?.hommio_box);
    if (typeof box?.id === "string") batchId = box.id;
  }
  const base = { id: campaign.id, name: campaign.name, batchBlocked: Boolean(blocked), batchId };
  const starts = Date.parse(String(draft.startsAt));
  const ends = Date.parse(String(draft.endsAt));
  const priority = Number(draft.priority);
  if (blocked || !campaign.name.trim() || !Number.isFinite(starts) || !(ends > Math.max(starts, Date.now())) ||
      !Number.isInteger(priority) || priority < 1 || priority > 99 || typeof banner.imageUrl !== "string" || !banner.imageUrl ||
      (draft.requiresSubscription === true && !subscription) || (draft.requiresLoyalty === true && !loyalty)) return { ...base, ready: false };
  const asset = scoped("hommio_campaign_banner_asset", "image_url", customerId, channel).eq("image_url", banner.imageUrl).limit(1);
  if (draft.audienceMode === "groups") {
    if (!array(draft.audienceGroups).length) return { ...base, ready: false };
    const [image, review] = await Promise.all([asset, getSupabase().rpc("hommio_audience_review_summary", {
      p_customer: customerId, p_channel: channel, p_data: draft,
    })]);
    return { ...base, ready: Boolean(checked(image)?.length && !checked(review)?.issues?.length && review.data?.summary?.groups?.length) };
  }
  const rules = array(draft.audience);
  if (draft.audienceMode !== "all" && (draft.audienceMode !== "conditions" || !rules.length)) return { ...base, ready: false };
  if (rules.some(rule => rule.kind === "batch" ? !registered.has(rule.boxId) :
    rule.kind !== "dimension" || typeof rule.value !== "string" || !rule.value.trim() || rule.value.length > 160 ||
    (rule.dimensionKey === "membership_tier" ? !loyalty :
      rule.dimensionKey !== "shopping_ingredient" && (channel !== "amazon" || rule.dimensionKey !== "amazon_asin" || !/^[a-z0-9]{10}$/i.test(rule.value)))))
    return { ...base, ready: false };
  const reward = record(draft.surveyReward);
  const product = banner.destinationType === "product" && typeof banner.productId === "string" && isUuid(banner.productId)
    ? scoped("hommio_product", "url", customerId, channel).eq("id", banner.productId)
      .or("status.is.null,status.not.in.(draft,archived)").maybeSingle() : null;
  const survey = typeof reward.surveyId === "string" && isUuid(reward.surveyId)
    ? scoped("hommio_survey", "*", customerId, channel).eq("id", reward.surveyId).maybeSingle() : null;
  const coupon = typeof reward.couponId === "string" && isUuid(reward.couponId)
    ? scoped("hommio_coupon", "campaign_id,enabled,claim_limit", customerId, channel).eq("id", reward.couponId).eq("source", "shopify").maybeSingle()
    : null;
  const [savedAsset, productRow, surveyRow, couponRow] = await Promise.all([asset, product, survey, coupon]);
  const destination = banner.destinationType === "product" ? productRow && publicUrl(checked(productRow)?.url) :
    banner.destinationType === "activity" && publicUrl(banner.url);
  let rewardReady = !draft.surveyReward;
  if (channel === "dtc" && surveyRow && couponRow) {
    const saved = checked(surveyRow), offer = checked(couponRow);
    if (saved?.starts_at && Date.parse(saved.ends_at) > Date.now() && (!saved.lifecycle_state || saved.lifecycle_state === "scheduled") &&
        offer?.enabled && offer.claim_limit !== 0 && offer.campaign_id) {
      const issuer = checked(await getSupabase().from("fc_coupon_campaign").select("campaign_id")
        .eq("customer_id", customerId).eq("campaign_id", offer.campaign_id).eq("status", "active").limit(1));
      rewardReady = Boolean(issuer?.length);
    }
  }
  return { ...base, ready: Boolean(checked(savedAsset)?.length && destination && rewardReady) };
}

export async function setupAttempt(req: IncomingMessage, res: ServerResponse, customerId: number, channel: Channel, task: SetupTask) {
  const token = req.headers["x-setup-context"];
  if (typeof token !== "string" || !/^[0-9a-f-]{36}$/.test(token)) return null;
  const current = await requireCurrentCustomer(req, res);
  const context = await readSetupReturn(customerId, channel, current.authUser.id, token);
  return context?.task_id === task ? startSetupAttempt(customerId, channel, task, token) : null;
}

export async function handleSetupChecklist(req: IncomingMessage, res: ServerResponse, url: URL, current: CurrentCustomer, channel: Channel) {
  const customerId = Number(current.customer.id);
  const actor = current.authUser.id;
  const canWrite = Number(current.customer.status) === 1;
  if (req.method === "POST") {
    if (!canWrite || req.headers["sec-fetch-site"] === "cross-site" || req.headers["content-type"]?.split(";")[0] !== "application/json")
      return errorJson(res, 403, "Brand administrator access is required.");
    const body = await readJsonBody<Record<string, unknown>>(req, 4096);
    const task = parseSetupTask(body.task_id, channel);
    if (body.action === "choose" && (task === "subscription" || task === "loyalty") && typeof body.applicable === "boolean") {
      await saveSetupChoice(customerId, task, body.applicable);
      return json(res, 200, {});
    }
    if (body.action === "start" && task) {
      const context = await createSetupReturn(customerId, channel, actor, task);
      return json(res, 200, { token: context.token, source: context.source, task_id: context.task_id, return_path: context.return_path });
    }
    if (body.action === "confirm-batch" && typeof body.batchId === "string" && isUuid(body.batchId)) {
      const registered = checked(await batches(customerId, channel, true, [body.batchId]));
      if (!registered?.length) return errorJson(res, 409, "Wait for cards to be registered to this batch before confirming distribution.");
      await saveSetupBatch(customerId, channel, body.batchId);
      return json(res, 200, { batchId: body.batchId });
    }
    const context = await readSetupReturn(customerId, channel, actor, body.token);
    if (context && body.action === "return") {
      const subject = (context.task_id === "publish" || context.task_id === "batch") &&
        typeof body.subject === "string" && isUuid(body.subject) ? body.subject : undefined;
      await markSetupReturn(customerId, context, { subject });
      return json(res, 200, {});
    }
    if (context?.returned && body.action === "seen" && task && (task === context.task_id || (context.task_id === "shopify" && task === "products"))) {
      await markSetupReturn(customerId, context, { seen: task });
      return json(res, 200, {});
    }
    return errorJson(res, 400, "Choose a valid setup action and context.");
  }
  if (req.method !== "GET") return errorJson(res, 405, "Method not allowed");

  const storeRead = read(storeStatus(customerId, channel, url.searchParams.get("readiness")==="1" && url.searchParams.get("scope")!=="experience"));
  if (url.searchParams.get("scope") === "product-guidance") {
    const [store, products] = await Promise.all([storeRead, read(productsSaved(customerId, channel))]);
    return json(res, 200, { channel, store: store?.state ?? null, products: products?.available ?? null });
  }
  if (url.searchParams.get("readiness") === "1" && url.searchParams.get("scope") !== "preferences") {
    const experienceOnly = url.searchParams.get("scope") === "experience";
    const dashboard = channel === "dtc" && url.searchParams.get("scope") === "dashboard";
    const result = async (view: Awaited<ReturnType<typeof readRepurchase>>) => ({
      ...view, canWrite, ...(dashboard && {shopifyState:(await storeRead)?.state ?? "unknown"}),
    });
    if (!experienceOnly && url.searchParams.get("progressive") === "1") {
      res.writeHead(200, {"Content-Type":"application/x-ndjson; charset=utf-8"});
      try {
        const send = (saved:object) => {
          if (!res.destroyed && !res.writableEnded) res.write(JSON.stringify(saved) + "\n");
        };
        const view = await readRepurchase(customerId, channel, storeRead, false,
          dashboard ? {showConnections:saved=>send({...saved,canWrite})} : {showStore:send});
        res.end(JSON.stringify(await result(view)) + "\n");
      } catch {
        res.end(JSON.stringify({error:"Could not check setup. Try again."}) + "\n");
      }
      return;
    }
    const view = await readRepurchase(customerId, channel, storeRead, experienceOnly);
    if (experienceOnly) return json(res, 200, {channel, experienceReady:view.experienceReady});
    return json(res, 200, await result(view));
  }
  const conditionalRead = channel === "dtc" ? readConditionalConfiguration(customerId, storeRead) :
    Promise.resolve({ subscription: false, loyalty: false, loyaltyReady: false, tokiBound: false, unavailable: [] as SetupTask[], tokiHealth: undefined });
  if (url.searchParams.get("scope") === "preferences") {
    const [store, configuration, progress, klaviyo] = await Promise.all([
      storeRead, conditionalRead, read(readSetupProgress(customerId, channel, "preferences")),
      channel === "dtc" ? read(readKlaviyoConnection(customerId)) : null,
    ]);
    const choices = progress?.choices ?? null;
    const tasks = choices ? deriveConditionalTasks({ ...configuration, store: store?.state ?? "attention",
      choices: { ...choices, loyalty: choices.loyalty ?? (configuration.loyaltyReady ? true : null) } }) : null;
    const providers = channel === "dtc" ? {
      shopify: { status: store?.state === "attention" ? "refresh_required" : store?.state ?? "unknown", shop: store?.shop },
      toki: configuration.tokiHealth,
      klaviyo: klaviyo ?? { status: "unknown" },
    } : undefined;
    return json(res, 200, { channel, choices, canWrite, store: store?.state ?? null, tasks, providers });
  }
  const token = url.searchParams.get("setup_context");
  const overview = url.searchParams.get("scope") === "dashboard";
  const draftRead = overview ? null : read(scoped("hommio_campaign", "id,name,draft_payload", customerId, channel).eq("status", "draft")
    .order("updated_at", { ascending: false }).limit(1).maybeSingle().then(checked));
  const campaignRead = Promise.all([draftRead, conditionalRead]).then(([draft, { subscription, loyalty }]) =>
    draft ? read(draftReadiness(customerId, channel, draft, subscription, loyalty)) : null);
  const [store, products, coupons, configuration, batch, publication, draft, campaign, progress, context] = await Promise.all([
    storeRead, read(productsSaved(customerId, channel)), read(couponsSaved(customerId, channel)), conditionalRead,
    read(batchState(customerId, channel)),
    read(scoped("hommio_campaign", "id,name,updated_at", customerId, channel).eq("status", "published")
      .gt("ends_at", new Date().toISOString()).order("updated_at", { ascending: false, nullsFirst: false }).limit(1).then(checked)),
    draftRead, campaignRead,
    readSetupProgress(customerId, channel),
    overview ? null : token ? readSetupReturn(customerId, channel, actor, token) : read(latestSetupReturn(customerId, channel, actor)),
  ]);
  const { loyalty, subscription } = configuration;
  const choices = { ...progress.choices };
  if (choices.loyalty === null && configuration.loyaltyReady) choices.loyalty = true;
  const unavailable = [...configuration.unavailable];
  if (products === null) unavailable.push("products");
  if (coupons === null && !configuration.tokiBound) unavailable.push("coupons");
  if (batch === null) unavailable.push("batch");
  if (publication === null) unavailable.push("publish");
  const reads: Partial<Record<SetupTask, number>> = {
    products: products?.updatedAt, coupons: coupons?.updatedAt, publish: Date.parse(publication?.[0]?.updated_at ?? ""),
  };
  const attempts = Object.fromEntries(Object.entries(progress.attempts).map(([key, item]) => [
    key, item.status === "failed" && (reads[key as SetupTask] ?? 0) > item.updatedAt ? "succeeded" : item.status,
  ]));
  const view = deriveSetupChecklist(channel, {
    store: store?.state ?? "attention", products: products?.available ?? null, coupons: coupons?.available ?? null, subscription, loyalty, batch, batchId: batch === "configured" ? progress.batchId : undefined,
    published: publication && publication.length > 0, publication: publication?.[0], campaign: campaign ?? (draft ? { ...draft, ready: false, batchBlocked: false } : null),
    choices, unavailable, attempts, tokiBound: configuration.tokiBound,
  });
  let feedback: SetupTask | null = null;
  let feedbackScheduled = false;
  if (context?.returned) {
    const completed = (task: SetupTask) => !context.seen.includes(task) && view.tasks.some(item => item.id === task && item.complete);
    if (context.task_id === "publish" && !context.seen.includes("publish") && context.subject) {
      const published = await read(scoped("hommio_campaign", "starts_at", customerId, channel)
        .eq("id", context.subject).eq("status", "published").maybeSingle().then(checked));
      if (published) {
        feedback = "publish";
        feedbackScheduled = Date.parse(published.starts_at) > Date.now();
      }
    } else if (context.task_id === "batch" && context.subject && context.subject === progress.batchId && completed("batch")) {
      const registered = await read(batches(customerId, channel, true, [context.subject]).then(checked));
      if (registered?.length) feedback = "batch";
    } else if (context.task_id !== "publish" && context.task_id !== "batch" && completed(context.task_id)) feedback = context.task_id;
    if (!feedback && context.task_id === "shopify" && progress.attempts.products?.token === context.token &&
        progress.attempts.products.status === "succeeded" && completed("products")) feedback = "products";
  }
  return json(res, 200, { ...view, canWrite, feedback, ...(feedback === "publish" && { feedbackScheduled }),
    context: context?.returned ? { task: context.task_id, token: context.token } : null });
}
