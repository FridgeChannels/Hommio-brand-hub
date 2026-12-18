import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { json, errorJson } from "./http.js";
import {
  cardAccount,
  cardOAuthCallback,
} from "./card-account.js";
import { cardContext, type CardContext } from "./registered-card.js";
import { bannerShopOrigins, forYouData, resolveCampaignBannerDetails, includeBrandDefault, resolveDefaultBanner, type ForYouModel, type ForYouPresentation } from "./for-you-data.js";
import { serveQuikrVoice } from "./quikr-voice.js";
import { openRouterApiKey } from "../hommio/openrouter.js";
import { containsPrivateQuikrDetails, matchQuikrGuide } from "../hommio/quikr-interpret.js";
import { registeredQuikrMenu, getRegisteredQuikrShortcuts, quikrDeliveryUrl, readQuikrDocumentForSearch } from "./card-quikr-shortcuts.js";
import { serveCardCommunity, type CardCommunityRead } from "./card-community.js";
import { claimCardCoupon } from "./card-coupon-claim.js";
import { cardOutbound, cardMediaUrl, cardPagePresentation, outboundResolver, publicUrl } from "./card-outbound.js";
import { readCatalogProductDestination } from "./catalog-product-destination.js";
import { editKitchenBatch, validKitchenBatch } from "./card-shopping.js";
import { recipeLibrary } from "../repositories/hommio-recipes.repo.js";
import { serveRecipePreview } from "./recipe-preview.js";
import { serveExperiencePreview } from "./experience-preview.js";
import { cardSessionHash, currentTokiMember, sendTokiEarning, tokiCardAction, tokiWallet } from "./card-loyalty.js";
import { refreshQuikrSnapshot } from "../repositories/hommio-quikr.repo.js";
import { personalAudience, type PersonalAudience } from "./card-audience.js";
import { cardRecords, cardCouponOffers, hommioWalletRecords, quikrWallet, type HommioWalletSnapshot } from "../repositories/card-records.repo.js";
import { bannerMediaPath, preloadPublicBanner, serveCardBannerMedia } from "./card-banner-media.js";
import { cardHeroDataUrl } from "../hommio/card-hero-image.js";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

interface CardHomeRead {
  card: CardContext;
  home?: ForYouModel | null;
  presentation?: ForYouPresentation;
  hasReadyCoupon?: boolean | null;
  heroWebp?: string | null;
}

type CardWalletSnapshot = HommioWalletSnapshot & { outbound: Parameters<typeof outboundResolver>[0] & Pick<ForYouPresentation, "appearance"> };

interface CardWalletRead {
  card: CardContext;
  wallet?: CardWalletSnapshot;
  tokiWallet?: CardWalletSnapshot;
}

async function readCardPage<T>(name: "hommio_card_home_read" | "hommio_card_home_with_hero" | "hommio_card_wallet_read" | "hommio_card_community_read", sn: string): Promise<T | null | undefined> {
  const { data, error } = await getSupabase().rpc(name, { p_sn: sn });
  if (error?.code === "PGRST202" || error?.code === "42883") return undefined;
  if (error) throw error;
  return data;
}

async function sendRegisteredHome(res: ServerResponse, card: CardContext, model: ForYouModel, presentation?: ForYouPresentation,
  hasReadyCoupon?: boolean | null, heroWebp?: string | null) {
  const delivered = model.banners ?? [];
  const campaigns = model.campaignIds?.length === 0 ? [] : delivered.filter(banner => publicUrl(banner.imageUrl));
  const [banners, fallback] = await Promise.all([
    campaigns.length ? resolveCampaignBannerDetails(card.customer_id, { ...model, banners: campaigns }, presentation) : [] as ForYouModel["banners"],
    !campaigns.length || includeBrandDefault(campaigns) ? resolveDefaultBanner(card.customer_id, card.channel,
      model.campaignIds?.length ? [] : delivered, bannerShopOrigins(model, presentation)) : null,
  ]);
  if (fallback) banners.push({ ...fallback, title: fallback.title || presentation?.appearance?.name || model.brand });
  const page = forYouData({ ...model, banners }, presentation);
  const first = page.banners[0];
  const hasOriginalHero = campaigns.length > 0 && campaigns[0] === delivered[0];
  const initialHeroImage = hasOriginalHero && page.channel === "dtc" ? cardHeroDataUrl(heroWebp) : undefined;
  if (page.channel === "dtc" && first?.imageUrl?.startsWith("https://") && !initialHeroImage) first.imageUrl = preloadPublicBanner(first.imageUrl);
  json(res, 200, { sn: card.sn, outboundPolicy: 1, ...page, ...(initialHeroImage && { initialHeroImage }),
    ...(typeof hasReadyCoupon === "boolean" && { hasReadyCoupon }) });
}

