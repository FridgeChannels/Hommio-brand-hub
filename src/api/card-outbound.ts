import {affiliateLinks} from "../services/affiliate.js";
import {automaticParams,type AmazonAutoTag} from "../services/amazon-tag.js";
import { getSupabase } from "../clients/supabase.client.js";
import type { Channel } from "../hommio/brand-console.js";
import { communitySocialUrl } from "../hommio/community-discovery.js";
import type { CardContext } from "./registered-card.js";
import type { ForYouPresentation } from "./for-you-data.js";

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

type OutboundConfig = {
  shopOrigins?: (string | undefined | null)[];
  dtcTag?: string | null;
  amazonTag?: string | null;
  affiliateLinks?: Record<string,string>;
  amazonAutoTags?: AmazonAutoTag[];
  amazonOffers?: ReadonlyMap<string, boolean>;
};

function normalizedOrigins(entries?: OutboundConfig["shopOrigins"]) {
  return [...new Set((entries ?? []).flatMap(entry => {
    const url = https(entry);
    return url ? [url.origin] : [];
  }))];
}

type OutboundIssue = "invalid_url" | "redirect_not_allowed" | "domain_not_verified" | "tracking_not_configured" | "destination_not_supported";
type OutboundDecision = { cardUrl: string; linkIssue: null } | { cardUrl: null; linkIssue: OutboundIssue };

