import type { Channel } from "../hommio/brand-console.js";
import { openRouterApiKey } from "../hommio/openrouter.js";
import { matchQuikrGuide } from "../hommio/quikr-interpret.js";
import type { GuideEntry } from "../hommio/quikr-guide.js";

type SearchContext = {
  channel: Channel;
  products: Iterable<string>;
  campaigns: Iterable<string>;
  offers?: Iterable<string>;
  resolveOutbound: (url: unknown) => string | null;
  destinations: { products: string; coupons: string; campaign: string; offer?: (id: string) => string };
};

export function matchCardQuikr(guide: { body: string; entries: GuideEntry[] }, question: string, context: SearchContext) {
  const { channel, resolveOutbound, destinations } = context;
  const products = new Set(context.products);
  const campaigns = new Set(context.campaigns);
  const offers = new Set(context.offers);
  const candidates = guide.entries.flatMap(entry => {
    if (entry.source === "product")
      return products.has(entry.id.slice("product:".length)) ? [{ ...entry, url: resolveOutbound(entry.url) ?? "" }] : [];
    if (entry.id === "shortcut:products") return [{ ...entry, url: destinations.products }];
    if (entry.id === "shortcut:coupons") return channel === "dtc" ? [{ ...entry, url: destinations.coupons }] : [];
    if (entry.source === "coupon") {
      const offerId = entry.id.slice("coupon:".length);
      return offers.has(offerId) && destinations.offer ? [{ ...entry, url: destinations.offer(offerId) }] : [];
    }
    if (entry.source === "campaign")
      return campaigns.has(entry.id.slice("campaign:".length)) ? [{ ...entry, url: destinations.campaign }] : [];
    const url = resolveOutbound(entry.url);
    return url ? [{ ...entry, url }] : [];
  });
  return matchQuikrGuide(guide.body, candidates, question.trim(), openRouterApiKey());
}
