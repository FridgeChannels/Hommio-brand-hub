import {readSharedAudiences} from "../repositories/shared-audiences.js";
import { allowPublishing } from "./campaign-publishing.js";
import { intelligenceEnvironment } from "./intelligence-pilot.js";
import { campaignReader } from "../klaviyo/banner-source.js";
import {bannerAI, reviewResults} from "../services/banner-ai.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { MAX_BANNER_POSITIONS, type Channel } from "../hommio/brand-console.js";
import { AuthError } from "../lib/auth/errors.js";
import { isUuid, listActiveCatalogProducts, listCampaignProducts } from "../repositories/hommio-brand.repo.js";
import { listCouponCatalog } from "../repositories/hommio-coupon.repo.js";
import { generateProductCreative, maxBannerUploadBytes, prepareCampaignBanner } from "../services/campaign-banner.service.js";
import { cardOutbound, cardOutboundPolicy, publicUrl } from "./card-outbound.js";
import { activeShopDomain, destinationIssue } from "./purchase-destination.js";
import { readCatalogProductDestination } from "./catalog-product-destination.js";
import { errorJson, json, readJsonBody, toErrorMessage } from "./http.js";
import { cardContext, consumerOrigin } from "./registered-card.js";
import { assertGuidedBatchTargets, setupAttempt } from "./setup-checklist-live.js";
import { assertRequestCanWriteConfig } from "./tenant-context.js";
import { openExperiencePreview } from "./experience-preview.js";
import { defaultBannerForChannel, readDefaultBanner, readDefaultDraft, readWorkspaceDefault, replaceDefaultBanner, saveDefaultCreative, saveDefaultDraft } from "../repositories/default-banner.repo.js";
import { bannerImageUrl, hasCampaignBanner, includeBrandDefault, resolveDefaultBanner } from "./for-you-data.js";

const endpoint = "/api/admin/campaigns";
const audienceEndpoint = endpoint + "/audience";
const audienceNameTaken = "banner_audience_name_taken";

function audienceNameConflict(res: ServerResponse, groupId: unknown) {
  json(res, 409, { error: "This audience name is already in use. Enter a different name.",
    code: audienceNameTaken, audienceGroupId: typeof groupId === "string" ? groupId : null });
}

function namedGroups(value: unknown): { id?: unknown; audienceId?: string; key: string }[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap(group => {
    const key = typeof group?.name === "string" ? group.name.trim().toLowerCase() : "";
    return key ? [{ id: group.id, audienceId: group.audienceId, key }] : [];
  });
}

async function conflictingAudienceName(customerId: number, channel: Channel, id: unknown, payload?: Record<string, unknown>) {
  const groups = namedGroups(payload?.audienceGroups);
  if (payload?.audienceMode !== "groups" || !groups.length) return;
  const columns = "id,creation_key,status,draft_groups:draft_payload->audienceGroups,sn_groups";
  const query = (includeLegacy: boolean) => getSupabase().from("hommio_campaign")
    .select(includeLegacy ? columns + ",audience_groups" : columns)
    .eq("customer_id", customerId).eq("channel", channel)
    .returns<{id:string; creation_key:string|null; status:string; draft_groups:unknown; sn_groups:unknown; audience_groups?:unknown}[]>();
  let result = await query(true);
  if (result.error?.code === "42703" && result.error.message.includes("audience_groups")) result = await query(false);
  if (result.error) throw result.error;

  const names = new Map<string, Set<string | undefined>>();
  const savedNames = new Map<unknown, string>();
  const campaignId = typeof id === "string" ? id.toLowerCase() : null;
  const creationKey = typeof payload.creationKey === "string" ? payload.creationKey.toLowerCase() : null;
  for (const row of result.data ?? []) {
    if (!campaignId && creationKey && row.creation_key === creationKey) return;
    if (row.id === campaignId) {
      if (row.status === "published" || row.status === "paused" || (row.status === "ended" && payload?.editEnded === true)) {
        for (const group of namedGroups(row.sn_groups ?? row.audience_groups)) {
          if (typeof group.id === "string" && group.id) savedNames.set(group.id, group.key);
        }
      }
      continue;
    }
    for (const savedGroups of [row.draft_groups, row.sn_groups, row.audience_groups]) {
      for (const group of namedGroups(savedGroups)) {
        const identities = names.get(group.key) ?? new Set();
        identities.add(group.audienceId);
        names.set(group.key, identities);
      }
    }
  }
  const incoming = new Set<string>();
  for (const group of groups) {
    const occupied = names.get(group.key);
    const sameAudience = group.audienceId && occupied?.size === 1 && occupied.has(group.audienceId);
    if (incoming.has(group.key) || (occupied && !sameAudience && savedNames.get(group.id) !== group.key)) return group;
    incoming.add(group.key);
  }
}

