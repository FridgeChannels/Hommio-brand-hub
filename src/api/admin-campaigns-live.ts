import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { MAX_BANNER_POSITIONS, type Channel } from "../hommio/brand-console.js";
import { AuthError } from "../lib/auth/errors.js";
import { isUuid, listActiveCatalogProducts, listCampaignProducts } from "../repositories/hommio-brand.repo.js";
import { listCouponCatalog } from "../repositories/hommio-coupon.repo.js";
import { generateProductCreative, maxBannerUploadBytes, prepareCampaignBanner } from "../services/campaign-banner.service.js";
import { cardOutbound, publicUrl } from "./card-outbound.js";
import { readCatalogProductDestination } from "./catalog-product-destination.js";
import { errorJson, json, readJsonBody, toErrorMessage } from "./http.js";
import { cardContext, consumerOrigin } from "./registered-card.js";
import { assertGuidedBatchTargets, setupAttempt } from "./setup-checklist-live.js";
import { assertRequestCanWriteConfig } from "./tenant-context.js";
import { openExperiencePreview } from "./experience-preview.js";

const endpoint = "/api/admin/campaigns";
const audienceEndpoint = endpoint + "/audience";

async function checkActivityLinks(customerId: number, channel: Channel, payload?: Record<string, unknown>) {
  const groups = Array.isArray(payload?.audienceGroups) ? payload.audienceGroups : [];
  const targets = [payload?.banner, ...groups.map(group => group?.experience)];
  const links = new Set<string>();
  for (const target of targets) {
    if (target?.destinationType === "activity" && typeof target.url === "string") links.add(target.url);
  }
  if (!links.size) return;
  const resolve = await cardOutbound({ customer_id: customerId, channel });
  for (const link of links) {
    if (!resolve(link)) throw new Error(`This activity link cannot open on a consumer card: ${link}. Check the destination and this channel’s tracking settings.`);
  }
}

async function campaignOptions(customerId: number, channel: Channel) {
  const db = getSupabase();
  const [audience, products, surveys, issuing, coupons] = await Promise.all([
    db.rpc("hommio_campaign_v11_options", { p_customer: customerId, p_channel: channel }),
    listCampaignProducts(customerId, channel),
    channel === "dtc" ? db.from("hommio_survey").select("*").eq("customer_id", customerId).eq("channel", channel) : null,
    channel === "dtc" ? db.from("fc_coupon_campaign").select("campaign_id,shopify_discount_node_id")
      .eq("customer_id", customerId).eq("status", "active") : null,
    channel === "dtc" ? listCouponCatalog(customerId) : [],
  ]);
  if (audience.error || surveys?.error || issuing?.error) throw audience.error || surveys?.error || issuing?.error;
  const issuerIds = new Set((issuing?.data ?? []).map(row => row.campaign_id));
  const discountIds = new Set((issuing?.data ?? []).map(row => row.shopify_discount_node_id));
  return {
    channel, ...audience.data, products,
    surveys: (surveys?.data ?? []).flatMap(row =>
      ((!row.lifecycle_state || row.lifecycle_state === "scheduled") && row.starts_at && Date.parse(row.ends_at) > Date.now())
        ? [{id:row.id,title:row.title}] : []),
    rewardCoupons: audience.data?.toki ? [] : coupons.filter(row => row.channel === channel && row.source === "shopify" && row.enabled &&
      row.claimLimit !== 0 && (row.campaignId ? issuerIds.has(row.campaignId) : discountIds.has(row.externalId)))
      .map(({ id, title }) => ({ id, title })),
  };
}

