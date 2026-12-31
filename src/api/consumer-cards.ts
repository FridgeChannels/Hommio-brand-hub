import {affiliateLinks} from "../services/affiliate.js";
import {tools as amazonTools} from "../services/amazon-activity.js";
import { amazonSurveys, warmAmazonSurveys, eligibleCard, canMeasure } from "./amazon-feedback.js";
import {cardPointSession,withCardPointSession} from '../clients/card-point-session.js';
import { registeredEvents, registeredEventProperties } from "./card-input.js";
import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { json, errorJson, consumerNavigationError } from "./http.js";
import {
  cardAccount,
  cardOAuthCallback,
  simulationFeature,
} from "./card-account.js";
import { cardContext, type CardContext } from "./registered-card.js";
import { forYouData, resolveCampaignBannerDetails, includeBrandDefault, resolveDefaultBanner, type ForYouModel, type ForYouPresentation } from "./for-you-data.js";
import { captureObservation, intelligenceEnvironment } from "./intelligence-pilot.js";
import { localQuikrTraceEnabled, isLocalTurnEvent, localTurnProperties } from "./local-quikr-trace.js";
import { localTranscript } from "./quikr-local-asr.js";
import { archiveQuikrText, originalCapability, quikrConversation, submitQuikrFinal } from "./quikr-original.js";
import { serveQuikrVoice } from "./quikr-voice.js";
import { openRouterApiKey } from "../hommio/openrouter.js";
import { containsPrivateQuikrDetails, matchQuikrGuide, type QuikrTrace } from "../hommio/quikr-interpret.js";
import { registeredQuikrMenu, getRegisteredQuikrShortcuts, quikrDeliveryUrl, readQuikrDocumentForSearch } from "./card-quikr-shortcuts.js";
import { matchCardPublishedActions } from "./card-quikr-search.js";
import { serveCardCommunity, type CardCommunityRead } from "./card-community.js";
import { claimCardCoupon } from "./card-coupon-claim.js";
import { cardOutbound, cardMediaUrl, cardPagePresentation, outboundResolver, publicUrl } from "./card-outbound.js";
import { readCatalogProductDestination } from "./catalog-product-destination.js";
import { openManualList, submitCapturedList } from "./card-manual-list.js";
import { rewardStatus, startRecipe, surveyReward } from "./card-rewards.js";
import { editKitchenBatch, validKitchenBatch } from "./card-shopping.js";
import { recipeLibrary } from "../repositories/hommio-recipes.repo.js";
import { serveRecipePreview } from "./recipe-preview.js";
import { serveExperiencePreview } from "./experience-preview.js";
import { cardSessionHash, currentTokiMember, tokiCardAction, tokiWallet, verifiedMember } from "./card-loyalty.js";
import { refreshQuikrSnapshot } from "../repositories/hommio-quikr.repo.js";
import { personalAudience, type PersonalAudience } from "./card-audience.js";
import { cardRecords, cardCouponOffers, hommioWalletRecords, quikrWallet, type HommioWalletSnapshot } from "../repositories/card-records.repo.js";
import { bannerMediaPath, preloadPublicBanner, serveCardBannerMedia } from "./card-banner-media.js";
import { cardHeroDataUrl } from "../hommio/card-hero-image.js";
import { readCommunityAvailability } from "../repositories/community-availability.repo.js";

import { cardCatalogProducts, isolatedCardRuntime, localCommerceEnabled, localCheckoutProperties, deliveredSlot, readSlot, cartActions, cartChange } from "./local-commerce-trace.js";

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

interface CardHomeRead {
  card: CardContext;
  communityAvailable?: boolean;
  home?: ForYouModel | null;
  presentation?: ForYouPresentation;
  hasReadyCoupon?: boolean | null;
  heroWebp?: string | null;
}

type CardWalletSnapshot = HommioWalletSnapshot & { outbound: Parameters<typeof outboundResolver>[0] & Pick<ForYouPresentation, "appearance"> };

interface CardWalletRead {
  card: CardContext;
  communityAvailable?: boolean;
  wallet?: CardWalletSnapshot;
  tokiWallet?: CardWalletSnapshot;
  pointAccount?: { state: string; legacyPending?: number; legacyReview?: number; legacyTransferred?: number; legacyAvailable?: number };
}

async function readCardPage<T>(name: "hommio_card_home_read" | "hommio_card_home_with_hero" | "hommio_card_wallet_read" | "hommio_card_community_read", sn: string): Promise<T | null | undefined> {
  const { data, error } = await getSupabase().rpc(name, { p_sn: sn });
  if (error?.code === "PGRST202" || error?.code === "42883") return undefined;
  if (error) throw error;
  return data;
}

async function readMemberWallet(sn: string, hash: string | null): Promise<CardWalletRead | null | undefined> {
  if (hash) {
    const { data, error } = await getSupabase().rpc("hommio_member_wallet_read", { p_sn: sn, p_hash: hash });
    if (!error) return data;
    if (error.code !== "PGRST202" && error.code !== "42883") throw error;
  }
  return readCardPage<CardWalletRead>("hommio_card_wallet_read", sn);
}