async function checkBannerDestinations(customerId: number, channel: Channel, payload?: Record<string, unknown>) {
  const groups = Array.isArray(payload?.audienceGroups) ? payload.audienceGroups : [];
  const targets = [payload?.banner, ...groups.map(group => group?.experience)];
  const links = new Set<string>();
  const products = new Set<string>();
  for (const target of targets) {
    if (target?.destinationType === "activity") {
      if (!publicUrl(target.url)) throw new AuthError("Enter a valid HTTPS activity link.", 400);
      links.add(target.url);
    } else if (target?.destinationType === "product" && channel === "dtc") {
      if (typeof target.productId !== "string" || !isUuid(target.productId))
        throw new AuthError("Choose an available product before publishing.", 400);
      products.add(target.productId);
    }
  }
  if (!links.size && !products.size) return;
  const card = { customer_id:customerId, channel };
  const [policy, connectedShop] = products.size
    ? await Promise.all([cardOutboundPolicy(card), activeShopDomain(customerId)])
    : [null, null];
  const resolve = policy?.resolve ?? await cardOutbound(card);
  for (const link of links) {
    if (!resolve(link)) throw new AuthError(`This activity link cannot open on a consumer card: ${link}. Check the destination and this channel’s tracking settings.`, 400);
  }
  if (!policy) return;
  const {data:rows, error} = await getSupabase().from("hommio_product").select("id,title,url,external_id,quikr_source")
    .eq("customer_id", customerId).eq("channel", channel).in("id", [...products])
    .or("status.is.null,status.not.in.(draft,archived,unlisted)");
  if (error) throw new AuthError("Could not verify the catalog. Retry before publishing.", 503);
  const catalog = new Map((rows ?? []).map(row => [row.id, row]));
  for (const id of products) {
    const product = catalog.get(id);
    if (!product) throw new AuthError("Choose an available product in this channel.", 400);
    if (product.external_id?.startsWith("gid://shopify/Product/") &&
        (!connectedShop || (product.quikr_source && !product.quikr_source.startsWith("https://" + connectedShop + "/products/")))) {
      throw new AuthError("This product is not from the connected Shopify store. Sync the catalog and choose another product.", 400);
    }
    const decision = policy.inspect(product.url);
    if (decision.cardUrl) continue;
    // A synced Shopify product may have no stored URL. Use the same lookup as the card.
    if (!product.url && (await readCatalogProductDestination(customerId, channel, id))?.product.url) continue;
    const reason = product.url ? destinationIssue(decision.linkIssue)
      : "No purchase link was found. Check Shopify availability and sync the product again.";
    throw new AuthError(`${product.title || "This product"} cannot open on a consumer card. ${reason}`, 400);
  }
}

async function checkResumedBanner(customerId: number, channel: Channel, id: string) {
  const db = getSupabase();
  const [campaign, heroes] = await Promise.all([
    db.from("hommio_campaign").select("sn_groups").eq("customer_id", customerId).eq("channel", channel)
      .eq("id", id).eq("status", "paused").maybeSingle(),
    db.from("hommio_content_block").select("payload").eq("customer_id", customerId)
      .eq("owner_type", "campaign").eq("owner_id", id).eq("block_type", "hero"),
  ]);
  if (campaign.error || heroes.error) throw new AuthError("Could not verify saved Banner destinations. Try again.", 503);
  if (!campaign.data) throw new AuthError("This paused Banner is unavailable in this channel.", 409);
  const groups = Array.isArray(campaign.data.sn_groups) ? campaign.data.sn_groups : [];
  await checkBannerDestinations(customerId, channel, {
    audienceGroups: [...groups, ...(heroes.data ?? []).map(row => ({experience:row.payload}))],
  });
}

