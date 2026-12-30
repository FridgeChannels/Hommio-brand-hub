import type { Channel } from "../hommio/brand-console.js";
import { openRouterApiKey } from "../hommio/openrouter.js";
import { containsPrivateQuikrDetails, matchQuikrGuide, type QuikrTrace } from "../hommio/quikr-interpret.js";
import { searchPublishedActions, type GuideEntry } from "../hommio/quikr-guide.js";
import { listQuikrLinks } from "../repositories/hommio-quikr.repo.js";
import { quikrDeliveryUrl } from "./card-quikr-shortcuts.js";

type SearchContext = {
  channel: Channel;
  products: Iterable<string>;
  campaigns: Iterable<string>;
  offers?: Iterable<string>;
  resolveOutbound: (url: unknown, source?: string) => string | null;
  destinations: { products: string; coupons: string; campaign: string; offer?: (id: string) => string };
};

export async function matchCardPublishedActions(customerId: number, channel: Channel, question: string,
  outbound: () => Promise<(url: unknown, source?: string) => string | null>, trace?: QuikrTrace) {
  if (containsPrivateQuikrDetails(question)) return searchPublishedActions([], question);
  const rows = await listQuikrLinks(customerId, channel);
  const entries: GuideEntry[] = rows.flatMap(row => {
    const url = quikrDeliveryUrl(row.url);
    return url ? [{ id: "link:" + row.id, source: "link", title: row.title, url, details: [], keywords: row.keywords }] : [];
  });
  const potential = searchPublishedActions(entries, question);
  if (!potential.found) return potential;
  const resolve = await outbound();
  const delivered = entries.flatMap(entry => {
    const url = resolve(entry.url, channel === "amazon" ? "amazon_quikr" : undefined);
    return url ? [{...entry, url}] : [];
  });
  return searchPublishedActions(delivered, question, trace && ((rule, ruleIntent, ruleAction) => {
    Object.assign(trace, { rule, ruleIntent, ruleAction, used: "rules", model: "not_needed" });
  }));
}

export function matchCardQuikr(guide: { body: string; entries: GuideEntry[] }, question: string, context: SearchContext) {
  const { channel, resolveOutbound, destinations } = context;
  const products = new Set(context.products);
  const campaigns = new Set(context.campaigns);
  const offers = new Set(context.offers);
  const candidates = guide.entries.flatMap(entry => {
    if (entry.source === "product")
      return products.has(entry.id.slice("product:".length)) ? [{ ...entry, url: resolveOutbound(entry.url,"quikr") ?? "" }] : [];
    if (entry.id === "shortcut:products") return [{ ...entry, url: destinations.products }];
    if (entry.id === "shortcut:coupons") return channel === "dtc" ? [{ ...entry, url: destinations.coupons }] : [];
    if (entry.source === "coupon") {
      const offerId = entry.id.slice("coupon:".length);
      return channel === "dtc" && offers.has(offerId) && destinations.offer ? [{ ...entry, url: destinations.offer(offerId) }] : [];
    }
    if (entry.source === "campaign")
      return campaigns.has(entry.id.slice("campaign:".length)) ? [{ ...entry, url: destinations.campaign }] : [];
    const url = resolveOutbound(entry.url, channel === "amazon" ? "amazon_quikr" : undefined);
    return url ? [{ ...entry, url }] : [];
  });
  return matchQuikrGuide(guide.body, candidates, question.trim(), openRouterApiKey());
}
