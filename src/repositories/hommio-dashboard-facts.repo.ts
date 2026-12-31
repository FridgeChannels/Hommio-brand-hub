import { getSupabase } from "../clients/supabase.client.js";
import type { DashboardChannel, DashboardFacts, FactEvent, FactReport } from "../hommio/dashboard-facts.js";

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

async function allRows<Row>(page: (start: number, end: number) => PromiseLike<{ data: Row[] | null; error: unknown; count?: number | null }>, size = 500) {
  const rows: Row[] = [];
  for (;;) {
    const { data, error, count } = await page(rows.length, rows.length + size - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data?.length || (count == null ? data.length < size : rows.length >= count)) return rows;
  }
}

export async function loadPreviewCardSerials(customerId: number): Promise<Set<string>> {
  const { data, error } = await getSupabase().from("hommio_card").select("sn")
    .eq("customer_id", customerId).not("preview_channel", "is", null);
  if (error) throw error;
  return new Set(data.map(card => String(card.sn)));
}

// Apply before PostgREST's row limit, preserving older events with no assigned card.
function reportCardFilter(previewCards: Set<string>) {
  const serials = [...previewCards].map(sn => JSON.stringify(sn));
  return serials.length ? `sn.is.null,sn.not.in.(${serials.join(",")})` : null;
}

async function loadLiveTokiActions(customerId: number, from: string, until: string, to:string): Promise<{
  tokiConnected: boolean;
  historicalAwards?: {sn:string;action_key:string;points:number;created_at:string}[];
  actionReports: (DashboardFacts["actionReports"][number] & {operationId: string})[];
  delivery: { operationId: string; state: string; reportedAt: string; migrationAmount?: number | null }[];
  recipeEngagement: DashboardFacts["recipeEngagement"];
}> {
  const db = getSupabase();
  // Reuse the report's program lookup. A missing migration must not hide existing points.
  const {data:report,error}=await db.rpc("hommio_recipe_engagement",{p_customer:customerId,p_from:from,p_to:to});
  const recipeEngagement = !error && Array.isArray(report?.rows) ? {tracking:report.tracking,rows:report.rows} : null;
  let connected = error ? undefined : report?.toki;
  if(typeof connected!=="boolean"){
    const program = await db.rpc("hommio_toki_program", { p_customer: customerId, p_channel: "dtc" });
    if (program.error) throw program.error;
    connected = program.data === true;
  }
  if (!connected) return { tokiConnected: false, actionReports: [], delivery: [], recipeEngagement };

  const integration = await db.from("hommio_integration").select("toki_shop_domain")
    .eq("customer_id", customerId).eq("provider", "toki").maybeSingle();
  if (integration.error) throw integration.error;
  const shop = integration.data?.toki_shop_domain;
  if (!shop) throw new Error("Toki store unavailable");

  const [historicalAwards, receipts] = await Promise.all([
    allRows((start,end)=>db.from("hommio_point_ledger").select("id,sn,action_key,points,created_at",{count:"exact"})
      .eq("customer_id",customerId).gt("points",0).gte("created_at",from).lt("created_at",until)
      .order("created_at").order("id").range(start,end)
      .returns<{sn:string;action_key:string;points:number;created_at:string}[]>()),
    allRows((start, end) => db.from("hommio_toki_activity_event")
    .select("id,operation_id,occurred_at,reward_amount,state,rule:hommio_toki_activity_rule!inner(rule_key)",{count:"exact"})
    .eq("rule.customer_id", customerId).eq("rule.shop_domain", shop)
    .in("state", ["confirmed","queued","verify","pending_provider","denied","rule_changed"]).gte("occurred_at", from).lt("occurred_at", until)
    .order("occurred_at").order("id").range(start, end)
    .returns<{ id: string; operation_id: string; occurred_at: string; reward_amount: number | null; state: string; rule: { rule_key: string } }[]>()),
  ]);

  return {
    tokiConnected: true, recipeEngagement, historicalAwards,
    delivery: receipts.filter(row=>row.state!=="confirmed" || row.rule.rule_key.startsWith("legacy_points:")).map(row=>({
      operationId:row.operation_id,state:row.state,reportedAt:new Date(row.occurred_at).toISOString(),
      ...(row.rule.rule_key.startsWith("legacy_points:") && {migrationAmount:row.reward_amount}),
    })),
    actionReports: receipts.filter(row=>row.state==="confirmed" && !row.rule.rule_key.startsWith("legacy_points:")).map(({ operation_id, occurred_at, reward_amount, rule }) => ({
      operationId: operation_id,
      rewardAmount: reward_amount,
      reportedAt: new Date(occurred_at).toISOString(),
      actionKey: rule.rule_key.startsWith("survey:") ? "complete_survey" : rule.rule_key,
    })),
  };
}

