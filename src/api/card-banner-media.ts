import type { IncomingMessage, ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { supabaseFetch } from "../clients/supabase.client.js";
import { errorJson } from "./http.js";
import { platformDefaultBanner } from "../repositories/default-banner.repo.js";

export const bannerMediaPath = "/api/consumer/banner-media/";
const storagePath = "/storage/v1/object/public/product-images/";
const assetKey = /^(?:[a-z\d_-]+\/)*[a-z\d_.-]+\.(?:avif|jpe?g|png|webp)$/i;
const imageTypes = new Set(["image/avif", "image/jpeg", "image/png", "image/webp"]);
const maxBytes = 2 * 1024 * 1024;
const maxAge = 300;
const cache = new Map<string, { body: Buffer; type: string; expires: number }>();
const pending = new Map<string, Promise<ReturnType<typeof cache.get>>>();

function storageOrigin() {
  const url = process.env.SUPABASE_URL;
  if (!url) return undefined;
  try { return new URL(url).origin; } catch { return undefined; }
}

async function downloadBanner(source: string) {
  const response = await supabaseFetch(source, { redirect: "error", signal: AbortSignal.timeout(3000) });
  const type = response.headers.get("content-type")?.split(";")[0]?.trim();
  if (!response.ok || !response.body || !type || !imageTypes.has(type) || Number(response.headers.get("content-length")) > maxBytes) {
    await response.body?.cancel();
    return;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel();
      return;
    }
    chunks.push(value);
  }
  if (!bytes) return;
  const item = { body: Buffer.concat(chunks, bytes), type, expires: Date.now() + maxAge * 1000 };
  if (cache.size >= 32) cache.delete(cache.keys().next().value!);
  cache.set(source, item);
  return item;
}

function readBanner(source: string) {
  const cached = cache.get(source);
  if (cached && cached.expires > Date.now()) return Promise.resolve(cached);
  if (cached) cache.delete(source);
  const request = pending.get(source);
  if (request || pending.size >= 8) return request;
  const next = downloadBanner(source).catch(() => undefined).finally(() => pending.delete(source));
  pending.set(source, next);
  return next;
}

export function preloadPublicBanner(image: string) {
  const url = new URL(image);
  if (url.origin !== storageOrigin() || url.search || url.hash || !url.pathname.startsWith(storagePath)) return image;
  const key = url.pathname.slice(storagePath.length);
  if (key.length > 240 || !assetKey.test(key)) return image;
  void readBanner(url.href);
  return bannerMediaPath + key;
}

export async function serveCardBannerMedia(req: IncomingMessage, res: ServerResponse, url: URL) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    errorJson(res, 405, "Method not allowed.");
    return true;
  }
  if (url.pathname === platformDefaultBanner.imageUrl) {
    try {
      const image = await readFile(new URL("../../docs/design/brand-hub-v1.1/default-banner.webp", import.meta.url));
      res.writeHead(200, { "Content-Type": "image/webp", "Content-Length": image.length,
        "Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff" });
      res.end(req.method === "HEAD" ? undefined : image);
    } catch { errorJson(res, 404, "Banner image not found."); }
    return true;
  }
  const key = url.pathname.slice(bannerMediaPath.length);
  const origin = storageOrigin();
  if (!origin || key.length > 240 || !assetKey.test(key)) {
    errorJson(res, 404, "Banner image not found.");
    return true;
  }
  const source = origin + storagePath + key;
  const image = await readBanner(source);
  if (!image) {
    res.writeHead(307, { Location: source, "Cache-Control": "no-store" });
    res.end();
    return true;
  }
  res.writeHead(200, {
    "Content-Type": image.type,
    "Content-Length": image.body.length,
    "Cache-Control": `public, max-age=${Math.max(0, Math.floor((image.expires - Date.now()) / 1000))}`,
    "X-Content-Type-Options": "nosniff",
  });
  res.end(req.method === "HEAD" ? undefined : image.body);
  return true;
}
