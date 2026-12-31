import { MAX_BANNER_POSITIONS, type Channel } from "../hommio/brand-console.js";
import { outboundResolver, publicUrl, type cardOutboundPolicy } from "./card-outbound.js";

import type { BrandAppearance } from "./brand-identity.js";
import { defaultBannerForChannel, platformDefaultBanner, readDefaultBanner } from "../repositories/default-banner.repo.js";
import { storedShopifyPackSize } from "../repositories/shopify-details.js";
import { isUuid, listActiveCatalogProducts } from "../repositories/hommio-brand.repo.js";

export interface ForYouModel {
  brand: string; channel: Channel; storefront?: unknown;
  banners: Record<string, unknown>[]; products: Record<string, unknown>[];
  campaignIds?: string[];
  bannerCampaignIds?: string[];
}

export interface ForYouPresentation {
  appearance?: BrandAppearance | null;
  dtcTag?:string; amazonTag?:string; shopOrigins?:(string|null)[];
  affiliateLinks?:Record<string,string>;
  amazonAutoTags?:import("../services/amazon-tag.js").AmazonAutoTag[];
  amazonOffers?:Record<string,boolean>; storefront?:unknown;
}

export function bannerImageUrl(value: unknown) {
  return value === platformDefaultBanner.imageUrl ? value : publicUrl(value);
}

export function hasCampaignBanner(model: Pick<ForYouModel, "banners" | "campaignIds">) {
  if (!Array.isArray(model.banners)) return false;
  if (!model.campaignIds) return model.banners.length > 0;
  return model.campaignIds.length > 0 && model.banners.some(banner => publicUrl(banner.imageUrl));
}

export function includeBrandDefault(banners: Array<Record<string, unknown>>) {
  return banners.length < MAX_BANNER_POSITIONS && banners.some(banner => banner.includeDefault === true);
}

export function displayPrice(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return null;
  const price = value.trim();
  return /^\d+(?:\.\d+)?$/.test(price) ? "$" + price : price;
}

function knownPack(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : null;
}

function bannerShopOrigins(model: ForYouModel, presentation?: ForYouPresentation) {
  const storefront = model.storefront ?? presentation?.storefront;
  const origin = storefront && typeof storefront === "object" && "origin" in storefront ? publicUrl(storefront.origin) : null;
  return [...(presentation?.shopOrigins ?? []), origin];
}

function catalogBannerFields(banner: Record<string, unknown>, product: { price?: unknown; packSize?: unknown }) {
  const size = knownPack(product.packSize);
  return { ...banner, detail: banner.includeDefault === true && banner.detail ? banner.detail : displayPrice(product.price) ?? banner.detail,
    detailCaption: size ? "Box of " + size : banner.detailCaption };
}

async function bannerCatalog(customerId: number, channel: Channel, ids: string[],
  origins: (string | null)[] | Promise<(string | null)[]>) {
  const [rows, shopOrigins] = await Promise.all([
    listActiveCatalogProducts(customerId, channel, ids, channel === "dtc", true).catch(() => []),
    origins,
  ]);
  return rows.map(row => {
    const source = "quikr_source" in row ? row.quikr_source : null;
    const currentShop = channel === "dtc" && typeof source === "string" &&
      shopOrigins.some(origin => origin && source.startsWith(origin.replace(/\/$/, "") + "/"));
    return { ...row, price: "price" in row ? row.price : null, packSize: currentShop
      ? knownPack("shopify_pack_size" in row ? row.shopify_pack_size : null) ??
        storedShopifyPackSize("quikr_details" in row ? row.quikr_details : null)
      : null };
  });
}

export async function resolveCampaignBannerDetails(customerId: number, model: ForYouModel, presentation?: ForYouPresentation) {
  const featured = new Map(model.products.map(product => [product.id, product]));
  const ids = new Set<string>();
  for (const banner of model.banners.slice(0, MAX_BANNER_POSITIONS)) {
    const id = banner.productId;
    if (banner.destinationType !== "product" || typeof id !== "string" || !isUuid(id)) continue;
    const product = featured.get(id);
    if (!product || (!banner.detailCaption && !knownPack(product.packSize) && model.channel === "dtc")) ids.add(id);
  }
  const catalog = new Map((await bannerCatalog(customerId, model.channel, [...ids], bannerShopOrigins(model, presentation)))
    .map(product => [product.id, product]));
  return model.banners.map(banner => {
    if (banner.destinationType !== "product") return banner;
    const product = catalog.get(banner.productId) ?? featured.get(banner.productId);
    return product ? catalogBannerFields(banner, product) : banner;
  });
}

function productBanner(banner: Record<string, unknown>, product: {
  url: unknown; image_url?: unknown; title?: unknown; price?: unknown; packSize?: unknown;
}) {
  const image = banner.imageUrl === platformDefaultBanner.imageUrl && publicUrl(product.image_url);
  const art = image && typeof product.title === "string" && product.title.trim()
    ? {imageUrl: image, title: product.title, alt: product.title} : {};
  return { ...catalogBannerFields(banner, product), ...art, url: product.url };
}

