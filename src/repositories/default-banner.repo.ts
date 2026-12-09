import { createHash } from "node:crypto";
import { getSupabase } from "../clients/supabase.client.js";
import { publicUrl } from "../api/card-outbound.js";
import { AuthError } from "../lib/auth/errors.js";
import type { Channel } from "../hommio/brand-console.js";

const blockType = "brand_default_banner";
export const platformDefaultBanner = {
  imageUrl: "/api/consumer/banner-media/default-banner.webp",
  alt: "Hommio welcome artwork",
};

function bannerKey(customerId: number) {
  const hex = createHash("sha256").update(`${blockType}:${customerId}`).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function validBanner(payload: Record<string, unknown> | null | undefined): DefaultBanner | null {
  const imageUrl = payload?.imageUrl === platformDefaultBanner.imageUrl ? payload.imageUrl : publicUrl(payload?.imageUrl);
  return imageUrl ? { ...payload, imageUrl } : null;
}

type DefaultBanner = Record<string, unknown> & { imageUrl: string };
type Destination = { destinationType: "product"; productId: string } | { destinationType: "activity"; url: string };
const blocks = (customerId: number) => getSupabase().from("hommio_content_block").select("payload,owner_id")
    .eq("customer_id", customerId).eq("owner_type", "default");

async function readSavedDefault(customerId: number) {
  const current = await blocks(customerId).eq("id", bannerKey(customerId)).eq("block_type", blockType).maybeSingle();
  if (current.error) throw current.error;
  return current.data?.payload as Record<string, unknown> | undefined;
}

async function readInheritedDefault(customerId: number): Promise<DefaultBanner> {
  const { data: owners, error: ownerError } = await getSupabase().from("hommio_channel_content")
    .select("id").eq("customer_id", customerId).order("channel", { ascending: false });
  if (ownerError) throw ownerError;
  if (!owners?.length) return platformDefaultBanner;

  // Consolidate legacy channel artwork without changing it or any per-box content.
  const { data: legacy, error } = await blocks(customerId).eq("block_type", "hero")
    .in("owner_id", owners.map(({ id }) => id)).order("sort").order("id");
  if (error) throw error;
  for (const owner of owners) {
    for (const block of legacy ?? []) {
      if (block.owner_id !== owner.id) continue;
      const banner = validBanner(block.payload);
      if (banner) return banner;
    }
  }
  return platformDefaultBanner;
}

export async function readDefaultBanner(customerId: number): Promise<DefaultBanner> {
  return validBanner(await readSavedDefault(customerId)) ?? await readInheritedDefault(customerId);
}

export function defaultBannerForChannel(banner: DefaultBanner, channel: Channel) {
  const { destinations, ...fields } = banner;
  const targets = destinations as Partial<Record<Channel, Destination | null>> | undefined;
  if (!targets || !Object.hasOwn(targets, channel)) return fields;
  const { url, productId, destinationType, ...appearance } = fields;
  return { ...appearance, ...targets[channel] };
}

async function writeDefaultBanner(customerId: number, change: (current: DefaultBanner) => Promise<DefaultBanner>) {
  const saved = await readSavedDefault(customerId);
  const current = validBanner(saved) ?? await readInheritedDefault(customerId);
  const payload = { ...await change(current), updatedAt: new Date().toISOString() };
  const id = bannerKey(customerId);
  const table = getSupabase().from("hommio_content_block");
  const write = saved
    ? table.update({ payload }).eq("id", id).eq("customer_id", customerId).eq("owner_type", "default")
      .eq("block_type", blockType).eq("payload", JSON.stringify(saved))
    : table.upsert({ id, customer_id: customerId, owner_type: "default", owner_id: id, block_type: blockType, payload },
      { onConflict: "id", ignoreDuplicates: true });
  const { data, error } = await write.select("id").maybeSingle();
  if (error) throw error;
  if (!data) throw defaultConflict();
  return payload;
}

const defaultConflict = () => new AuthError("The Default Banner changed. Reopen it to edit the latest version.", 409);

export async function saveDefaultCreative(customerId: number, channel: Channel, updatedAt: string | null,
  ctaLabel: string, destination: Destination | null, chooseImage: (banner: DefaultBanner) => Promise<DefaultBanner>) {
  const payload = await writeDefaultBanner(customerId, async current => {
    if ((current.updatedAt ?? null) !== updatedAt) throw defaultConflict();
    const targets = current.destinations as Partial<Record<Channel, Destination | null>> | undefined;
    return { ...await chooseImage(current), ctaLabel, destinations: { ...targets, [channel]: destination } };
  });
  return defaultBannerForChannel(payload, channel);
}

export function replaceDefaultBanner(customerId: number,
  image: { imageUrl: string; alt: string; background?: string | null }) {
  return writeDefaultBanner(customerId, async current => ({ ...current, imageUrl: image.imageUrl,
    alt: image.alt, background: image.background ?? null }));
}
