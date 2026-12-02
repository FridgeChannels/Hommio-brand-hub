import { getSupabase } from "../clients/supabase.client.js";
import type { DashboardFacts, FactEvent, FactReport } from "../hommio/dashboard-facts.js";

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export async function loadDashboardFacts(customerId: number): Promise<DashboardFacts> {
  const supabase = getSupabase();
  const [events, reports, posts, points, actions, integration, surveys] = await Promise.all([
    supabase.from("hommio_event").select("sn, channel, name, occurred_at, properties").eq("customer_id", customerId),
    supabase.from("hommio_attribution_report").select("channel, source, period_start, period_end, currency, attributed_revenue, attributed_orders, imported_at, sample").eq("customer_id", customerId),
    supabase.from("hommio_community_post").select("channel, source, origin, posted_at, published_at").eq("customer_id", customerId),
    supabase.from("hommio_point_ledger").select("points, action_key, created_at").eq("customer_id", customerId),
    supabase.from("hommio_action_report").select("action_key, reported_at").eq("customer_id", customerId),
    supabase.from("hommio_integration").select("status").eq("customer_id", customerId).eq("provider", "toki").maybeSingle(),
    supabase.from("hommio_survey").select("id, channel").eq("customer_id", customerId),
  ]);
  for (const result of [events, reports, posts, points, actions, integration, surveys]) {
    if (result.error) throw result.error;
  }
  const surveyRows = surveys.data ?? [];
  const surveyIds = surveyRows.map((row) => row.id);
  const questions = surveyIds.length
    ? await supabase.from("hommio_survey_question").select("id, survey_id, prompt").in("survey_id", surveyIds)
    : { data: [], error: null };
  if (questions.error) throw questions.error;
  const responses = surveyIds.length
    ? await supabase.from("hommio_survey_response").select("survey_id, question_id, answer, created_at").in("survey_id", surveyIds)
    : { data: [], error: null };
  if (responses.error) throw responses.error;
  const surveyChannel = new Map(surveyRows.map((row) => [row.id, row.channel]));
  const questionPrompt = new Map((questions.data ?? []).map((row) => [row.id, row.prompt]));

  return {
    events: (events.data ?? []).map((row) => ({
      sn: row.sn,
      channel: row.channel,
      name: row.name,
      occurredAt: row.occurred_at,
      properties: asRecord(row.properties),
    })),
    reports: (reports.data ?? []).map((row) => ({
      channel: row.channel,
      source: row.source,
      periodStart: row.period_start,
      periodEnd: row.period_end,
      currency: row.currency,
      attributedRevenue: Number(row.attributed_revenue),
      attributedOrders: row.attributed_orders,
      importedAt: row.imported_at,
      sample: Boolean(row.sample),
    })),
    posts: (posts.data ?? []).map((row) => ({
      channel: row.channel,
      source: row.source || row.origin || "post",
      createdAt: row.posted_at || row.published_at || new Date(0).toISOString(),
    })),
    points: (points.data ?? []).map((row) => ({
      points: row.points,
      actionKey: row.action_key,
      createdAt: row.created_at,
    })),
    actionReports: (actions.data ?? []).map((row) => ({
      actionKey: row.action_key,
      reportedAt: row.reported_at,
    })),
    tokiConnected: integration.data?.status === "ready",
    surveyAnswers: (responses.data ?? []).map((row) => ({
      channel: surveyChannel.get(row.survey_id) === "amazon" ? "amazon" as const : "dtc" as const,
      prompt: questionPrompt.get(row.question_id) || "Question",
      answer: row.answer,
      createdAt: row.created_at,
    })),
  };
}

export async function replaceSampleFacts(customerId: number, facts: DashboardFacts): Promise<void> {
  const supabase = getSupabase();
  const sampleEvents = facts.events.filter((event) => event.properties.sample === true);
  const sampleReports = facts.reports.filter((report) => report.sample);
  const deletions = await Promise.all([
    supabase.from("hommio_event").delete().eq("customer_id", customerId).filter("properties->>sample", "eq", "true"),
    supabase.from("hommio_attribution_report").delete().eq("customer_id", customerId).eq("sample", true),
    supabase.from("hommio_point_ledger").delete().eq("customer_id", customerId).like("sn", "sample-%"),
    supabase.from("hommio_community_post").delete().eq("customer_id", customerId).like("source_url", "https://sample.hommio/%"),
    supabase.from("hommio_survey").delete().eq("customer_id", customerId).eq("title", "Sample survey"),
  ]);
  for (const result of deletions) {
    if (result.error) throw result.error;
  }
  if (sampleEvents.length) {
    const inserted = await supabase.from("hommio_event").insert(sampleEvents.map((event: FactEvent) => ({
      customer_id: customerId,
      sn: event.sn,
      channel: event.channel,
      name: event.name,
      occurred_at: event.occurredAt,
      properties: event.properties,
    })));
    if (inserted.error) throw inserted.error;
  }
  if (sampleReports.length) {
    const inserted = await supabase.from("hommio_attribution_report").insert(sampleReports.map((report: FactReport) => ({
      customer_id: customerId,
      channel: report.channel,
      source: report.source,
      period_start: report.periodStart,
      period_end: report.periodEnd,
      currency: report.currency,
      attributed_revenue: report.attributedRevenue,
      attributed_orders: report.attributedOrders,
      imported_at: report.importedAt,
      sample: true,
    })));
    if (inserted.error) throw inserted.error;
  }
  if (facts.points.length) {
    const inserted = await supabase.from("hommio_point_ledger").insert(facts.points.map((row) => ({
      customer_id: customerId,
      sn: "sample-a",
      action_key: row.actionKey,
      points: row.points,
      created_at: row.createdAt,
    })));
    if (inserted.error) throw inserted.error;
  }
  for (const post of facts.posts) {
    const review = post.source === "amazon_review";
    const inserted = await supabase.from("hommio_community_post").insert({
      customer_id: customerId,
      channel: post.channel,
      origin: "official",
      source: post.source,
      kind: review ? "review" : "post",
      rating: review ? 5 : null,
      body: "Sample post",
      source_url: `https://sample.hommio/${post.channel}/${post.source}`,
      posted_at: post.createdAt,
      published_at: post.createdAt,
    });
    if (inserted.error) throw inserted.error;
  }
  const dtcAnswers = facts.surveyAnswers.filter((row) => row.channel === "dtc");
  if (dtcAnswers.length) {
    const survey = await supabase.from("hommio_survey").insert({
      customer_id: customerId,
      channel: "dtc",
      title: "Sample survey",
    }).select("id").single();
    if (survey.error) throw survey.error;
    const question = await supabase.from("hommio_survey_question").insert({
      survey_id: survey.data.id,
      prompt: dtcAnswers[0].prompt,
      position: 0,
    }).select("id").single();
    if (question.error) throw question.error;
    const answers = await supabase.from("hommio_survey_response").insert(dtcAnswers.map((row) => ({
      survey_id: survey.data.id,
      question_id: question.data.id,
      sn: "sample-a",
      answer: row.answer,
      created_at: row.createdAt,
    })));
    if (answers.error) throw answers.error;
  }
}
