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
    res.setHeader("Cache-Control", "private, no-store");
    if (req.method === "POST") await assertRequestCanWriteConfig(req, res);
    const brand = await getRequestCustomerId(req, res);
    const channel = url.searchParams.get("channel");
    if (channel !== "dtc" && channel !== "amazon") {
      errorJson(res, 400, "Select a channel.");
      return;
    }
    const productsOnly = url.searchParams.get("view") === "products";
    const db = getSupabase();
    if (productsOnly && channel === "dtc") {
      if (req.method === "POST") {
        if (req.headers["sec-fetch-site"] === "cross-site" || req.headers["content-type"]?.split(";")[0] !== "application/json") {
          errorJson(res, 403, "Same-origin JSON request required.");
          return;
        }
        const { rule } = await readJsonBody<{ rule?: string }>(req);
        if (rule !== "recommended" && rule !== "price" && rule !== "rating") {
          errorJson(res, 400, "Choose a featured product rule.");
          return;
        }
        const { data, error } = await db.rpc("hommio_save_dtc_featured_rule", { p_customer: brand, p_rule: rule });
        if (error?.code === "22023") errorJson(res, 409, "No products have enough reviews to sort by ratings.");
        else if (error) throw error;
        else json(res, 200, data);
        return;
      }
      if (req.method === "GET") {
        const { data, error } = await db.rpc("hommio_read_dtc_featured", { p_customer: brand });
        if (!error) json(res, 200, data);
        else if (["PGRST202", "42883"].includes(error.code)) json(res, 200, { unavailable: true });
        else throw error;
        return;
      }
    }
    if (req.method === "GET") {
      const [products, selected, owner] = await Promise.all([
        db
          .from("hommio_product")
          .select("id,title,status")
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
        productsOnly ? null : db
          .from("hommio_channel_content")
          .select("id")
          .eq("customer_id", brand)
          .eq("channel", channel)
          .maybeSingle(),
      ]);
      if (products.error || selected.error || owner?.error)
        throw products.error ?? selected.error ?? owner?.error;
      const items = {
        products: productsOnly ? products.data : products.data?.map(({ id, title }) => ({ id, title })),
        selected: selected.data?.map((p) => p.product_id),
      };
      if (productsOnly) {
        json(res, 200, items);
        return;
      }
      const banner = owner?.data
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
        ...items,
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
        !productsOnly && banner &&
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
      const list = {
        p_customer: brand,
        p_channel: channel,
        p_products: selected,
      };
      const { error } = productsOnly
        ? await db.rpc("hommio_publish_products", list)
        : await db.rpc("hommio_publish_home_config", { ...list, p_banner: banner ?? null });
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
