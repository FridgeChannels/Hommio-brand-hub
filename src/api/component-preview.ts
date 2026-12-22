import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import type { Channel } from "../hommio/brand-console.js";
import { AuthError } from "../lib/auth/errors.js";
import { isUuid } from "../repositories/hommio-brand.repo.js";
import { recipeLibrary } from "../repositories/hommio-recipes.repo.js";
import { brandChannels } from "./brand-channel.js";
import { cardMediaUrl, cardOutbound, cardOutboundPolicy } from "./card-outbound.js";
import { matchCardQuikr } from "./card-quikr-search.js";
import { getCardQuikrShortcuts, quikrDeliveryUrl, readQuikrDocumentForSearch } from "./card-quikr-shortcuts.js";
import { readPreviewBanner } from "./for-you-data.js";
import { errorJson, json, readJsonBody } from "./http.js";
import { profileInput, readProfileScene } from "./profile-preview.js";
import { recipePreviewView } from "./recipe-preview.js";
import { requireCurrentCustomer } from "./tenant-context.js";

const path = "/api/admin/component-preview";
const views = ["/appearance", "/banner", "/quikr", "/quikr-card", "/recipe"];
type Scope = { owner: number; actor: string; channel: Channel };

class PreviewError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

async function quikr(scope: Scope, url: URL, body: Record<string, unknown> | undefined) {
  const { owner, actor, channel } = scope;
  const resolve = () => cardOutbound({ customer_id: owner, channel });
  const profile = () => readProfileScene(owner, profileInput({ channel }), actor);
  if (!body && url.searchParams.get("view") !== "products") {
    const [shortcuts, resolveOutbound] = await Promise.all([getCardQuikrShortcuts(owner, channel), resolve()]);
    return { shortcuts: shortcuts.filter(item => channel === "dtc" || item.id !== "coupons")
      .map(({ id, label, url }) => ({ id, label, url: resolveOutbound(quikrDeliveryUrl(url)) })) };
  }
  if (!body) return { products: (await profile()).published.home.products };
  const { question } = body;
  if (typeof question !== "string" || !question.trim() || question.length > 500)
    throw new PreviewError(400, "Enter a short question.");
  const [guide, scene, resolveOutbound] = await Promise.all([readQuikrDocumentForSearch(owner, channel), profile(), resolve()]);
  return matchCardQuikr(guide, question, {
    channel, resolveOutbound,
    products: scene.published.home.products.map(item => String(item.id)),
    campaigns: (scene.published.placements as { campaignId: string; position?: number }[])
      .filter(item => item.position && item.position <= 5).map(item => item.campaignId),
    destinations: { products: "/preview/products", coupons: "/preview/coupons", campaign: "/preview/banner" },
  });
}

async function recipe(scope: Scope, body: Record<string, unknown>) {
  if (typeof body.id !== "string" || !isUuid(body.id) || Object.keys(body).length !== 1)
    throw new PreviewError(400, "Save this recipe to preview it.");
  const saved = (await recipeLibrary(scope.owner, scope.channel, true))?.find(row => row.id === body.id);
  if (!saved) throw new PreviewError(404, "Recipe is unavailable on this channel.");
  return { recipe: recipePreviewView(saved) };
}

async function banner(scope: Scope, body: Record<string, unknown>) {
  const { owner, channel } = scope;
  const imageUrl = cardMediaUrl(body.imageUrl);
  if (!imageUrl) throw new PreviewError(400, "Choose a Banner image.");
  const text = (key: string, max: number) => typeof body[key] === "string" ? body[key].slice(0, max) : undefined;
  const input = {
    title: text("title", 300), alt: text("alt", 300), imageUrl, ctaLabel: text("ctaLabel", 100),
    background: /^#[a-f0-9]{6}$/i.test(String(body.background)) ? body.background : undefined,
    destinationType: body.destinationType === "product" ? "product" : "activity",
    productId: typeof body.productId === "string" && isUuid(body.productId) ? body.productId : undefined,
    url: body.destinationType === "activity" ? body.url : null,
  };
  const policy = cardOutboundPolicy({ customer_id: owner, channel });
  return { banner: await readPreviewBanner(owner, channel, input, policy) };
}

export async function handleComponentPreview(req: IncomingMessage, res: ServerResponse, url: URL) {
  res.setHeader("Cache-Control", "private, no-store");
  try {
    const route = url.pathname;
    if (!views.some(view => route === path + view))
      throw new PreviewError(404, "This preview is unavailable.");
    if (route === path + "/quikr-card" && (process.env.NODE_ENV === "production" ||
        !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress ?? "")))
      throw new PreviewError(404, "This preview is unavailable.");
    const method = req.method;
    const supported = route === path + "/appearance" ? method === "GET" :
      method === "POST" || (method === "GET" && route === path + "/quikr");
    if (!supported)
      throw new PreviewError(405, "Method not allowed.");
    if (method === "POST" && (req.headers["sec-fetch-site"] === "cross-site" ||
        req.headers["content-type"]?.split(";")[0] !== "application/json"))
      throw new PreviewError(403, "A same-origin JSON request is required.");
    const { customer, authUser } = await requireCurrentCustomer(req, res);
    const channel = url.searchParams.get("channel");
    if ((channel !== "dtc" && channel !== "amazon") || !brandChannels(customer.product_line).includes(channel))
      throw new PreviewError(403, "This channel is unavailable.");
    const scope: Scope = { owner: Number(customer.id), actor: authUser.id, channel };
    const body: unknown = method === "POST" ? await readJsonBody(req, 12_000) : undefined;
    if (method === "POST" && (!body || typeof body !== "object" || Array.isArray(body)))
      throw new PreviewError(400, "Invalid preview request.");
    const payload = body as Record<string, unknown>;
    if (route === path + "/quikr-card") {
      const { data: sn, error } = await getSupabase().rpc("hommio_default_quikr_card", {
        p_customer: scope.owner, p_channel: channel,
      });
      if (error || !sn) throw new PreviewError(503, "The default test card could not be registered.");
      json(res, 200, { sn });
      return;
    }
    if (route === path + "/appearance") {
      const { data, error } = await getSupabase().rpc("hommio_brand_appearance", { p_customer: scope.owner });
      if (error) throw error;
      json(res, 200, { appearance: data ?? { name: customer.nickname } });
      return;
    }
    const result = route === path + "/quikr" ? await quikr(scope, url, payload) :
      route === path + "/banner" ? await banner(scope, payload) :
      await recipe(scope, payload);
    json(res, 200, result);
  } catch (error) {
    const status = error instanceof PreviewError ? error.status : error instanceof AuthError ? error.statusCode :
      error instanceof SyntaxError ? 400 : 503;
    errorJson(res, status, error instanceof PreviewError || error instanceof AuthError ? error.message :
      status === 400 ? "Invalid preview request." : "Preview request could not be completed. Try again.");
  }
}