async function saveDefaultBannerCreative(body: Record<string, unknown>, customerId: number, channel: Channel) {
  const { updatedAt, imageUrl, background, ctaLabel, destinationType, productId, url } = body;
  if ((updatedAt !== null && typeof updatedAt !== "string") || typeof imageUrl !== "string" ||
      typeof ctaLabel !== "string" || ctaLabel.trim().length > 80) {
    throw new AuthError("Check the Default Banner image and button text.", 400);
  }
  const chooseImage = async (current: Awaited<ReturnType<typeof readDefaultBanner>>) => {
    if (imageUrl === current.imageUrl) return current;
    const image = publicUrl(imageUrl);
    if (!image) throw new AuthError("Confirm an uploaded Banner image before saving.", 400);
    const { data, error } = await getSupabase().from("hommio_campaign_banner_asset").select("alt")
      .eq("customer_id", customerId).eq("channel", channel).eq("image_url", image).maybeSingle();
    if (error) throw error;
    if (!data) throw new AuthError("Confirm an uploaded Banner image before saving.", 400);
    return { ...current, imageUrl: image, alt: data.alt,
      background: typeof background === "string" && /^#[0-9a-f]{6}$/i.test(background) ? background : null };
  };
  if (body.action === "draft") {
    if (!["none","product","activity"].includes(String(destinationType)) ||
        (url != null && (typeof url !== "string" || url.length > 2048)) ||
        (productId && (typeof productId !== "string" || !isUuid(productId)))) {
      throw new AuthError("Check the draft destination.", 400);
    }
    const current = await readDefaultBanner(customerId);
    if ((current.updatedAt ?? null) !== updatedAt) throw new AuthError("The live Banner changed. Reopen it before saving a draft.", 409);
    const image = await chooseImage(current);
    return saveDefaultDraft(customerId, channel, {
      updatedAt, imageUrl:image.imageUrl, alt:image.alt, background:image.background,
      ctaLabel, destinationType, url:destinationType === "activity" ? url ?? "" : "",
      productId:destinationType === "product" ? productId : null,
    });
  }
  let destination: Parameters<typeof saveDefaultCreative>[4] = null;
  if (destinationType === "activity") {
    const link = publicUrl(url);
    if (!link) throw new AuthError("Enter a valid HTTPS activity link.", 400);
    destination = { destinationType, url: link };
    await checkBannerDestinations(customerId, channel, { banner: destination });
  } else if (destinationType === "product" && typeof productId === "string" && isUuid(productId)) {
    destination = { destinationType, productId };
    if (channel === "dtc") await checkBannerDestinations(customerId, channel, { banner: destination });
    else {
      const [product] = await listActiveCatalogProducts(customerId, channel, [productId]);
      if (!publicUrl(product?.url)) throw new AuthError("Choose an available product in this channel.", 400);
    }
  } else if (destinationType !== "none") {
    throw new AuthError("Choose a valid Banner destination.", 400);
  }
  return saveDefaultCreative(customerId, channel, updatedAt, ctaLabel.trim() || "Shop now", destination, chooseImage);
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
  removeBannerCouponFields(candidate);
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
  const delivered: Record<string, unknown>[] = delivery.data?.banners ?? [];
  const usesCampaign = hasCampaignBanner({banners:delivered,campaignIds:delivery.data?.campaignIds});
  const previewBanner = (banner: Record<string, unknown>, campaignId: string | null) => ({
    campaignId, ...(banner.includeDefault===true && {includeDefault:true}), title: typeof banner.title === "string" && banner.title ? banner.title : card.brand, imageUrl: bannerImageUrl(banner.imageUrl), alt: banner.alt,
    url: outbound(banner.url), ctaLabel: banner.ctaLabel,
  });
  const fallback = async () => previewBanner(await resolveDefaultBanner(customerId, channel, ids.length ? [] : delivered), null);
  const banners = usesCampaign ? delivered.map((banner, index) => previewBanner(banner,bannerOwners[index] ?? null)) : [await fallback()];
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
          ? [{...previewBanner(banner, candidateId),title:typeof banner.title === "string" && banner.title ? banner.title : String(candidate.name),imageUrl,alt:asset.data.alt,url,ctaLabel:base?.ctaLabel}] : [];
      });
      if (projected.length) projectedBanners = remaining.concat(projected).sort((a,b) =>
        (ranks.get(b.campaignId!) ?? priority) - (ranks.get(a.campaignId!) ?? priority) || a.campaignId!.localeCompare(b.campaignId!));
    } else if (registered && !experiences.length) projectedBanners = ids.length ? remaining : banners;
  }
  if (projectedBanners && !projectedBanners.length) projectedBanners = [await fallback()];
  const needsDefault=includeBrandDefault(banners);
  const projectedDefault=projectedBanners && includeBrandDefault(projectedBanners);
  if(needsDefault||projectedDefault){
    const currentDefault=await fallback();
    if(projectedDefault&&projectedBanners&&projectedBanners!==banners)projectedBanners.push(currentDefault);
    if(needsDefault)banners.push(currentDefault);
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
    const scopeReaders = {
      groups: "hommio_sn_group_editor",
      batches: "hommio_sn_audience_batches",
      estimate: "hommio_banner_audience_options",
    } as const;
    const view = url.searchParams.get("scope");
    const rpc = view === "groups" || view === "batches" || view === "estimate"
      ? scopeReaders[view] : "hommio_sn_catalog";
    const {data,error} = await db.rpc(rpc,scope);
    if (error && error.code !== "PGRST202") {
      errorJson(res, 503, error.code === "57014"
        ? "Loading audience options took too long. Try again." : "Couldn’t load audience options. Try again.");
      return;
    }
    if (error) throw error;
    json(res,200,data);
    return;
  }
  if (req.method === "GET") {
    if (resource === "" || resource === "/saved") {
      if (resource === "/saved") {
        res.setHeader("Cache-Control", "private, no-store");
        if (registered) {
          json(res,200,await readSharedAudiences(customerId,channel));
          return;
        }
      }
      const result = await db.rpc(resource === "/saved" ? "hommio_audience_templates" : "hommio_audience_catalog", scope);
      if (result.error) throw result.error;
      json(res, 200, result.data);
      return;
    }
  }
  if (req.method === "POST" && ["/preview", "/review", "/saved"].includes(resource)) {
    if (resource === "/saved") {
      await assertRequestCanWriteConfig(req, res);
      if (registered && (req.headers["sec-fetch-site"] === "cross-site" || req.headers["content-type"]?.split(";")[0] !== "application/json"))
        throw new AuthError("Same-origin JSON request required.", 403);
    }
    const body = await readJsonBody<Record<string, unknown>>(req, 64_000);
    if (resource === "/review") removeBannerCouponFields(body);
    if (resource === "/preview") removeBannerCouponFields({audienceGroups:body.groups});
    if (resource === "/preview" && registered && url.searchParams.get("mode") === "estimate") {
      const snapshot = body.snapshot;
      if (snapshot != null && (typeof snapshot !== "number" || !Number.isInteger(snapshot) || snapshot < 1 || snapshot > 2147483647)) {
        errorJson(res, 400, "Invalid audience estimate version.");
        return;
      }
      const { data, error } = await db.rpc("hommio_banner_audience_estimate",
        { ...scope, p_groups: body.groups, p_snapshot: snapshot ?? null });
      if (error) throw error;
      res.setHeader("Cache-Control", "private, no-store");
      json(res, 200, data);
      return;
    }
    const result = resource === "/preview"
      ? await db.rpc(registered ? "hommio_sn_preview" : "hommio_audience_preview", { ...scope, p_groups: body.groups })
      : resource === "/review"
        ? await db.rpc("hommio_audience_review_summary", { ...scope, p_data: body })
        : await db.rpc(registered ? "hommio_banner_save_audience" : "hommio_audience_save_template", { ...scope, p_template: body });
    if (result.error) throw result.error;
    json(res, 200, result.data);
    return;
  }
  errorJson(res, 405, "Method not allowed");
}