async function preview(req: IncomingMessage, res: ServerResponse, customerId: number, channel: Channel) {
  const body = await readJsonBody<Record<string, unknown>>(req, 32_000);
  const sn = typeof body.sn === "string" ? body.sn.trim().toUpperCase() : "";
  const card = /^[A-Z0-9-]{4,80}$/.test(sn) ? await cardContext(sn) : null;
  if (!card || Number(card.customer_id) !== customerId || card.channel !== channel) {
    errorJson(res, 404, "That registered card was not found in this brand and channel.");
    return;
  }
  const db = getSupabase();
  const rules = Array.isArray(body.audience) && body.audience.length <= 50 ? body.audience : null;
  const candidate = body.candidate as Record<string,unknown> | undefined;
  const grouped = candidate?.audienceMode === "groups";
  const personalAudience = !grouped && card.toki === true && body.audienceMode === "conditions" &&
    rules?.some(rule => rule?.kind === "dimension" && rule.dimensionKey === "membership_tier");
  const registered = grouped && candidate?.audienceVersion === "sn-v1";
  const matchingDraft = grouped ? db.rpc(registered ? "hommio_sn_preview_card" : "hommio_audience_preview_card", {
    p_customer: customerId, p_channel: channel, p_sn: card.sn, p_groups: candidate.audienceGroups,
  }) : !personalAudience && (body.audienceMode === "all" || (body.audienceMode === "conditions" && rules?.length))
    ? db.rpc("hommio_campaign_v11_matches", {
      p_customer: customerId, p_channel: channel, p_sn: card.sn, p_box: card.box_id, p_rules: body.audienceMode === "all" ? [] : rules,
    }) : null;
  const [delivery, outbound, matched] = await Promise.all([
    db.rpc("hommio_home", {p_sn:card.sn}), cardOutbound(card), matchingDraft,
  ]);
  if (delivery.error || matched?.error) throw delivery.error || matched?.error;
  const ids: string[] = delivery.data?.campaignIds ?? [];
  const bannerOwners: string[] = delivery.data?.bannerCampaignIds ?? ids;
  const bannerRows: Record<string, unknown>[] = delivery.data?.banners ?? [];
  const banners = bannerRows.map((banner, index) => ({
    campaignId: bannerOwners[index] ?? null, title: banner.title, imageUrl: publicUrl(banner.imageUrl), alt: banner.alt,
    url: outbound(banner.url), ctaLabel: banner.ctaLabel,
  }));
  let projectedBanners: typeof banners | null = null;
  const experiences: Record<string, unknown>[] = registered
    ? (matched?.data ?? []).map((group: {experience?: Record<string, unknown>}) => group.experience ?? {})
    : matched?.data ? [grouped ? matched.data : {}] : [];
  const now = Date.now();
  const priority = Number(candidate?.priority);
  if (candidate && typeof candidate.name === "string" && Date.parse(String(candidate.startsAt)) <= now &&
      now <= Date.parse(String(candidate.endsAt)) && Number.isInteger(priority) && priority >= 1 && priority <= 99) {
    const candidateId = typeof candidate.id === "string" && isUuid(candidate.id) ? candidate.id : "~";
    const base = candidate.banner as Record<string, unknown> | undefined;
    const imageUrl = publicUrl(base?.imageUrl);
    const remaining = banners.filter(row => row.campaignId && row.campaignId !== candidateId);
    if (imageUrl && experiences.length) {
      const productIds = experiences.map(exp => exp.productId ?? base?.productId).filter((id): id is string => typeof id === "string" && isUuid(id));
      const [asset, ranked, products] = await Promise.all([
        db.from("hommio_campaign_banner_asset").select("alt").eq("customer_id",customerId).eq("channel",channel).eq("image_url",imageUrl).maybeSingle(),
        ids.length ? db.from("hommio_campaign").select("id,priority").eq("customer_id",customerId).eq("channel",channel).in("id",ids) : null,
        productIds.length ? db.from("hommio_product").select("id,url").eq("customer_id",customerId).eq("channel",channel)
          .in("id",productIds).or("status.is.null,status.not.in.(draft,archived)") : null,
      ]);
      if (ranked?.error || asset.error || products?.error) throw ranked?.error || asset.error || products?.error;
      const ranks = new Map((ranked?.data ?? []).map(row => [row.id,Number(row.priority)]));
      ranks.set(candidateId,priority);
      const projected = experiences.flatMap(experience => {
        const banner = {...base,...experience};
        const product = products?.data?.find(row => row.id === banner.productId);
        const url = outbound(banner.destinationType === "activity" ? banner.url : product?.url);
        return asset.data && (url || (channel === "dtc" && banner.destinationType === "product" && product))
          ? [{campaignId:candidateId,title:banner.title || candidate.name,imageUrl,alt:asset.data.alt,url,ctaLabel:base?.ctaLabel}] : [];
      });
      if (projected.length) projectedBanners = remaining.concat(projected).sort((a,b) =>
        (ranks.get(b.campaignId!) ?? priority) - (ranks.get(a.campaignId!) ?? priority) || a.campaignId!.localeCompare(b.campaignId!));
    } else if (registered && !experiences.length) projectedBanners = ids.length ? remaining : banners;
  }
  let consumerUrl: string | null = null;
  try { consumerUrl = consumerOrigin() + "/p/" + encodeURIComponent(card.sn); } catch { /* Preview data works without an external consumer origin. */ }
  json(res, 200, {
    sn: card.sn, brand: card.brand, channel, ...(personalAudience ? {personalAudience:true} : {}), matchedGroups: registered ? matched?.data : undefined, draftMatches: registered ? Boolean(matched?.data?.length) : grouped ? Boolean(matched?.data) : matched?.data ?? null, campaignIds: ids,
    banners: banners.slice(0, MAX_BANNER_POSITIONS),
    projectedBanners: projectedBanners?.slice(0, MAX_BANNER_POSITIONS) ?? null, consumerUrl,
    products: (delivery.data?.products ?? []).map((row: Record<string,unknown>) => ({title:row.title,imageUrl:publicUrl(row.imageUrl)})),
  });
}

