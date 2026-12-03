import { readAmazonGuideDetails } from "../repositories/quikr-amazon.js";
import { getSupabase } from "../clients/supabase.client.js";
import type { Channel } from "../hommio/brand-console.js";
import { renderGuide, type GuideEntry } from "../hommio/quikr-guide.js";

const defaults = {
  products: "Find a product",
  coupons: "Find coupons",
  subscription: "My subscription",
  tracking: "Track my order",
  support: "Order help",
} as const;

type Shortcut = keyof typeof defaults;
type LinkRow = { shortcut: string | null; title: string; url: string | null };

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
export function buildQuikrShortcuts(rows: LinkRow[]) {
  return Object.entries(defaults).map(([key, label]) => {
    const id = key as Shortcut;
    const row = rows.find((item) => item.shortcut === id);
    return {
      id,
      label: row?.title?.trim() || label,
      url: external(id) ? safePage(row?.url ?? null) : null,
    };
  });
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
  const url = safePage(raw);
  if (raw && (!url || raw.length > 2048))
    throw new Error("Enter a public HTTPS page without credentials.");
  return { shortcut: id, purpose: id, title: label, url };
}
export async function registeredQuikrMenu(sn: string) {
  const { data, error } = await getSupabase().rpc("hommio_card_quikr_menu", {p_sn: sn});
  if (error?.code === "PGRST202" || error?.code === "42883") return undefined;
  if (error) throw error;
  if (!data) return null;
  return { brand: data.brand as string, channel: data.channel as Channel, shortcuts: buildQuikrShortcuts(data.rows) };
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
    .select("shortcut,title,url")
    .eq("customer_id", customerId)
    .eq("channel", channel)
    .not("shortcut", "is", null);
  if (error) throw error;
  return buildQuikrShortcuts(data ?? []);
}
// A current brand/channel document. Access to an individual card is applied before matching.
export async function readQuikrDocumentForSearch(customerId: number, channel: Channel) {
  const [{data, error}, shortcuts] = await Promise.all([
    getSupabase().rpc("hommio_quikr_guide", {p_customer: customerId, p_channel: channel}),
    getCardQuikrShortcuts(customerId, channel),
  ]);
  if (error) throw error;
  const entries: GuideEntry[] = (data ?? []).map((row: GuideEntry) => ({ ...row, url: row.url || "" }));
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
  const { error } = await getSupabase()
    .from("hommio_quikr_link")
    .upsert(
      { customer_id: customerId, channel, ...shortcut },
      { onConflict: "customer_id,channel,shortcut" },
    );
  if (error) throw error;
}
