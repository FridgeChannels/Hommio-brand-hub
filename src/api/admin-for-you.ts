import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import {
  getRequestCustomerId,
  assertRequestCanWriteConfig,
} from "./tenant-context.js";
import { errorJson, json, readJsonBody } from "./http.js";
import { AuthError } from "../lib/auth/errors.js";
import { isUuid } from "../repositories/hommio-brand.repo.js";
export async function adminForYou(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
) {
  try {
    if (req.method === "POST") await assertRequestCanWriteConfig(req, res);
    const brand = await getRequestCustomerId(req, res);
    const channel = url.searchParams.get("channel");
    if (channel !== "dtc" && channel !== "amazon") {
      errorJson(res, 400, "Select a channel.");
      return;
    }
    const db = getSupabase();
    if (req.method === "GET") {
      const [products, selected, owner] = await Promise.all([
        db
          .from("hommio_product")
          .select("id,title")
          .eq("customer_id", brand)
          .eq("channel", channel)
          .order("title")
          .order("id"),
        db
          .from("hommio_product_list_item")
          .select("product_id")
          .eq("customer_id", brand)
          .eq("channel", channel)
          .order("position"),
        db
          .from("hommio_channel_content")
          .select("id")
          .eq("customer_id", brand)
          .eq("channel", channel)
          .maybeSingle(),
      ]);
      if (products.error || selected.error || owner.error)
        throw products.error ?? selected.error ?? owner.error;
      const banner = owner.data
        ? await db
            .from("hommio_content_block")
            .select("payload")
            .eq("owner_id", owner.data.id)
            .eq("customer_id", brand)
            .eq("owner_type", "default")
            .eq("block_type", "hero")
            .maybeSingle()
        : null;
      if (banner?.error) throw banner.error;
      json(res, 200, {
        products: products.data,
        selected: selected.data?.map((p) => p.product_id),
        banner: banner?.data?.payload ?? null,
      });
      return;
    }
    if (req.method === "POST") {
      const { selected, banner } = await readJsonBody<{
        selected?: unknown;
        banner?: Record<string, unknown> | null;
      }>(req);
      if (
        !Array.isArray(selected) ||
        selected.length > 100 ||
        selected.some((id) => !isUuid(id)) ||
        new Set(selected).size !== selected.length
      ) {
        errorJson(res, 400, "Invalid product list.");
        return;
      }
      if (
        banner &&
        (typeof banner.title !== "string" ||
          banner.title.length > 240 ||
          [banner.url, banner.imageUrl].some(
            (v) => v && (typeof v !== "string" || !/^https:\/\//i.test(v)),
          ) ||
          (banner.background &&
            !/^#[\da-f]{6}$/i.test(String(banner.background))))
      ) {
        errorJson(res, 400, "Invalid banner.");
        return;
      }
      const { error } = await db.rpc("hommio_publish_home_config", {
        p_customer: brand,
        p_channel: channel,
        p_products: selected,
        p_banner: banner ?? null,
      });
      if (error) {
        errorJson(res, 400, "Some products are unavailable in this catalog.");
        return;
      }
      json(res, 200, { selected });
      return;
    }
    errorJson(res, 405, "Method not allowed.");
  } catch (e) {
    errorJson(
      res,
      e instanceof AuthError ? e.statusCode : 503,
      "Could not access this product list.",
    );
  }
}