export async function countCardOpenMetrics(customerId: number, channel: DashboardChannel, from: string, until: string) {
  const db = getSupabase();
  const [previewCards, opens] = await Promise.all([
    loadPreviewCardSerials(customerId),
    allRows((start, end) => db.from("hommio_event").select("id,sn", { count: "exact" })
      .eq("customer_id", customerId).eq("channel", channel).in("name", ["open_card"])
      .gte("occurred_at", from).lt("occurred_at", until)
      .or("properties->>sample.is.null,properties->>sample.neq.true")
      .order("occurred_at").order("id").range(start, end).retry(false), 1000),
  ]);
  const realOpens = opens.filter(row => row.sn && !row.sn.startsWith("sample-") && !previewCards.has(row.sn));
  return {
    activeHouseholds: new Set(realOpens.map(row => row.sn)).size,
    totalCardOpens: new Set(realOpens.map(row => row.id)).size,
  };
}

export async function loadLiveDashboardFacts(customerId: number, channel: DashboardChannel, from: string, until: string, overview = false, to = until, externalSales = false): Promise<DashboardFacts & {previewCards:Set<string>}> {
  const db = getSupabase();
  const eventNames = channel === "amazon" ? ["open_card", "outbound_jump"] : ["open_card", "claim_coupon", "outbound_jump"];
  if (!overview) {
    eventNames.push("recommendation_click", "product_impression", "community_product_click", "community_impression", "community_content_click", "quikr_search", "complete_survey");
    if (channel === "amazon") eventNames.push("quikr_open","tool_use");
    if (channel === "dtc") eventNames.push("product_tracking_ready", "checkout_started", "quikr_open", "add_shopping_item", "purchase_cta_click", "complete_recipe", "connect_shopify", "first_nfc_tap", "monthly_nfc_goal");
  }
  const [previewCards, events, reports, toki] = await Promise.all([
    loadPreviewCardSerials(customerId),
    allRows((start, end) => db.from("hommio_event").select("id, sn, name, occurred_at, properties")
      .eq("customer_id", customerId).eq("channel", channel).gte("occurred_at", from).lt("occurred_at", until)
      .in("name", eventNames)
      .or("properties->>sample.is.null,properties->>sample.neq.true")
      .order("occurred_at").order("id").range(start, end)),
    externalSales && channel==="amazon" ? [] : allRows((start, end) => db.from("hommio_attribution_report")
      .select("source, period_start, period_end, currency, attributed_revenue, attributed_orders, imported_at, sample")
      .eq("customer_id", customerId).eq("channel", channel).eq("sample", false)
      .lt("period_start", until.slice(0, 10)).gte("period_end", from.slice(0, 10))
      .order("period_start").order("id").range(start, end)),
    channel === "dtc" && !overview ? loadLiveTokiActions(customerId, from, until, to) : null,
  ]);
  const previewOperations = new Set<string>();
  const realEvents = events.flatMap(row => {
    if (channel==="amazon" && /^(QTEST-|PREVIEW-|sample-)/i.test(row.sn)) return [];
    const properties = asRecord(row.properties);
    if (previewCards.has(row.sn)) {
      previewOperations.add(row.id);
      if (typeof properties.operation_id === "string") previewOperations.add(properties.operation_id);
      return [];
    }
    if (String(properties.sample) === "true" || row.sn?.startsWith("sample-")) return [];
    return [{ id: row.id, sn: row.sn, channel, name: row.name, occurredAt: new Date(row.occurred_at).toISOString(), properties }];
  });
  return {
    previewCards,
    events: realEvents,
    reports: reports.filter(row => !row.sample).map(row => ({
      channel, source: row.source, periodStart: row.period_start, periodEnd: row.period_end,
      currency: row.currency, attributedRevenue: Number(row.attributed_revenue),
      attributedOrders: row.attributed_orders, importedAt: row.imported_at, sample: false,
    })),
    // Each of these server-side events is saved in the same transaction as its award.
    points: toki?.tokiConnected ? (toki.historicalAwards ?? [])
      .filter(row => !row.sn.startsWith("sample-") && !previewCards.has(row.sn))
      .map(row=>({points:row.points,actionKey:row.action_key,createdAt:new Date(row.created_at).toISOString()}))
      : channel === "dtc" ? realEvents.flatMap(event => {
      const points = event.properties.points_awarded;
      if (!event.sn || !["add_shopping_item", "complete_survey", "open_card", "recommendation_click", "claim_coupon", "purchase_cta_click", "complete_recipe", "connect_shopify", "first_nfc_tap", "monthly_nfc_goal"].includes(event.name) ||
          typeof points !== "number" || !Number.isSafeInteger(points) || points <= 0) return [];
      return [{ points, actionKey: event.name === "recommendation_click" ? "click_recommended_product" : event.name,
        createdAt: event.occurredAt }];
    }) : [],
    recipeEngagement:toki?.recipeEngagement,
    posts: [], surveyAnswers: [],
    actionReports: toki?.actionReports.filter(report => !previewOperations.has(report.operationId)) ?? [],
    tokiDelivery: toki?.delivery.filter(report=>!previewOperations.has(report.operationId)) ?? [],
    tokiConnected: toki?.tokiConnected ?? false,
  };
}

