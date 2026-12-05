import type { IncomingMessage, ServerResponse } from "node:http";
import sharp from "sharp";
import { getSupabase } from "../clients/supabase.client.js";
import { getCurrentBrandConfig, getFirstBrandConfigByCustomerId } from "../brand-collect/lib/magnetBrandParam.js";
import { uploadImage } from "../brand-collect/lib/storage.js";
import { AuthError } from "../lib/auth/errors.js";
import { getRequestBrandInfoContext } from "./tenant-context.js";
import { json, readJsonBody } from "./http.js";

export interface BrandAppearance {
  name?: string;
  logoUrl?: string;
  wordmarkUrl?: string;
  primaryColor?: string;
  secondaryColor?: string;
  websiteUrl?: string;
}

const maxImageBytes = 800 * 1024;
class InvalidIdentity extends Error {}

function website(value: unknown, image = false): string | null {
  if (value === "" || value == null) return null;
  if (typeof value === "string" && value.length <= 4096 && /^https?:\/\//i.test(value) && !/[\s\\]/.test(value)) {
    try {
      const url = new URL(value);
      if (!url.username && !url.password && (url.protocol === "https:" || (!image && url.protocol === "http:"))) return url.href;
    } catch { /* The form shows the field-specific error below. */ }
  }
  throw new InvalidIdentity(image ? "Use a valid HTTPS image URL." : "Enter a valid website address.");
}

function color(value: unknown): string {
  if (typeof value !== "string" || !/^#[a-f0-9]{6}$/i.test(value)) throw new InvalidIdentity("Enter both colors as six-digit hex values.");
  return value.toUpperCase();
}

async function imageSource(value: unknown): Promise<string | null> {
  if (typeof value !== "string" || !value.startsWith("data:")) return website(value, true);
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) throw new InvalidIdentity("Choose a PNG, JPEG or WebP image.");
  const bytes = Buffer.from(match[2]!, "base64");
  if (!bytes.length || bytes.length > maxImageBytes) throw new InvalidIdentity("Choose an image under 800 KB.");
  const metadata = await sharp(bytes, {limitInputPixels: 25_000_000}).metadata().catch(() => null);
  if (!metadata?.width || !metadata.height || metadata.format !== match[1]) throw new InvalidIdentity("Choose a readable PNG, JPEG or WebP image.");
  return value;
}

export async function handleBrandIdentity(req: IncomingMessage, res: ServerResponse) {
  try {
    const {customerId, status} = await getRequestBrandInfoContext(req,res);
    res.setHeader("Cache-Control","private, no-store");
    if (status !== 1 && status !== 3) return json(res,403,{error:"Brand identity is read only for this account."});
    const db = getSupabase();
    if (req.method === "GET") {
      const {data,error}=await db.rpc("hommio_brand_appearance",{p_customer:customerId});
      if (error?.code === "PGRST202" || error?.code === "42883") {
        const legacy = status === 3 ? await getFirstBrandConfigByCustomerId(customerId) : await getCurrentBrandConfig(customerId,{writableOnly:true});
        return json(res,200,{brand:legacy,canSave:false});
      }
      if (error) throw error;
      const a: BrandAppearance | null = data;
      return json(res,200,{brand:a && {brandName:a.name,brandLogo:a.logoUrl,brandWordmarkUrl:a.wordmarkUrl,website:a.websiteUrl,primaryColor:a.primaryColor,secondaryColor:a.secondaryColor}});
    }
    if (req.method !== "POST") return json(res,405,{error:"Method not allowed."});
    const input=await readJsonBody<Record<string,unknown>>(req, 2 * Math.ceil(maxImageBytes * 4 / 3) + 16_384)
      .catch(() => { throw new InvalidIdentity("Invalid or oversized brand settings."); });
    const name=typeof input?.brandName === "string" ? input.brandName.trim() : "";
    if (!name || name.length > 60) throw new InvalidIdentity("Enter a brand name of up to 60 characters.");
    const primary=color(input.primaryColor), secondary=color(input.secondaryColor);
    const site=website(input.brandWebsite);
    const images=await Promise.all([imageSource(input.brandLogo),imageSource(input.brandWordmarkUrl)]);
    const [logo,wordmark]=await Promise.all(images.map((source)=>source?.startsWith("data:") ? uploadImage(source,"logos") : source));
    const {error}=await db.from("hommio_brand_setting").upsert({
      customer_id:customerId,brand_name:name,brand_logo_url:logo,brand_wordmark_url:wordmark,
      primary_color:primary,secondary_color:secondary,website_url:site,
    },{onConflict:"customer_id"});
    if (error) throw error;
    return json(res,200,{saved:true});
  } catch (error) {
    if (error instanceof AuthError) return json(res,error.statusCode,{error:error.message});
    if (error instanceof InvalidIdentity) return json(res,400,{error:error.message});
    console.error("Brand identity operation failed",error instanceof Error ? error.message : (error as {code?:string})?.code);
    return json(res,500,{error:"Brand identity could not be loaded or saved. Try again."});
  }
}
