import type { Channel } from "../hommio/brand-console.js";
import { setSurveyReward, snHitsCampaign } from "../hommio/brand-console.js";
import {
  audienceOptions,
  type AudienceRule,
  type BatchAudience,
  type DimensionAudience,
} from "./admin-campaigns.js";
import { dimensionAvailable, surveySummary, type Workspace } from "./workflows.js";
import { surveyAnswerValues, validateSurveyAnswer, type SurveyAnswer, type SurveyQuestionContent } from "./survey-answers.js";

export interface SurveyQuestionView extends SurveyQuestionContent {
  audienceKey?: string;
}

export interface SurveyOptionCount {
  answer: string;
  count: number;
}

export interface SurveyView {
  id: string;
  channel: Channel;
  title: string;
  startsAt: string;
  endsAt: string;
  points: number | null;
  maxPoints: number | null;
  rewardCouponId?: string;
  repeatDays: number;
  lifecycleState?: "draft" | "scheduled" | "paused";
  revision?: number;
  updatedAt?: string;
  purpose?: string;
  notes?: string;
  hasHistory?: boolean;
  audienceGroups?: Record<string, unknown>[];
  audience: AudienceRule[];
  questions: SurveyQuestionView[];
  summary: {
    filled: number;
    questions: { id: string; prompt: string; options: SurveyOptionCount[]; answered?: number; average?: number | null }[];
  };
}

export interface SurveyRewardView {
  actionKey: "complete_survey";
  points: number | null;
  cap: number | null;
}

export interface SurveyAdminView {
  channel: Channel;
  batches: { id: string; orderId: string }[];
  dimensions: { key: string; label: string }[];
  surveys: SurveyView[];
}

interface StoredSurvey extends Pick<SurveyView, "rewardCouponId" | "lifecycleState" | "revision" | "updatedAt" | "purpose" | "notes" | "audienceGroups"> {
  id: string;
  channel: Channel;
  title: string;
  startsAt: string;
  endsAt: string;
  points: number | null;
  maxPoints: number | null;
  repeatDays: number;
  audience: AudienceRule[];
  questions: SurveyQuestionView[];
}

interface StoredResponse {
  surveyId: string;
  sn: string;
  submittedAt: string;
  answers: SurveyAnswer[];
}

const surveysByWorkspace = new WeakMap<Workspace, StoredSurvey[]>();
const responsesByWorkspace = new WeakMap<Workspace, StoredResponse[]>();
const earnedByWorkspace = new WeakMap<Workspace, Map<string, number>>();

function surveysOf(workspace: Workspace): StoredSurvey[] {
  let rows = surveysByWorkspace.get(workspace);
  if (!rows) {
    rows = [];
    surveysByWorkspace.set(workspace, rows);
  }
  return rows;
}

function responsesOf(workspace: Workspace): StoredResponse[] {
  let rows = responsesByWorkspace.get(workspace);
  if (!rows) {
    rows = [];
    responsesByWorkspace.set(workspace, rows);
  }
  return rows;
}

export function replaceStoredSurveys(workspace: Workspace, surveys: StoredSurvey[]): void {
  surveysByWorkspace.set(workspace, surveys.map((survey) => ({
    ...survey,
    audience: survey.audience.map((rule) => ({ ...rule })),
    questions: survey.questions.map((question) => ({ ...question, options: [...question.options] })),
  })));
}

export function replaceStoredResponses(
  workspace: Workspace,
  responses: StoredResponse[],
): void {
  responsesByWorkspace.set(workspace, responses.map((row) => ({
    ...row,
    answers: row.answers.map((answer) => ({ ...answer })),
  })));
}

function copyAudience(rules: AudienceRule[]): AudienceRule[] {
  return rules.map((rule) => (
    rule.kind === "batch"
      ? { kind: "batch", boxId: rule.boxId }
      : { ...rule }
  ));
}

function copyQuestion(question: SurveyQuestionView): SurveyQuestionView {
  return {
    id: question.id,
    ...(question.audienceKey && { audienceKey: question.audienceKey }),
    ...(question.questionType && {questionType:question.questionType}),
    ...(question.ratingScale && {ratingScale:question.ratingScale}),
    prompt: question.prompt,
    required: question.required,
    options: [...question.options],
  };
}

