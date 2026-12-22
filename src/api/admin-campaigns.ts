import { allowPublishing } from "./campaign-publishing.js";
import { bindMembershipPremises } from "./membership-premises.js";
import { loadDimensionLibrary } from "./dimension-library.js";
import { loadQuikrLibrary, storeQuikrDocument } from "./quikr-library.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { handleLiveCampaigns } from "./admin-campaigns-live.js";
import { audienceOptions, listCampaigns, saveCampaign } from "../brand-console/admin-campaigns.js";
import type { Channel } from "../hommio/brand-console.js";
import { AuthError } from "../lib/auth/errors.js";
import { freshWorkspace, loadCampaigns, loadAudienceBatches, loadPromotions, loadSurveys, persistCampaign, readProducts } from "./brand-store.js";
import { getSupabase } from "../clients/supabase.client.js";
import { listCouponCatalog } from "../repositories/hommio-coupon.repo.js";
import { applyCouponCatalog } from "../brand-console/workflows.js";
import { isUuid, saveCampaignRow } from "../repositories/hommio-brand.repo.js";
import { generateCampaignBanner, maxBannerUploadBytes, prepareCampaignBanner } from "../services/campaign-banner.service.js";
import { errorJson, json, readJsonBody, toErrorMessage } from "./http.js";
import { getRequestCustomerId } from "./tenant-context.js";
import { listCampaignProducts } from "../repositories/hommio-brand.repo.js";

function channelOf(value: unknown): Channel {
  return value === "amazon" ? "amazon" : "dtc";
}

