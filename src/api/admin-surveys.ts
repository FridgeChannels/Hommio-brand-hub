import { allowPublishing } from "./campaign-publishing.js";
import { randomUUID } from "node:crypto";
import { requestTokiRuleSync } from "../integrations/toki-activity-delivery.js";
import { bindMembershipPremises } from "./membership-premises.js";
import { loadDimensionLibrary } from "./dimension-library.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import {
  saveSurvey,
  setSurveyCompletionReward,
  submitSurveyCard,
  surveyAdminView,
  surveyPeriodResults,
} from "../brand-console/admin-surveys.js";
import type { Channel } from "../hommio/brand-console.js";
import type { SurveyAnswer } from "../brand-console/survey-answers.js";
import { AuthError } from "../lib/auth/errors.js";
import { loadSurveys, loadAudienceBatches, loadCards, loadActions, freshWorkspace, persistSurvey } from "./brand-store.js";
import { errorJson, json, readJsonBody, toErrorMessage } from "./http.js";
import { assertRequestCanWriteConfig, getRequestCustomerId } from "./tenant-context.js";
import {
  isUuid, saveBrandActionRow, saveSurveySubmission, SurveyHistoryConflict, SurveySaveUnavailable,
} from "../repositories/hommio-brand.repo.js";

function channelOf(value: unknown): Channel {
  return value === "amazon" ? "amazon" : "dtc";
}

