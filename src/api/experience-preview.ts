import { readBrandDisplayName } from "../repositories/brand-identity.repo.js";
import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { MAX_BANNER_POSITIONS, type Channel } from "../hommio/brand-console.js";
import { isUuid, listCampaignProducts } from "../repositories/hommio-brand.repo.js";
import { recipeLibrary } from "../repositories/hommio-recipes.repo.js";
import { readCommunityAvailability } from "../repositories/community-availability.repo.js";
import { cardMediaUrl, publicUrl } from "./card-outbound.js";
import { registeredQuikrMenu } from "./card-quikr-shortcuts.js";
import { errorJson, json, readJsonBody } from "./http.js";
import { cardContext, consumerOrigin, type CardContext } from "./registered-card.js";
import { getRequestCustomerId } from "./tenant-context.js";
import { bannerImageUrl, hasCampaignBanner, includeBrandDefault, resolveDefaultBanner } from "./for-you-data.js";

const prefix = "PREVIEW-HUB-";
const lifetime = 5 * 60 * 1000;
export const newPreviewCardId = () => prefix + randomUUID().toUpperCase();
export const previewCardLifetime = lifetime;
const limit = 128;
type Row = Record<string, unknown>;
type Preview = {
  customerId: number;
  channel: Channel;
  card?: CardContext;
  home: { banners: Row[]; products: Row[] };
  expires: number;
};
const previews = new Map<string, Preview>();
const text = (value: unknown) => typeof value === "string" ? value.trim().slice(0, 240) : "";
const row = (value: unknown): Row => value && typeof value === "object" && !Array.isArray(value) ? value as Row : {};

function homeView(model: Row): Preview["home"] {
  return {
    banners: (Array.isArray(model.banners) ? model.banners : []).slice(0, MAX_BANNER_POSITIONS).map(value => {
      const banner = row(value);
      return {
        title: text(banner.title), imageUrl: bannerImageUrl(banner.imageUrl) ?? cardMediaUrl(banner.imageUrl), alt: text(banner.alt),
        ctaLabel: text(banner.ctaLabel), detail: text(banner.detail), detailCaption: text(banner.detailCaption),
        background: /^#[0-9a-f]{6}$/i.test(text(banner.background)) ? banner.background : null, url: null,
      };
    }),
    products: (Array.isArray(model.products) ? model.products : []).slice(0, 60).map(value => {
      const product = row(value);
      return { id: text(product.id), title: text(product.title), price: text(product.price), imageUrl: cardMediaUrl(product.imageUrl), url: null };
    }),
  };
}

async function representative(customerId: number, channel: Channel, input: Row): Promise<CardContext | null> {
  const db = getSupabase();
  const findCard = async (sn: string) => {
    const card = await cardContext(sn);
    return card && Number(card.customer_id) === customerId && card.channel === channel &&
      (input.mode !== "batch" || card.box_id === input.batchId) ? card : null;
  };
  const scan = async (read: (offset: number, end: number) => Promise<string[]>) => {
    const pageSize = 20;
    for (let offset = 0; ; offset += pageSize) {
      const serials = await read(offset, offset + pageSize - 1);
      // An assignment can outlive a card's registration or channel.
      for (const sn of serials) {
        const card = await findCard(sn);
        if (card) return card;
      }
      if (serials.length < pageSize) return null;
    }
  };
  const { batchId, campaignId, groupId } = input;
  if (input.mode === "batch" && typeof batchId === "string" && isUuid(batchId)) {
    return scan(async (offset, end) => {
      const { data, error } = await db.from("hommio_card").select("sn").eq("customer_id", customerId)
        .eq("box_id", batchId).order("sn").range(offset, end);
      if (error) throw error;
      return (data ?? []).map(item => item.sn);
    });
  }
  if (typeof campaignId === "string" && isUuid(campaignId) && typeof groupId === "string" && isUuid(groupId)) {
    const { data: campaign, error } = await db.from("hommio_campaign")
      .select("audience_summary,audience_groups,starts_at,ends_at").eq("customer_id", customerId)
      .eq("channel", channel).eq("id", campaignId).eq("status", "published").maybeSingle();
    if (error) throw error;
    const cutoff = campaign?.audience_summary?.previewedAt;
    const now = Date.now();
    if (!campaign || !cutoff || !Array.isArray(campaign.audience_groups) ||
        !campaign.audience_groups.some(group => group.id === groupId) ||
        now < Date.parse(campaign.starts_at) || now > Date.parse(campaign.ends_at)) return null;
    return scan(async (offset, end) => {
      const result = await db.from("hommio_audience_assignment")
        .select("household:hommio_audience_household!inner(sn)").eq("customer_id", customerId)
        .eq("channel", channel).eq("campaign_id", campaignId).eq("group_id", groupId)
        .eq("household.environment", "production").is("household.revoked_at", null)
        .lte("household.eligible_since", cutoff).order("household_id").range(offset, end)
        .returns<{ household: { sn: string } }[]>();
      if (result.error) throw result.error;
      return (result.data ?? []).map(item => item.household.sn);
    });
  }
  return null;
}