// Only strip the retired group fields. Survey rewards have their own couponId.
function removeBannerCouponFields(payload: unknown) {
  if (!payload || typeof payload !== "object" || !("audienceGroups" in payload) || !Array.isArray(payload.audienceGroups)) return;
  for (const group of payload.audienceGroups) {
    const experience = group?.experience;
    if (experience && typeof experience === "object") {
      delete experience.couponId;
      delete experience.couponTitle;
      delete experience.couponCaption;
    }
  }
}

async function reviewBannerDraft(customer: number, channel: Channel, input: Record<string, unknown>) {
  const db = getSupabase();
  const payload = input.data as Record<string, unknown>;
  if (!Array.isArray(payload?.audienceGroups) || !payload.ai || typeof input.id !== "string" || !isUuid(input.id)) {
    throw new AuthError("Choose a saved AI draft.", 400);
  }
  const start = new Date(String(payload.startsAt)), end = new Date(String(payload.endsAt));
  if (!(end > start && end.getTime() > Date.now())) throw new AuthError("Check the campaign dates.", 400);
  const scope = {p_customer:customer, p_channel:channel};
  removeBannerCouponFields(payload);
  const groups = payload.audienceGroups;
  const banner = payload.banner as Record<string, unknown>;
  const destinations = [banner, ...groups.map(g=>g.experience)];
  const productIds = [...new Set(destinations.filter(d=>d?.destinationType==="product").map(d=>String(d.productId)))];
  const [estimate, products, image, fallback, overlaps, links] = await Promise.all([
    db.rpc("hommio_sn_preview", {...scope,p_groups:groups}),
    listActiveCatalogProducts(customer,channel,productIds.filter(id=>isUuid(id))),
    db.from("hommio_campaign_banner_asset").select("image_url").eq("customer_id",customer)
      .eq("channel",channel).eq("image_url",banner.imageUrl).maybeSingle(),
    readDefaultBanner(customer),
    db.from("hommio_campaign").select("id",{count:"exact",head:true}).eq("customer_id",customer)
      .eq("channel",channel).eq("status","published").neq("id",input.id)
      .lt("starts_at",end.toISOString()).gt("ends_at",start.toISOString()),
    checkBannerDestinations(customer,channel,payload).then(()=>true,()=>false)
  ]);
  if(image.error||overlaps.error) throw new AuthError("Unable to verify this draft. Retry the checks.",503);
  const valid = links && destinations.every(d=>d?.destinationType==="product"
    ? products.some(p=>p.id===d.productId && (channel==="dtc" || publicUrl(p.url)))
    : d?.destinationType==="activity" && publicUrl(d.url));
  return {checks:reviewResults({
    reach:estimate.error?null:estimate.data?.unique??null, products:valid, asset:Boolean(image.data),
    placement:Boolean(fallback.imageUrl)&&Number(payload.priority)>=1&&Number(payload.priority)<=MAX_BANNER_POSITIONS,
    overlaps:overlaps.count??0
  })};
}

