import { getSupabase } from "../clients/supabase.client.js";
import type { Channel } from "../hommio/brand-console.js";
import { communitySocialUrl } from "../hommio/community-discovery.js";
import type { CardContext } from "./registered-card.js";
import type { forYouData } from "./for-you-data.js";

type ForYouPresentation = NonNullable<Parameters<typeof forYouData>[1]>;

function https(value: unknown): URL | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password && !url.port ? url : null;
  } catch {
    return null;
  }
}

export function publicUrl(value: unknown) {
  return https(value)?.href ?? null;
}

export function cardMediaUrl(value: unknown) {
  if (typeof value === "string" && /^\/media\/(?:[a-z0-9_-]+\/)*[a-z0-9_-]+\.(?:webp|png|jpe?g|avif)$/i.test(value)) return value;
  return publicUrl(value);
}

const amazonMarket = (url: URL) =>
  /^(?:www\.)?amazon\.(com|ca|com\.mx|com\.br|co\.uk|de|fr|it|es|nl|se|pl|com\.be|co\.jp|in|com\.au|sg|ae|sa|com\.tr|eg|ie|co\.za)$/.exec(url.hostname)?.[1];
const utmKey = /^utm_[a-z0-9_]+$/i;
const amazonKey = /^(maas|ref_|aa_[a-z0-9_]+)$/i;
const socialDestinations: Record<string, RegExp> = {
  instagram: /^https:\/\/(?:www\.)?instagram\.com\/(?:p|reel|tv)\/[\w-]+\/?$/,
  x: /^https:\/\/(?:www\.)?(?:x|twitter)\.com\/[\w]+\/status\/\d+\/?$/,
};
const redirectKey = /^(redirect|redirect_url|return_to|return_url|next|url|u|continue|destination|target|redirect_uri)$/i;

function dtcAttribution(tag?: string | null) {
  const dtc = new URLSearchParams(tag?.replace(/^[?&]/, ""));
  const utm = new URLSearchParams();
  for (const [key, value] of dtc)
    if (utmKey.test(key) && value.trim()) utm.set(key.toLowerCase(), value);
  return utm.has("utm_source") && utm.toString() !== "utm_source=hommio" ? utm : null;
}

function amazonAttribution(tag?: string | null) {
  const url = https(tag);
  const market = url && amazonMarket(url);
  if (!url || !market || [...url.searchParams.values()].some((value) => /[{}]/.test(value))) return null;
  const attribution = new URLSearchParams();
  for (const [key, value] of url.searchParams)
    if ((amazonKey.test(key) || (key.toLowerCase() === "tag" && value === "maas")) && value.trim())
      attribution.set(key.toLowerCase(), value);
  return /^maas_[a-z0-9_]+$/i.test(attribution.get("maas") ?? "") ? { url, market, attribution } : null;
}

export function configuredTrackingValue(channel: Channel, tag?: string | null): string {
  if (channel === "dtc") return dtcAttribution(tag)?.toString() ?? "";
  const amazon = amazonAttribution(tag);
  if (!amazon) return "";
  amazon.url.search = amazon.attribution.toString();
  amazon.url.hash = "";
  return amazon.url.href;
}