export async function handleAdminSurveysApi(
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
  url: URL,
): Promise<boolean> {
  if (!pathname.startsWith("/api/admin/surveys")) return false;

  const view = pathname === "/api/admin/surveys" ? url.searchParams.get("view") : null;
  const live = view === "live" || view === "options" || view === "export";
  const savingConfig = req.method === "POST" && pathname === "/api/admin/surveys" && view !== "options";
  const started=performance.now();
  if (live) res.setHeader("Cache-Control", "private, no-store");
  let customerId = 0;
  try {
    customerId = await getRequestCustomerId(req, res);
    if (savingConfig) await assertRequestCanWriteConfig(req, res);
  } catch (error) {
    const status = error instanceof AuthError ? error.statusCode : 401;
    errorJson(res, status, toErrorMessage(error, "Unauthorized"));
    return true;
  }

  try {
    if (live) {
      if (req.method !== "GET" && !(view === "live" && req.method === "POST")) {
        errorJson(res, 405, "Method not allowed");
        return true;
      }
      const channel = channelOf(url.searchParams.get("channel"));
      if (view === "export") {
        const id=url.searchParams.get("id");
        if (!id || !isUuid(id)) throw new AuthError("Choose a survey.",400);
        const zone=url.searchParams.get("timeZone") || "UTC";
        try { new Intl.DateTimeFormat("en",{timeZone:zone}); }
        catch { throw new AuthError("Invalid time zone.",400); }
        const {data,error}=await getSupabase().rpc("hommio_survey_export",{p_customer:customerId,p_channel:channel,p_id:id});
        if (error) throw error;
        if (!data) throw new AuthError("Survey not found.",404);
        if (!data.answers?.length) throw new AuthError("No responses to export.",409);
        const {surveyWorkbook}=await import("../services/survey-export.js");
        const workbook=await surveyWorkbook(data,zone);
        res.writeHead(200,{"Content-Type":"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition":'attachment; filename="survey-'+id+'.xlsx"'});
        res.end(workbook);
        return true;
      }
      if (view === "options") {
        const { data, error } = await getSupabase().rpc("hommio_survey_target_options", { p_customer: customerId, p_channel: channel });
        if (error) throw error;
        json(res, 200, { channel, dimensions: data ?? [] });
        return true;
      }
      if (req.method === "POST") {
        const body = await readJsonBody<Record<string, unknown>>(req, 256_000);
        const id = typeof body.id === "string" && isUuid(body.id) ? body.id : null;
        if (typeof body.action !== "string" || !["save", "copy", "publish", "withdraw", "pause", "resume", "end", "delete", "revise"].includes(body.action)) {
          errorJson(res, 400, "Invalid survey action.");
          return true;
        }
        if ((body.id != null && !id) || (id && (!Number.isSafeInteger(body.revision) || Number(body.revision) < 0))) {
          errorJson(res, 400, "Invalid survey or revision.");
          return true;
        }
        const managing=["end","delete","revise"].includes(body.action);
        if (managing && !id) throw new AuthError("Choose a saved survey.",400);
        const config=(body.action==="save"||body.action==="revise")&&body.data&&typeof body.data==="object" ? body.data as Record<string,unknown> : {};
        if (Array.isArray(config.audienceGroups) && config.audienceGroups.some(g=>g?.duplicatePending)) {
          errorJson(res,400,"Save or cancel the audience copy first."); return true;
        }
        if(channel==="dtc"&&body.action==="save"&&(Object.hasOwn(config,"points")||Object.hasOwn(config,"maxPoints"))){
          if(config.points===0){config.points=null;config.maxPoints=null;}
          const points=config.points??null, maxPoints=config.maxPoints??null;
          const whole=(value:unknown):value is number=>typeof value==="number"&&Number.isInteger(value)&&value>=0&&value<=2147483647;
          if(points===null?maxPoints!==null:!whole(points)||points===0||(maxPoints!==null&&!whole(maxPoints))){
            errorJson(res,400,"Check the survey reward points and maximum before saving.");
            return true;
          }
          if(typeof points==="number"&&typeof maxPoints==="number"&&maxPoints%points!==0){
            const program=await getSupabase().rpc("hommio_toki_program",{p_customer:customerId,p_channel:channel});
            if(program.error)throw program.error;
            if(program.data===true){errorJson(res,400,"Toki requires the survey maximum to be a multiple of the points per submission.");return true;}
          }
        }
        let publishing = body.action === "publish" || body.action === "resume" || (body.action==="save" && config.state === "scheduled");
        // hommio_change_survey preserves Active and Upcoming schedules even if a client sends "draft".
        if (channel === "dtc" && body.action === "save" && id && !publishing) {
          const scheduled = await getSupabase().from("hommio_survey").select("id")
            .eq("customer_id",customerId).eq("channel",channel).eq("id",id)
            .eq("lifecycle_state","scheduled").limit(1);
          if (scheduled.error) throw scheduled.error;
          publishing = Boolean(scheduled.data?.length);
        }
        if (channel === "dtc" && publishing && !await allowPublishing(res,customerId)) return true;
        const typed=Array.isArray(config.questions)&&config.questions.some(q=>q?.questionType!=null&&q.questionType!=="single_choice");
        const hasCoupon=Object.hasOwn(config,"rewardCouponId");
        if (hasCoupon && (channel!=="dtc" || (config.rewardCouponId!==null &&
          (typeof config.rewardCouponId!=="string" || !isUuid(config.rewardCouponId))))) {
          errorJson(res,400,"Choose a valid DTC reward coupon."); return true;
        }
        const withReward=channel==="dtc" && (hasCoupon || ["copy","publish","resume"].includes(body.action));
        const writer=managing?"hommio_manage_survey":withReward?"hommio_change_reward_survey":typed?"hommio_change_typed_survey":Object.hasOwn(config,"audienceGroups")?"hommio_change_grouped_survey":
          body.action==="copy"?"hommio_sn_edit_survey":"hommio_change_survey";
        if (body.action==="save" && config.state==="scheduled" && config.startImmediately===true) {
          config.startsAt=new Date().toISOString();
          delete config.startImmediately;
        }
        const operation = await getSupabase().rpc(writer, {
          p_customer: customerId, p_channel: channel, p_action: body.action, p_id: id,
          p_revision: id ? body.revision : null, p_data: body.data ?? {},
        });
        if (operation.error) throw operation.error;
        if (channel==="dtc" && (publishing || ["withdraw","pause","end","revise"].includes(body.action))) {
          requestTokiRuleSync(customerId);
        }
        json(res, 200, operation.data);
        return true;
      }
      const scope=url.searchParams.get("scope");
      const surveyId=url.searchParams.get("id");
      if(surveyId && !isUuid(surveyId)) {
        errorJson(res,400,"Invalid survey.");
        return true;
      }
      if(scope==="list" || surveyId){
        const headers=getSupabase().rpc("hommio_admin_survey_headers",{p_customer:customerId,p_channel:channel,p_id:surveyId});
        const [result,workspace]=await Promise.all([headers,surveyId
          ? freshWorkspace(customerId,(record,id)=>loadSurveys(record,id,{channel,id:surveyId})) : null]);
        if(result.error)throw Object.assign(new Error(result.error.message),{code:result.error.code,stage:"survey headers"});
        if(!workspace){json(res,200,{channel,surveys:result.data??[]});return true;}
        const header=(result.data as {id:string;hasHistory:boolean}[]|null)?.find(row=>row.id===surveyId);
        const surveys=header?surveyPeriodResults(workspace,channel).map(row=>({...row,hasHistory:header.hasHistory})):[];
        json(res,200,{channel,surveys});
        return true;
      }
      const workspace = await freshWorkspace(customerId, (record, id) => loadSurveys(record, id, { channel }));
      json(res, 200, { channel, surveys: surveyPeriodResults(workspace, channel) });
      return true;
    }
    const workspace = await freshWorkspace(customerId, loadSurveys, loadAudienceBatches, loadDimensionLibrary, bindMembershipPremises);
    if (pathname.endsWith("/submit")) await loadCards(workspace, customerId);
    if (pathname.endsWith("/reward") || pathname.endsWith("/submit")) await loadActions(workspace, customerId);
    if (req.method === "GET" && pathname === "/api/admin/surveys") {
      json(res, 200, surveyAdminView(workspace, channelOf(url.searchParams.get("channel"))));
      return true;
    }
    if (req.method === "POST" && pathname === "/api/admin/surveys/reward") {
      const body = await readJsonBody<Record<string, unknown>>(req);
      const channel = channelOf(body.channel);
      if (channel === "amazon") throw new Error("Amazon has no points");
      if (typeof body.points !== "number") throw new Error("Points must be a non-negative integer");
      const reward: { points: number; cap?: number } = { points: body.points };
      if (typeof body.cap === "number") reward.cap = body.cap;
      setSurveyCompletionReward(workspace, reward);
      const action = workspace.console.brandActions.find((item) => item.actionKey === "complete_survey");
      if (action) {
        await saveBrandActionRow(customerId, {
          key: action.actionKey,
          points: action.points,
          maxPoints: action.maxPoints,
          enabled: action.enabled,
          tiers: action.tiers,
        });
      }
      json(res, 200, surveyAdminView(workspace, channel));
      return true;
    }
    if (req.method === "POST" && pathname === "/api/admin/surveys/submit") {
      const body = await readJsonBody<{
        surveyId?: string;
        sn?: string;
        answers?: SurveyAnswer[];
        at?: string;
      }>(req);
      if (!body.surveyId || !body.sn || !Array.isArray(body.answers)) {
        throw new Error("Survey answers are missing");
      }
      const at = typeof body.at === "string" ? new Date(body.at) : new Date();
      const result = submitSurveyCard(workspace, {
        surveyId: body.surveyId,
        sn: body.sn,
        answers: body.answers,
      }, at);
      if (isUuid(body.surveyId) && body.answers.every((answer) => isUuid(answer.questionId))) {
        await saveSurveySubmission(body.surveyId, body.sn, body.answers, at.toISOString());
      }
      json(res, 200, result);
      return true;
    }
    if (savingConfig) {
      const body = await readJsonBody<Record<string, unknown>>(req);
      const channel = channelOf(body.channel);
      const survey = saveSurvey(workspace, channel, body);
      if (channel === "dtc" && !await allowPublishing(res, customerId)) return true;
      const stored = await persistSurvey(customerId, workspace, survey);
      json(res, 200, { ...surveyAdminView(workspace, channel), survey: stored });
      return true;
    }
    errorJson(res, 404, "Not found");
    return true;
  } catch (error) {
    if (live) {
      const code = error && typeof error === "object" && "code" in error ? error.code : null;
      if(req.method==="GET"){
        const requestId=randomUUID();
        const stage=error && typeof error==="object" && "stage" in error ? error.stage : view==="options"?"survey options":"survey read";
        res.setHeader("X-Request-ID",requestId);
        console.warn("[admin-surveys] Read failed",{requestId,customerId,channel:channelOf(url.searchParams.get("channel")),
          scope:url.searchParams.get("scope")??(url.searchParams.has("id")?"detail":"full"),stage,code,elapsedMs:Math.round(performance.now()-started)});
      }
      if (error instanceof AuthError) errorJson(res,error.statusCode,error.message);
      else if (code === "PGRST202") errorJson(res, 503, "Survey editing is unavailable until the database update is installed.");
      else if (code === "55000") errorJson(res, 409, toErrorMessage(error, "This survey changed."));
      else if (code === "P0002") errorJson(res, 404, "Survey was not found in this channel.");
      else if (code === "22023" || code === "22P02" || code === "23514") {
        errorJson(res, 400, code === "22023" ? toErrorMessage(error, "Check the survey configuration.") : "Check the survey settings and audience.");
      } else errorJson(res, 503, req.method === "GET" ? "Couldn’t load surveys. Try again." : "Could not save Survey.");
    }
    else if (error instanceof SurveyHistoryConflict) errorJson(res, 409, error.message);
    else if (error instanceof SurveySaveUnavailable) errorJson(res, 503, error.message);
    else errorJson(res, 400, toErrorMessage(error, "Request failed"));
    return true;
  }
}