export async function loadLiveDashboardProducts(customerId: number, channel: DashboardChannel) {
  const db = getSupabase();
  return allRows((start, end) => db.from("hommio_product").select("id, title")
    .eq("customer_id", customerId).eq("channel", channel)
    .order("title").order("id").range(start, end).retry(false));
}

export async function loadLiveCommunityInventory(customerId: number, channel: DashboardChannel) {
  const db = getSupabase();
  const readSetting = () => db.from("hommio_community_setting").select("enabled")
    .eq("customer_id", customerId).eq("channel", channel).maybeSingle().retry(false);
  const readFeed = () => db.from("hommio_visible_community_post")
    .select("id, title, author, source, rating, image_url, product_id, product_title", { count: "exact" })
    .eq("customer_id", customerId).eq("channel", channel)
    .order("posted_at", { ascending: false, nullsFirst: false }).order("id").limit(100).retry(false);
  // The view joins only enabled settings. On Amazon a visible row already
  // proves the setting, while an empty feed can also mean no posts yet.
  const [initial, feed] = await Promise.all([channel==="dtc" ? readSetting() : null, readFeed()]);
  if (!initial && !feed.error && feed.data.length) {
    return {enabled:true,total:feed.count??feed.data.length,posts:feed.data} as const;
  }
  const setting=initial ?? await readSetting();
  if (setting.error) throw setting.error;
  if (setting.data?.enabled !== true) return { enabled: false } as const;
  if (feed.error) throw feed.error;
  return { enabled: true, total: feed.count ?? feed.data.length, posts: feed.data } as const;
}