async function sendRegisteredHome(res: ServerResponse, card: CardContext, model: ForYouModel, presentation?: ForYouPresentation,
  hasReadyCoupon?: boolean | null, heroWebp?: string | null, available?: boolean) {
  const delivered = model.banners ?? [];
  const campaigns = model.campaignIds?.length === 0 ? [] : delivered.filter(banner => publicUrl(banner.imageUrl));
  const [banners, fallback, communityAvailable, links] = await Promise.all([
    campaigns.length ? resolveCampaignBannerDetails(card.customer_id, { ...model, banners: campaigns }, presentation) : [] as ForYouModel["banners"],
    !campaigns.length || includeBrandDefault(campaigns) ? resolveDefaultBanner(card.customer_id, card.channel,
      model.campaignIds?.length ? [] : delivered, model, presentation) : null,
    available ?? readCommunityAvailability(card.customer_id, card.channel),
    card.channel==="amazon" ? affiliateLinks(card.customer_id) : undefined,
  ]);
  if (fallback) banners.push({ ...fallback, title: fallback.title || presentation?.appearance?.name || model.brand });
  const page = forYouData({ ...model, banners }, links ? {...presentation, affiliateLinks: links} : presentation);
  const originalFirst = page.banners[0];
  const pilot = localCommerceEnabled(card);
  const productIds = [...new Set([...page.products.map(p=>p.id),...page.banners.map(b=>b.productId)]
    .filter((id): id is string => typeof id==="string" && uuid.test(id)))];
  const catalog = new Map((pilot ? await cardCatalogProducts(card,productIds).catch(() => []) : []).map(row=>[row.id,row.store]));
  const publishedBanners = page.banners;
  if (pilot) {
    page.products = page.products.filter(p=>typeof p.id==="string" && catalog.has(p.id));
    page.banners = publishedBanners.filter(b=>b.destinationType !== "product" || (b.productId && catalog.has(b.productId)));
  }
  const first = page.banners[0];
  const hasOriginalHero = first === originalFirst && campaigns.length > 0 && campaigns[0] === delivered[0];
  const initialHeroImage = hasOriginalHero && page.channel === "dtc" ? cardHeroDataUrl(heroWebp) : undefined;
  if (page.channel === "dtc" && first?.imageUrl?.startsWith("https://") && !initialHeroImage) first.imageUrl = preloadPublicBanner(first.imageUrl);
  const commerce = pilot ? {
    banners: page.banners.map((b,i) => {
      const original = campaigns[publishedBanners.indexOf(b)];
      const owner = original && (model.bannerCampaignIds?.[delivered.indexOf(original)] ??
        (model.campaignIds?.length === 1 ? model.campaignIds[0] : undefined));
      return deliveredSlot(card,b.productId,"banner",i+1,b,owner,b.productId ? catalog.get(b.productId) : undefined);
    }),
    products: page.products.map((p,i) => deliveredSlot(card,p.id,"product_list",i+1,p,undefined,catalog.get(String(p.id))))
  } : undefined;
  const published = intelligenceEnvironment() ? page.banners.map(banner => {
    const source = campaigns[publishedBanners.indexOf(banner)];
    const campaignId = source && model.bannerCampaignIds?.[delivered.indexOf(source)];
    return campaignId && uuid.test(campaignId) ? {...banner,campaignId} : banner;
  }) : page.banners;
  json(res, 200, { sn: card.sn, outboundPolicy: 1, ...page, communityAvailable, banners:published,
    ...(card.channel === "dtc" && { rewardsProvider: card.toki ? "toki" : "hommio" }), ...(commerce && {commerce}), ...(initialHeroImage && { initialHeroImage }),
    ...(typeof hasReadyCoupon === "boolean" && { hasReadyCoupon }) });
}

