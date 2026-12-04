import { getSupabase } from "../clients/supabase.client.js";
import type { QuikrEntry } from "../brand-console/admin-quikr.js";
import type { Channel } from "../hommio/brand-console.js";

export interface QuikrLinkRow {
  channel: Channel;
  purpose: string;
  title: string;
  url: string;
  keywords?: string[];
}

export interface StoredProductRow {
  channel: Channel;
  id: string;
  title: string;
  tags: string[];
  url?: string;
}

export async function listStoredProducts(customerId: number): Promise<StoredProductRow[]> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("hommio_product")
    .select("id, channel, title, tags, url")
    .eq("customer_id", customerId);
  if (error) throw new Error(error.message);
  return (data ?? []).flatMap((row) => {
    if (row.channel !== "dtc" && row.channel !== "amazon") return [];
    if (!row.id || !row.title) return [];
    return [{
      channel: row.channel,
      id: String(row.id),
      title: String(row.title),
      tags: Array.isArray(row.tags) ? row.tags.map((tag) => String(tag)) : [],
      url: row.url ? String(row.url) : undefined,
    }];
  });
}

export async function listQuikrLinks(customerId: number, channel?: Channel): Promise<(QuikrLinkRow & { id: string })[]> {
  const supabase = getSupabase();
  const query = supabase.from("hommio_quikr_link")
    .select("*").eq("customer_id", customerId)
    .is("shortcut", null).order("title").order("id");
  const { data, error } = await (channel ? query.eq("channel", channel) : query);
  if (error) throw new Error(error.message);
  return (data ?? []).flatMap((row) => {
    if (row.channel !== "dtc" && row.channel !== "amazon") return [];
    return [{
      channel: row.channel,
      id: String(row.id),
      purpose: String(row.purpose),
      title: String(row.title),
      url: String(row.url),
      keywords: Array.isArray(row.keywords) ? row.keywords : [],
    }];
  });
}

export async function insertQuikrLink(customerId: number, link: QuikrLinkRow): Promise<void> {
  const supabase = getSupabase();
  const { error } = await supabase.from("hommio_quikr_link").insert({
    customer_id: customerId,
    channel: link.channel,
    purpose: link.purpose,
    title: link.title,
    url: link.url,
  });
  if (error) throw new Error(error.message);
}

export async function saveCustomQuikrLink(
  customerId: number, id: string, link: QuikrLinkRow, create: boolean,
): Promise<void> {
  const table = getSupabase().from("hommio_quikr_link");
  const fields = { purpose: link.purpose, title: link.title, url: link.url,
    ...(link.keywords !== undefined && { keywords: link.keywords }) };
  if (create) {
    const { error } = await table.insert({ id, customer_id: customerId, channel: link.channel, ...fields });
    if (!error) return;
    if (error.code !== "23505") throw error;
  }
  const query = create
    ? table.select("*").match({ purpose: link.purpose, title: link.title, url: link.url })
    : table.update(fields).select("id");
  const { data, error } = await query.eq("id", id).eq("customer_id", customerId)
    .eq("channel", link.channel).is("shortcut", null).maybeSingle();
  if (error) throw error;
  if (!data || (create && "keywords" in data && JSON.stringify(data.keywords) !== JSON.stringify(link.keywords ?? []))) {
    throw new Error("This link is unavailable in the current channel.");
  }
}

export interface StoredCampaignRow {
  id: string;
  channel: Channel;
  name: string;
  startsAt: string;
  endsAt: string;
}

export async function listStoredCampaigns(customerId: number): Promise<StoredCampaignRow[]> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("hommio_campaign")
    .select("id, channel, name, starts_at, ends_at, status")
    .eq("customer_id", customerId)
    .eq("status", "published");
  if (error) throw new Error(error.message);
  return (data ?? []).flatMap((row) => {
    if (row.channel !== "dtc" && row.channel !== "amazon") return [];
    if (!row.id || !row.name) return [];
    return [{
      id: String(row.id),
      channel: row.channel,
      name: String(row.name),
      startsAt: String(row.starts_at),
      endsAt: String(row.ends_at),
    }];
  });
}

export async function saveQuikrDocument(
  customerId: number,
  channel: Channel,
  body: string,
  entries: QuikrEntry[],
): Promise<void> {
  const supabase = getSupabase();
  const { error } = await supabase.from("hommio_quikr_document").upsert({
    customer_id: customerId,
    channel,
    body,
    entries,
    updated_at: new Date().toISOString(),
  }, { onConflict: "customer_id,channel" });
  if (error) throw new Error(error.message);
}

export async function readQuikrDocument(
  customerId: number,
  channel: Channel,
): Promise<{ body: string; entries: QuikrEntry[] }> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("hommio_quikr_document")
    .select("body, entries")
    .eq("customer_id", customerId)
    .eq("channel", channel)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return {
    body: typeof data?.body === "string" ? data.body : "",
    entries: entriesFrom(data?.entries),
  };
}

const snapshotInterval = 5 * 60_000;
const snapshotChecks = new Map<string, number>();

export function invalidateQuikrSnapshot(customerId: number, channel: Channel) {
  snapshotChecks.delete(`${customerId}:${channel}`);
}

export function refreshQuikrSnapshot(
  customerId: number, channel: Channel, load: () => Promise<{ body: string; entries: QuikrEntry[] }>,
) {
  const key = `${customerId}:${channel}`;
  const now = Date.now();
  if ((snapshotChecks.get(key) ?? 0) > now) return;
  for (const [scope, until] of snapshotChecks) if (until <= now) snapshotChecks.delete(scope);
  snapshotChecks.set(key, now + snapshotInterval);
  void Promise.all([readQuikrDocument(customerId, channel), load()])
    .then(([stored, guide]) => {
      if (snapshotChecks.get(key) === now + snapshotInterval && stored.body !== guide.body) {
        return saveQuikrDocument(customerId, channel, guide.body, guide.entries);
      }
    })
    .catch(() => {
      if (snapshotChecks.get(key) === now + snapshotInterval) snapshotChecks.delete(key);
      console.error("[Quikr] document snapshot unavailable");
    });
}

function entriesFrom(value: unknown): QuikrEntry[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const row = item as Record<string, unknown>;
    const source = row.source;
    if (source !== "product" && source !== "coupon" && source !== "campaign" && source !== "link") return [];
    const id = typeof row.id === "string" ? row.id : "";
    const title = typeof row.title === "string" ? row.title : "";
    const url = typeof row.url === "string" ? row.url : "";
    if (!id || !title) return [];
    return [{ id, source, title, url }];
  });
}