async function handleAudience(req: IncomingMessage, res: ServerResponse, pathname: string, url: URL, customerId: number, channel: Channel) {
  const db = getSupabase();
  const scope = { p_customer: customerId, p_channel: channel };
  const resource = pathname.slice(audienceEndpoint.length);
  const registered = url.searchParams.get("source") === "sn";
  if (registered && resource === "" && req.method === "GET") {
    const rpc = url.searchParams.get("scope") === "groups" ? "hommio_sn_group_editor" : "hommio_sn_catalog";
    const {data,error} = await db.rpc(rpc,scope);
    if (error) throw error;
    json(res,200,data);
    return;
  }
  if (req.method === "GET") {
    if (resource === "" || resource === "/saved" || resource === "/coupons") {
      const starts = url.searchParams.get("startsAt");
      const time = starts ? Date.parse(starts) : Date.now();
      if (!Number.isFinite(time)) throw new Error("Choose a valid campaign start date.");
      const result = resource === "/coupons"
        ? await db.rpc(registered ? "hommio_sn_coupons" : "hommio_audience_coupons", { ...scope, p_at: new Date(Math.max(time, Date.now())).toISOString() })
        : await db.rpc(resource === "/saved" ? "hommio_audience_templates" : "hommio_audience_catalog", scope);
      if (result.error) throw result.error;
      json(res, 200, result.data);
      return;
    }
  }
  if (req.method === "POST" && ["/preview", "/review", "/saved"].includes(resource)) {
    if (resource === "/saved") await assertRequestCanWriteConfig(req, res);
    const body = await readJsonBody<Record<string, unknown>>(req, 64_000);
    const result = resource === "/preview"
      ? await db.rpc(registered ? "hommio_sn_preview" : "hommio_audience_preview", { ...scope, p_groups: body.groups })
      : resource === "/review"
        ? await db.rpc("hommio_audience_review_summary", { ...scope, p_data: body })
        : await db.rpc("hommio_audience_save_template", { ...scope, p_template: body });
    if (result.error) throw result.error;
    json(res, 200, result.data);
    return;
  }
  errorJson(res, 405, "Method not allowed");
}