async function earnActions(req: IncomingMessage, res: ServerResponse, sn: string) {
  const hash = cardSessionHash(req, sn);
  const read = async (shopper: string | null) => {
    const { data, error } = await getSupabase().rpc("hommio_card_earn_actions", {
      p_sn: sn, p_hash: hash, p_shopper: shopper,
    });
    if (error?.code === "PGRST202" || error?.code === "42883") return { tasks: [] };
    if (error) throw error;
    return data;
  };
  let model = await read(null);
  if (model?.state === "verify_member") {
    const identity = await currentTokiMember(req, { sn, customer_id: model.customer }).catch(() => null);
    model = identity?.state === "member" ? await read(identity.shopper)
      : { provider: "toki", state: identity?.state ?? "unavailable", tasks: [] };
    if (model?.state === "verify_member") model = { provider: "toki", state: "guest", tasks: [] };
  }
  if (!model) errorJson(res, 404, "Earning tasks are unavailable on this card.");
  else json(res, 200, model);
}

async function home(sn: string, includeStorefront = false) {
  const { data, error } = await getSupabase().rpc(includeStorefront ? "hommio_storefront_home" : "hommio_home", { p_sn: sn });
  if (error) throw error;
  return data;
}
async function memberHome(req:IncomingMessage,card:CardContext,res:ServerResponse,resolved?:Promise<PersonalAudience | undefined>) {
  if(card.needs&&(card.needs.klaviyo_segment||card.needs.toki_tier)){
    const {args}=await resolved ?? await personalAudience(req,card,card.needs,card.toki&&card.tier_targeted,res);
    const {data,error}=await getSupabase().rpc("hommio_card_personal_action",{...args,p_action:"home"});
    if(error)throw error;
    return data;
  }
  if (!card.toki || !card.tier_targeted) return home(card.sn,true);
  const identity = await currentTokiMember(req,card).catch(()=>null);
  const {data,error} = await getSupabase().rpc("hommio_toki_storefront_home", {
    p_sn:card.sn,p_hash:cardSessionHash(req,card.sn),p_tier:identity?.state==="member" ? identity.member.tier : null,
  });
  if (error) throw error;
  return data;
}
async function items(card: CardContext) {
  const read = (fields: string) => getSupabase()
    .from("hommio_list_item")
    .select(fields)
    .eq("customer_id", card.customer_id)
    .eq("sn", card.sn)
    .order("created_at")
    .order("id");
  const fields = "id,label,purchased,revision";
  const current = await read(fields + ",kitchen");
  if (!current.error) {
    const list = current.data ?? [];
    return { items: list, ...(list.every(row => Object.hasOwn(row, "kitchen")) && { kitchenVersion: 1 }) };
  }
  if (!["42703", "PGRST204"].includes(current.error.code)) throw current.error;
  const legacy = await read(fields);
  if (legacy.error) throw legacy.error;
  return { items: legacy.data ?? [] };
}
async function body(req: IncomingMessage, limit = 8192) {
  const chunks: Buffer[] = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > limit) throw new Error("invalid_body");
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
  if (url.pathname.startsWith(bannerMediaPath)) return serveCardBannerMedia(req, res, url);
  const callback = url.pathname === "/api/consumer/shopify/callback";
  const match =
    /^\/api\/consumer\/cards\/([a-zA-Z0-9-]{4,80})(?:\/(product|shopping|connect|disconnect|me|records|community|quikr|events|recipe-read|earn-actions|purchase-intent|coupons\/([0-9a-fA-F-]{36})\/claim|earn-surveys(?:\/([0-9a-fA-F-]{36}))?))?$/.exec(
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
    if (await serveExperiencePreview(req, res, sn, action)) return true;
    const method =
      match![3] || match![4] || ["disconnect", "events", "recipe-read", "purchase-intent"].includes(action)
        ? "POST"
        : "GET";
    if (
      req.method !== method &&
      !(["shopping", "community", "quikr"].includes(action) && req.method === "POST")
    ) {
      errorJson(res, 405, "Method not allowed.");
      return true;
    }
    if (action === "earn-actions") {
      await earnActions(req, res, sn);
      return true;
    }
    if (action === "purchase-intent") {
      const { productId } = await body(req);
      const hash = cardSessionHash(req,sn);
      if (!hash || typeof productId !== "string" || !uuid.test(productId)) {
        json(res, 200, {});
        return true;
      }
      const { data, error } = await getSupabase().rpc("hommio_create_purchase_intent", {
        p_sn: sn, p_hash: hash, p_product: productId,
      });
      if (error && error.code !== "PGRST202" && error.code !== "42883") throw error;
      json(res, 200, data ?? {});
      return true;
    }
    if (action === "earn-surveys") {
      const page = await getSupabase().rpc("hommio_card_earn_page", {p_sn: sn});
      if (!page.error) {
        if (page.data === null) errorJson(res, 404, "Earning tasks are unavailable on this card.");
        else if (page.data.needs) {
          const {args}=await personalAudience(req,{sn,customer_id:page.data.customer},page.data.needs,page.data.toki&&page.data.tierTargeted,res);
          const {data,error}=await getSupabase().rpc("hommio_card_personal_action",{...args,p_action:"list"});
          if(error)throw error;
          json(res,200,{surveys:data});
        } else if (page.data.toki) {
          const hash = cardSessionHash(req,sn);
          const identity = hash && page.data.tierTargeted ? await currentTokiMember(req,{sn,customer_id:page.data.customer}).catch(()=>null) : null;
          const {data,error} = await getSupabase().rpc("hommio_toki_earn_surveys",{
            p_sn:sn,p_id:null,p_hash:hash,p_tier:identity?.state==="member" ? identity.member.tier : null,
          });
          if (error) throw error;
          json(res,200,{surveys:data});
        } else json(res, 200, page.data);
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
        menu = card && older ? {brand: card.brand, appearance:null, channel: card.channel, shortcuts: older.shortcuts} : null;
      }
      if (!menu) {
        errorJson(res, 404, "This card has not been registered.");
      } else {
        json(res, 200, {
          sn, brand: menu.brand, appearance:menu.appearance, channel: menu.channel, outboundPolicy: 1,
          shortcuts: menu.shortcuts
            .filter(item => menu.channel === "dtc" || item.id !== "coupons")
            .map(({ id, label }) => ({ id, label })),
        });
      }
      return true;
    }
    const listView = action === "shopping" && req.method === "GET" && url.searchParams.get("view") === "list";
    if (listView) {
      const { data, error } = await getSupabase().rpc("hommio_card_shopping_list", { p_sn: sn });
      if (error && error.code !== "PGRST202" && error.code !== "42883") throw error;
      if (!error) {
        if (data === null) {
          errorJson(res, 404, "This card has not been registered.");
          return true;
        }
        if (data.channel === "dtc") {
          json(res, 200, data);
          return true;
        }
      }
    }
    const wantsHero = action === "home" && req.headers?.["x-hommio-hero"] === "inline";
    const homeWithHero = wantsHero ? await readCardPage<CardHomeRead>("hommio_card_home_with_hero", sn) : undefined;
    const homeRead = action === "home" && homeWithHero === undefined
      ? await readCardPage<CardHomeRead>("hommio_card_home_read", sn) : homeWithHero;
    const walletRead = action === "records" ? await readCardPage<CardWalletRead>("hommio_card_wallet_read", sn) : undefined;
    const communityRead = action === "community" && req.method === "GET"
      ? await readCardPage<CardCommunityRead>("hommio_card_community_read", sn) : undefined;
    const searchesQuikr = action==="quikr" && req.method==="POST" && !voiceRequest;
    const checksCampaigns = action === "home" || searchesQuikr;
    const targetArea = action === "records" || Boolean(match![3]) ? "reward"
      : checksCampaigns ? "home" : action.startsWith("earn-surveys") ? "survey" : undefined;
    const context = homeRead?.card ?? walletRead?.card ?? communityRead?.card;
    const card = homeRead === null || walletRead === null || communityRead === null
      ? null : targetArea && cardSessionHash(req,sn)
        ? await cardContext(sn,targetArea)
        : context ?? await cardContext(sn);
    if (!card) {
      errorJson(res, 404, "This card has not been registered.");
      return true;
    }
    if (action === "product") {
      const id = url.searchParams.get("productId");
      const result = card.channel === "dtc" && id && uuid.test(id)
        ? await readCatalogProductDestination(card.customer_id, card.channel, id, url.searchParams.get("view") === "destination") : null;
      if (result) json(res, 200, result);
      else errorJson(res, 404, "This product is unavailable on this card.");
      return true;
    }
    const offerAudience = () => !card.toki && card.needs?.klaviyo_segment
      ? personalAudience(req,card,card.needs,false,res) : undefined;
    if (voiceRequest) { await serveQuikrVoice(req, res, sn); return true; }
    if (action === "home") {
      if (homeRead && "home" in homeRead && !card.needs?.klaviyo_segment && !card.needs?.toki_tier && !(card.toki && card.tier_targeted)) {
        if (!homeRead.home) errorJson(res, 404, "This card has not been registered.");
        else await sendRegisteredHome(res, card, homeRead.home, homeRead.presentation, homeRead.hasReadyCoupon, homeWithHero?.heroWebp);
        return true;
      }
      const [model, presentation] = await Promise.all([memberHome(req,card,res),
        getSupabase().rpc("hommio_for_you_presentation",{p_customer:card.customer_id,p_channel:card.channel})]);
      if(presentation.error)throw presentation.error;
      if (!model) {
        errorJson(res, 404, "This card has not been registered.");
        return true;
      }
      await sendRegisteredHome(res, card, model, presentation.data ?? {});
      return true;
    }
    if (action === "community") {
      await serveCardCommunity(req, res, card, req.method === "POST" ? await body(req) : undefined, communityRead ?? undefined);
      return true;
    }
    if (action === "quikr" && req.method === "GET") {
      const [result, dtcOutbound] = await Promise.all([
        getRegisteredQuikrShortcuts(sn),
        card.channel === "dtc" ? cardOutbound(card) : undefined,
      ]);
      if (result) {
        const resolveOutbound = dtcOutbound ?? await cardOutbound(card);
        const shortcuts = result.shortcuts
          .filter(shortcut => card.channel === "dtc" || shortcut.id !== "coupons")
          .map(shortcut => ({ ...shortcut, url: resolveOutbound(quikrDeliveryUrl(shortcut.url)) }));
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
      const result = await claimCardCoupon(card, couponId, await offerAudience());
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
      const args = {p_sn:sn,p_id:surveyId,p_operation:value.operationId,p_answers:value.answers};
      const audience=card.needs&&(card.needs.klaviyo_segment||card.needs.toki_tier)?await personalAudience(req,card,card.needs,card.toki):null;
      const identity = audience?audience.identity:card.toki?await currentTokiMember(req,card).catch(()=>null):null;
      const {data,error} = audience ? await db.rpc("hommio_card_personal_action",{
        ...args,...audience.args,p_action:"submit",
      }) : card.toki ? await db.rpc("hommio_submit_native_toki_survey", {
        ...args,p_hash:cardSessionHash(req,sn),p_shopper:identity?.state==="member" ? identity.shopper : null,
        p_tier:identity?.state==="member" ? identity.member.tier : null,
      }) : await db.rpc("hommio_submit_earn_survey",args);
      if (!error && data?.state==="membership_required") {
        if (!identity) errorJson(res,503,"Membership is temporarily unavailable. Your answers have not been submitted.");
        else if (identity.state==="unmatched") errorJson(res,409,"No rewards membership was found for this Shopify account.");
        else errorJson(res,401,"Sign in with your store membership to take this rewarded survey.");
        return true;
      }
      if (!error && card.toki && data?.state==="completed") {
        const result = data.requested>0 && identity?.state==="member"
          ? await sendTokiEarning(identity,"survey:"+surveyId,value.operationId) : undefined;
        json(res,200,{state:"completed",points:result?.points??0,reward:result?.reward});
        return true;
      }
      if (error) throw error;
      if (data?.state === "invalid") errorJson(res, 400, "Check your answers and try again.");
      else if (data?.state !== "completed") errorJson(res, 409, "This survey is no longer available for this card.");
      else json(res, 200, data);
      return true;
    }
    if (action === "me" || action === "connect" || action === "disconnect")
      await cardAccount(req, res, card, action);
    else if (action === "records") {
      const walletCard = walletRead?.card;
      const snapshot = walletCard && walletCard.customer_id === card.customer_id && walletCard.sn === card.sn
        && walletCard.channel === card.channel && walletCard.toki === card.toki
        ? card.toki ? walletRead?.tokiWallet : walletRead?.wallet
        : undefined;
      const audience = offerAudience();
      const filtered = snapshot && audience ? await cardCouponOffers(card, audience) : undefined;
      if (filtered?.error) throw filtered.error;
      const [records, resolveOutbound, personal] = snapshot
        ? [hommioWalletRecords(card, filtered ? { ...snapshot, offers: filtered.data ?? [] } : snapshot, snapshot.outbound.appearance),
          outboundResolver(snapshot.outbound), card.toki ? await tokiWallet(req, card, snapshot.tokiReady) : undefined] as const
        : await Promise.all([cardRecords(card,audience), cardOutbound(card), card.toki ? tokiWallet(req, card) : undefined]);
      const { toki, ...wallet } = records as typeof records & { toki?: boolean };
      const loyalty = personal ?? (toki ? await tokiWallet(req,card) : undefined);
      if (url.searchParams.get("view") === "quikr") {
        const scoped = card.channel !== "dtc" || loyalty ? { coupons: [], offers: [] }
          : await quikrWallet(card, wallet, async () => {
            // The reward audience includes home targeting. Reuse the same verified identity for both reads.
            const model = await memberHome(req, card, res, audience);
            return model?.products?.map((p: { id: string }) => p.id) ?? [];
          });
        json(res, 200, { sn, brand: wallet.brand, channel: card.channel, points: wallet.points, loyalty, ...scoped });
        return true;
      }
      const coupons = wallet.coupons.map(coupon => "shopUrl" in coupon
        ? { ...coupon, shopUrl: resolveOutbound(coupon.shopUrl) }
        : coupon);
      const shopUrl = resolveOutbound(wallet.shopUrl) ?? wallet.shopUrl;
      json(res, 200, { ...wallet, coupons, loyalty, outboundPolicy: 1, shopUrl });
    }
    else if (action === "recipe-read") {
      const value = await body(req);
      if (card.channel !== "dtc" || typeof value.recipeId !== "string" || !uuid.test(value.recipeId) ||
          !(value.attempt === undefined || (typeof value.attempt === "string" && uuid.test(value.attempt)))) {
        errorJson(res, 400, "Choose a published recipe and a valid reading attempt.");
        return true;
      }
      if(card.toki){json(res,200,(await tokiCardAction(req,card,action,value)) ?? {completed:false}); return true;}
      const { data, error } = await getSupabase().rpc("hommio_record_recipe_read", {
        p_sn: card.sn, p_recipe: value.recipeId, p_attempt: value.attempt ?? null,
      });
      if (error && error.code !== "PGRST202") throw error;
      json(res, 200, data ?? { completed: false });
    }
    else if (action === "events") {
      const v = await body(req);
      if (
        !uuid.test(v.id) ||
        ![
          "open_card",
          "product_impression",
          "recommendation_click",
          "purchase_cta_click",
          "community_product_click",
          "outbound_jump",
          "quikr_open",
        ].includes(v.name)
      ) {
        errorJson(res, 400, "Invalid activity.");
        return true;
      }
      if (v.name === "purchase_cta_click" && (card.channel !== "dtc" ||
          typeof v.properties?.product_id !== "string" || !uuid.test(v.properties.product_id))) {
        errorJson(res, 400, "Choose a valid DTC product for the purchase action.");
        return true;
      }
      if(card.toki && ["open_card","recommendation_click","purchase_cta_click"].includes(v.name)){
        json(res,200,await tokiCardAction(req,card,action,{id:v.id,name:v.name,product_id:v.properties?.product_id})); return true;
      }
      const db = getSupabase();
      if (v.name === "product_impression") {
        const productId = v.properties?.product_id;
        if (card.channel !== "dtc" || typeof productId !== "string" || !uuid.test(productId)) {
          errorJson(res, 400, "Choose a valid DTC recommendation.");
          return true;
        }
        const { data, error } = await db.from("hommio_product_list_item")
          .select("product_id,hommio_product!inner(id)")
          .eq("customer_id", card.customer_id).eq("channel", card.channel).eq("product_id", productId)
          .or("status.is.null,status.not.in.(draft,archived)", { referencedTable: "hommio_product" })
          .maybeSingle();
        if (error) throw error;
        if (!data) {
          errorJson(res, 404, "This product is no longer featured on the card.");
          return true;
        }
      }
      if (v.name === "open_card") {
        const { error } = await db.rpc("hommio_record_card_open", {
          p_customer: card.customer_id, p_sn: card.sn, p_event: v.id,
        });
        if (!error) {
          json(res, 200, { recorded: true });
          return true;
        }
        if (error.code !== "PGRST202" && error.code !== "42883") throw error;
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
      if (card.channel === "dtc" && v.name === "quikr_open") {
        delete properties.query;
        const searchId = v.properties?.search_id;
        if (searchId !== undefined) {
          if (typeof searchId !== "string" || !uuid.test(searchId) || !properties.candidate_id) {
            errorJson(res, 400, "Choose a valid search result.");
            return true;
          }
          const { data, error } = await db.from("hommio_event").select("properties")
            .eq("id", searchId).eq("customer_id", card.customer_id).eq("channel", card.channel)
            .eq("sn", card.sn).eq("name", "quikr_search").maybeSingle();
          if (error) throw error;
          const resultIds = data?.properties?.result_ids;
          if (!Array.isArray(resultIds) || !resultIds.includes(properties.candidate_id)) {
            errorJson(res, 400, "Choose a valid search result.");
            return true;
          }
          properties.search_id = searchId.toLowerCase();
          if (typeof data?.properties?.query === "string") properties.query = data.properties.query;
        }
      }
      const { error } = await db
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
      if (card.channel === "dtc" && listView) {
        const [list, { identity }] = await Promise.all([items(card), cardPagePresentation(card)]);
        json(res, 200, { ...identity, ...list, detailsDeferred: true });
        return true;
      }
      if (req.method === "POST") {
        const v = await body(req, 64 * 1024);
        const mode = v.action ?? "add";
        const batch = mode === "batch";
        if (batch ? !validKitchenBatch(v) : (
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
        )) {
          errorJson(res, 400, "Invalid shopping item.");
          return true;
        }
        const error = batch ? await editKitchenBatch(req, card, v)
          : card.toki && mode === "add"
            ? await tokiCardAction(req, card, action, v).then(() => null, error => error)
            : (await getSupabase().rpc("hommio_edit_list", {
              p_customer: card.customer_id,
              p_sn: sn,
              p_operation: v.operationId,
              p_id: v.id,
              p_action: mode,
              p_label: mode === "remove" ? null : v.label.trim(),
              p_purchased: mode === "edit" ? v.purchased : null,
              p_revision: mode === "add" ? null : v.revision,
            })).error;
        if (error) {
          if (["40001", "23505"].includes(error.code)) {
            errorJson(res, 409, "The list changed. Please refresh.");
            return true;
          }
          throw error;
        }
      }
      const [list, recommendations, { identity, resolveOutbound }, recipes] = await Promise.all([
        items(card),
        getSupabase().rpc("hommio_shopping_recommendations", { p_sn: sn }),
        cardPagePresentation(card),
        recipeLibrary(card.customer_id, card.channel, false),
      ]);
      // Recommendation rollout must not interrupt the household list.
      if (recommendations.error && recommendations.error.code !== "PGRST202") {
        throw recommendations.error;
      }
      json(res, 200, {
        ...identity,
        ...list,
        ...(recipes && { recipes: recipes.map(recipe => ({
          ...recipe,
          imageUrl: cardMediaUrl(recipe.imageUrl),
          ...(recipe.thumbnailUrl !== undefined && { thumbnailUrl: cardMediaUrl(recipe.thumbnailUrl) }),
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
      const audience=offerAudience();
      const [doc, model, resolveOutbound, offers] = await Promise.all([
        readQuikrDocumentForSearch(card.customer_id, card.channel),
        card.tier_targeted || card.needs?.klaviyo_segment || card.needs?.toki_tier ? memberHome(req,card,res,audience) : home(sn),
        cardOutbound(card),
        card.channel === "dtc" && !card.toki ? cardCouponOffers(card,audience) : undefined,
      ]);
      if (offers?.error) console.error("[Quikr] card offers unavailable");
      const availableOffers = new Set((offers?.data ?? []).filter((offer: { available: boolean }) => offer.available)
        .map((offer: { id: string }) => "coupon:" + offer.id));
      refreshQuikrSnapshot(card.customer_id, card.channel, async () => doc);
      const visibleProducts = new Set((model?.products ?? []).map((item: {id: string}) => "product:" + item.id));
      const candidates = doc.entries.flatMap((entry) => {
        if (entry.source === "product") return visibleProducts.has(entry.id) ? [{ ...entry, url: resolveOutbound(entry.url) ?? "" }] : [];
        if (entry.id === "shortcut:products") return [{ ...entry, url: "/p/" + sn + "/quikr" }];
        if (entry.id === "shortcut:coupons") return card.channel === "dtc" ? [{ ...entry, url: "/p/" + sn + "/coupons" }] : [];
        if (entry.source === "coupon") {
          return availableOffers.has(entry.id)
            ? [{ ...entry, url: "/p/" + sn + "/coupons?tab=earn&offer=" + encodeURIComponent(entry.id.slice(7)) }]
            : [];
        }
        if (entry.source === "campaign") {
          const id = entry.id.replace(/^campaign:/, "");
          return model?.campaignIds?.includes(id)
            ? [{ ...entry, url: "/p/" + sn }]
            : [];
        }
        const url = resolveOutbound(entry.url);
        return url ? [{ ...entry, url }] : [];
      });
      const result = await matchQuikrGuide(doc.body, candidates, v.text.trim(), openRouterApiKey());
      const searchId = card.channel === "dtc" ? randomUUID() : undefined;
      const { error: eventError } = await getSupabase()
        .from("hommio_event")
        .insert({
          ...(searchId && { id: searchId }),
          customer_id: card.customer_id,
          sn,
          channel: card.channel,
          name: "quikr_search",
          occurred_at: new Date().toISOString(),
          properties: {
            query: containsPrivateQuikrDetails(v.text) ? "[private details omitted]" : v.text.trim(),
            outcome: result.found ? "hit" : "none",
            ...(searchId && { result_ids: result.results.map(entry => entry.id) }),
          },
        });
      if (eventError) console.error("[consumer-cards] Quikr event unavailable");
      json(res, 200, { ...result, ...(searchId && !eventError && { searchId }) });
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
