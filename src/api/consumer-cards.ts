import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { json, errorJson } from "./http.js";
import {
  cardAccount,
  cardOAuthCallback,
} from "./card-account.js";
import { cardContext, type CardContext } from "./registered-card.js";
import { MAX_BANNER_POSITIONS } from "../hommio/brand-console.js";
import { serveQuikrVoice } from "./quikr-voice.js";
import { containsPrivateQuikrDetails, matchQuikrGuide } from "../hommio/quikr-interpret.js";
import { registeredQuikrMenu, getRegisteredQuikrShortcuts, readQuikrDocumentForSearch } from "./card-quikr-shortcuts.js";
import { serveCardCommunity } from "./card-community.js";
import { claimCardCoupon } from "./card-coupon-claim.js";
import { cardOutbound, cardMediaUrl, publicUrl } from "./card-outbound.js";
import { recipeLibrary } from "../repositories/hommio-recipes.repo.js";
import { serveRecipePreview } from "./recipe-preview.js";
import { cardRecords } from "../repositories/card-records.repo.js";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
async function home(sn: string, includeStorefront = false) {
  const { data, error } = await getSupabase().rpc(includeStorefront ? "hommio_storefront_home" : "hommio_home", { p_sn: sn });
  if (error) throw error;
  return data;
}
async function items(card: CardContext) {
  const { data, error } = await getSupabase()
    .from("hommio_list_item")
    .select("id,label,purchased,revision")
    .eq("customer_id", card.customer_id)
    .eq("sn", card.sn)
    .order("created_at")
    .order("id");
  if (error) throw error;
  return data;
}
async function body(req: IncomingMessage) {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 8192) throw new Error("invalid_body");
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString());
    if (data && typeof data === "object" && !Array.isArray(data)) return data;
  } catch {}
  throw new Error("invalid_body");
}
export async function handleConsumerCards(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
): Promise<boolean> {
  const callback = url.pathname === "/api/consumer/shopify/callback";
  const match =
    /^\/api\/consumer\/cards\/([a-zA-Z0-9-]{4,80})(?:\/(shopping|connect|disconnect|me|records|community|quikr|events|coupons\/([0-9a-fA-F-]{36})\/claim|earn-surveys(?:\/([0-9a-fA-F-]{36}))?))?$/.exec(
      url.pathname,
    );
  if (!callback && !match) return false;
  const voiceRequest = match?.[2] === "quikr" && url.searchParams.get("view") === "voice";
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  try {
    if (
      req.method === "POST" &&
      (req.headers["sec-fetch-site"] === "cross-site" ||
        (voiceRequest ? req.headers["x-quikr-recording"] !== "1" : req.headers["content-type"]?.split(";")[0] !== "application/json"))
    ) {
      errorJson(res, 403, "Same-origin JSON request required.");
      return true;
    }
    if (callback) {
      if (req.method === "GET") await cardOAuthCallback(req, res, url);
      else errorJson(res, 405, "Method not allowed.");
      return true;
    }
    const sn = match![1]!.toUpperCase(),
      action = match![2] ?? "home";
    if (await serveRecipePreview(req, res, sn, action)) return true;
    const method =
      match![3] || match![4] || action === "disconnect" || action === "events"
        ? "POST"
        : "GET";
    if (
      req.method !== method &&
      !(["shopping", "community", "quikr"].includes(action) && req.method === "POST")
    ) {
      errorJson(res, 405, "Method not allowed.");
      return true;
    }
    if (action === "earn-surveys") {
      const page = await getSupabase().rpc("hommio_card_earn_page", {p_sn: sn});
      if (!page.error) {
        if (page.data === null) errorJson(res, 404, "Earning tasks are unavailable on this card.");
        else json(res, 200, page.data);
        return true;
      }
      if (page.error.code !== "PGRST202" && page.error.code !== "42883") throw page.error;
      // Older schemas can serve the same contract during a staggered rollout.
      const [card, result] = await Promise.all([
        cardContext(sn),
        getSupabase().rpc("hommio_earn_surveys", {p_sn: sn}),
      ]);
      if (card?.channel !== "dtc") {
        errorJson(res, 404, "Earning tasks are unavailable on this card.");
        return true;
      }
      if (result.error) throw result.error;
      json(res, 200, {surveys: result.data ?? []});
      return true;
    }
    if (action === "quikr" && req.method === "GET" && url.searchParams.get("view") === "menu") {
      let menu = await registeredQuikrMenu(sn);
      if (menu === undefined) {
        const [card, older] = await Promise.all([cardContext(sn), getRegisteredQuikrShortcuts(sn)]);
        menu = card && older ? {brand: card.brand, channel: card.channel, shortcuts: older.shortcuts} : null;
      }
      if (!menu) {
        errorJson(res, 404, "This card has not been registered.");
      } else {
        json(res, 200, {
          sn, brand: menu.brand, channel: menu.channel, outboundPolicy: 1,
          shortcuts: menu.shortcuts
            .filter(item => menu.channel === "dtc" || item.id !== "coupons")
            .map(({ id, label }) => ({ id, label })),
        });
      }
      return true;
    }
    const card = await cardContext(sn);
    if (!card) {
      errorJson(res, 404, "This card has not been registered.");
      return true;
    }
    if (voiceRequest) { await serveQuikrVoice(req, res, card.customer_id, sn); return true; }
    if (action === "home") {
      const [model, resolveOutbound] = await Promise.all([home(sn, true), cardOutbound(card)]);
      if (!model) {
        errorJson(res, 404, "This card has not been registered.");
        return true;
      }
      json(res, 200, {
        sn,
        outboundPolicy: 1,
        brand: model.brand,
        channel: model.channel,
        storefront: model.storefront ?? null,
        banners: model.banners.slice(0, MAX_BANNER_POSITIONS).map((v: Record<string, unknown>) => ({
          title: v.title,
          destinationType: v.destinationType === "product" || v.destinationType === "activity"
            ? v.destinationType : undefined,
          productId: v.destinationType === "product" && typeof v.productId === "string"
            ? v.productId : undefined,
          imageUrl: publicUrl(v.imageUrl),
          alt: v.alt,
          ctaLabel: typeof v.ctaLabel === "string" ? v.ctaLabel.slice(0, 80) : null,
          detail: typeof v.detail === "string" ? v.detail.slice(0, 120) : null,
          detailCaption: typeof v.detailCaption === "string" ? v.detailCaption.slice(0, 120) : null,
          url: resolveOutbound(v.url),
          background:
            typeof v.background === "string" &&
            /^#[0-9a-f]{6}$/i.test(v.background)
              ? v.background
              : null,
        })),
        products: model.products.map((p: Record<string, unknown>) => ({
          id: p.id,
          title: p.title,
          price: typeof p.price === "string" ? p.price : null,
          imageUrl: publicUrl(p.imageUrl),
          url: resolveOutbound(p.url),
        })),
      });
      return true;
    }
    if (action === "community") {
      await serveCardCommunity(req, res, card, req.method === "POST" ? await body(req) : undefined);
      return true;
    }
    if (action === "quikr" && req.method === "GET") {
      const result = await getRegisteredQuikrShortcuts(sn);
      if (result) {
        const resolveOutbound = await cardOutbound(card);
        const shortcuts = result.shortcuts
          .filter(shortcut => card.channel === "dtc" || shortcut.id !== "coupons")
          .map(shortcut => ({ ...shortcut, url: resolveOutbound(shortcut.url) }));
        json(res, 200, { shortcuts });
      } else errorJson(res, 404, "This card has not been registered.");
      return true;
    }
    const couponId = match![3];
    if (couponId) {
      if (!uuid.test(couponId)) {
        errorJson(res, 400, "Invalid coupon.");
        return true;
      }
      const result = await claimCardCoupon(card, couponId);
      json(res, result.status, result.body);
      return true;
    }
    if (action.startsWith("earn-surveys")) {
      if (card.channel !== "dtc") {
        errorJson(res, 404, "Earning tasks are unavailable on this card.");
        return true;
      }
      const surveyId = match![4]!;
      const db = getSupabase();
      const value = await body(req);
      if (!uuid.test(surveyId) || typeof value.operationId !== "string" ||
          !uuid.test(value.operationId) || !Array.isArray(value.answers)) {
        errorJson(res, 400, "The survey submission is invalid.");
        return true;
      }
      const {data, error} = await db.rpc("hommio_submit_earn_survey", {
        p_sn: sn, p_id: surveyId, p_operation: value.operationId, p_answers: value.answers,
      });
      if (error) throw error;
      if (data?.state === "invalid") errorJson(res, 400, "Check your answers and try again.");
      else if (data?.state !== "completed") errorJson(res, 409, "This survey is no longer available for this card.");
      else json(res, 200, data);
      return true;
    }
    if (action === "me" || action === "connect" || action === "disconnect")
      await cardAccount(req, res, card, action);
    else if (action === "records") {
      const [records, resolveOutbound] = await Promise.all([cardRecords(card), cardOutbound(card)]);
      json(res, 200, { ...records, outboundPolicy: 1, shopUrl: resolveOutbound(records.shopUrl) });
    }
    else if (action === "events") {
      const v = await body(req);
      if (
        !uuid.test(v.id) ||
        ![
          "open_card",
          "recommendation_click",
          "community_product_click",
          "outbound_jump",
          "quikr_open",
        ].includes(v.name)
      ) {
        errorJson(res, 400, "Invalid activity.");
        return true;
      }
      const properties: Record<string, string> = { source: "registered_card" };
      for (const key of [
        "product_id",
        "coupon_id",
        "post_id",
        "candidate_id",
        "tag",
        "query",
      ]) {
        const val = v.properties?.[key];
        if (typeof val === "string" && val.length <= 500) properties[key] = val;
      }
      const { error } = await getSupabase()
        .from("hommio_event")
        .upsert(
          {
            id: v.id,
            customer_id: card.customer_id,
            sn,
            channel: card.channel,
            name: v.name,
            occurred_at: new Date().toISOString(),
            properties,
          },
          { onConflict: "id", ignoreDuplicates: true },
        );
      if (error) throw error;
      json(res, 200, { recorded: true });
    } else if (action === "shopping") {
      if (req.method === "POST") {
        const v = await body(req),
          mode = v.action ?? "add";
        if (
          !uuid.test(v.id) ||
          !uuid.test(v.operationId) ||
          !["add", "edit", "remove"].includes(mode) ||
          (mode !== "remove" &&
            (typeof v.label !== "string" ||
              !v.label.trim() ||
              v.label.length > 160)) ||
          (mode !== "add" &&
            (!Number.isInteger(v.revision) || v.revision < 1)) ||
          (mode === "edit" && typeof v.purchased !== "boolean")
        ) {
          errorJson(res, 400, "Invalid shopping item.");
          return true;
        }
        const { error } = await getSupabase().rpc("hommio_edit_list", {
          p_customer: card.customer_id,
          p_sn: sn,
          p_operation: v.operationId,
          p_id: v.id,
          p_action: mode,
          p_label: mode === "remove" ? null : v.label.trim(),
          p_purchased: mode === "edit" ? v.purchased : null,
          p_revision: mode === "add" ? null : v.revision,
        });
        if (error) {
          if (["40001", "23505"].includes(error.code)) {
            errorJson(res, 409, "The list changed. Please refresh.");
            return true;
          }
          throw error;
        }
      }
      const [list, recommendations, resolveOutbound, recipes] = await Promise.all([
        items(card),
        getSupabase().rpc("hommio_shopping_recommendations", { p_sn: sn }),
        cardOutbound(card),
        recipeLibrary(card.customer_id, card.channel, false),
      ]);
      // Recommendation rollout must not interrupt the household list.
      if (recommendations.error && recommendations.error.code !== "PGRST202") {
        throw recommendations.error;
      }
      json(res, 200, {
        items: list,
        ...(recipes && { recipes: recipes.map(recipe => ({
          ...recipe,
          imageUrl: cardMediaUrl(recipe.imageUrl),
          ingredients: recipe.ingredients.map(ingredient => ({
            ...ingredient,
            ...(ingredient.imageUrl !== undefined && { imageUrl: cardMediaUrl(ingredient.imageUrl) }),
            product: ingredient.product && {
              ...ingredient.product,
              imageUrl: cardMediaUrl(ingredient.product.imageUrl),
              url: resolveOutbound(ingredient.product.url),
            },
          })),
        })) }),
        recommendations: (recommendations.data ?? []).map((product: Record<string, unknown>) => ({
          id: product.id,
          title: product.title,
          imageUrl: publicUrl(product.imageUrl),
          price: product.price,
          url: resolveOutbound(product.url),
        })),
      });
    } else if (action === "quikr") {
      const v = await body(req);
      if (typeof v.text !== "string" || !v.text.trim() || v.text.length > 500) {
        errorJson(res, 400, "Enter a short question.");
        return true;
      }
      const [doc, model, resolveOutbound] = await Promise.all([
        readQuikrDocumentForSearch(card.customer_id, card.channel),
        home(sn),
        cardOutbound(card),
      ]);
      const visibleProducts = new Set((model?.products ?? []).map((item: {id: string}) => "product:" + item.id));
      const candidates = doc.entries.flatMap((entry) => {
        if (entry.source === "product") return visibleProducts.has(entry.id) ? [{ ...entry, url: resolveOutbound(entry.url) ?? "" }] : [];
        if (entry.id === "shortcut:products" || entry.id === "shortcut:coupons") {
          return [{ ...entry, url: "/p/" + sn + (entry.id === "shortcut:coupons" ? "/coupons" : "/quikr") }];
        }
        if (entry.source === "coupon") return [];
        if (entry.source === "campaign") {
          const id = entry.id.replace(/^campaign:/, "");
          return model?.campaignIds?.includes(id)
            ? [{ ...entry, url: "/p/" + sn }]
            : [];
        }
        const url = resolveOutbound(entry.url);
        return url ? [{ ...entry, url }] : [];
      });
      const result = await matchQuikrGuide(doc.body, candidates, v.text.trim(), process.env.GROQ_API_KEY);
      const { error: eventError } = await getSupabase()
        .from("hommio_event")
        .insert({
          customer_id: card.customer_id,
          sn,
          channel: card.channel,
          name: "quikr_search",
          occurred_at: new Date().toISOString(),
          properties: {
            query: containsPrivateQuikrDetails(v.text) ? "[private details omitted]" : v.text.trim(),
            outcome: result.found ? "hit" : "none",
          },
        });
      if (eventError) console.error("[consumer-cards] Quikr event unavailable");
      json(res, 200, result);
    }
  } catch (err) {
    if (err instanceof Error && err.message === "invalid_body")
      errorJson(res, 400, "Invalid request.");
    else {
      console.error("[consumer-cards]", {
        path: callback ? "callback" : (match?.[2] ?? "home"),
        code: (err as { code?: string })?.code,
      });
      errorJson(res, 503, "This service is temporarily unavailable.");
    }
  }
  return true;
}