export async function handleLiveCampaigns(req: IncomingMessage, res: ServerResponse, pathname: string, url: URL, customerId: number) {
  const channel = url.searchParams.get("channel") === "amazon" ? "amazon" : "dtc";
  const db = getSupabase();
  let finishAttempt: Awaited<ReturnType<typeof setupAttempt>> = null;
  try {
    if (pathname === audienceEndpoint || pathname.startsWith(audienceEndpoint + "/")) {
      await handleAudience(req, res, pathname, url, customerId, channel);
    } else if (req.method === "POST" && pathname === endpoint + "/experience-preview") {
      await openExperiencePreview(req, res, customerId, channel);
    } else if (req.method === "GET" && pathname === endpoint) {
      const id = url.searchParams.get("id");
      if (id !== null && !isUuid(id)) {
        errorJson(res, 400, "Choose a valid Campaign.");
        return;
      }
      const scope = {p_customer:customerId,p_channel:channel};
      const {data,error} = id ? await db.rpc("hommio_campaign_editor_rows",{...scope,p_id:id})
        : await db.rpc("hommio_campaign_v11_list",scope);
      if (error) throw error;
      json(res, 200, {channel, campaigns:data ?? [], ...(id && {detailId:id})});
    } else if (req.method === "GET" && pathname === endpoint+"/banner-page") {
      const productId = url.searchParams.get("productId");
      if (!productId || !isUuid(productId)) {
        errorJson(res, 400, "Choose a valid Banner product.");
        return;
      }
      const result = await readCatalogProductDestination(customerId, channel, productId);
      const product = result?.product;
      json(res, 200, {page: product && (channel === "dtc" || product.url) ? {title:product.title,url:product.url} : null});
    } else if (req.method === "GET" && pathname === endpoint+"/counts") {
      const {data, error} = await db.rpc("hommio_campaign_v11_counts", {p_customer:customerId,p_channel:channel});
      if (error) throw error;
      json(res, 200, {channel, counts:data ?? {}});
    } else if (req.method === "GET" && pathname === endpoint+"/editor") {
      json(res, 200, await campaignOptions(customerId, channel));
    } else if (req.method === "POST" && pathname === endpoint+"/preview") {
      await preview(req, res, customerId, channel);
    } else if (req.method === "GET" && pathname === endpoint+"/banner-products") {
      const products = await listActiveCatalogProducts(customerId, channel, undefined, channel === "dtc");
      json(res, 200, { products: products.map(product => ({
        id: product.id, title: product.title, image_url: product.image_url,
        ...("shopify_pack_size" in product && Number.isInteger(product.shopify_pack_size) && {packSize: product.shopify_pack_size}), ...(channel === "amazon" && {hasPurchaseUrl: Boolean(publicUrl(product.url))}),
      })) });
    } else if (req.method === "POST" && pathname === endpoint+"/banner") {
      await assertRequestCanWriteConfig(req, res);
      const body = await readJsonBody<Record<string,unknown>>(req, Math.ceil(maxBannerUploadBytes * 4 / 3) + 2048);
      if (body.source === "creative-ai") {
        if (typeof body.productId !== "string" || !isUuid(body.productId)) {
          errorJson(res, 400, "Choose a valid Banner product.");
          return;
        }
        json(res, 200, await generateProductCreative(body.productId, channel, customerId));
      } else {
        json(res, 200, await prepareCampaignBanner(body, channel, customerId));
      }
    } else if (req.method === "POST" && pathname === endpoint) {
      await assertRequestCanWriteConfig(req, res);
      const body = await readJsonBody<Record<string,unknown>>(req, 64_000);
      if (typeof body.action !== "string" || !["draft","publish","pause","resume","end"].includes(body.action) ||
          (body.id != null && (typeof body.id !== "string" || !isUuid(body.id) || !Number.isSafeInteger(body.revision)))) {
        errorJson(res, 400, "Check the campaign action and revision.");
        return;
      }
      const payload = body.data as Record<string, unknown> | undefined;
      const changesConfiguration = body.action === "draft" || body.action === "publish";
      const priority = payload?.priority;
      if (changesConfiguration && (typeof priority !== "number" || !Number.isInteger(priority) || priority < 1 || priority > MAX_BANNER_POSITIONS)) {
        errorJson(res, 400, "Choose a priority from 1 to " + MAX_BANNER_POSITIONS + ".");
        return;
      }
      const banner = payload?.banner as Record<string, unknown> | undefined;
      if (changesConfiguration && banner?.ctaLabel != null) {
        const label = banner.ctaLabel;
        if (typeof label !== "string" || label.trim().length > 80) {
          errorJson(res, 400, "Enter up to 80 characters for Click to action.");
          return;
        }
        banner.ctaLabel = label.trim() || "Shop now";
      }
      if (body.action === "publish") await checkActivityLinks(customerId, channel, payload);
      if (body.action === "publish" && req.headers?.["x-setup-context"]) finishAttempt = await setupAttempt(req, res, customerId, channel, "publish");
      if (finishAttempt) await assertGuidedBatchTargets(customerId, channel, payload);
      const grouped = changesConfiguration && payload?.audienceMode === "groups";
      const { data, error } = await db.rpc(grouped ? (payload?.audienceVersion === "sn-v1" ? "hommio_change_sn_campaign" : "hommio_change_group_campaign") : "hommio_change_campaign", {
        p_customer:customerId,p_channel:channel,p_action:body.action,p_id:body.id??null,p_revision:body.revision??null,p_data:body.data??{},
      });
      if (error) throw error;
      await finishAttempt?.("succeeded");
      json(res, 200, data);
    } else {
      errorJson(res, 405, "Method not allowed");
    }
  } catch (error) {
    await finishAttempt?.("failed").catch(() => {});
    const code = error && typeof error === "object" && "code" in error ? error.code : null;
    if (error instanceof AuthError) errorJson(res, error.statusCode, error.message);
    else if (code === "P0002") errorJson(res, 404, "Campaign not found in this channel.");
    else if (code === "55000") errorJson(res, 409, toErrorMessage(error, "The campaign changed."));
    else if (["22023","P0001"].includes(String(code))) errorJson(res, 400, toErrorMessage(error, "Check the campaign configuration."));
    else if (["22P02","22007","23514"].includes(String(code))) errorJson(res, 400, "Check the campaign configuration.");
    else if (code === "PGRST202") errorJson(res, 503, pathname.startsWith(audienceEndpoint)
      ? "Audience Builder requires the database update." : "Campaigns requires the database update.");
    else if (error instanceof Error) errorJson(res, 400, error.message);
    else errorJson(res, 503, "Could not load or save the campaign.");
  }
}