async function earnActions(req: IncomingMessage, res: ServerResponse, sn: string) {
  const hash = cardSessionHash(req, sn);
  const read = async (shopper: string | null) => {
    const args = { p_sn: sn, p_hash: hash, p_shopper: shopper };
    let { data, error } = await getSupabase().rpc(hash ? "hommio_member_earn_actions" : "hommio_card_earn_actions", args);
    if (hash && (error?.code === "PGRST202" || error?.code === "42883")) {
      ({ data, error } = await getSupabase().rpc("hommio_card_earn_actions", args));
    }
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
    /^\/api\/consumer\/cards\/([a-zA-Z0-9-]{4,80})(?:\/(amazon-surveys|product|shopping|connect|disconnect|me|records|community|quikr|events|observation|recipe-observation|recipe-read|reward-status|earn-actions|purchase-intent|coupons\/([0-9a-fA-F-]{36})\/claim|earn-surveys(?:\/([0-9a-fA-F-]{36}))?))?$/.exec(
      url.pathname,
    );
  const simulation=/^\/api\/consumer\/cards\/([A-Z0-9-]{4,80})\/simulation\/(access|connect|me|disconnect|earn-actions)$/.exec(url.pathname)
  if (!callback && !match && !simulation) return false;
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
    if(simulation){
      const area=simulation[2]!
      if(req.method!==(area==='disconnect'?'POST':'GET'))errorJson(res,405,'Method not allowed.')
      else await simulationFeature(req,res,simulation[1]!,area)
      return true
    }
    if (callback) {
      if (req.method === "GET") await cardOAuthCallback(req, res, url);
      else errorJson(res, 405, "Method not allowed.");
      return true;
    }
    const sn = match![1]!.toUpperCase(),
      action = match![2] ?? "home";
    if (!cardPointSession()) return withCardPointSession(req.headers?.cookie ? cardSessionHash(req,sn) : null,
      () => handleConsumerCards(req,res,url));
    if (await serveRecipePreview(req, res, sn, action)) return true;
    if (await serveExperiencePreview(req, res, sn, action)) return true;
    const method =
      match![3] || match![4] || ["disconnect", "events", "recipe-observation", "recipe-read", "reward-status", "purchase-intent"].includes(action)
        ? "POST"
        : "GET";
    if (
      req.method !== method &&
      !(["amazon-surveys", "shopping", "community", "quikr", "observation"].includes(action) && req.method === "POST")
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
      const versioned = isolatedCardRuntime();
      let page = await getSupabase().rpc(versioned ? "hommio_demo_earn_page_versioned" : "hommio_card_earn_page", {p_sn: sn});
      if (versioned && (page.error?.code === "PGRST202" || page.error?.code === "42883")) {
        page = await getSupabase().rpc("hommio_card_earn_page", {p_sn: sn});
      }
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
      let fallbackCard: CardContext | null | undefined;
      if (menu === undefined) {
        const [card, older] = await Promise.all([cardContext(sn), getRegisteredQuikrShortcuts(sn)]);
        fallbackCard = card;
        menu = card && older ? {brand: card.brand, appearance:null, channel: card.channel, communityAvailable:undefined, shortcuts: older.shortcuts} : null;
      }
      if (!menu) {
        errorJson(res, 404, "This card has not been registered.");
      } else {
        if (menu.communityAvailable === undefined) fallbackCard ??= await cardContext(sn);
        const communityAvailable = menu.communityAvailable ?? (fallbackCard
          ? await readCommunityAvailability(fallbackCard.customer_id, fallbackCard.channel) : null);
        json(res, 200, {
          sn, brand: menu.brand, appearance:menu.appearance, channel: menu.channel, outboundPolicy: 1, communityAvailable,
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
          if (intelligenceEnvironment() === "live") data.recipeObservation = true;
          const context = data.communityAvailable === undefined || localQuikrTraceEnabled() ? await cardContext(sn) : null;
          if (data.communityAvailable === undefined) data.communityAvailable = context
            ? await readCommunityAvailability(context.customer_id, context.channel) : null;
          if (localQuikrTraceEnabled()) {
            const version=context && await openManualList(req,res,context).catch(()=>false);
            if(version) {
              data.manualSubmission=true;
              data.listCaptureVersion=version;
              if (version===2) data.recipeListPortions=true;
            }
          }
          json(res, 200, data);
          return true;
        }
      }
    }
    if (action === "home" && req.method === "GET" && url.searchParams.get("view") === "rewards-provider") {
      const card = await cardContext(sn);
      if (card?.channel !== "dtc") errorJson(res, 404, "Rewards are unavailable on this card.");
      else json(res, 200, { sn, rewardsProvider: card.toki ? "toki" : "hommio" });
      return true;
    }
    const wantsHero = action === "home" && req.headers?.["x-hommio-hero"] === "inline";
    const homeWithHero = wantsHero ? await readCardPage<CardHomeRead>("hommio_card_home_with_hero", sn) : undefined;
    const homeRead = action === "home" && homeWithHero === undefined
      ? await readCardPage<CardHomeRead>("hommio_card_home_read", sn) : homeWithHero;
    const walletRead = action === "records" ? await readMemberWallet(sn,cardPointSession()?.hash ?? null) : undefined;
    const communityRead = action === "community" && req.method === "GET"
      ? await readCardPage<CardCommunityRead>("hommio_card_community_read", sn) : undefined;
    const originalRequest = action==="quikr" && url.searchParams.get("view")==="original";
    const conversationRequest = action==="quikr" && url.searchParams.get("view")==="conversation";
    const actionProbe = action === "quikr" && req.method === "POST" && url.searchParams.get("view") === "actions";
    const searchesQuikr = !conversationRequest && action==="quikr" && req.method==="POST" && !voiceRequest && !originalRequest;
    const checksCampaigns = action === "home" || searchesQuikr && !actionProbe;
    const targetArea = action === "records" || Boolean(match![3]) ? "reward"
      : checksCampaigns ? "home" : action.startsWith("earn-surveys") ? "survey" : undefined;
    const context = homeRead?.card ?? walletRead?.card ?? communityRead?.card;
    const card = homeRead === null || walletRead === null || communityRead === null
      ? null : targetArea && cardSessionHash(req,sn)
        ? await cardContext(sn,targetArea)
        : context ?? await cardContext(sn);
    if (!card) {
      consumerNavigationError(req, res, 404, "This card has not been registered.");
      return true;
    }
    if (action === "amazon-surveys") {
      await amazonSurveys(card,res,req.method==="POST" ? await body(req,65536) : undefined);
      return true;
    }
    if (action === "observation") {await captureObservation(req,res,card);return true;}
    if (action === "product") {
      const id = url.searchParams.get("productId");
      const result = card.channel === "dtc" && id && uuid.test(id)
        ? await readCatalogProductDestination(card.customer_id, card.channel, id, url.searchParams.get("view") === "destination", localCommerceEnabled(card) ? card.sn : undefined) : null;
      if (result) json(res, 200, result);
      else errorJson(res, 404, "This product is unavailable on this card.");
      return true;
    }
    const offerAudience = () => !card.toki && card.needs?.klaviyo_segment
      ? personalAudience(req,card,card.needs,false,res) : undefined;
    if (conversationRequest) {
      if (!intelligenceEnvironment() || req.method!=="POST") {errorJson(res,404,"Unavailable.");return true;}
      const input=await body(req);
      if(localQuikrTraceEnabled() && input.step==="transcript" && typeof input.turn==="string" && uuid.test(input.turn)){
        res.setHeader("Cache-Control","no-store");
        const result=await localTranscript(req,card,input.turn,input.handle,true);
        json(res,200,{state:result.state,...(result.state==="ready" && {text:result.text})});return true;
      }
      if(input.step==="final" && intelligenceEnvironment()==="live"){
        res.setHeader("Cache-Control","no-store");
        if(typeof input.turn!=="string" || !uuid.test(input.turn) || typeof input.text!=="string" || !input.text.trim() || input.text.length>500){
          errorJson(res,400,"Invalid final transcript.");return true;
        }
        const result=await submitQuikrFinal(req,card,input.handle,input.turn,input.text);
        json(res,result.state==="ready"?200:result.state==="conflict"?409:403,result);return true;
      }
      if(input.step!=="open" && input.step!=="close"){errorJson(res,400,"Invalid conversation operation.");return true;}
      res.setHeader("Cache-Control","no-store");
      json(res,200,await quikrConversation(req,card,input.step,input.handle));
      return true;
    }
    if (originalRequest) {
      if (!intelligenceEnvironment()) { errorJson(res,404,"Unavailable."); return true; }
      if (req.method==="GET") {
        json(res,200,{enabled:(await originalCapability(card)).state==="enabled"}); return true;
      }
      const input=await body(req);
      if (typeof input.turn!=="string" || !uuid.test(input.turn) || typeof input.text!=="string" ||
          !input.text.trim() || input.text.length>500) { errorJson(res,400,"Invalid submitted question."); return true; }
      let saved=input.handle===undefined ? await archiveQuikrText(card,input.turn,input.text) :
        await quikrConversation(req,card,"text",input.handle,input.turn,input.text);
      // An analysis session can expire independently of original retention.
      const conversationEnded=input.handle!==undefined && (saved.state==="closed" || saved.state==="unavailable");
      if(conversationEnded)
        saved=await archiveQuikrText(card,input.turn,input.text);
      json(res,saved.state==="ready" || saved.state==="observed"?200:saved.state==="conflict"?409:403,{state:saved.state,receiptId:saved.receiptId,analysisState:saved.analysisState,...(conversationEnded && {conversationEnded:true})});
      return true;
    }
    if (voiceRequest) { await serveQuikrVoice(req, res, sn, intelligenceEnvironment() ? card : undefined); return true; }
    if (action === "home") {
      if (card.channel==="amazon") warmAmazonSurveys(card);
      if (homeRead && "home" in homeRead && !card.needs?.klaviyo_segment && !card.needs?.toki_tier && !(card.toki && card.tier_targeted)) {
        if (!homeRead.home) errorJson(res, 404, "This card has not been registered.");
        else await sendRegisteredHome(res, card, homeRead.home, homeRead.presentation, homeRead.hasReadyCoupon, homeWithHero?.heroWebp, homeRead.communityAvailable);
        return true;
      }
      const [model, presentation] = await Promise.all([memberHome(req,card,res),
        getSupabase().rpc("hommio_for_you_presentation",{p_customer:card.customer_id,p_channel:card.channel})]);
      if(presentation.error)throw presentation.error;
      if (!model) {
        errorJson(res, 404, "This card has not been registered.");
        return true;
      }
      await sendRegisteredHome(res, card, model, presentation.data ?? {}, undefined, undefined, homeRead?.communityAvailable);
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
          .map(shortcut => ({ ...shortcut, url: resolveOutbound(quikrDeliveryUrl(shortcut.url), card.channel === "amazon" ? "amazon_quikr" : undefined) }));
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
      const versionedForm = localCommerceEnabled(card) && value.formVersion !== undefined;
      if (versionedForm && (typeof value.formVersion !== "string" || !/^[0-9a-f]{64}$/.test(value.formVersion))) {
        errorJson(res, 400, "The survey version is invalid.");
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
      }) : versionedForm
        ? await db.rpc("hommio_demo_submit_earn_versioned",{...args,p_version:value.formVersion})
        : await db.rpc("hommio_submit_earn_survey",args);
      if (error?.code==="HC001") {
        errorJson(res,409,error.details==="points"
          ? "You need more points for this survey reward. Earn points and try again."
          : "This coupon is unavailable. Your answers were not submitted. Please try again later.");
        return true;
      }
      if (!error && data?.state==="membership_required") {
        if (!identity) errorJson(res,503,"Membership is temporarily unavailable. Your answers have not been submitted.");
        else if (identity.state==="unmatched") errorJson(res,409,"No rewards membership was found for this Shopify account.");
        else errorJson(res,401,"Sign in with your store membership to take this rewarded survey.");
        return true;
      }
      if (!error && card.toki && data?.state==="completed") {
        const result = identity?.state==="member" && data.requested!==0
          ? await surveyReward(card,cardSessionHash(req,sn),surveyId,value.operationId,data.requested>0) : undefined;
        json(res,200,{state:"completed",points:result && "points" in result ? result.points : 0,reward:result?.state});
        return true;
      }
      if (error) throw error;
      if (data?.state === "invalid") errorJson(res, 400, "Check your answers and try again.");
      else if (data?.state === "changed") errorJson(res, 409, "This survey changed. Refresh this page to see the current questions.");
      else if (data?.state !== "completed") errorJson(res, 409, "This survey is no longer available for this card.");
      else json(res, 200, data);
      return true;
    }
    if (action === "me" || action === "connect" || action === "disconnect")
      await cardAccount(req, res, card, action, undefined, url.searchParams.get('setup'));
    else if (action === "records") {
      const communityAvailability = url.searchParams.get("view") === "quikr" ? undefined
        : walletRead?.communityAvailable ?? readCommunityAvailability(card.customer_id, card.channel);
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
          outboundResolver(snapshot.outbound), card.toki ? await tokiWallet(req, card, snapshot.tokiReady, snapshot.shop?.shop_domain?.toLowerCase() ?? null) : undefined] as const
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
      json(res, 200, { ...wallet, coupons, loyalty, pointAccount: walletRead?.pointAccount, outboundPolicy: 1, shopUrl, communityAvailable: await communityAvailability });
    }
    else if (action === "recipe-observation") {
      if (card.channel !== "dtc" || (!localCommerceEnabled(card) && intelligenceEnvironment() !== "live")) { json(res,200,{}); return true; }
      const value=await body(req);
      const validId=(id:unknown) => typeof id==="string" && uuid.test(id);
      if (!validId(value.recipeId) || !validId(value.viewId) ||
          (value.startEventId !== undefined && !validId(value.startEventId))) {
        errorJson(res,400,"Invalid recipe observation."); return true;
      }
      const {data,error}=await getSupabase().rpc(localCommerceEnabled(card) ? "hommio_demo_recipe_observe" : "hommio_dtc_recipe_observe",{
        p_sn:sn,p_recipe:value.recipeId,p_view:value.viewId,p_start:value.startEventId ?? null,
      });
      if(error) throw error;
      json(res,200,data ?? {});
    }
    else if (action === "reward-status") {
      const {operations,surveyId}=await body(req);
      if(card.channel!=="dtc" || !Array.isArray(operations) || !operations.length || operations.length>100 ||
        operations.some(op=>typeof op!=="string" || !uuid.test(op)) ||
        (surveyId!==undefined && (typeof surveyId!=="string" || !uuid.test(surveyId) || operations.length!==1))) {
        errorJson(res,400,"Invalid reward reference."); return true;
      }
      json(res,200,await rewardStatus(card,cardSessionHash(req,sn),operations,surveyId));
    }
    else if (action === "recipe-read") {
      const value = await body(req);
      if (card.channel !== "dtc" || typeof value.recipeId !== "string" || !uuid.test(value.recipeId) ||
          !(value.attempt === undefined || (typeof value.attempt === "string" && uuid.test(value.attempt)))) {
        errorJson(res, 400, "Choose a published recipe and a valid reading attempt.");
        return true;
      }
      if(card.toki) {
        json(res,200,value.attempt ? await tokiCardAction(req,card,action,{recipeId:value.recipeId,attempt:value.attempt})
          : await startRecipe(card,cardSessionHash(req,sn),value.recipeId,verifiedMember));
        return true;
      }
      const { data, error } = await getSupabase().rpc("hommio_record_recipe_read", {
        p_sn: card.sn, p_recipe: value.recipeId, p_attempt: value.attempt ?? null,
      });
      if (error && error.code !== "PGRST202") throw error;
      json(res, 200, data ?? { completed: false });
    }
    else if (action === "events") {
      const v = await body(req);
      if (v.name==="tool_use" || v.name==="quikr_search") {
        if (!eligibleCard(card) || !uuid.test(v.id)) {
          errorJson(res,400,"Invalid Amazon activity."); return true;
        }
        const {tool,query,result_ids:ids}=v.properties??{};
        const search=v.name==="quikr_search";
        if (search ? typeof query!=="string" || !query.trim() || query.length>500 ||
          !Array.isArray(ids) || ids.length>100 || ids.some(id=>typeof id!=="string" || !id || id.length>160)
          : typeof tool!=="string" || !Object.hasOwn(amazonTools,tool)) {
          errorJson(res,400,"Invalid activity details."); return true;
        }
        const properties=search ? {query:containsPrivateQuikrDetails(query)?"[private details omitted]":query.trim(),
          result_ids:ids,outcome:ids.length?"hit":"none"} : {tool};
        const {error}=await getSupabase().from("hommio_event").upsert({
          id:v.id,customer_id:card.customer_id,sn,channel:card.channel,name:v.name,
          occurred_at:new Date().toISOString(),properties:{source:"registered_card",...properties}
        },{onConflict:"id",ignoreDuplicates:true});
        if(error) throw error;
        json(res,200,{recorded:true});return true;
      }
      const active = localCommerceEnabled(card);
      const checkout = active && v.name === "checkout_started";
      const checkoutProperties = checkout && localCheckoutProperties(v.properties);
      if (checkout && !checkoutProperties) {
        errorJson(res, 400, "Invalid checkout quantities.");
        return true;
      }
      const cartEvent = active && cartActions.includes(v.name);
      const placed = active && ["product_impression","recommendation_click"].includes(v.name) && v.properties?.slot !== undefined;
      const slot = placed && readSlot(card,v.properties.slot);
      const change = cartEvent && cartChange(v.name,v.properties ?? {},uuid);
      if ((placed && (!slot || slot.product_id !== v.properties.product_id || slot.placement !== v.properties.placement ||
          typeof v.properties.view_id !== "string" || !uuid.test(v.properties.view_id))) || (cartEvent && !change)) {
        errorJson(res,400,"Invalid commerce event."); return true;
      }
      const localEvent = localQuikrTraceEnabled() && isLocalTurnEvent(v.name);
      const clientTrace = localEvent ? localTurnProperties(v.name, v.properties, uuid) : null;
      if (localEvent && !clientTrace) {
        errorJson(res, 400, "Invalid Quikr turn.");
        return true;
      }
      if (
        !uuid.test(v.id) ||
        !localEvent && !cartEvent && !checkout && !registeredEvents.includes(v.name)
      ) {
        errorJson(res, 400, "Invalid activity.");
        return true;
      }
      if (v.name === "purchase_cta_click" && (card.channel !== "dtc" ||
          typeof v.properties?.product_id !== "string" || !uuid.test(v.properties.product_id))) {
        errorJson(res, 400, "Choose a valid DTC product for the purchase action.");
        return true;
      }
      if (v.name==="product_tracking_ready" && card.channel!=="dtc" && !eligibleCard(card)) {
        errorJson(res,400,"Choose a DTC card.");return true;
      }
      const timing = v.name==="recommendation_click" && typeof v.properties?.quick_click==="boolean"
        ? {quick_click:v.properties.quick_click} : {};
      if(card.toki && ["open_card","recommendation_click","purchase_cta_click"].includes(v.name)){
        const session = cardSessionHash(req,sn);
        const result = await tokiCardAction(req,card,action,{id:v.id,name:v.name,product_id:v.properties?.product_id,...timing},session);
        // Guest opens are recorded, but cannot award a Toki member balance.
        if (!session && v.name === "open_card") res.setHeader("X-Hommio-Wallet-Changed","0");
        json(res,200,result);
        return true;
      }
      const db = getSupabase();
      if (v.name==="product_impression" && card.channel==="amazon") {
        const product=v.properties?.product_id;
        if (!eligibleCard(card) || typeof product!=="string" || !uuid.test(product) ||
            !canMeasure(await home(sn,true),product,v.properties?.placement)) {
          errorJson(res,400,"Choose a featured Amazon product.");
          return true;
        }
      } else if (v.name === "product_impression" && !slot) {
        const productId = v.properties?.product_id;
        if (card.channel !== "dtc" || typeof productId !== "string" || !uuid.test(productId)) {
          errorJson(res, 400, "Choose a valid DTC recommendation.");
          return true;
        }
        const placement=v.properties?.placement;
        let featured:boolean|undefined;
        if(placement==="banner"){
          const model=await memberHome(req,card,res);
          const banners:Record<string,unknown>[]=model?.banners??[];
          featured=banners.some(b=>b.destinationType==="product" && b.productId===productId);
          if(!featured && (!banners.length || includeBrandDefault(banners))){
            const fallback=await resolveDefaultBanner(card.customer_id,card.channel,banners,model);
            featured=fallback.destinationType==="product" && fallback.productId===productId;
          }
        } else if(placement==="product_list"){
          const {data,error}=await db.rpc("hommio_read_for_you_collection_groups",{p_customer:card.customer_id});
          if(error)throw error;
          if(data?.[0])featured=data[0].products.some((item:{id:string})=>item.id===productId);
        }
        // Legacy cards and stores without an active collection use the original list.
        if(featured===undefined){
          const { data, error } = await db.from("hommio_product_list_item")
            .select("product_id,hommio_product!inner(id)")
            .eq("customer_id", card.customer_id).eq("channel", card.channel).eq("product_id", productId)
            .or("status.is.null,status.not.in.(draft,archived)", { referencedTable: "hommio_product" })
            .maybeSingle();
          if (error) throw error;
          featured=!!data;
        }
        if(!featured){
          errorJson(res, 404, "This product is no longer featured on the card.");
          return true;
        }
      }
      if (v.name === "open_card") {
        if (active && localQuikrTraceEnabled()) {
          const {data,error} = await db.rpc("hommio_capture_demo_open", {
            p_customer: card.customer_id, p_sn: card.sn, p_event: v.id,
          });
          if (!error) {
            if (data?.outcome === "conflict") errorJson(res,409,"This event belongs to another action.");
            else if (data?.outcome === "unavailable") errorJson(res,404,"Card unavailable.");
            else json(res,200,{recorded:true});
            return true;
          }
          // Keep the ordinary open available if the isolated observer is unavailable. The same event ID is idempotent.
        }
        const { error } = await db.rpc("hommio_record_card_open", {
          p_customer: card.customer_id, p_sn: card.sn, p_event: v.id,
        });
        if (!error) {
          json(res, 200, { recorded: true });
          return true;
        }
        if (error.code !== "PGRST202" && error.code !== "42883") throw error;
      }
      const communityEngagement = v.name === "community_impression" || v.name === "community_content_click";
      if (communityEngagement) {
        const postId = v.properties?.post_id;
        if (typeof postId !== "string" || !uuid.test(postId)) {
          errorJson(res, 400, "Choose a valid Community post.");
          return true;
        }
        if (/^(QTEST-|PREVIEW-|sample-)/i.test(card.sn)) {
          json(res, 200, { recorded: false });
          return true;
        }
        const { data, error } = await db.from("hommio_visible_community_post").select("id")
          .eq("customer_id", card.customer_id).eq("channel", card.channel).eq("id", postId).maybeSingle();
        if (error) throw error;
        if (!data) {
          errorJson(res, 404, "Community post unavailable.");
          return true;
        }
      }
      const properties = registeredEventProperties(v.name==="product_tracking_ready" ? undefined : communityEngagement
        ? { post_id: v.properties.post_id.toLowerCase() } : v.properties);
      if (["recommendation_click","product_impression"].includes(v.name) &&
          ["product_list","banner"].includes(v.properties?.placement)) properties.placement=v.properties.placement;
      Object.assign(properties,timing);
      if (v.name === "quikr_open" && localQuikrTraceEnabled() && typeof v.properties?.turn_id === "string" && uuid.test(v.properties.turn_id))
        properties.turn_id = v.properties.turn_id.toLowerCase();
      if ((card.channel === "dtc" || eligibleCard(card)) && v.name === "quikr_open") {
        delete properties.query;
        const entry = v.properties?.entry;
        if (entry === "shortcut" || entry === "expanded_catalog" || entry === "unlinked_result") properties.entry = entry;
        const searchId = v.properties?.search_id;
        const parentId = v.properties?.parent_search_id;
        if ((searchId !== undefined && (parentId !== undefined || properties.entry)) ||
            (entry === "search_result" && searchId === undefined) ||
            (parentId !== undefined && (entry !== "expanded_catalog" || !uuid.test(properties.candidate_id ?? "")))) {
          errorJson(res,400,"Invalid search result origin.");
          return true;
        }
        const originId = parentId ?? searchId;
        if (searchId !== undefined || parentId !== undefined) {
          if (typeof originId !== "string" || !uuid.test(originId) || !properties.candidate_id) {
            errorJson(res, 400, "Choose a valid search result.");
            return true;
          }
          const { data, error } = await db.from("hommio_event").select("properties")
            .eq("id", originId).eq("customer_id", card.customer_id).eq("channel", card.channel)
            .eq("sn", card.sn).eq("name", "quikr_search").maybeSingle();
          if (error) throw error;
          const resultIds = data?.properties?.result_ids;
          const returnedId = parentId !== undefined ? "shortcut:products" : properties.candidate_id;
          if (!Array.isArray(resultIds) || !resultIds.includes(returnedId)) {
            errorJson(res, 400, "Choose a result from this card search.");
            return true;
          }
          if (parentId !== undefined) {
            properties.parent_search_id = originId.toLowerCase();
          } else {
            if (entry === "search_result") properties.entry = entry;
            properties.search_id = originId.toLowerCase();
            if (typeof data?.properties?.query === "string") properties.query = data.properties.query;
          }
        }
      }
      if (active && (change || slot || (properties.product_id && uuid.test(properties.product_id) &&
        ["product_impression","recommendation_click","purchase_cta_click"].includes(v.name)))) {
        const {store, ...placement} = slot || {};
        const {source: _source, ...actionFields} = properties;
        const details = change || (slot ? {...placement,view_id:v.properties.view_id,
          ...(v.name==="product_impression" && {visible_ms:1000,visible_percent:50})} : actionFields);
        const {data,error} = await db.rpc("hommio_record_card_catalog_event", {p_customer:card.customer_id,
          p_sn:sn,p_id:v.id,p_name:v.name,p_properties:details,p_delivery_store:store ?? null});
        if (error) throw error;
        if (data==="unavailable") errorJson(res,404,"Product is unavailable on this card.");
        else if (data==="conflict") errorJson(res,409,"Event ID already used.");
        else if (data==="recorded" || data==="duplicate") json(res,200,{recorded:true});
        else throw new Error("Could not confirm the product event.");
        return true;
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
            properties: checkoutProperties ? {source:"registered_card",...checkoutProperties} : clientTrace ?? properties,
          },
          { onConflict: "id", ignoreDuplicates: true },
        );
      if (error) throw error;
      json(res, 200, { recorded: true });
    } else if (action === "shopping") {
      let reward;
      if (card.channel === "dtc" && listView) {
        const [list, { identity }, communityAvailable] = await Promise.all([items(card), cardPagePresentation(card),
          readCommunityAvailability(card.customer_id, card.channel)]);
        json(res, 200, { ...identity, ...list, detailsDeferred: true, communityAvailable });
        return true;
      }
      if (req.method === "POST") {
        const v = await body(req, 64 * 1024);
        const mode = v.action ?? "add";
        if (["manual_submit","manual_status","manual_archive","list_batch","batch_status"].includes(mode)) {
          const saved=await submitCapturedList(req,card,v);
          const status=["applied","unchanged","received","pending","unverified_match"].includes(saved.state) ? 200 :
            ["conflict","key_conflict"].includes(saved.state) ? 409 : saved.state==="invalid"?400:403;
          json(res,status,{...saved,...(status!==200 && {error:status===409?"The list changed. Please refresh.":"Submission unavailable."})});
          return true;
        }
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
        let error;
        if(batch) {
          ({error,reward}=await editKitchenBatch(req,card,v));
        } else if(card.toki && mode==="add") {
          try { reward=(await tokiCardAction(req,card,action,v))?.reward; }
          catch (failure) { error=failure as {code:string}; }
        } else error=(await getSupabase().rpc("hommio_edit_list", {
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
          if (["PT409", "40001", "23505"].includes(error.code)) {
            errorJson(res, 409, "The list changed. Please refresh.");
            return true;
          }
          throw error;
        }
      }
      const [list, recommendations, { identity, resolveOutbound }, recipes, communityAvailable] = await Promise.all([
        items(card),
        getSupabase().rpc("hommio_shopping_recommendations", { p_sn: sn }),
        cardPagePresentation(card),
        recipeLibrary(card.customer_id, card.channel, false),
        readCommunityAvailability(card.customer_id, card.channel),
      ]);
      // Recommendation rollout must not interrupt the household list.
      if (recommendations.error && recommendations.error.code !== "PGRST202") {
        throw recommendations.error;
      }
      json(res, 200, {
        ...identity,
        communityAvailable,
        ...list,
        ...(reward && {reward}),
        ...(card.toki && {rewardsProvider:"toki"}),
        ...((localCommerceEnabled(card) || (card.channel === "dtc" && intelligenceEnvironment() === "live")) && {recipeObservation:true}),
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
          url: resolveOutbound(product.url,"shopping_list"),
        })),
      });
    } else if (action === "quikr") {
      const v = await body(req);
      if (typeof v.text !== "string" || !v.text.trim() || v.text.length > 500) {
        errorJson(res, 400, "Enter a short question.");
        return true;
      }
      const turnId = localQuikrTraceEnabled() && typeof v.turn_id === "string" && uuid.test(v.turn_id)
        ? v.turn_id.toLowerCase() : undefined;
      const trace: QuikrTrace | undefined = turnId ? {} : undefined;
      let result;
      if (actionProbe) {
        result = await matchCardPublishedActions(card.customer_id, card.channel, v.text.trim(), () => cardOutbound(card), trace);
        // A preliminary miss is not a completed search and must not affect the
        // existing search or jump-rate denominator.
        if (!result.found) { json(res, 200, result); return true; }
      } else {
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
          if (entry.source === "product") return visibleProducts.has(entry.id) ? [{ ...entry, url: resolveOutbound(entry.url,"quikr") ?? "" }] : [];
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
          const url = resolveOutbound(entry.url, card.channel === "amazon" ? "amazon_quikr" : undefined);
          return url ? [{ ...entry, url }] : [];
        });
        result = await matchQuikrGuide(doc.body, candidates, v.text.trim(), openRouterApiKey(), undefined, trace);
      }
      const searchId = card.channel === "dtc" || eligibleCard(card) ? randomUUID() : undefined;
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
            ...(trace && { turn_id:turnId, intent_trace:{ version:1, ...trace } }),
            query: containsPrivateQuikrDetails(v.text) ? "[private details omitted]" : v.text.trim(),
            outcome: result.found ? "hit" : "none",
            ...(searchId && { result_ids: (result.results ?? []).map(entry => entry.id) }),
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
      if (callback || match?.[2] === "connect") consumerNavigationError(req, res, 503, "Sign-in couldn’t finish. Open your magnet and try again.");
      else errorJson(res, 503, "This service is temporarily unavailable.");
    }
  }
  return true;
}
