import { getSupabase } from "../clients/supabase.client.js";
import type { QuikrEntry } from "../brand-console/admin-quikr.js";
import type { Channel } from "../hommio/brand-console.js";

export interface QuikrLinkRow {
  channel: Channel;
  purpose: string;
  title: string;
  url: string;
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

export async function listQuikrLinks(customerId: number): Promise<QuikrLinkRow[]> {
  const supabase = getSupabase();
  const { data, error } = await supabase
    .from("hommio_quikr_link")
    .select("channel, purpose, title, url")
    .eq("customer_id", customerId)
    .is("shortcut", null)
    .order("title", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).flatMap((row) => {
    if (row.channel !== "dtc" && row.channel !== "amazon") return [];
    return [{
      channel: row.channel,
      purpose: String(row.purpose),
      title: String(row.title),
      url: String(row.url),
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
    if (!id || !title || !url) return [];
    return [{ id, source, title, url }];
  });
}