export async function loadQuikrJumpEvents(customerId: number, from: string, to: string, previewCards: Set<string>): Promise<FactEvent[]> {
  const db = getSupabase();
  // Select only attribution fields. The compatibility dashboard's general event read may hit the API row limit.
  const filter = reportCardFilter(previewCards);
  const rows = await allRows((start,end) => {
    const query = db.from("hommio_event")
      .select("id,sn,name,occurred_at,result_ids:properties->result_ids,search_id:properties->>search_id,candidate_id:properties->>candidate_id,entry:properties->>entry,sample:properties->>sample,demo:properties->>demo,environment:properties->>environment")
      .eq("customer_id",customerId).eq("channel","dtc").in("name",["quikr_search","quikr_open"])
      .gte("occurred_at",from).lte("occurred_at",to).order("occurred_at").order("id").range(start,end);
    return filter ? query.or(filter) : query;
  });
  return rows.map(({id,sn,name,occurred_at,...properties}) => ({id,sn,name,occurredAt:occurred_at,channel:"dtc",properties}));
}

export async function loadDashboardFacts(customerId: number, previewCards?: Set<string>): Promise<DashboardFacts> {
  const supabase = getSupabase();
  const filter = reportCardFilter(previewCards ?? await loadPreviewCardSerials(customerId));
  const eventsQuery = supabase.from("hommio_event").select("sn, channel, name, occurred_at, properties").eq("customer_id", customerId);
  const pointsQuery = supabase.from("hommio_point_ledger").select("points, action_key, created_at").eq("customer_id", customerId);
  const actionsQuery = supabase.from("hommio_action_report").select("action_key, reported_at").eq("customer_id", customerId);
  const surveysQuery = supabase.from("hommio_survey").select("id, channel, hommio_survey_question(*), hommio_survey_response(question_id,answer,created_at)").eq("customer_id", customerId);
  const [events, reports, posts, points, actions, integration, surveys] = await Promise.all([
    filter ? eventsQuery.or(filter) : eventsQuery,
    supabase.from("hommio_attribution_report").select("channel, source, period_start, period_end, currency, attributed_revenue, attributed_orders, imported_at, sample").eq("customer_id", customerId),
    supabase.from("hommio_community_post").select("channel, source, origin, posted_at, published_at").eq("customer_id", customerId),
    filter ? pointsQuery.or(filter) : pointsQuery,
    filter ? actionsQuery.or(filter) : actionsQuery,
    supabase.from("hommio_integration").select("status").eq("customer_id", customerId).eq("provider", "toki").maybeSingle(),
    filter ? surveysQuery.or(filter, { referencedTable: "hommio_survey_response" }) : surveysQuery,
  ]);
  for (const result of [events, reports, posts, points, actions, integration, surveys]) {
    if (result.error) throw result.error;
  }
  const surveyRows = surveys.data ?? [];
  const surveyAnswers = surveyRows.flatMap(survey => {
    const questions = new Map(survey.hommio_survey_question.map(question => [question.id, question]));
    return survey.hommio_survey_response.flatMap(response => {
      const question = questions.get(response.question_id);
      if (typeof response.answer !== "string" || question?.question_type === "text_input") return [];
      return [{
        channel: survey.channel === "amazon" ? "amazon" as const : "dtc" as const,
        prompt: question?.prompt || "Question",
        answer: response.answer,
        createdAt: response.created_at,
      }];
    });
  });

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
    surveyAnswers,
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

export async function amazonAnswers(customerId:number,from:string,until:string) {
  const rows=await allRows((start,end)=>getSupabase().from("hommio_survey_response")
    .select("id,submission_id,sn,created_at,survey_id,question_id,answer,selected_options,hommio_survey!inner(title),hommio_survey_question!inner(prompt,question_type,options)")
    .eq("hommio_survey.customer_id",customerId).eq("hommio_survey.channel","amazon")
    .gte("created_at",from).lt("created_at",until)
    .order("created_at").order("id").range(start,end));
  return rows as unknown as import("../services/amazon-activity.js").ResponseRow[];
}
