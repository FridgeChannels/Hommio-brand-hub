import { readAmazonGuideDetails } from "../repositories/quikr-amazon.js";
import { getSupabase } from "../clients/supabase.client.js";
import type { Channel } from "../hommio/brand-console.js";
import { renderGuide, type GuideEntry } from "../hommio/quikr-guide.js";
import { publicUrl } from "./card-outbound.js";

const defaults = {
  products: "Find a product",
  coupons: "Find coupons",
  subscription: "My subscription",
  tracking: "Track my order",
  support: "Order help",
} as const;

type Shortcut = keyof typeof defaults;
type LinkRow = { shortcut: string | null; title: string; url: string | null; purpose?: string };

function isShortcut(id: unknown): id is Shortcut {
  return typeof id === "string" && Object.hasOwn(defaults, id);
}
function external(id: Shortcut) {
  return id !== "products" && id !== "coupons";
}
function safePage(value: string | null) {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}
export function quikrDeliveryUrl(value: unknown) {
  const address = publicUrl(value);
  if (!address) return null;
  const url = new URL(address);
  const portal = /\/(?:portal|quick_actions|recurring)(?:\/|$)/i.test(url.pathname);
  const parameters = [...url.searchParams.keys(), ...new URLSearchParams(url.hash.slice(1)).keys()];
  const privateParameter = parameters.some(key => /(?:^|_)token$|^customer_hash$/i.test(key)
    || (portal && /^code$/i.test(key)));
  const privatePath = /\/(?:portal|quick_actions)\/[a-f0-9]{16,}(?:\/|$)/i.test(url.pathname);
  return privateParameter || privatePath ? null : address;
}
export function buildQuikrShortcuts(rows: LinkRow[]) {
  return Object.entries(defaults).map(([key, label]) => {
    const id = key as Shortcut;
    const row = rows.find((item) => item.shortcut === id);
    return {
      id,
      label: row?.title?.trim() || label,
      url: external(id) ? safePage(row?.url ?? null) : null,
      ...(external(id) && row?.purpose && row.purpose !== id
        ? { keywords: row.purpose.split("\n").filter(Boolean) } : {}),
    };
  });
}
export function parseQuikrKeywords(input: unknown): string[] | undefined {
  if (input === undefined) return undefined;
  if (!Array.isArray(input) || input.length > 20 ||
    input.some(word => typeof word !== "string" || word.length > 60 || !word.trim() || /[\r\n]/.test(word))) {
    throw new Error("Enter up to 20 keywords, each 1 to 60 characters.");
  }
  const keywords = new Map<string, string>();
  for (const value of input) {
    const word = value.trim();
    if (!keywords.has(word.toLowerCase())) keywords.set(word.toLowerCase(), word);
  }
  return [...keywords.values()];
}

export function parseQuikrShortcut(input: Record<string, unknown>) {
  const { id } = input;
  if (!isShortcut(id)) throw new Error("Choose a supported shortcut.");
  const label = typeof input.label === "string" ? input.label.trim() : "";
  if (!label || label.length > 60)
    throw new Error("Use a shortcut label between 1 and 60 characters.");
  if (input.url != null && typeof input.url !== "string")
    throw new Error("Enter a public HTTPS page.");
  const raw = typeof input.url === "string" ? input.url.trim() : "";
  if (raw && !external(id))
    throw new Error("This shortcut opens the card's own page.");
  const url = publicUrl(raw);
  if (raw && (!url || raw.length > 2048))
    throw new Error("Enter a public HTTPS page without credentials.");
  if (url && !quikrDeliveryUrl(url))
    throw new Error("Use a public portal sign-in URL. Customer-specific links cannot be published.");
  if (input.keywords !== undefined && !external(id)) {
    throw new Error("Enter up to 20 keywords, each 1 to 60 characters.");
  }
  const keywords = parseQuikrKeywords(input.keywords);
  return { shortcut: id, purpose: keywords?.join("\n") || id, title: label, url };
}
export async function registeredQuikrMenu(sn: string) {
  const { data, error } = await getSupabase().rpc("hommio_card_quikr_menu", {p_sn: sn});
  if (error?.code === "PGRST202" || error?.code === "42883") return undefined;
  if (error) throw error;
  if (!data) return null;
  return { brand: data.brand as string, appearance:data.appearance, channel: data.channel as Channel,
    communityAvailable: data.communityAvailable as boolean | undefined, shortcuts: buildQuikrShortcuts(data.rows).filter(item => data.channel === "dtc" || item.id !== "coupons") };
}