function filledCount(workspace: Workspace, surveyId: string): number {
  const serials = responsesOf(workspace)
    .filter((row) => row.surveyId === surveyId)
    .map((row) => row.sn);
  return new Set(serials).size;
}

function optionCounts(
  workspace: Workspace,
  questionId: string,
  options: string[],
  rows: { sn: string; answer: string }[],
): SurveyOptionCount[] {
  return surveySummary({
    ...workspace,
    surveys: [{ id: questionId, channel: "dtc", audience: [], options }],
    responses: rows.map((row) => ({ surveyId: questionId, sn: row.sn, answer: row.answer })),
  }, questionId).options;
}

function questionResults(workspace: Workspace, question: SurveyQuestionView, rows: StoredResponse[]) {
  const {id,prompt,questionType,ratingScale} = question;
  const selections = rows.flatMap(row => {
    const answer = row.answers.find(item => item.questionId === id);
    return answer ? [{sn:row.sn, answers:surveyAnswerValues(answer)}] : [];
  });
  if (!questionType || questionType === "single_choice") {
    return {id,prompt,options:optionCounts(workspace,id,question.options,
      selections.flatMap(row => row.answers.map(answer => ({sn:row.sn,answer}))))};
  }
  const counts = new Map<string,number>();
  for (const row of selections) for (const answer of new Set(row.answers)) {
    counts.set(answer,(counts.get(answer) ?? 0)+1);
  }
  const answered = selections.length;
  if (questionType === "text_input") {
    return {id,prompt,answered,options:[...counts].map(([answer,count]) => ({answer,count}))
      .sort((a,b) => b.count-a.count || a.answer.localeCompare(b.answer))};
  }
  const labels = questionType === "rating"
    ? Array.from({length:ratingScale ?? 5},(_,i)=>String(i+1)) : question.options;
  const options = labels.map(answer=>({answer,count:counts.get(answer) ?? 0}));
  if (questionType === "rating") {
    const average = answered ? options.reduce((total,row)=>total+Number(row.answer)*row.count,0)/answered : null;
    return {id,prompt,answered,options,average};
  }
  return {id,prompt,answered,options};
}

function present(workspace: Workspace, survey: StoredSurvey, currentPeriodOnly = false): SurveyView {
  let rows = responsesOf(workspace).filter((row) => row.surveyId === survey.id);
  const hasHistory = rows.length > 0;
  if (currentPeriodOnly) {
    const latest = new Map<string, StoredResponse>();
    for (const row of rows) {
      const submitted = Date.parse(row.submittedAt);
      if (!inPeriod(survey, new Date(submitted))) continue;
      const previous = latest.get(row.sn);
      if (!previous || submitted >= Date.parse(previous.submittedAt)) latest.set(row.sn, row);
    }
    rows = [...latest.values()];
  }
  return {
    id: survey.id,
    channel: survey.channel,
    title: survey.title,
    startsAt: survey.startsAt,
    endsAt: survey.endsAt,
    points: survey.points,
    maxPoints: survey.maxPoints,
    ...(survey.rewardCouponId && {rewardCouponId: survey.rewardCouponId}),
    repeatDays: survey.repeatDays,
    ...(currentPeriodOnly && survey.audienceGroups && {audienceGroups:survey.audienceGroups}),
    ...(currentPeriodOnly && { lifecycleState: survey.lifecycleState, revision: survey.revision ?? 0,
      updatedAt: survey.updatedAt, purpose: survey.purpose, notes: survey.notes, hasHistory }),
    audience: copyAudience(survey.audience),
    questions: survey.questions.map(copyQuestion),
    summary: {
      filled: new Set(rows.map((row) => row.sn)).size,
      questions: survey.questions.map(question => questionResults(workspace,question,rows)),
    },
  };
}

