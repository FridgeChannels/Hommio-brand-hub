import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  saveSurvey,
  submitSurveyCard,
  surveyAdminView,
  surveyPeriodResults,
} from "../../src/brand-console/admin-surveys.js";
import { createWorkspace, importKlaviyoEvent } from "../../src/brand-console/workflows.js";
import { addBox, addDimension } from "../../src/hommio/brand-console.js";

const admin = readFileSync(new URL("../../src/dashboard/components/admin.jsx", import.meta.url), "utf8");
const page = readFileSync(new URL("../../src/dashboard/components/brand-surveys.jsx", import.meta.url), "utf8");
const nav = readFileSync(new URL("../../src/dashboard/lib/brand-admin-nav.js", import.meta.url), "utf8");
const domain = readFileSync(new URL("../../src/brand-console/admin-surveys.ts", import.meta.url), "utf8");
const routeSource = readFileSync(new URL("../../src/index.ts", import.meta.url), "utf8");
const html = readFileSync(new URL("../../src/dashboard/admin.html", import.meta.url), "utf8");

const STARTS = "2026-06-01T00:00:00.000Z";
const ENDS = "2026-06-30T23:59:59.000Z";
const BEFORE = new Date("2026-05-31T12:00:00.000Z");
const DURING = new Date("2026-06-15T12:00:00.000Z");

function withBoxB(workspace: ReturnType<typeof createWorkspace>) {
  const boxA = workspace.console.boxes[0];
  const boxB = addBox(workspace.console, "dtc-1");
  workspace.cards.push({ sn: "SN-B1", boxId: boxB.id });
  workspace.facts["SN-B1"] = { batch: boxB.id };
  return { boxA, boxB };
}

function surveyBody(
  boxId: string,
  extras: Record<string, unknown> = {},
) {
  return {
    title: "Box A check-in",
    startsAt: STARTS,
    endsAt: ENDS,
    audience: [{ kind: "batch", boxId }],
    questions: [
      {
        prompt: "Did the product fit?",
        required: true,
        options: ["Yes", "No"],
      },
    ],
    ...extras,
  };
}

function completeSurvey(workspace: ReturnType<typeof createWorkspace>) {
  return workspace.console.brandActions.find((action) => action.actionKey === "complete_survey");
}

function textValues(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(textValues);
  if (value && typeof value === "object") return Object.values(value).flatMap(textValues);
  return [];
}

function objectKeys(value: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) objectKeys(item, found);
    return found;
  }
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      found.add(key);
      objectKeys(child, found);
    }
  }
  return found;
}