export async function readPreviewBanner(customerId: number, channel: Channel, banner: Record<string, unknown>,
  outbound: ReturnType<typeof cardOutboundPolicy>) {
  const catalog = banner.destinationType === "product" && typeof banner.productId === "string" && isUuid(banner.productId)
    ? bannerCatalog(customerId, channel, [banner.productId], outbound.then(policy => policy.shopOrigins)) : [];
  const [[product], policy] = await Promise.all([catalog, outbound]);
  const result = product ? productBanner(banner, product) : banner;
  return { ...result, url: policy.resolve(result.url) };
}

function platformStoreLink(presentation: ForYouPresentation) {
  // hommio_for_you_presentation returns the public origin, its owning shop and the active shop.
  const [origin, owner, active] = (presentation.shopOrigins ?? []).map(publicUrl);
  if (!origin || !owner || owner !== active) return null;
  const url = new URL("/", origin).href;
  return outboundResolver({ shopOrigins: [origin], dtcTag: presentation.dtcTag })(url)
    ? { ...platformDefaultBanner, destinationType: "activity", ctaLabel: "Visit store", url } : null;
}

export async function resolveDefaultBanner(customerId: number, channel: Channel, legacy: Record<string, unknown>[] = [],
  model?: ForYouModel, presentation?: ForYouPresentation): Promise<Record<string, unknown>> {
  let saved;
  try { saved = await readDefaultBanner(customerId); }
  catch { return legacy.find(row => publicUrl(row.imageUrl)) ?? platformDefaultBanner; }
  // A saved No link can use the very same artwork. Only the unsaved platform default opts in.
  if (saved === platformDefaultBanner && channel === "dtc" && presentation) {
    return platformStoreLink(presentation) ?? saved;
  }
  const banner = defaultBannerForChannel(saved, channel);
  if (banner.destinationType !== "product" || typeof banner.productId !== "string" || !isUuid(banner.productId)) return banner;
  const current = channel === "dtc" && model?.products.find(row => row.id === banner.productId);
  if (current && current.title && publicUrl(current.url) && publicUrl(current.imageUrl) &&
      displayPrice(current.price) && knownPack(current.packSize)) {
    return productBanner(banner, {url:current.url, title:current.title, image_url:current.imageUrl,
      price:current.price, packSize:current.packSize});
  }
  const [product] = await bannerCatalog(customerId, channel, [banner.productId], model ? bannerShopOrigins(model, presentation) : []);
  return product ? productBanner(banner, product) : { ...banner, destinationType: null, productId: null, url: null };
}

export function forYouData(model: ForYouModel, presentation: ForYouPresentation = {}) {
  const resolveOutbound=outboundResolver({...presentation,
    amazonOffers:presentation.amazonOffers ? new Map(Object.entries(presentation.amazonOffers)) : undefined});
  const storefront = model.storefront ?? presentation.storefront ?? null;
  let appearance = presentation.appearance;
  if (model.channel === "dtc" && typeof appearance?.websiteUrl === "string" && storefront && typeof storefront === "object" &&
      "domain" in storefront && "origin" in storefront) {
    const website = publicUrl(appearance.websiteUrl.replace(/^http:/i, "https:"));
    const origin = publicUrl(storefront.origin);
    const destination = website ? new URL(website) : null;
    if (destination && origin && destination.hostname === storefront.domain) {
      destination.host = new URL(origin).host;
      appearance = { ...appearance, websiteUrl: destination.href };
    }
  }
  const product = (p: Record<string, unknown>) => ({
      id: p.id,
      title: p.title,
      price: displayPrice(p.price),
      ...(model.channel === "dtc" && typeof p.packSize === "number" && Number.isSafeInteger(p.packSize) &&
        p.packSize > 0 && { packSize: p.packSize }),
      imageUrl: publicUrl(p.imageUrl),
      url: resolveOutbound(p.url,"for_you"),
  });
  return {
    brand: appearance?.name || model.brand,
    channel: model.channel,
    ...(appearance && {appearance}),
    storefront,
    banners: model.banners.slice(0, MAX_BANNER_POSITIONS).map((v: Record<string, unknown>) => ({
      title: v.title,
      ...(typeof v.sourceVersion === "string" && isUuid(v.sourceVersion) && {sourceVersion:v.sourceVersion}),
      destinationType: v.destinationType === "product" || v.destinationType === "activity"
        ? v.destinationType : undefined,
      productId: v.destinationType === "product" && typeof v.productId === "string"
        ? v.productId : undefined,
      imageUrl: bannerImageUrl(v.imageUrl),
      alt: v.alt,
      ctaLabel: typeof v.ctaLabel === "string" ? v.ctaLabel.slice(0, 80) : null,
      detail: typeof v.detail === "string" ? v.detail.slice(0, 120) : null,
      detailCaption: typeof v.detailCaption === "string" ? v.detailCaption.slice(0, 120) : null,
      url: resolveOutbound(v.url,"banner"),
      background:
        typeof v.background === "string" &&
        /^#[0-9a-f]{6}$/i.test(v.background)
          ? v.background
          : null,
    })),
    products: model.products.map(product),
  };
}