export async function handleLiveCampaigns(req: IncomingMessage, res: ServerResponse, pathname: string, url: URL, customerId: number) {
  const channel = url.searchParams.get("channel") === "amazon" ? "amazon" : "dtc";
  const db = getSupabase();
  let finishAttempt: Awaited<ReturnType<typeof setupAttempt>> = null;
  try {
    if (pathname === endpoint + "/klaviyo-results" && req.method==="GET") {
      if (channel !== "dtc") throw new AuthError("Choose the DTC channel.",400);
      const env = intelligenceEnvironment() ?? "live";
      const result = await db.rpc("hommio_klaviyo_banner_results",{p_customer:customerId,p_env:env});
      if (result.error) throw result.error;
      json(res,200,{versions:result.data});
      return;
    }
    if (pathname === endpoint + "/klaviyo") {
      if (channel !== "dtc") throw new AuthError("Choose the DTC channel.", 400);
      if (req.method !== "GET" && req.method !== "POST") throw new AuthError("Method not allowed.",405);
      if (req.method === "POST") {
        await assertRequestCanWriteConfig(req,res);
        if (req.headers["sec-fetch-site"] === "cross-site" || req.headers["content-type"]?.split(";")[0] !== "application/json")
          throw new AuthError("Same-origin JSON request required.",403);
      }
      const reader = await campaignReader(customerId);
      if (req.method === "GET") json(res,200,{campaigns:await reader.list({withDetails:true})});
      else {
        const {id} = await readJsonBody<{id:string}>(req,1024);
        const source = await reader.source(id);
        const {data,error} = await db.rpc("hommio_import_klaviyo_banner",{p_customer:customerId,p_source:source});
        if (error) throw error;
        json(res,200,data);
      }
      return;
    }
    if (pathname === endpoint+"/ai") {
      if (req.method!=="GET" && req.method!=="POST") throw new AuthError("Method not allowed",405);
      if (req.method==="POST") {
        await assertRequestCanWriteConfig(req,res);
        if (req.headers["sec-fetch-site"]==="cross-site" || req.headers["content-type"]?.split(";")[0]!=="application/json")
          throw new AuthError("Same-origin JSON request required.",403);
      }
      try {
        const body=req.method==="POST"?await readJsonBody<Record<string,unknown>>(req,68_000):undefined;
        if (body?.action==="validate") {
          json(res,200,await reviewBannerDraft(customerId,channel,body));
          return;
        }
        json(res,200,await bannerAI(customerId,channel,body,url.searchParams.has("options"),url.searchParams.get("id")??""));
      } catch(e) {
        if(e instanceof AuthError)throw e;
        errorJson(res,503,"AI preparation unavailable. Your inputs are preserved. Try again later.");
      }
      return;
    }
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
      const view = url.searchParams.get("scope");
      if (!id && view === "priority") {
        // No artwork, audiences or counts are needed to move a banner between levels.
        const {data,error} = await db.from("hommio_campaign")
          .select("id,name,status,revision,priority,startsAt:starts_at,endsAt:ends_at,draftMode:draft_payload->>audienceMode,draftPriority:draft_payload->priority,draftName:draft_payload->>name,generating:draft_payload->ai->generating")
          .eq("customer_id",customerId).eq("channel",channel).neq("status","ended").order("id");
        if (error) throw error;
        json(res,200,{channel,campaigns:(data ?? []).map(({draftMode,draftPriority,draftName,generating,...row})=>({
          ...row, blocks:[], draft:draftMode != null ? {audienceMode:draftMode,priority:draftPriority,name:draftName,
            ...(generating && {ai:{generating:true}})} : null,
        }))});
        return;
      }
      const [{data,error}, defaultBanner] = await Promise.all([
        id ? db.rpc(view === "basic" ? "hommio_campaign_v11_rows" : "hommio_campaign_editor_rows",{...scope,p_id:id}) : db.rpc("hommio_campaign_v11_list",scope),
        !id && url.searchParams.get("scope") === "banner-list" ? readDefaultBanner(customerId).then(banner => defaultBannerForChannel(banner, channel)) : null,
      ]);
      if (error) throw error;
      for (const row of data ?? []) {
        removeBannerCouponFields(row);
        removeBannerCouponFields(row.draft);
      }
      json(res, 200, {channel, campaigns:data ?? [], ...(id && {detailId:id}), ...(defaultBanner && {defaultBanner}), klaviyoImport:channel==="dtc"});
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
    } else if (req.method === "GET" && pathname === endpoint+"/default-banner") {
      const [current, draft] = await Promise.all([
        readWorkspaceDefault(customerId), url.searchParams.get("includeDraft") === "1" ? readDefaultDraft(customerId, channel) : null,
      ]);
      json(res, 200, { defaultBanner: defaultBannerForChannel(current, channel),
        ...(draft && draft.updatedAt === (current.updatedAt ?? null) && {draft}) });
    } else if (req.method === "POST" && pathname === endpoint+"/default-banner") {
      await assertRequestCanWriteConfig(req, res);
      if (req.headers["sec-fetch-site"] === "cross-site" || req.headers["content-type"]?.split(";")[0] !== "application/json") {
        errorJson(res, 403, "Same-origin JSON request required.");
        return;
      }
      const body = await readJsonBody<Record<string,unknown>>(req, Math.ceil(maxBannerUploadBytes * 4 / 3) + 2048);
      if (typeof body?.image === "string" && Object.keys(body).length === 1) {
        const replacement = await prepareCampaignBanner({source:"creative-upload", image:body.image, alt:"Default Banner"}, channel, customerId);
        const banner = await replaceDefaultBanner(customerId, replacement);
        json(res, 200, {defaultBanner: defaultBannerForChannel(banner, channel)});
      } else {
        const saved = await saveDefaultBannerCreative(body ?? {}, customerId, channel);
        json(res, 200, body?.action === "draft" ? {draft:saved} : {defaultBanner:saved});
      }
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
      if (body.action === "priorities") {
        const changes = body.changes;
        if (!Array.isArray(changes) || !changes.length || changes.length > 500 ||
            changes.some(row => typeof row?.id !== "string" || !isUuid(row.id) ||
              !Number.isSafeInteger(row.revision) || row.revision < 0 ||
              !Number.isInteger(row.priority) || row.priority < 1 || row.priority > MAX_BANNER_POSITIONS ||
              !["Draft","Active","Scheduled","Paused"].includes(row.status) ||
              (row.status === "Draft") !== (changes[0].status === "Draft")) ||
            new Set(changes.map(row => row.id.toLowerCase())).size !== changes.length) {
          errorJson(res,400,"Choose distinct banners in the same group and a priority from 1 to 5.");
          return;
        }
        const {data,error} = await db.rpc("hommio_set_banner_priorities", {
          p_customer:customerId, p_channel:channel, p_changes:changes.map(({id,revision,status,priority})=>({id,revision,status,priority})),
        });
        if (error) throw error;
        json(res,200,data);
        return;
      }
      if (typeof body.action !== "string" || !["draft","publish","pause","resume","end"].includes(body.action) ||
          (body.id != null && (typeof body.id !== "string" || !isUuid(body.id) || !Number.isSafeInteger(body.revision)))) {
        errorJson(res, 400, "Check the campaign action and revision.");
        return;
      }
      const payload = body.data as Record<string, unknown> | undefined;
      if (channel === "amazon" && payload?.surveyReward) {
        errorJson(res, 400, "Survey rewards are available only for DTC.");
        return;
      }
      removeBannerCouponFields(payload);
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
          errorJson(res, 400, "Enter up to 80 characters for the button text.");
          return;
        }
        banner.ctaLabel = label.trim() || "Shop now";
      }
      if (changesConfiguration) {
        if (Array.isArray(payload?.audienceGroups) && payload.audienceGroups.some(g=>g?.duplicatePending)) {
          errorJson(res,400,"Save or cancel the audience copy first."); return;
        }
        const conflict = await conflictingAudienceName(customerId, channel, body.id, payload);
        if (conflict) return audienceNameConflict(res, conflict.id);
      }
      if (channel === "dtc" && (body.action === "publish" || body.action === "resume") && !await allowPublishing(res,customerId)) return;
      if (body.action==="publish" && payload?.ai) {
        if (!body.id || payload.audienceVersion!=="sn-v1" || !banner?.imageUrl || !banner.ctaLabel)
          throw new AuthError("Complete the saved Banner before publishing.",400);
        const preview=await db.rpc("hommio_sn_preview",{p_customer:customerId,p_channel:channel,p_groups:payload.audienceGroups});
        if(preview.error||!preview.data?.unique)throw new AuthError("Verify a non-empty audience before publishing.",400);
      }
      if (body.action === "resume" && channel === "dtc" && typeof body.id === "string") await checkResumedBanner(customerId, channel, body.id);
      if (body.action === "publish") await checkBannerDestinations(customerId, channel, payload);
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
    else if (code === "23505" && error && typeof error === "object" && "hint" in error && error.hint === audienceNameTaken) {
      audienceNameConflict(res, "details" in error ? error.details : null);
    }
    else if (code === "P0002") errorJson(res, 404, "Campaign not found in this channel.");
    else if (code === "55000") errorJson(res, 409, toErrorMessage(error, "The campaign changed."));
    else if (["22023","P0001"].includes(String(code))) errorJson(res, 400, toErrorMessage(error, "Check the campaign configuration."));
    else if (["22P02","22007","23514"].includes(String(code))) errorJson(res, 400, "Check the campaign configuration.");
    else if (code === "57014" && req.method === "POST" && pathname === endpoint) {
      errorJson(res, 503, "Saving the banner took too long. Try again.");
    }
    else if (code === "PGRST202") errorJson(res, 503, pathname.startsWith(audienceEndpoint)
      ? "Audience Builder requires the database update." : "Campaigns requires the database update.");
    else if (error instanceof Error) errorJson(res, 400, error.message);
    else errorJson(res, 503, req.method === "GET" ? "Couldn’t load banners. Try again." : "Couldn’t save the banner. Try again.");
  }
}