describe("Admin Surveys", () => {
  it("accepts matching submissions after the start of a survey with no end date", () => {
    const workspace = createWorkspace();
    const box = workspace.console.boxes[0];
    const saved = saveSurvey(workspace, "dtc", surveyBody(box.id, { endsAt: null }));
    const submission = {
      surveyId: saved.id, sn: "SN-A1",
      answers: [{ questionId: saved.questions[0].id, option: "Yes" }],
    };
    expect(() => submitSurveyCard(workspace, submission, BEFORE)).toThrow("outside the survey window");
    expect(submitSurveyCard(workspace, submission, new Date("2026-12-01T12:00:00Z"))).toEqual({filled:1});
    expect(surveyPeriodResults(workspace, "dtc")[0]?.summary.filled).toBe(1);
  });

  it("requires at least one answer when every question is optional", () => {
    const workspace = createWorkspace();
    const box = workspace.console.boxes[0];
    const survey = saveSurvey(workspace, "dtc", surveyBody(box.id, {
      questions: [{ prompt: "How was it?", required: false, options: ["Good", "Okay"] }],
    }));
    expect(() => submitSurveyCard(workspace, { surveyId: survey.id, sn: "SN-A1", answers: [] }, DURING))
      .toThrow("Choose at least one answer");
    expect(surveyAdminView(workspace, "dtc").surveys[0]?.summary.filled).toBe(0);
  });

  it("stores points on the survey being saved and leaves the list without a shared reward", () => {
    const workspace = createWorkspace();
    const boxA = workspace.console.boxes[0];
    expect(surveyAdminView(workspace, "dtc")).not.toHaveProperty("reward");
    expect(completeSurvey(workspace)?.points).toBeNull();

    const saved = saveSurvey(workspace, "dtc", surveyBody(boxA.id, { points: 10, maxPoints: 30 }));
    const second = saveSurvey(workspace, "dtc", {
      ...surveyBody(boxA.id, { points: 5, maxPoints: 5 }),
      title: "Second check-in",
    });

    expect(saved).toMatchObject({ points: 10, maxPoints: 30 });
    expect(second).toMatchObject({ points: 5, maxPoints: 5 });
    expect(completeSurvey(workspace)?.points).toBeNull();
    expect(surveyAdminView(workspace, "dtc").surveys.map((survey) => ({
      title: survey.title,
      points: survey.points,
      maxPoints: survey.maxPoints,
    }))).toEqual([
      { title: "Box A check-in", points: 10, maxPoints: 30 },
      { title: "Second check-in", points: 5, maxPoints: 5 },
    ]);
    submitSurveyCard(workspace, {
      surveyId: saved.id,
      sn: "SN-A1",
      answers: [{ questionId: saved.questions[0].id, option: "Yes" }],
    }, DURING);
    expect(workspace.console.balances["SN-A1"]).toBe(10);
    expect(page).not.toContain("Completion reward");
    expect(page).not.toContain('data-action-key="complete_survey"');
    expect(page).toContain("data-survey-points");
    expect(page).toContain("data-survey-max-points");
    expect(page).toContain("Most one card can earn");
  });

  it("counts a card in box A and rejects a card in box B without changing the count", () => {
    const workspace = createWorkspace();
    const { boxA } = withBoxB(workspace);
    const saved = saveSurvey(workspace, "dtc", surveyBody(boxA.id));

    const accepted = submitSurveyCard(workspace, {
      surveyId: saved.id,
      sn: "SN-A1",
      answers: [{ questionId: saved.questions[0].id, option: "Yes" }],
    }, DURING);

    expect(accepted).toEqual({ filled: 1 });
    expect(accepted).not.toHaveProperty("sn");
    expect(accepted).not.toHaveProperty("answers");

    const afterA = surveyAdminView(workspace, "dtc").surveys[0];
    expect(afterA.summary.filled).toBe(1);
    expect(afterA.summary.questions[0].options).toEqual([
      { answer: "Yes", count: 1 },
      { answer: "No", count: 0 },
    ]);

    expect(() => submitSurveyCard(workspace, {
      surveyId: saved.id,
      sn: "SN-B1",
      answers: [{ questionId: saved.questions[0].id, option: "Yes" }],
    }, DURING)).toThrow("This card is outside the survey audience");

    const afterB = surveyAdminView(workspace, "dtc").surveys[0];
    expect(afterB.summary.filled).toBe(1);
    expect(afterB.summary.questions[0].options).toEqual(afterA.summary.questions[0].options);
  });

  it("uses the same batch and dimension rules as Campaign", () => {
    const workspace = createWorkspace();
    const { boxA } = withBoxB(workspace);
    workspace.facts["SN-A1"] = { ...workspace.facts["SN-A1"], shopping_ingredient: "yogurt" };
    workspace.facts["SN-B1"] = { ...workspace.facts["SN-B1"], shopping_ingredient: "yogurt" };

    const saved = saveSurvey(workspace, "dtc", {
      ...surveyBody(boxA.id),
      audience: [
        { kind: "batch", boxId: boxA.id },
        { kind: "dimension", dimensionKey: "shopping_ingredient", value: "yogurt" },
      ],
    });
    const answer = { questionId: saved.questions[0].id, option: "Yes" };

    expect(submitSurveyCard(workspace, { surveyId: saved.id, sn: "SN-A1", answers: [answer] }, DURING).filled).toBe(1);
    expect(() => submitSurveyCard(workspace, { surveyId: saved.id, sn: "SN-A2", answers: [answer] }, DURING)).toThrow(
      "This card is outside the survey audience",
    );
    expect(() => submitSurveyCard(workspace, { surveyId: saved.id, sn: "SN-B1", answers: [answer] }, DURING)).toThrow(
      "This card is outside the survey audience",
    );
    expect(surveyAdminView(workspace, "dtc").surveys[0].summary.filled).toBe(1);

    const city = workspace.console.dimensions.find((item) => item.key === "city");
    city!.filterable = false;
    expect(surveyAdminView(workspace, "dtc").dimensions.map((item) => item.key)).not.toContain("city");
    expect(() => saveSurvey(workspace, "dtc", {
      ...surveyBody(boxA.id),
      title: "By city",
      audience: [{ kind: "dimension", dimensionKey: "city", value: "Austin" }],
    })).toThrow("Audience dimension is not available");

    addDimension(workspace.console, { key: "fridge_zone", channels: ["dtc", "amazon"], filterable: true });
    expect(surveyAdminView(workspace, "dtc").dimensions.map((item) => item.key)).toContain("fridge_zone");
    importKlaviyoEvent(workspace, "Opened email");
    expect(surveyAdminView(workspace, "dtc").dimensions.map((item) => item.key)).toContain("klaviyo_opened_email");
    expect(domain).toContain("snHitsCampaign");
    expect(domain).toContain("audienceOptions");
    expect(domain).toContain("surveySummary");
    expect(domain).toContain("setSurveyReward");
    expect(domain).not.toContain("fridge_zone");
    expect(domain).not.toContain("magnet_brand_param");
  });

  it("rejects a card outside the survey window and does not count it", () => {
    const workspace = createWorkspace();
    const boxA = workspace.console.boxes[0];
    const saved = saveSurvey(workspace, "dtc", surveyBody(boxA.id));
    const answers = [{ questionId: saved.questions[0].id, option: "No" }];

    expect(() => submitSurveyCard(workspace, { surveyId: saved.id, sn: "SN-A1", answers }, BEFORE)).toThrow(
      "This card is outside the survey window",
    );
    expect(surveyAdminView(workspace, "dtc").surveys[0].summary.filled).toBe(0);
    expect(submitSurveyCard(workspace, { surveyId: saved.id, sn: "SN-A1", answers }, DURING).filled).toBe(1);
  });

  it("shows option totals to the brand and does not include a per-card answer", () => {
    const workspace = createWorkspace();
    const { boxA } = withBoxB(workspace);
    const saved = saveSurvey(workspace, "dtc", {
      ...surveyBody(boxA.id),
      questions: [
        { prompt: "Did the product fit?", required: true, options: ["Yes", "No"] },
        { prompt: "Would you buy it again?", required: true, options: ["Again", "Never"] },
      ],
    });
    submitSurveyCard(workspace, {
      surveyId: saved.id,
      sn: "SN-A1",
      answers: [
        { questionId: saved.questions[0].id, option: "Yes" },
        { questionId: saved.questions[1].id, option: "Again" },
      ],
    }, DURING);

    const view = surveyAdminView(workspace, "dtc");
    const survey = view.surveys[0];
    expect(survey.summary.filled).toBe(1);
    expect(survey.summary.questions.map((question) => question.options)).toEqual([
      [{ answer: "Yes", count: 1 }, { answer: "No", count: 0 }],
      [{ answer: "Again", count: 1 }, { answer: "Never", count: 0 }],
    ]);
    expect(objectKeys(view).has("responses")).toBe(false);
    expect(objectKeys(view).has("sn")).toBe(false);
    expect(objectKeys(survey.summary).has("answers")).toBe(false);
    expect(textValues(view)).not.toContain("SN-A1");
    expect(textValues(view)).not.toContain("SN-B1");
    expect(view.surveys.map((item) => item.id)).toEqual([saved.id]);
    expect(surveyAdminView(workspace, "amazon").surveys).toEqual([]);
  });

  it("does not put points on an Amazon survey", () => {
    const workspace = createWorkspace();
    const boxA = workspace.console.boxes[0];
    expect(() => saveSurvey(workspace, "amazon", surveyBody(boxA.id, { points: 10 }))).toThrow(/Amazon/i);
    expect(page).toContain('channel !== "amazon"');
  });
});

