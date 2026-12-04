import sharp from "sharp";
import { uploadImage } from "../brand-collect/lib/storage.js";
import { getSupabase } from "../clients/supabase.client.js";
import type { WorkspaceProduct } from "../brand-console/workflows.js";
import type { Channel } from "../hommio/brand-console.js";

const imageHosts = new Set(["cdn.shopify.com", "m.media-amazon.com", "images-na.ssl-images-amazon.com"]);
const maxImageBytes = 4 * 1024 * 1024;
export const maxBannerUploadBytes = 8 * 1024 * 1024;
const bannerWidth = 960;
const defaultPrompt = "Create one premium 3:4 portrait campaign image for a consumer brand. Use an editorial studio still life, soft directional light, and an uncluttered composition. Keep the main subject in the central 80% of the image. Omit text and logos.";

async function normalizeBanner(image: Buffer, width: number, fit: "contain" | "cover" = "contain") {
  const input = sharp(image, { limitInputPixels: 24_000_000 });
  const { format } = await input.metadata();
  if (!format || !["png", "jpeg", "webp"].includes(format)) throw new Error("Choose a PNG, JPEG or WebP image");
  return input.rotate().resize(width, Math.round(width * 4 / 3), { fit, background: "#f7f5ef" }).png().toBuffer();
}

export async function generateBannerArtwork(width = bannerWidth): Promise<Buffer> {
  const prompt = process.env.CAMPAIGN_BANNER_AI_PROMPT?.trim() || defaultPrompt;
  const image = await generateImageArtwork(prompt, "1024x1536");
  return normalizeBanner(image, width, "cover");
}

export async function generateImageArtwork(prompt: string, size: "1024x1536" | "1024x1024") {
  const key = process.env.OPENAI_API_KEY?.trim();
  if (!key) throw new Error("AI image generation is unavailable. You can still upload a Banner image.");
  const response = await fetch("https://api.openai.com/v1/images/generations", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: "gpt-image-1-mini", size, quality: "medium", output_format: "webp", prompt }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) throw new Error("Image generation failed. Try again or upload an image.");
  const result = await response.json() as { data?: { b64_json?: string }[] };
  const encoded = result.data?.[0]?.b64_json;
  if (!encoded || typeof encoded !== "string") throw new Error("The image service did not return an image. Try again.");
  return Buffer.from(encoded, "base64");
}

export async function prepareCampaignBanner(
  input: Record<string, unknown>, channel: Channel, customerId: number,
) {
  const alt = typeof input.alt === "string" && input.alt.trim() ? input.alt.trim().slice(0, 160) : "Campaign Banner";
  if (input.source === "ai") return storeBanner(await generateBannerArtwork(), alt, [], channel, customerId);
  const encoded = typeof input.image === "string" && /^data:image\/(png|jpeg|webp);base64,([a-z0-9+/=]+)$/i.exec(input.image)?.[2];
  if (!encoded || encoded.length > Math.ceil(maxBannerUploadBytes / 3) * 4) throw new Error("Choose a PNG, JPEG or WebP image under 8 MB.");
  let image: Buffer;
  try {
    image = await normalizeBanner(Buffer.from(encoded, "base64"), bannerWidth);
  } catch {
    throw new Error("This image could not be read. Choose another PNG, JPEG or WebP image.");
  }
  return storeBanner(image, alt, [], channel, customerId);
}

async function productImage(url: string | null, width: number, height: number) {
  if (!url) return null;
  try {
    const source = new URL(url);
    if (source.protocol !== "https:" || !imageHosts.has(source.host) || source.username || source.password) return null;
    const response = await fetch(source, { redirect: "error", signal: AbortSignal.timeout(3500) });
    if (!response.ok || !response.body || !/^image\/(jpeg|png|webp|gif|avif)\b/.test(response.headers.get("content-type") ?? "")) return null;
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      length += part.value.byteLength;
      if (length > maxImageBytes) {
        await reader.cancel();
        return null;
      }
      chunks.push(part.value);
    }
    return await sharp(Buffer.concat(chunks), { limitInputPixels: 16_000_000 })
      .resize(width, height, { fit: "contain", background: "transparent" }).png().toBuffer();
  } catch {
    return null;
  }
}

export async function generateCampaignBanner(catalog: WorkspaceProduct[], channel: Channel, selection: unknown, customerId: number) {
  if (!Array.isArray(selection) || !selection.length || selection.some(id => typeof id !== "string") || new Set(selection).size !== selection.length) {
    throw new Error("Choose products for the Banner");
  }
  const products = selection.map(id => catalog.find(row => row.id === id && row.channel === channel));
  if (!products.every((product): product is WorkspaceProduct => Boolean(product))) throw new Error("Choose products from this channel");
  const width = bannerWidth, height = width * 4 / 3;
  const columns = Math.ceil(Math.sqrt(products.length * .75));
  const rows = Math.ceil(products.length / columns);
  const cellWidth = Math.floor((width - 48) / columns);
  const cellHeight = Math.floor((height - 48) / rows);
  if (cellWidth < 16 || cellHeight < 16) throw new Error("Select fewer products so they fit on the Banner");
  const overlays: { input: Buffer; left: number; top: number }[] = [];
  const names = products.map(product => product.title);
  const photoHeight = Math.floor(cellHeight * .68);
  // Bounded batches keep a large selection from saturating the image host and worker.
  for (let start = 0; start < products.length; start += 4) {
    const images = await Promise.all(products.slice(start, start + 4).map(product => productImage(product.imageUrl, cellWidth - 8, photoHeight)));
    for (const [index, image] of images.entries()) {
      const i = start + index;
      const left = 24 + i % columns * cellWidth;
      const top = 24 + Math.floor(i / columns) * cellHeight;
      if (image) overlays.push({ input: image, left: left + 4, top });
      const name = names[i].slice(0, Math.max(2, Math.floor(cellWidth / 9))).replace(/[&<>]/g, value => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[value]!);
      const logo = image ? "" : `<rect x="${cellWidth * .31}" y="2" width="${cellWidth * .38}" height="${photoHeight - 2}" rx="4" fill="#667451"/>`;
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${cellWidth}" height="${cellHeight}">${logo}<text x="50%" y="${Math.floor(cellHeight * .90)}" text-anchor="middle" font-family="sans-serif" font-weight="600" font-size="${Math.min(24, Math.floor(cellHeight * .18))}" fill="#263324">${name}</text></svg>`;
      overlays.push({ input: Buffer.from(svg), left, top });
    }
  }
  const png = await sharp({ create: { width, height, channels: 3, background: "#eee7d8" } }).composite(overlays).png().toBuffer();
  return storeBanner(png, names.join(" · "), selection, channel, customerId);
}

async function storeBanner(png: Buffer, alt: string, productIds: string[], channel: Channel, customerId: number) {
  const imageUrl = await uploadImage(`data:image/png;base64,${png.toString("base64")}`, `campaign-banners/${customerId}`);
  if (!imageUrl) throw new Error("Banner was not stored");
  const { error } = await getSupabase().from("hommio_campaign_banner_asset")
    .insert({ customer_id: customerId, channel, image_url: imageUrl, product_ids: productIds, alt });
  if (error) throw new Error(error.message);
  return { imageUrl, alt, productIds };
}