export async function getRegisteredQuikrShortcuts(sn: string) {
  const { data, error } = await getSupabase().rpc("hommio_card_quikr_links", {
    p_sn: sn,
  });
  if (error) throw error;
  return data === null ? null : { shortcuts: buildQuikrShortcuts(data) };
}
export async function getCardQuikrShortcuts(
  customerId: number,
  channel: Channel,
) {
  const { data, error } = await getSupabase()
    .from("hommio_quikr_link")
    .select("shortcut,title,url,purpose")
    .eq("customer_id", customerId)
    .eq("channel", channel)
    .not("shortcut", "is", null);
  if (error) throw error;
  return buildQuikrShortcuts(data ?? []).filter(item => channel === "dtc" || item.id !== "coupons");
}
// A current brand/channel document. Access to an individual card is applied before matching.
export async function readQuikrDocumentForSearch(customerId: number, channel: Channel) {
  const db = getSupabase();
  const now = new Date().toISOString();
  const [{data, error}, shortcuts, offers] = await Promise.all([
    db.rpc("hommio_quikr_guide", {p_customer: customerId, p_channel: channel}),
    getCardQuikrShortcuts(customerId, channel),
    channel === "dtc" ? db.from("hommio_coupon").select("id,title")
      .eq("customer_id", customerId).eq("channel", channel).eq("source", "shopify")
      .eq("enabled", true).not("campaign_id", "is", null)
      .or("status.is.null,status.eq.active").or(`starts_at.is.null,starts_at.lte.${now}`)
      .or(`ends_at.is.null,ends_at.gt.${now}`).order("id") : undefined,
  ]);
  if (error || offers?.error) throw error || offers?.error;
  const entries: GuideEntry[] = (data ?? []).filter((row: GuideEntry) => channel === "dtc" || (row.source !== "coupon" && row.id !== "shortcut:coupons")).map((row: GuideEntry) => ({
    ...row, url: (row.source === "link" ? quikrDeliveryUrl(row.url) : row.url) || "",
    details: row.id.startsWith("shortcut:") ? row.details.flatMap(line => line.split("\n")) : row.details,
  }));
  for (const offer of offers?.data ?? []) {
    entries.push({ id: "coupon:" + offer.id, title: offer.title, source: "coupon", url: "", details: [] });
  }
  if (channel === "amazon") await readAmazonGuideDetails(customerId, entries);
  for (const item of shortcuts) {
    if (item.id === "products" || (item.id === "coupons" && channel === "dtc")) {
      entries.push({ id: "shortcut:" + item.id, title: item.label, source: "link", url: "", details: [] });
    }
  }
  return { entries, body: renderGuide(channel, entries) };
}
export async function saveQuikrShortcut(
  customerId: number,
  channel: Channel,
  form: Record<string, unknown>,
) {
  const shortcut = parseQuikrShortcut(form);
  if (form.keywords === undefined && external(shortcut.shortcut)) {
    const saved = (await getCardQuikrShortcuts(customerId, channel)).find(item => item.id === shortcut.shortcut);
    shortcut.purpose = saved?.keywords?.join("\n") || shortcut.purpose;
  }
  const { error } = await getSupabase()
    .from("hommio_quikr_link")
    .upsert(
      { customer_id: customerId, channel, ...shortcut },
      { onConflict: "customer_id,channel,shortcut" },
    );
  if (error) throw error;
}