export async function handleAdminCampaignsApi(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  url: URL,
): Promise<boolean> {
  if (!pathname.startsWith("/api/admin/campaigns")) return false;
  const live = url.searchParams.get("view") === "live";
  if (live) res.setHeader("Cache-Control", "private, no-store");

  let customerId: number;
  try {
    customerId = await getRequestCustomerId(req, res);
  } catch (error) {
    const status = error instanceof AuthError ? error.statusCode : 401;
    errorJson(res, status, toErrorMessage(error, "Unauthorized"));
    return true;
  }

  if (live) {
    await handleLiveCampaigns(req, res, pathname, url, customerId);
    return true;
  }

  try {
    if (req.method === "GET" && pathname === "/api/admin/campaigns") {
      const channel = channelOf(url.searchParams.get("channel"));
      const workspace = await freshWorkspace(customerId, loadCampaigns);
      json(res, 200, { channel, campaigns: listCampaigns(workspace, channel, { includeDrafts: true }) });
      return true;
    }
    if (req.method === "POST" && pathname === "/api/admin/campaigns/banner") {
      const body = await readJsonBody<Record<string, unknown>>(req, Math.ceil(maxBannerUploadBytes * 4 / 3) + 2048);
      const channel = channelOf(body.channel);
      if (body.source === "upload" || body.source === "ai") {
        json(res, 200, await prepareCampaignBanner(body, channel, customerId));
        return true;
      }
      const products = await readProducts(customerId);
      json(res, 200, await generateCampaignBanner(products, channel, body.productIds, customerId));
      return true;
    }
    const editor = req.method === "GET" && pathname === "/api/admin/campaigns/editor";
    const publish = req.method === "POST" && pathname === "/api/admin/campaigns";
    if (!editor && !publish) {
      errorJson(res, 404, "Not found");
      return true;
    }
    const body = publish ? await readJsonBody<Record<string, unknown>>(req) : {};
    const channel = channelOf(editor ? url.searchParams.get("channel") : body.channel);
    if (publish && body.action === "save-draft") {
      if (typeof body.name !== "string" || !body.name.trim()) throw new Error("Campaign needs a name");
      const workspace = await freshWorkspace(customerId, loadCampaigns);
      const existing = typeof body.id === "string" && body.id ? listCampaigns(workspace, channel).find(item => item.id === body.id) : null;
      if (body.id && !existing) throw new Error("Campaign is not on this channel");
      const now = new Date().toISOString();
      const stored = await saveCampaignRow(customerId, {
        id: existing?.id ?? "", channel, name: body.name.trim(), startsAt: existing?.startsAt ?? now,
        endsAt: existing?.endsAt ?? now, priority: existing?.priority, status: existing?.status ?? "draft", audience: [], blocks: [], draft: body,
      });
      json(res, 200, { channel, campaign: stored });
      return true;
    }
    if (publish && channel === "dtc" && !await allowPublishing(res, customerId)) return true;
    const rewardBlock = Array.isArray(body.blocks) ? body.blocks.find(block => block?.block_type === "survey_coupon_reward") : null;
    const surveyIds = rewardBlock && isUuid(rewardBlock.payload?.surveyId) ? [rewardBlock.payload.surveyId as string] : [];
    const [workspace, products, coupons, issuance, surveys] = await Promise.all([
      editor ? freshWorkspace(customerId, loadAudienceBatches, loadDimensionLibrary, bindMembershipPremises, loadPromotions) :
        freshWorkspace(customerId, loadAudienceBatches, loadDimensionLibrary, bindMembershipPremises, loadPromotions, loadCampaigns,
          (workspace, id) => loadSurveys(workspace, id, { ids: surveyIds })),
      editor ? Promise.resolve([]) : readProducts(customerId), listCouponCatalog(customerId),
      getSupabase().from("fc_coupon_campaign").select("campaign_id, shopify_discount_node_id").eq("customer_id", customerId).eq("status", "active"),
      editor ? getSupabase().from("hommio_survey").select("id, title").eq("customer_id", customerId).eq("channel", channel) : null,
    ]);
    if (issuance.error) throw new Error(issuance.error.message);
    const issuableIds = new Set(issuance.data?.map(row => row.campaign_id));
    const issuableNodes = new Set(issuance.data?.map(row => row.shopify_discount_node_id));
    const canIssue = (coupon: (typeof coupons)[number]) => coupon.source === "shopify" && coupon.enabled &&
      coupon.claimLimit !== 0 && (coupon.campaignId ? issuableIds.has(coupon.campaignId) : issuableNodes.has(coupon.externalId));
    workspace.products = products;
    applyCouponCatalog(workspace, coupons);
    if (editor) {
      if (surveys?.error) throw new Error(surveys.error.message);
      const options = audienceOptions(workspace, channel);
      json(res, 200, { ...options,
        products: await listCampaignProducts(customerId, channel),
        surveys: surveys?.data ?? [],
        rewardCoupons: coupons.filter(coupon => coupon.channel === channel && canIssue(coupon)).map(({ id, title }) => ({ id, title })),
      });
      return true;
    }
    if (publish) {
      if (Array.isArray(body.blocks)) {
        if (rewardBlock) {
          const coupon = coupons.find(item => item.id === rewardBlock.payload?.couponId && item.channel === channel);
          if (!coupon || !canIssue(coupon)) throw new Error("Choose a coupon backed by an active issuing catalog");
        }
        const banner = body.blocks.find(block => block?.block_type === "banner");
        if (banner) {
          const asset = await getSupabase().from("hommio_campaign_banner_asset").select("product_ids, alt").eq("customer_id", customerId)
            .eq("channel", channel).eq("image_url", banner.payload?.imageUrl ?? "").maybeSingle();
          if (asset.error) throw new Error(asset.error.message);
          if (!asset.data || JSON.stringify(asset.data.product_ids) !== JSON.stringify(banner.payload?.productIds)) throw new Error("Upload or generate a Banner image for this channel before publishing");
          banner.payload.alt = asset.data.alt;
        }
      }
      const campaign = saveCampaign(workspace, channel, body);
      const stored = await persistCampaign(customerId, workspace, campaign);
      if (!isUuid(stored.id)) throw new Error("Campaign was not stored");
      try {
        await loadQuikrLibrary(workspace, customerId);
        await storeQuikrDocument(workspace, customerId, channel);
        json(res, 200, { channel, campaign: stored });
      } catch (error) {
        console.error("Campaign published, but Quikr could not be refreshed", { customerId, campaignId: stored.id, error: toErrorMessage(error, "Read failed") });
        json(res, 200, { channel, campaign: stored, warning: "Campaign published. Quikr refresh is pending." });
      }
      return true;
    }
    errorJson(res, 404, "Not found");
    return true;
  } catch (error) {
    errorJson(res, 400, toErrorMessage(error, "Request failed"));
    return true;
  }
}
