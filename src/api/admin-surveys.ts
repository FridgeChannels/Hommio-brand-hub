import { bindMembershipPremises } from "./membership-premises.js";
import { loadDimensionLibrary } from "./dimension-library.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  saveSurvey,
  setSurveyCompletionReward,
  submitSurveyCard,
  surveyAdminView,
} from "../brand-console/admin-surveys.js";
import type { Channel } from "../hommio/brand-console.js";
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

  const savingConfig = req.method === "POST" && pathname === "/api/admin/surveys";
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
        answers?: { questionId: string; option: string }[];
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
      const stored = await persistSurvey(customerId, workspace, survey);
      json(res, 200, { ...surveyAdminView(workspace, channel), survey: stored });
      return true;
    }
    errorJson(res, 404, "Not found");
    return true;
  } catch (error) {
    if (error instanceof SurveyHistoryConflict) errorJson(res, 409, error.message);
    else if (error instanceof SurveySaveUnavailable) errorJson(res, 503, error.message);
    else errorJson(res, 400, toErrorMessage(error, "Request failed"));
    return true;
  }
}