describe("Admin Surveys page", () => {
  it("mounts the survey page on the existing Surveys section", () => {
    expect(page).toContain("window.BrandSurveysPage = BrandSurveysPage");
    expect(page).toContain("/api/admin/surveys");
    expect(page).toContain("data-survey-id");
    expect(page).toContain("data-survey-filled");
    expect(page).toContain("data-option-count");
    expect(page).not.toContain("data-reward-points");
    expect(page).not.toContain("Completion reward");
    expect(page).toContain("data-survey-points");
    expect(page).toContain("data-survey-max-points");
    expect(page).toContain("data-audience-batch");
    expect(page).toContain("data-audience-dimension");
    expect(page).toContain("Individual card answers are not shown");
    expect(page).toContain('channel !== "amazon"');
    expect(page).toContain("data-new-survey");
    expect(page).toContain("data-survey-compose");
    expect(page).toContain("brand-list-card");
    expect(page).toContain("brand-list-card-facts");
    expect(page).toContain("Create your first survey");
    expect(page).toContain("1. Title and window");
    expect(page).toContain("2. Who can answer");
    expect(page).toContain("3. Questions");
    expect(page).not.toContain("data-response-sn");
    expect(page).not.toContain("/console");
    expect(page).not.toContain("/hommio");
    expect(page).not.toContain("magnet_brand_param");
    expect(admin).toMatch(/<BrandSurveysPage[^>]*channel=\{channel\}/);
    expect(admin).toContain("SURVEY_CAMPAIGNS_SECTION.id");
    expect(admin).not.toContain("<SurveyCampaignsPage");
    expect(admin).not.toContain("/console");
    expect(nav).toContain('id: "survey-campaigns"');
    expect(nav).toContain('label: "Survey Content"');
    expect(nav).not.toContain("Connect Klaviyo before running surveys");
    expect(routeSource).toContain("handleAdminSurveysApi");
    expect(routeSource).toContain("/api/admin/surveys");
    expect(html).toContain("brand-surveys.jsx");
    expect(domain).not.toContain("magnet_brand_param");
  });
});