export function outboundPolicy(config: OutboundConfig) {
  const origins = new Set(normalizedOrigins(config.shopOrigins));
  const utm = dtcAttribution(config.dtcTag);
  const amazon = amazonAttribution(config.amazonTag);

  const allow = (cardUrl: string): OutboundDecision => ({ cardUrl, linkIssue: null });
  const block = (linkIssue: OutboundIssue): OutboundDecision => ({ cardUrl: null, linkIssue });
  const inspect = (value: unknown, source?: string): OutboundDecision => {
    const url = https(value);
    if (!url) return block("invalid_url");
    if (Object.hasOwn(socialDestinations, source ?? "")) {
      const direct = url.origin + url.pathname;
      if (socialDestinations[source!]!.test(direct)) return allow(direct);
    }
    const social = source && communitySocialUrl(value, source);
    if (social) return allow(social);
    for (const [key, target] of url.searchParams) {
      if (!redirectKey.test(key)) continue;
      if (!/^\/(?!\/)[^\\\s%]*$/.test(target) ||
          /\/(?:redirect|discount|account|checkouts?)(?:\/|$)/i.test(target))
        return block("redirect_not_allowed");
      const resolved = new URL(target, url.origin);
      if (resolved.origin !== url.origin) return block("redirect_not_allowed");
    }
    const destinationMarket = amazonMarket(url);
    // Quikr account navigation must never carry order identifiers or attribution.
    if (source === "amazon_quikr" && destinationMarket && !url.search && !url.hash &&
        /^\/(?:gp\/your-account\/order-history|your-orders\/orders|hz\/contact-us|gp\/help\/customer\/display\.html|gp\/subscribe-and-save\/manager\/viewsubscriptions\.html|auto-deliveries)\/?$/.test(url.pathname))
      return allow(url.origin + url.pathname);
    const syncedOffer = destinationMarket ? config.amazonOffers?.get(url.href) : undefined;
    if (syncedOffer === false) return block("destination_not_supported");
    if (!destinationMarket && !origins.has(url.origin)) return block("domain_not_verified");
    if (!destinationMarket) url.pathname = url.pathname.replace(/^\/zh(?:-(?:cn|hans))?\/(?=products\/[^/])/i, "/");
    if (destinationMarket && config.affiliateLinks) {
      const reviewed = config.affiliateLinks[url.href];
      const purchase = source && ["for_you","banner","community","shopping_list","product","reorder"].includes(source);
      if (syncedOffer && purchase && reviewed && https(reviewed)) return allow(reviewed);
      if (!syncedOffer && url.searchParams.has("smid")) return block("destination_not_supported");
      if (!syncedOffer && !/^\/(?:dp|gp\/product|stores)\//.test(url.pathname)) return block("destination_not_supported");
      for (const key of [...url.searchParams.keys()]) {
        if (utmKey.test(key) || amazonKey.test(key) || key.toLowerCase()==="tag") url.searchParams.delete(key);
      }
      return allow(url.href);
    }
    const auto=destinationMarket?automaticParams(config.amazonAutoTags,url,destinationMarket,syncedOffer===true,source):null;
    const params = auto ?? (destinationMarket && amazon?.market === destinationMarket ? amazon?.attribution : destinationMarket ? null : utm);
    if (!params && !syncedOffer) return block(destinationMarket ? "destination_not_supported" : "tracking_not_configured");
    if (destinationMarket) {
      if (!/^\/(?:[^/]+\/)?(?:dp|gp\/product|stores|gp\/customer-reviews|product-reviews)\//i.test(url.pathname))
        return block("destination_not_supported");
    }
    for (const key of [...url.searchParams.keys()]) {
      if (utmKey.test(key) || (destinationMarket && (amazonKey.test(key) || key.toLowerCase() === "tag")))
        url.searchParams.delete(key);
    }
    if (params) for (const [key, val] of params) url.searchParams.set(key, val);
    return allow(url.href);
  };
  return { inspect, resolve: (value: unknown, source?: string) => inspect(value, source).cardUrl };
}

export function outboundResolver(config: OutboundConfig) {
  return outboundPolicy(config).resolve;
}

export async function readStoreOrigins(customerId: number) {
  const db = getSupabase();
  const [storefront, shop] = await Promise.all([
    db.from("hommio_channel_content").select("storefront_origin,storefront_shop_domain,storefront_refresh_at")
      .eq("customer_id", customerId).eq("channel", "dtc").maybeSingle(),
    db.from("customer_shopify_config").select("shop_domain")
      .eq("customer_id", customerId).eq("status", "active").maybeSingle(),
  ]);
  if (storefront.error || shop.error) throw storefront.error ?? shop.error;
  const connectedShop = shop.data?.shop_domain ?? null;
  const current = !connectedShop || storefront.data?.storefront_shop_domain === connectedShop ? storefront.data : null;
  const primary = publicUrl(current?.storefront_origin);
  return {
    connectedShop,
    primary: primary ? new URL(primary).origin : null,
    pending: Boolean(connectedShop && !primary && storefront.data?.storefront_refresh_at),
    origins: normalizedOrigins([
      current?.storefront_origin,
      current?.storefront_shop_domain && "https://" + current.storefront_shop_domain,
      connectedShop && "https://" + connectedShop,
    ]),
  };
}

export async function cardOutboundPolicy(card: Pick<CardContext, "customer_id"> & Partial<Pick<CardContext, "channel">>) {
  const db = getSupabase();
  const [tags, store, offers, links] = await Promise.all([
    db.from("hommio_tracking").select("channel,tag").eq("customer_id", card.customer_id),
    readStoreOrigins(card.customer_id),
    card.channel === "amazon" ? db.rpc("hommio_amazon_catalog_offers", { p_customer: card.customer_id }) : null,
    card.channel === "amazon" ? affiliateLinks(card.customer_id) : undefined,
  ]);
  if (tags.error) throw tags.error;
  if (offers?.error && offers.error.code !== "PGRST202") throw offers.error;
  const policy = outboundPolicy({
    dtcTag: tags.data?.find((row) => row.channel === "dtc")?.tag,
    amazonTag: tags.data?.find((row) => row.channel === "amazon")?.tag,
    affiliateLinks: links,
    amazonOffers: offers?.data ? new Map(Object.entries<boolean>(offers.data)) : undefined,
    shopOrigins: store.origins,
  });
  return { ...policy, shopOrigins: store.origins };
}

export async function cardOutbound(card: Pick<CardContext, "customer_id"> & Partial<Pick<CardContext, "channel">>) {
  return (await cardOutboundPolicy(card)).resolve;
}

export async function cardPagePresentation(card: CardContext, savedPresentation?: ForYouPresentation) {
  if (card.channel === "amazon") {
    const [resolveOutbound, result] = await Promise.all([
      cardOutbound(card),
      getSupabase().rpc("hommio_brand_appearance", { p_customer: card.customer_id }),
    ]);
    const { data: appearance, error } = result;
    if (error && error.code !== "PGRST202" && error.code !== "42883") throw error;
    return {
      identity: { sn: card.sn, brand: appearance?.name || card.brand, channel: card.channel, outboundPolicy: 1, appearance: appearance ?? null },
      resolveOutbound,
    };
  }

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
    identity: { sn: card.sn, brand: data?.appearance?.name || card.brand, channel: card.channel, outboundPolicy: 1, appearance: data?.appearance ?? null },
    resolveOutbound: data ? outboundResolver({
      shopOrigins: data.shopOrigins,
      dtcTag: data.dtcTag,
      amazonTag: data.amazonTag,
    }) : await cardOutbound(card),
  };
}