export function surveyReward(workspace: Workspace): SurveyRewardView {
  const action = workspace.console.brandActions.find((item) => item.actionKey === "complete_survey");
  return {
    actionKey: "complete_survey",
    points: action?.points ?? null,
    cap: action?.cap ?? null,
  };
}

export function setSurveyCompletionReward(
  workspace: Workspace,
  reward: { points: number; cap?: number },
): SurveyRewardView {
  const action = workspace.console.brandActions.find((item) => item.actionKey === "complete_survey");
  if (!action) throw new Error("动作库里没有完成问卷");
  if (!Number.isInteger(reward.points) || reward.points < 0) {
    throw new Error("Points must be a non-negative integer");
  }
  const cap = reward.cap === undefined ? action.cap : reward.cap;
  if (cap == null) {
    action.points = reward.points;
    return surveyReward(workspace);
  }
  if (!Number.isInteger(cap) || cap < 1) throw new Error("Cap must be a positive integer");
  setSurveyReward(workspace.console, { points: reward.points, cap });
  return surveyReward(workspace);
}

function requireTime(value: unknown, label: string): string {
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
    throw new Error(`Survey ${label} is invalid`);
  }
  return new Date(value).toISOString();
}

function parseAudience(workspace: Workspace, channel: Channel, value: unknown): AudienceRule[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error("Survey needs a batch or a dimension");
  }
  const available = audienceOptions(workspace, channel);
  const batches = new Set(available.batches.map((batch) => batch.id));
  const dimensions = new Set(available.dimensions.map((dimension) => dimension.key));
  const seen = new Set<string>();
  return value.flatMap((rule) => {
    if (!rule || typeof rule !== "object") throw new Error("Audience rule is not a batch or a dimension");
    const record = rule as Record<string, unknown>;
    let next: AudienceRule;
    if (record.kind === "batch") {
      const boxId = typeof record.boxId === "string" ? record.boxId : "";
      if (!batches.has(boxId)) throw new Error("Audience batch is not in this channel");
      next = { kind: "batch", boxId };
    } else if (record.kind === "dimension") {
      const dimensionKey = typeof record.dimensionKey === "string" ? record.dimensionKey : "";
      const ruleValue = typeof record.value === "string" ? record.value.trim() : "";
      if (!dimensions.has(dimensionKey) || !ruleValue) throw new Error("Audience dimension is not available");
      next = { kind: "dimension", dimensionKey, value: ruleValue };
    } else {
      throw new Error("Audience rule is not a batch or a dimension");
    }
    const key = next.kind === "batch" ? `batch:${next.boxId}` : `dimension:${next.dimensionKey}:${next.value}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [next];
  });
}

function parseQuestions(surveyId: string, value: unknown, previous: SurveyQuestionView[]): SurveyQuestionView[] {
  if (!Array.isArray(value) || value.length === 0) throw new Error("Survey needs a question");
  const used = new Set<string>();
  return value.map((question, index) => {
    if (!question || typeof question !== "object") throw new Error("Survey question needs a prompt and options");
    const record = question as Record<string, unknown>;
    if (record.questionType != null && record.questionType !== "single_choice") {
      throw new Error("Open the current Survey Builder to save this question type.");
    }
    const prompt = typeof record.prompt === "string" ? record.prompt.trim() : "";
    if (!prompt) throw new Error("Survey question needs a prompt");
    if (!Array.isArray(record.options)) throw new Error("Survey question needs options");
    const options = record.options.map((option) => {
      if (typeof option !== "string" || !option.trim()) throw new Error("Survey option is empty");
      return option.trim();
    });
    if (options.length < 2) throw new Error("Survey question needs at least two options");
    if (new Set(options).size !== options.length) throw new Error("Survey options must be unique");
    const requested = typeof record.id === "string" ? record.id : "";
    let id = requested && previous.some((item) => item.id === requested) && !used.has(requested)
      ? requested
      : `${surveyId}-q${index + 1}`;
    let sequence = index + 1;
    while (used.has(id)) {
      sequence += 1;
      id = `${surveyId}-q${sequence}`;
    }
    used.add(id);
    return {
      id,
      prompt,
      required: record.required === false ? false : true,
      options,
    };
  });
}

export function surveyAdminView(workspace: Workspace, channel: Channel): SurveyAdminView {
  const available = audienceOptions(workspace, channel);
  return {
    channel,
    batches: available.batches.map((batch) => ({ id: batch.id, orderId: batch.orderId })),
    dimensions: available.dimensions.map((dimension) => ({ key: dimension.key, label: dimension.label })),
    surveys: surveysOf(workspace).filter((survey) => survey.channel === channel).map((survey) => present(workspace, survey)),
  };
}

export function surveyPeriodResults(workspace: Workspace, channel: Channel): SurveyView[] {
  return surveysOf(workspace).filter(survey => survey.channel === channel).map(survey => present(workspace, survey, true));
}

export function saveSurvey(workspace: Workspace, channel: Channel, input: object): SurveyView {
  const body = input as Record<string, unknown>;
  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title) throw new Error("Survey needs a title");
  const startsAt = requireTime(body.startsAt, "start");
  const endsAt = body.endsAt == null || body.endsAt === "" ? "" : requireTime(body.endsAt, "end");
  if (endsAt && Date.parse(endsAt) < Date.parse(startsAt)) throw new Error("Survey end is before the start");
  if (channel === "amazon" && (body.points != null || body.maxPoints != null)) {
    throw new Error("Amazon surveys do not use points");
  }
  const points = channel === "amazon" ? null : optionalWhole(body.points, "Points");
  const maxPoints = channel === "amazon" ? null : optionalWhole(body.maxPoints, "Most one card can earn");
  const repeatDays = optionalWhole(body.repeatDays, "Days before the same card can answer again") ?? 0;
  const audience = parseAudience(workspace, channel, body.audience);
  const rows = surveysOf(workspace);
  const requestedId = typeof body.id === "string" ? body.id : "";
  const existing = requestedId ? rows.find((item) => item.id === requestedId) : undefined;
  if (requestedId && (!existing || existing.channel !== channel)) throw new Error("Survey is not on this channel");
  if (existing?.lifecycleState) throw new Error("Use Brand Hub Survey to edit this survey.");
  const id = existing?.id ?? `survey-${rows.length + 1}`;
  const questions = parseQuestions(id, body.questions, existing?.questions ?? []);
  if (existing) {
    existing.title = title;
    existing.startsAt = startsAt;
    existing.endsAt = endsAt;
    existing.points = points;
    existing.maxPoints = maxPoints;
    existing.repeatDays = repeatDays;
    existing.audience = audience;
    existing.questions = questions;
    return present(workspace, existing);
  }
  const created: StoredSurvey = { id, channel, title, startsAt, endsAt, points, maxPoints, repeatDays, audience, questions };
  rows.push(created);
  return present(workspace, created);
}

function orderChannel(workspace: Workspace, orderId: string): Channel | null {
  return workspace.orders.find((order) => order.id === orderId)?.channel ?? null;
}

function boxForSn(workspace: Workspace, sn: string) {
  const cards = workspace.cards.filter((card) => card.sn === sn);
  if (cards.length !== 1) return null;
  const boxId = cards[0]?.boxId;
  return workspace.console.boxes.find((box) => box.id === boxId) ?? null;
}

function inPeriod(survey: StoredSurvey, at: Date): boolean {
  const time = at.getTime();
  if (Number.isNaN(time)) return false;
  return time >= Date.parse(survey.startsAt) && (!survey.endsAt || time <= Date.parse(survey.endsAt));
}

function inWindow(survey: StoredSurvey, at: Date): boolean {
  return survey.lifecycleState !== "draft" && survey.lifecycleState !== "paused" && inPeriod(survey, at) &&
    (!survey.endsAt || survey.lifecycleState !== "scheduled" || at.getTime() < Date.parse(survey.endsAt));
}

function cardMatches(workspace: Workspace, survey: StoredSurvey, sn: string): boolean {
  if (workspace.surveyEligibility?.sn === sn) return workspace.surveyEligibility.ids.has(survey.id);
  const box = boxForSn(workspace, sn);
  if (!box || orderChannel(workspace, box.orderId) !== survey.channel) return false;
  const batchRules = survey.audience.filter((rule): rule is BatchAudience => rule.kind === "batch");
  if (!batchRules.every((rule) => rule.boxId === box.id)) return false;
  const rules = survey.audience
    .filter((rule): rule is DimensionAudience => rule.kind === "dimension")
    .map((rule) => ({ dimension: rule.dimensionKey, value: rule.value }));
  if (rules.some((rule) => {
    const dimension = workspace.console.dimensions.find((item) => item.key === rule.dimension);
    return !dimension || !dimensionAvailable(workspace, dimension, survey.channel);
  })) return false;
  return snHitsCampaign(
    workspace.console,
    { channel: survey.channel, rules },
    workspace.facts[sn] ?? {},
  );
}

export function campaignSurveyAvailable(workspace: Workspace, surveyId: string, sn: string, at: Date) {
  const survey = surveysOf(workspace).find(row => row.id === surveyId);
  return Boolean(survey && inWindow(survey, at) && cardMatches(workspace, survey, sn) &&
    !responsesOf(workspace).some(row => row.surveyId === surveyId && row.sn === sn));
}

export function submitSurveyCard(
  workspace: Workspace,
  input: { surveyId: string; sn: string; answers: unknown[] },
  at: Date = new Date(),
): { filled: number } {
  const survey = surveysOf(workspace).find((item) => item.id === input.surveyId);
  if (!survey) throw new Error("Survey was not found");
  if (!inWindow(survey, at)) throw new Error("This card is outside the survey window");
  if (!cardMatches(workspace, survey, input.sn)) throw new Error("This card is outside the survey audience");
  const responses = responsesOf(workspace);
  const previous = responses.filter((row) => row.surveyId === survey.id && row.sn === input.sn);
  if (previous.length) {
    const wait = survey.repeatDays * 24 * 60 * 60 * 1000;
    const latest = Math.max(...previous.map((row) => Date.parse(row.submittedAt)));
    if (survey.repeatDays <= 0 || at.getTime() - latest < wait) {
      throw new Error("This card already completed this survey");
    }
  }
  if (!Array.isArray(input.answers)) throw new Error("Survey answers are missing");
  if (!input.answers.length) throw new Error("Choose at least one answer");
  const seen = new Set<string>();
  const answers = input.answers.map((answer) => {
    if (!answer || typeof answer !== "object" || !("questionId" in answer) || typeof answer.questionId !== "string") {
      throw new Error("Survey answers are missing");
    }
    if (seen.has(answer.questionId)) throw new Error("Each question is answered once");
    seen.add(answer.questionId);
    const question = survey.questions.find((item) => item.id === answer.questionId);
    if (!question) throw new Error("Answer is not one of the options");
    return validateSurveyAnswer(question, answer as Record<string, unknown>);
  });
  for (const question of survey.questions) {
    if (question.required && !seen.has(question.id)) throw new Error("A required question is not answered");
  }
  responses.push({ surveyId: survey.id, sn: input.sn, submittedAt: at.toISOString(), answers });
  grantSurveyPoints(workspace, survey, input.sn);
  return { filled: filledCount(workspace, survey.id) };
}

function optionalWhole(value: unknown, label: string): number | null {
  if (value == null || value === "") return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) {
    throw new Error(`${label} must be a whole number, 0 or more`);
  }
  return value;
}

function grantSurveyPoints(workspace: Workspace, survey: StoredSurvey, sn: string): void {
  if (survey.points == null) return;
  const ledger = earnedByWorkspace.get(workspace) ?? new Map<string, number>();
  earnedByWorkspace.set(workspace, ledger);
  const id = `${sn}\u0000${survey.id}`;
  const earned = ledger.get(id) ?? 0;
  const room = survey.maxPoints == null ? survey.points : survey.maxPoints - earned;
  const grant = Math.min(survey.points, room);
  if (grant <= 0) return;
  ledger.set(id, earned + grant);
  workspace.console.balances[sn] = (workspace.console.balances[sn] ?? 0) + grant;
}
