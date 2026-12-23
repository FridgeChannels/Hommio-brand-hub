import { personalAudience } from "./card-audience.js";
import { cardContext } from "./registered-card.js";
import { cardSessionHash } from "./card-loyalty.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { campaignBannersForCard, campaignSurveyForCard, campaignSurveyReward, httpCampaignUrl, matchingCampaignsForCard } from "../brand-console/admin-campaigns.js";
import { submitSurveyCard, surveyAdminView } from "../brand-console/admin-surveys.js";
import { withTracking } from "../brand-console/admin-products.js";
import { getSupabase } from "../clients/supabase.client.js";
import { readConsumerSessionFcUserId } from "../lib/auth/consumer-session.js";
import { findIdentityByFcUserId } from "../repositories/fc-user-identity.repo.js";
import { isUuid } from "../repositories/hommio-brand.repo.js";
import { getMagnetBySn } from "../repositories/magnet.repo.js";
import { freshWorkspace, loadCampaigns, loadSurveys } from "./brand-store.js";
import { loadDimensionLibrary } from "./dimension-library.js";
import { bindMembershipPremises } from "./membership-premises.js";
import { errorJson, json, readJsonBody } from "./http.js";

async function resolveCard(sn: string, at: Date) {
  const db = getSupabase();
  const card = await db.from("hommio_card").select("customer_id, box_id").eq("sn", sn).maybeSingle();
  if (card.error) throw new Error(card.error.message);
  if (!card.data) return null;
  const customerId = Number(card.data.customer_id);
  const [box, facts] = await Promise.all([
    db.from("hommio_box").select("order_id, box_code, capacity").eq("customer_id", customerId).eq("id", card.data.box_id).single(),
    db.from("hommio_dimension_value").select("dimension_key, value").eq("customer_id", customerId).eq("sn", sn).order("observed_at"),
  ]);
  if (box.error || facts.error) throw new Error(box.error?.message || facts.error?.message);
  if (!box.data) return null;
  const orderId = String(box.data.order_id);
  const order = await db.from("hommio_order_channel").select("channel").eq("customer_id", customerId).eq("order_id", orderId).maybeSingle();
  if (order.error) throw new Error(order.error.message);
  const channel = order.data?.channel === "amazon" ? "amazon" as const : "dtc" as const;
  const workspace = await freshWorkspace(customerId, loadDimensionLibrary, bindMembershipPremises,
    (workspace, customerId) => loadCampaigns(workspace, customerId, { channel, at: at.toISOString() }));
  workspace.orders = [{ id: orderId, channel, quantity: 0, amount: "", modules: [], template: "", address: "",
    stage: "design_in_progress", designStatus: "in_progress", designs: [] }];
  workspace.cards = [{ sn, boxId: String(card.data.box_id) }];
  workspace.console.boxes = [{ id: String(card.data.box_id), orderId, capacity: Number(box.data.capacity) }];
  workspace.facts = { [sn]: { ...Object.fromEntries((facts.data ?? []).map(row => [row.dimension_key, row.value])), batch: String(card.data.box_id) } };
  return { workspace, customerId, channel, boxCode: String(box.data.box_code) };
}

async function consumerIdentity(req: IncomingMessage, sn: string, customerId: number) {
  const session = readConsumerSessionFcUserId(req);
  if (!session) return null;
  const [identity, magnet] = await Promise.all([findIdentityByFcUserId(session), getMagnetBySn(sn)]);
  return identity?.shopify_customer_id && magnet && magnet.customer_id === customerId &&
    identity.customer_id === customerId && identity.magnet_id === magnet.id ? { identity, magnet } : null;
}