export async function openExperiencePreview(req: IncomingMessage, res: ServerResponse, customerId: number, channel: Channel) {
  const input = await readJsonBody<Row>(req, 32_000);
  const mode = input.mode;
  if (mode !== "audience" && mode !== "batch" && mode !== "draft" && mode !== "community" && mode !== "identity") {
    errorJson(res, 400, "Choose a preview source.");
    return;
  }
  const needsCard = mode === "audience" || mode === "batch";
  const card = needsCard ? await representative(customerId, channel, input) : null;
  if (needsCard && !card) {
    errorJson(res, 404, mode === "audience" ? "This audience has no eligible households to preview in the current banner schedule." : "No matching experience in this brand and channel.");
    return;
  }
  let home = homeView({ banners: input.banner && mode === "draft" ? [input.banner] : [], products: mode === "draft" ? input.products : [] });
  if (card) {
    const { data, error } = await getSupabase().rpc("hommio_home", { p_sn: card.sn });
    if (error) throw error;
    if (!data || Number(card.customer_id) !== customerId || data.channel !== channel) {
      errorJson(res, 404, "This registered card is unavailable for preview.");
      return;
    }
    const matched = hasCampaignBanner(data);
    if (!matched || includeBrandDefault(data.banners)) {
      const banner = await resolveDefaultBanner(customerId, channel, data.campaignIds?.length ? [] : data.banners);
      data.banners = [...(matched ? data.banners : []), { ...banner, title: banner.title || "" }];
    }
    home = homeView(data);
  } else if (mode === "identity") {
    const products = await listCampaignProducts(customerId, channel, true);
    home = homeView({ products: products.map(product => ({ ...product, imageUrl: "image_url" in product ? product.image_url : null })) });
  }
  const now = Date.now();
  for (const [key, preview] of previews) if (preview.expires <= now) previews.delete(key);
  if (previews.size >= limit) previews.delete(previews.keys().next().value!);
  const sn = newPreviewCardId();
  previews.set(sn, { customerId, channel, card: card ?? undefined, home, expires: now + lifetime });
  let origin: string | undefined;
  try { origin = consumerOrigin(); } catch { /* The host can report a missing consumer origin. */ }
  json(res, 200, { path: "/p/" + sn + (mode === "community" ? "/community" : ""), origin });
}

export async function serveExperiencePreview(req: IncomingMessage, res: ServerResponse, sn: string, action: string) {
  if (!sn.startsWith(prefix)) return false;
  const preview = previews.get(sn);
  const customerId = preview && preview.expires > Date.now()
    ? await getRequestCustomerId(req, res).catch(() => null) : null;
  if (!preview || customerId !== preview.customerId) {
    errorJson(res, 404, "This preview expired or is unavailable.");
    return true;
  }
  const { channel, card, home } = preview;
  const brandRead = req.method === "GET" && ["home","records","quikr","shopping","community"].includes(action)
    ? readBrandDisplayName(customerId) : Promise.resolve("Brand");
  if (action === "events" && req.method === "POST") {
    res.writeHead(204);
    res.end();
  } else if (req.method !== "GET") errorJson(res, 403, "This preview is read only.");
  else if (action === "home") {
    const [brand, communityAvailable] = await Promise.all([brandRead, readCommunityAvailability(customerId, channel)]);
    json(res, 200, { sn, brand, channel, ...home, communityAvailable });
  }
  else if (action === "me") json(res, 200, { connected: false, canConnect: false });
  else if (action === "records") {
    const [brand, communityAvailable] = await Promise.all([brandRead, readCommunityAvailability(customerId, channel)]);
    json(res, 200, { sn, brand, channel, communityAvailable, points: 0, coupons: [], offers: [] });
  }
  else if (action === "earn-surveys") json(res, 200, { surveys: [] });
  else if (action === "quikr") {
    const [menu, communityAvailable, brand] = await Promise.all([card && registeredQuikrMenu(card.sn), readCommunityAvailability(customerId, channel), brandRead]);
    json(res, 200, { sn, brand, channel, communityAvailable, shortcuts: (menu?.shortcuts ?? []).map(({ id, label }) => ({ id, label })) });
  } else if (action === "shopping") {
    const [recipes, communityAvailable, brand] = await Promise.all([recipeLibrary(customerId, channel, false), readCommunityAvailability(customerId, channel), brandRead]);
    json(res, 200, { sn, brand, channel, communityAvailable, items: [], recommendations: [], recipes: (recipes ?? []).map(recipe => ({ ...recipe,
      ingredients: recipe.ingredients.map(ingredient => ({ ...ingredient, product: ingredient.product && { ...ingredient.product, url: null } })),
    })) });
  } else if (action === "community") {
    const [posts, brand] = await Promise.all([readPreviewCommunity(customerId, channel), brandRead]);
    json(res, 200, { sn, brand, channel, communityAvailable: posts.length > 0, posts });
  } else errorJson(res, 404, "This section is unavailable in the preview.");
  return true;
}

export async function readPreviewCommunity(customerId: number, channel: Channel) {
  const db = getSupabase();
  const fields = "id,title,body,author,source,image_url,posted_at,rating,topics,product_id,product_title,product_image,product_price";
  const readPosts = <Columns extends string>(columns: Columns) => db.from("hommio_visible_community_post").select(columns)
    .eq("customer_id", customerId).eq("channel", channel).order("posted_at", { ascending: false, nullsFirst: false }).order("id").limit(100);
  const profile = channel === "dtc" ? await readPosts(`${fields},author_display_name,author_avatar_url` as const) : null;
  const { data, error } = !profile || profile.error?.code === "42703" ? await readPosts(fields) : profile;
  if (error) throw error;
  return (data ?? []).map(post => ({ id: post.id, title: post.title, body: post.body, author: post.author, source: post.source,
    authorDisplayName: "author_display_name" in post ? text(post.author_display_name) || null : null,
    authorAvatarUrl: publicUrl("author_avatar_url" in post ? post.author_avatar_url : null),
    imageUrl: cardMediaUrl(post.image_url), time: post.posted_at, rating: post.rating, tags: post.topics ?? [], saved: false,
    product: { id: post.product_id, title: post.product_title, price: post.product_price, imageUrl: cardMediaUrl(post.product_image), url: null },
  }));
}