export function outboundResolver(config: {
  shopOrigins?: (string | undefined | null)[];
  dtcTag?: string | null;
  amazonTag?: string | null;
  amazonOffers?: ReadonlyMap<string, boolean>;
}) {
  const origins = new Set(config.shopOrigins?.map((entry) => https(entry)?.origin).filter(Boolean));
  const utm = dtcAttribution(config.dtcTag);
  const amazon = amazonAttribution(config.amazonTag);

  return (value: unknown, source?: string): string | null => {
    const url = https(value);
    if (!url) return null;
    if (Object.hasOwn(socialDestinations, source ?? "")) {
      const direct = url.origin + url.pathname;
      if (socialDestinations[source!]!.test(direct)) return direct;
    }
    const social = source && communitySocialUrl(value, source);
    if (social) return social;
    for (const [key, target] of url.searchParams) {
      if (!redirectKey.test(key)) continue;
      if (!/^\/(?!\/)[^\\\s%]*$/.test(target) ||
          /\/(?:redirect|discount|account|checkouts?)(?:\/|$)/i.test(target))
        return null;
      const resolved = new URL(target, url.origin);
      if (resolved.origin !== url.origin) return null;
    }
    const destinationMarket = amazonMarket(url);
    const syncedOffer = destinationMarket ? config.amazonOffers?.get(url.href) : undefined;
    if (syncedOffer === false) return null;
    const params = destinationMarket && amazon?.market === destinationMarket ? amazon?.attribution : destinationMarket ? null : utm;
    if (!params && !syncedOffer) return null;
    if (destinationMarket) {
      if (!/^\/(?:[^/]+\/)?(?:dp|gp\/product|stores|gp\/customer-reviews|product-reviews)\//i.test(url.pathname))
        return null;
    } else if (!origins.has(url.origin)) {
      return null;
    }
    for (const key of [...url.searchParams.keys()]) {
      if (utmKey.test(key) || (destinationMarket && (amazonKey.test(key) || key.toLowerCase() === "tag")))
        url.searchParams.delete(key);
    }
    if (params) for (const [key, val] of params) url.searchParams.set(key, val);
    return url.href;
  };
}

export async function cardOutbound(card: Pick<CardContext, "customer_id"> & Partial<Pick<CardContext, "channel">>) {
  const db = getSupabase();
  const [tags, storefront, shop, offers] = await Promise.all([
    db.from("hommio_tracking").select("channel,tag").eq("customer_id", card.customer_id),
    db.from("hommio_channel_content").select("storefront_origin,storefront_shop_domain")
      .eq("customer_id", card.customer_id).eq("channel", "dtc").maybeSingle(),
    db.from("customer_shopify_config").select("shop_domain")
      .eq("customer_id", card.customer_id).eq("status", "active").maybeSingle(),
    card.channel === "amazon" ? db.rpc("hommio_amazon_catalog_offers", { p_customer: card.customer_id }) : null,
  ]);
  if (tags.error || storefront.error || shop.error)
    throw tags.error ?? storefront.error ?? shop.error;
  if (offers?.error && offers.error.code !== "PGRST202") throw offers.error;
  return outboundResolver({
    dtcTag: tags.data?.find((row) => row.channel === "dtc")?.tag,
    amazonTag: tags.data?.find((row) => row.channel === "amazon")?.tag,
    amazonOffers: offers?.data ? new Map(Object.entries<boolean>(offers.data)) : undefined,
    shopOrigins: [
      storefront.data?.storefront_origin,
      storefront.data?.storefront_shop_domain && "https://" + storefront.data.storefront_shop_domain,
      shop.data?.shop_domain && "https://" + shop.data.shop_domain,
    ],
  });
}

export async function cardPagePresentation(card: CardContext, savedPresentation?: ForYouPresentation) {
  if (card.channel !== "dtc") return { identity: undefined, resolveOutbound: await cardOutbound(card) };

  let data = savedPresentation;
  if (data === undefined) {
    const result = await getSupabase().rpc("hommio_for_you_presentation", {
      p_customer: card.customer_id,
      p_channel: card.channel,
    });
    const { error } = result;
    if (error && error.code !== "PGRST202" && error.code !== "42883") throw error;
    data = result.data ?? undefined;
  }
  return {
    identity: { sn: card.sn, brand: data?.appearance?.name || card.brand, channel: card.channel, outboundPolicy: 1 },
    resolveOutbound: data ? outboundResolver({
      shopOrigins: data.shopOrigins,
      dtcTag: data.dtcTag,
      amazonTag: data.amazonTag,
    }) : await cardOutbound(card),
  };
}