export async function handleConsumerCampaigns(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
  const match = /^\/api\/consumer\/cards\/([A-Z0-9-]{4,80})(?:\/(surveys)(?:\/([0-9a-f-]+))?)?$/i.exec(pathname);
  if (!match) return false;
  const [, serial, surveysRoute, surveyId] = match;
  const sn = serial.toUpperCase();
  res.setHeader("Cache-Control", "private, no-store");
  try {
    const at = new Date();
    const card = await resolveCard(sn, at);
    if (!card) {
      errorJson(res, 404, "Card was not found");
      return true;
    }
    const { workspace, customerId, channel, boxCode } = card;
    if (channel==="dtc" && workspace.console.tokiConnected && surveysRoute) {
      if (req.method==="GET" && !surveyId) json(res,200,{surveys:[],pending:[],rewards:[]});
      else errorJson(res,409,"Toki coupon redemption options are unavailable.");
      return true;
    }
    if (req.method === "GET" && !surveysRoute) {
      const tracking = await getSupabase().from("hommio_tracking").select("tag").eq("customer_id", customerId).eq("channel", channel).maybeSingle();
      if (tracking.error) throw new Error(tracking.error.message);
      const banners = campaignBannersForCard(workspace, sn, at).map(({ productIds: _products, ...banner }) => ({
        ...banner, targetUrl: withTracking(banner.targetUrl, tracking.data?.tag ?? ""),
      }));
      json(res, 200, { sn, channel, boxCode, banners });
      return true;
    }
    let matches = matchingCampaignsForCard(workspace, sn, at).flatMap(campaign => {
      const reward = campaignSurveyReward(campaign);
      return reward ? [{ ...reward, campaignId: campaign.id }] : [];
    });
    const context=matches.length&&surveysRoute&&channel==="dtc"&&cardSessionHash(req,sn)?await cardContext(sn,"reward"):null;
    const personal=context?.needs&&(context.needs.klaviyo_segment||context.needs.toki_tier)?await personalAudience(req,context,context.needs,false,res):null;
    if (matches.length && surveysRoute) {
      const surveyIds=matches.map(row=>row.surveyId);
      const db=getSupabase();
      const options=channel==="dtc"?await db.rpc("hommio_card_personal_action",{
        ...(personal?.args??{p_sn:sn,p_hash:null,p_facts:{}}),p_action:"reward_options",p_ids:surveyIds,
      }):undefined;
      if (options && !options.error) {
        const eligibleCampaigns=new Set<string>(options.data?.campaigns ?? []);
        matches=matches.filter(reward=>eligibleCampaigns.has(reward.campaignId));
        workspace.surveyEligibility={sn,ids:new Set<string>(options.data?.surveys ?? [])};
      } else {
        if (options?.error && !["PGRST202","42883"].includes(options.error.code)) throw options.error;
        const [surveys,home]=await Promise.all([
          db.rpc("hommio_sn_reward_surveys",{p_customer:customerId,p_channel:channel,p_sn:sn,p_ids:surveyIds}),
          db.rpc("hommio_home",{p_sn:sn}),
        ]);
        if (surveys.error||home.error) throw surveys.error??home.error;
        const eligibleCampaigns=new Set<string>(home.data?.campaignIds??[]);
        matches=matches.filter(reward=>eligibleCampaigns.has(reward.campaignId));
        workspace.surveyEligibility={sn,ids:new Set<string>(surveys.data ?? [])};
      }
    }
    if (req.method === "GET" && surveysRoute && !surveyId) {
      await loadSurveys(workspace, customerId, { ids: matches.map(row => row.surveyId), sn });
      const surveys = surveyAdminView(workspace, channel).surveys;
      const status = await consumerIdentity(req, sn, customerId);
      const [completion, coupons] = await Promise.all([
        getSupabase().from("hommio_campaign_survey_completion")
          .select("survey_id, issue_state, fc_user_id, hommio_coupon(title), fc_coupon_assignment(fc_coupon_code(code,status,expires_at))")
          .eq("customer_id", customerId).eq("channel", channel).eq("sn", sn),
        matches.length ? getSupabase().from("hommio_coupon").select("id, title").eq("customer_id", customerId)
          .eq("channel", channel).in("id", matches.map(row => row.couponId)) : Promise.resolve({ data: [], error: null }),
      ]);
      if (completion.error || coupons.error) throw new Error(completion.error?.message || coupons.error?.message);
      const completed = new Set(completion.data?.map(row => row.survey_id));
      const visibleCampaigns=new Set(matches.map(row=>row.campaignId));
      const eligible = campaignSurveyForCard(workspace, sn, at).filter(row => visibleCampaigns.has(row.campaignId) && !completed.has(row.surveyId));
      const mine = completion.data?.filter(row => row.fc_user_id === status?.identity.fc_user_id) ?? [];
      const shopUrl = status?.identity.shop_domain ? httpCampaignUrl(`https://${status.identity.shop_domain}`) : "";
      json(res, 200, {
        surveys: eligible.flatMap(reward => {
          const survey = surveys.find(row => row.id === reward.surveyId);
          return survey ? [{ id: survey.id, title: survey.title,
            questions: survey.questions.map(({ id, prompt, required, options, questionType, ratingScale }) => ({ id, prompt, required, options, questionType, ratingScale })),
            couponTitle: coupons.data?.find(row => row.id === reward.couponId)?.title }] : [];
        }),
        pending: mine.filter(row => row.issue_state !== "issued").map(row => row.survey_id),
        rewards: mine.flatMap(row => {
          const coupon = row.hommio_coupon as unknown as { title: string } | null;
          const code = (row.fc_coupon_assignment as unknown as { fc_coupon_code?: { code: string; status: string; expires_at: string | null } } | null)?.fc_coupon_code;
          return row.issue_state === "issued" && coupon && code
            ? [{ surveyId: row.survey_id, title: coupon.title, code: code.code, status: code.status, expiresAt: code.expires_at, shopUrl }] : [];
        }),
      });
      return true;
    }
    if (req.method === "POST" && surveyId && isUuid(surveyId)) {
      const actor = await consumerIdentity(req, sn, customerId);
      if (!actor) {
        errorJson(res, 401, "Sign in on this card to complete the survey");
        return true;
      }
      const body = await readJsonBody<{ answers?: unknown[] }>(req);
      const existing = await getSupabase().from("hommio_campaign_survey_completion").select("submission_id")
        .eq("customer_id", customerId).eq("channel", channel).eq("sn", sn).eq("survey_id", surveyId).maybeSingle();
      if (existing.error) throw new Error(existing.error.message);
      const reward = matches.find(row => row.surveyId === surveyId);
      if (!existing.data) {
        await loadSurveys(workspace, customerId, { ids: [surveyId], sn });
        // Prior answers, including those from the original Survey entry, are already completed.
        const prior = await getSupabase().from("hommio_survey_response").select("id").eq("survey_id", surveyId).eq("sn", sn).limit(1);
        if (prior.error) throw new Error(prior.error.message);
        if (prior.data?.length) {
          json(res, 200, { state: "completed" });
          return true;
        }
        if (!reward || !Array.isArray(body.answers)) {
          errorJson(res, 400, "This survey reward is unavailable for this card");
          return true;
        }
        try {
          submitSurveyCard(workspace, { surveyId, sn, answers: body.answers }, at);
        } catch {
          errorJson(res, 400, "Check your answers and try again.");
          return true;
        }
      }
      const { data, error } = personal?await getSupabase().rpc("hommio_card_personal_action",{
        ...personal.args,p_action:"reward_submit",p_id:surveyId,p_answers:existing.data?null:body.answers,
        p_reward:{campaign:reward?.campaignId,coupon:reward?.couponId,actor:actor.identity.fc_user_id,magnet:actor.magnet.id},
      }):await getSupabase().rpc("hommio_submit_campaign_survey", {
        p_customer_id: customerId, p_channel: channel, p_sn: sn, p_survey_id: surveyId,
        p_campaign_id: reward?.campaignId ?? null, p_coupon_id: reward?.couponId ?? null,
        p_fc_user_id: actor.identity.fc_user_id, p_magnet_id: actor.magnet.id, p_answers: existing.data ? null : body.answers,
      });
      if (error) throw new Error(error.message);
      json(res, 200, data);
      return true;
    }
    errorJson(res, 405, "Method not allowed");
  } catch (error) {
    if (error instanceof SyntaxError) errorJson(res, 400, "Check your answers and try again.");
    else errorJson(res, 503, "Please try again later.");
  }
  return true;
}
