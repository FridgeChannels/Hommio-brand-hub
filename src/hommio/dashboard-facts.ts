import workspaceTime from "../lib/workspace-time.cjs";

export type DashboardChannel = "dtc" | "amazon";
export type MetricBasis = "event" | "estimate" | "report";

export interface FactEvent {
  id?: string;
  sn: string | null;
  channel: DashboardChannel;
  name: string;
  occurredAt: string;
  properties: Record<string, unknown>;
}

// Caller supplies one tenant and one reporting window. Older rows without a recorded candidate set cannot prove a jump.
export function trackedQuikrJumps(events: FactEvent[], channel: DashboardChannel = "dtc") {
  const searches = new Map<string, {sn: string; ids: unknown[]; at: number}>();
  const opens: FactEvent[] = [];
  for (const event of events) {
    const p = event.properties;
    if (event.channel !== channel || !event.sn || event.sn.startsWith("sample-") ||
        String(p.sample) === "true" || String(p.demo) === "true" ||
        (p.environment != null && !["production", "live"].includes(String(p.environment)))) continue;
    if (event.name === "quikr_search" && event.id && Array.isArray(p.result_ids)) {
      searches.set(event.id, {sn:event.sn,ids:p.result_ids,at:Date.parse(event.occurredAt)});
    } else if (event.name === "quikr_open" && (p.entry == null || p.entry === "search_result")) {
      opens.push(event);
    }
  }
  const opened = new Set<string>();
  for (const click of opens) {
    const {search_id, candidate_id} = click.properties;
    if (typeof search_id !== "string" || typeof candidate_id !== "string") continue;
    const search = searches.get(search_id);
    if (search && search.sn === click.sn && search.ids.includes(candidate_id) && Date.parse(click.occurredAt) >= search.at) opened.add(search_id);
  }
  return searches.size ? {numerator:opened.size,denominator:searches.size} : undefined;
}

interface ProductActivity {
  impressions: number;
  clicks: number;
  visits: number;
}

const productEventFields = new Map<string, keyof ProductActivity>([
  ["product_impression", "impressions"],
  ["recommendation_click", "clicks"],
  ["outbound_jump", "visits"],
]);

export function countProductActivity(events: FactEvent[]) {
  const activity = new Map<string, ProductActivity>();
  for (const event of events) {
    const field = productEventFields.get(event.name);
    const productId = event.properties.product_id;
    if (!field || typeof productId !== "string" || !productId) continue;
    const counts = activity.get(productId) ?? { impressions: 0, clicks: 0, visits: 0 };
    counts[field]++;
    activity.set(productId, counts);
  }
  return activity;
}

export interface FactReport {
  channel: DashboardChannel;
  source: "shopify" | "amazon_attribution";
  periodStart: string;
  periodEnd: string;
  currency: string;
  attributedRevenue: number;
  attributedOrders: number | null;
  importedAt: string;
  sample: boolean;
}

export interface DashboardFacts {
  events: FactEvent[];
  reports: FactReport[];
  surveyAnswers: Array<{ channel: DashboardChannel; prompt: string; answer: string; createdAt: string }>;
  posts: Array<{ channel: DashboardChannel; source: string; createdAt: string }>;
  points: Array<{ points: number; actionKey: string; createdAt: string }>;
  actionReports: Array<{ actionKey: string; reportedAt: string; rewardAmount?: number | null }>;
  tokiDelivery?: Array<{ state: string; reportedAt: string; migrationAmount?: number | null }>;
  tokiConnected: boolean;
  recipeEngagement?: {tracking:boolean;rows:Array<{title:string;views:number;reads:number;adds:number;rewards:number;points:number|null;missing:number}>}|null;
}

export interface MetricReading {
  key: string;
  basis: MetricBasis;
  state: "value" | "no_activity" | "no_report" | "unknown_coverage";
  display: string | null;
  note: string;
  sample: boolean;
  series: Array<{ date: string; value: number }> | null;
  fraction?: { numerator: number; denominator: number };
  items?: Array<{ label: string; value: number }>;
}

const DTC_KEYS = [
  "active_household",
  "total_card_opens",
  "revenue_household",
  "cumulative_revenue",
  "product_impressions",
  "recommendation_clicks",
  "dtc_jump",
  "checkout_starts",
  "product_ranking",
  "search_volume",
  "top_search_terms",
  "no_result_searches",
  "search_hit_rate",
  "search_jump_rate",
  "tool_usage",
  "survey_completion",
  "survey_results",
  "synced_posts",
  "related_product_clicks",
  "points_issued",
  "points_action_completion",
  "coupon_funnel",
  "verified_attributed_sales",
  "repurchase_rate",
  "revenue_report",
] as const;

const AMAZON_KEY_LIST = [
  "active_household",
  "total_card_opens",
  "amazon_visiting_cards",
  "cumulative_revenue",
  "product_impressions",
  "recommendation_clicks",
  "amazon_jump",
  "product_ranking",
  "search_volume",
  "top_search_terms",
  "no_result_searches",
  "search_hit_rate",
  "search_jump_rate",
  "tool_usage",
  "survey_completion",
  "survey_results",
  "synced_posts",
  "related_product_clicks",
  "verified_attributed_sales",
  "repeat_visit_rate",
  "revenue_report",
];

function inTime(value: string, from: string, to: string): boolean {
  return value >= from && value <= to;
}

function dateOf(value: string): string {
  return workspaceTime.day(value);
}

export function eachDay(from: string, to: string): string[] {
  const days: string[] = [];
  const cursor = new Date(`${dateOf(from)}T00:00:00.000Z`);
  const end = new Date(`${dateOf(to)}T00:00:00.000Z`);
  while (cursor <= end) {
    days.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return days;
}

function overlaps(report: FactReport, from: string, to: string): boolean {
  return report.periodEnd >= dateOf(from) && report.periodStart <= dateOf(to);
}

function isSample(properties: Record<string, unknown>): boolean {
  return properties.sample === true;
}

function money(currency: string, amount: number): string {
  return `${currency} ${amount.toFixed(2)}`;
}

function countLine(rows: Array<{ label: string; count: number }>): string {
  return rows.map((row) => `${row.label} · ${row.count}`).join("\n");
}

function groupCounts(labels: string[]) {
  const counts = new Map<string, number>();
  for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1);
  return [...counts].map(([label, count]) => ({ label, count }));
}

function grouped(labels: string[]): string {
  return countLine(groupCounts(labels));
}

const earningLabels: Record<string, string> = {
  add_shopping_item: "Add shopping list item",
  complete_survey: "Complete survey",
  open_card: "Open card",
  first_nfc_tap: "First magnet tap",
  monthly_nfc_goal: "Tap at least 4 times per month",
  click_recommended_product: "Click recommended product",
  purchase_cta_click: "Purchase CTA Click",
  complete_recipe: "Content Completion",
  connect_shopify: "Shopify Integration",
  claim_coupon: "Claim coupon",
};

export function readDashboardFacts(input: {
  channel: DashboardChannel;
  from: string;
  to: string;
  boxCode?: string;
  quikrEvents?: FactEvent[];
  facts: DashboardFacts;
}): MetricReading[] {
  const { channel, from, to, boxCode, facts } = input;
  const events = facts.events.filter((event) => {
    if (event.channel !== channel || !inTime(event.occurredAt, from, to)) return false;
    if (!boxCode) return true;
    return event.properties.box_code === boxCode;
  });
  const reports = facts.reports.filter((report) => report.channel === channel && overlaps(report, from, to));
  const named = (name: string) => events.filter((event) => event.name === name);
  const opens = named("open_card").filter((event) => event.sn);
  const active = new Set(opens.map((event) => event.sn));
  const openedEvents = new Set(opens.map((event, index) => event.id ?? index)).size;
  // Long ranges must not scan the event list again for each card or day.
  const dailyOpens = new Map<string, Set<string>>();
  for (const { sn, occurredAt } of opens) {
    if (!sn) continue;
    const date = dateOf(occurredAt);
    const cards = dailyOpens.get(date) ?? new Set<string>();
    cards.add(sn);
    dailyOpens.set(date, cards);
  }
  const claims = named("claim_coupon");
  const jumps = named("outbound_jump");
  const visitors = new Set<string>();
  const repeatVisitors = new Set<string>();
  if (channel === "amazon") for (const {sn} of jumps) {
    if (!sn) continue;
    if (visitors.has(sn)) repeatVisitors.add(sn);
    visitors.add(sn);
  }
  const firstClaim = new Map<string, string>();
  const firstVisit = new Map<string, string>();
  for (const { sn, occurredAt } of claims) {
    if (!sn || !active.has(sn)) continue;
    const previous = firstClaim.get(sn);
    if (!previous || occurredAt < previous) firstClaim.set(sn, occurredAt);
  }
  for (const { sn, occurredAt } of jumps) {
    if (!sn) continue;
    const claimed = firstClaim.get(sn);
    const previous = firstVisit.get(sn);
    if (claimed && occurredAt >= claimed && (!previous || occurredAt < previous)) firstVisit.set(sn, occurredAt);
  }
  const dailyVisits = new Map<string, number>();
  for (const time of firstVisit.values()) {
    const date = dateOf(time);
    dailyVisits.set(date, (dailyVisits.get(date) ?? 0) + 1);
  }
  const eventSample = events.some((event) => isSample(event.properties));
  const reportSample = reports.some((report) => report.sample);
  const activity = (key: string, display: string | null, sample: boolean, series: MetricReading["series"] = null): MetricReading => ({
    key,
    basis: "event",
    state: display === null ? "no_activity" : "value",
    display,
    note: display === null ? "No activity yet" : "Counted from Hommio activity.",
    sample,
    series,
  });
  const estimate = (key: string, display: string | null, sample: boolean, series: MetricReading["series"] = null): MetricReading => ({
    key,
    basis: "estimate",
    state: display === null ? "no_activity" : "value",
    display,
    note: display === null
      ? "No activity yet"
      : "Estimated. A card claimed a coupon and then left Hommio. This is not an order.",
    sample,
    series,
  });
  const reportReading = (key: string, display: string | null, sample: boolean, unavailableNote = "No report yet"): MetricReading => ({
    key,
    basis: "report",
    state: display === null ? "no_report" : "value",
    display,
    note: display === null
      ? unavailableNote
      : "From the attribution report for this channel. Not tied to a card.",
    sample,
    series: null,
  });

  const days = eachDay(from, to);
  const activeSeries = active.size === 0 ? null : days.map(date => ({ date, value: dailyOpens.get(date)?.size ?? 0 }));
  const repurchaseSeries = active.size === 0 ? null : days.map(date => ({ date, value: dailyVisits.get(date) ?? 0 }));

  const currency = reports[0]?.currency;
  const sameCurrency = reports.every((report) => report.currency === currency);
  const ordered = channel === "dtc" ? [...reports].sort((a, b) => a.periodStart.localeCompare(b.periodStart)) : [];
  const overlapping = ordered.some((report, index) => index > 0 && report.periodStart <= ordered[index - 1]!.periodEnd);
  let revenueUnavailable;
  if (channel === "dtc" && !sameCurrency) revenueUnavailable = "Multiple report currencies";
  else if (overlapping) revenueUnavailable = "Overlapping report periods";
  const revenueTotal = sameCurrency && !overlapping ? reports.reduce((sum, report) => sum + report.attributedRevenue, 0) : null;
  const revenueDisplay = reports.length > 0 && currency && revenueTotal !== null ? money(currency, revenueTotal) : null;
  const activeDisplay = active.size > 0 ? String(active.size) : null;
  const repurchaseDisplay = active.size > 0 ? String(firstVisit.size) : null;
  const rateDisplay = active.size > 0 ? `${Math.round((firstVisit.size / active.size) * 100)}%` : null;
  const checkouts = named("checkout_started").filter(event => event.sn &&
    event.properties.source === "registered_card" && event.properties.entry === "cart");
  const impressions = named("product_impression");
  const clicks = named("recommendation_click");
  const searches = named("quikr_search");
  const hits = searches.filter((event) => event.properties.outcome === "hit");
  const misses = searches.filter((event) => event.properties.outcome === "none");
  const opensSearch = named("quikr_open");
  const trackedJumps = channel === "dtc" ? trackedQuikrJumps(input.quikrEvents ?? events) : undefined;
  const tools = named("tool_use");
  const surveys = named("complete_survey");
  const communityClicks = named("community_product_click");
  const couponJumps = jumps.filter((event) => event.properties.coupon_id);
  const answers = facts.surveyAnswers.filter((row) => row.channel === channel && inTime(row.createdAt, from, to));
  const posts = facts.posts.filter((row) => row.channel === channel && inTime(row.createdAt, from, to));
  const points = facts.points.filter((row) => inTime(row.createdAt, from, to));
  const reportedActions = facts.actionReports.filter((row) => inTime(row.reportedAt, from, to));
  const confirmedAmounts = reportedActions.map(row => row.rewardAmount)
    .filter((amount):amount is number=>typeof amount==="number" && Number.isFinite(amount) && amount>=0);
  const missing=reportedActions.length-confirmedAmounts.length;
  const delivery = (facts.tokiDelivery ?? []).filter(row => inTime(row.reportedAt, from, to));
  const pendingDelivery = delivery.filter(row => ["queued","verify","pending_provider"].includes(row.state)).length;
  const failedDelivery = delivery.filter(row => ["denied","rule_changed"].includes(row.state)).length;
  const transferred = delivery.reduce((sum,row)=>sum+(row.state==="confirmed" && typeof row.migrationAmount==="number" && row.migrationAmount>0?row.migrationAmount:0),0);
  const deliveryNote = [pendingDelivery ? `${pendingDelivery} pending` : "", failedDelivery ? `${failedDelivery} ${failedDelivery===1?"needs":"need"} attention` : "",
    transferred ? `${transferred} historical pts transferred` : ""].filter(Boolean).join(" · ");
  const tokiPoints = missing && !confirmedAmounts.length ? null : confirmedAmounts.reduce((sum,n)=>sum+n,0);
  const localPoints = points.reduce((total,row)=>total+row.points,0);
  const receiptNote = missing ? `${confirmedAmounts.length} verified · ${missing} awaiting reconciliation` : "Verified by Toki";
  const pointsNote = [
    reportedActions.length || !localPoints ? receiptNote : "",
    localPoints ? `${localPoints} pts from Hommio` : "",
    deliveryNote,
  ].filter(Boolean).join(" · ");
  const actionCounts = groupCounts((facts.tokiConnected ? [...reportedActions,...points] : points).map(({ actionKey }) =>
    earningLabels[actionKey] ?? actionKey));

  const ranking = [...countProductActivity([...impressions, ...clicks, ...jumps])]
    .map(([productId, counts]) => `${productId} · ${counts.impressions} impressions · ${counts.clicks} clicks · ${counts.visits} jumps`)
    .join("\n");

  const values: Record<string, MetricReading> = {
    active_household: activity("active_household", activeDisplay, eventSample, activeSeries),
    total_card_opens: activity("total_card_opens", openedEvents ? String(openedEvents) : null, eventSample),
    revenue_household: estimate("revenue_household", repurchaseDisplay, eventSample, repurchaseSeries),
    cumulative_revenue: reportReading("cumulative_revenue", revenueDisplay, reportSample, revenueUnavailable),
    product_impressions: activity("product_impressions", impressions.length ? String(impressions.length) : null, eventSample),
    recommendation_clicks: activity("recommendation_clicks", clicks.length ? String(clicks.length) : null, eventSample),
    checkout_starts: checkouts.length
      ? activity("checkout_starts", String(checkouts.length), checkouts.some(event => isSample(event.properties)))
      : {key: "checkout_starts", basis: "event", state: "unknown_coverage", display: null,
        note: "No checkout events recorded. Collection coverage is unverified.", sample: false, series: null},
    dtc_jump: activity("dtc_jump", channel === "dtc" && jumps.length ? String(jumps.length) : null, eventSample),
    amazon_visiting_cards: activity("amazon_visiting_cards", String(visitors.size), eventSample),
    repeat_visit_rate: activity("repeat_visit_rate", visitors.size ?
      Math.round(1000 * repeatVisitors.size / visitors.size) / 10 + "%" : "—", eventSample),
    amazon_jump: activity("amazon_jump", channel === "amazon" && jumps.length ? String(jumps.length) : null, eventSample),
    product_ranking: activity("product_ranking", ranking || null, eventSample),
    search_volume: activity("search_volume", searches.length ? String(searches.length) : null, eventSample),
    top_search_terms: activity("top_search_terms", searches.length ? grouped(searches.map((event) => String(event.properties.query || "Unknown"))) : null, eventSample),
    no_result_searches: activity("no_result_searches", misses.length ? grouped(misses.map((event) => String(event.properties.query || "Unknown"))) : null, eventSample),
    search_hit_rate: activity("search_hit_rate", hits.length + misses.length
      ? `${Math.round((hits.length / (hits.length + misses.length)) * 100)}%` : null, eventSample),
    search_jump_rate: channel === "dtc" ? {
      ...activity("search_jump_rate", trackedJumps ? Math.round(100*trackedJumps.numerator/trackedJumps.denominator)+"%" : null,false),
      state: trackedJumps ? "value" : "unknown_coverage",
      note: "Distinct tracked searches with a verified candidate click / distinct tracked searches.",
      ...(trackedJumps && {fraction:trackedJumps}),
    } : activity("search_jump_rate", searches.length ? `${Math.round((opensSearch.length / searches.length) * 100)}%` : null, eventSample),
    tool_usage: activity("tool_usage", tools.length ? grouped(tools.map((event) => String(event.properties.tool || "Tool"))) : null, eventSample),
    survey_completion: activity("survey_completion", surveys.length ? String(surveys.length) : null, eventSample),
    survey_results: activity("survey_results", answers.length ? grouped(answers.map((row) => `${row.prompt}: ${row.answer}`)) : null, eventSample),
    synced_posts: activity("synced_posts", posts.length ? grouped(posts.map((row) => row.source)) : null, eventSample),
    related_product_clicks: activity("related_product_clicks", communityClicks.length ? String(communityClicks.length) : null, eventSample),
    points_issued: facts.tokiConnected
      ? tokiPoints === null && !localPoints
        ? { ...activity("points_issued", null, false), state: "no_report", note: ["Awaiting Toki ledger",deliveryNote].filter(Boolean).join(" · ") }
        : { ...activity("points_issued", String((tokiPoints ?? 0)+localPoints), false),
            note: pointsNote }
      : activity("points_issued", points.length ? String(localPoints) : null, false),
    points_action_completion: {
      ...activity("points_action_completion", actionCounts.length ? countLine(actionCounts) : null, false),
      items: actionCounts.map(({ label, count }) => ({ label, value: count })),
    },
    coupon_funnel: activity(
      "coupon_funnel",
      claims.length || couponJumps.length ? `Claimed ${claims.length}\nLeft with a coupon ${couponJumps.length}` : null,
      eventSample,
    ),
    verified_attributed_sales: reportReading("verified_attributed_sales", revenueDisplay, reportSample, revenueUnavailable),
    repurchase_rate: estimate("repurchase_rate", rateDisplay, eventSample),
    revenue_report: reportReading(
      "revenue_report",
      reports.length
        ? reports.map((report) => {
          const orders = report.attributedOrders === null ? "orders not included" : `${report.attributedOrders} orders`;
          return `${report.periodStart} to ${report.periodEnd} · ${money(report.currency, report.attributedRevenue)} · ${orders}`;
        }).join("\n")
        : null,
      reportSample,
    ),
  };

  const keys = channel === "amazon" ? AMAZON_KEY_LIST : DTC_KEYS;
  values.repurchase_rate.fraction = { numerator: firstVisit.size, denominator: active.size };
  if (values.active_household.state === "value") {
    values.active_household.note = "Each magnet that opened is counted once in the period. The line is how many opened on that day.";
  }
  if (values.total_card_opens.state === "value") values.total_card_opens.note = "Recorded card opens, including repeat opens of the same card.";
  if (values.revenue_household.state === "value") {
    values.revenue_household.note = "Estimated. The line is the day a card claimed a coupon and then left. This is not an order.";
  }
  return keys.map((key) => values[key]);
}

function monthOf(at: Date): { periodStart: string; periodEnd: string; occurredAt: string } {
  const month = workspaceTime.day(at).slice(0, 7);
  const periodStart = `${month}-01`;
  const periodEnd = workspaceTime.addDays(`${workspaceTime.addDays(periodStart, 32).slice(0, 7)}-01`, -1);
  const occurredAt = workspaceTime.toInstant(`${month}-15T12:00`);
  return { periodStart, periodEnd, occurredAt };
}

function event(
  channel: DashboardChannel,
  sn: string,
  name: string,
  occurredAt: string,
  properties: Record<string, unknown>,
  version: 1 | 2,
): FactEvent {
  return { sn, channel, name, occurredAt, properties: { ...properties, sample: true, sample_version: version } };
}

function onDay(periodStart: string, day: number, hour = 12): string {
  const [year, month] = periodStart.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, hour, 0, 0)).toISOString();
}

export function buildSampleFacts(version: 1 | 2, at: Date): DashboardFacts {
  const month = monthOf(at);
  const day = (date: number, hour = 12) => onDay(month.periodStart, date, hour);
  const dtcCards = version === 1 ? ["sample-a", "sample-b"] : ["sample-a", "sample-b", "sample-c"];
  const openDays = version === 1 ? [4, 12] : [4, 12, 21];
  const repurchaseDays: Record<string, number> = version === 1 ? { "sample-a": 9 } : { "sample-a": 9, "sample-b": 19 };
  const events: FactEvent[] = [];
  dtcCards.forEach((sn, index) => {
    events.push(event("dtc", sn, "open_card", day(openDays[index]), { box_code: "BOX-A" }, version));
  });
  for (const sn of Object.keys(repurchaseDays)) {
    events.push(event("dtc", sn, "claim_coupon", day(repurchaseDays[sn], 11), { coupon_id: "sample-coupon" }, version));
    events.push(event("dtc", sn, "outbound_jump", day(repurchaseDays[sn], 16), { tag: "utm_source=hommio", coupon_id: "sample-coupon", product_id: "sample-product" }, version));
  }
  events.push(event("dtc", "sample-a", "product_impression", day(10), { product_id: "sample-product" }, version));
  events.push(event("dtc", "sample-a", "recommendation_click", day(10, 13), { product_id: "sample-product" }, version));
  events.push(event("dtc", "sample-a", "quikr_search", day(11), { query: "strawberry", outcome: "hit" }, version));
  events.push(event("dtc", "sample-b", "quikr_search", day(14), { query: "unsubscribe", outcome: "none" }, version));
  events.push(event("dtc", "sample-a", "quikr_open", day(11, 15), { query: "strawberry", candidate_id: "sample-product" }, version));
  events.push(event("dtc", "sample-a", "tool_use", day(6), { tool: "shopping_list" }, version));
  events.push(event("dtc", "sample-a", "complete_survey", day(17), { survey_id: "sample-survey" }, version));
  events.push(event("dtc", "sample-a", "community_product_click", day(18), { post_id: "sample-post", product_id: "sample-product" }, version));
  events.push(event("amazon", "sample-amz", "open_card", day(7), { box_code: "BOX-A" }, version));
  if (version === 2) {
    events.push(event("amazon", "sample-amz", "claim_coupon", day(16, 11), { coupon_id: "sample-coupon" }, version));
    events.push(event("amazon", "sample-amz", "outbound_jump", day(16, 16), { tag: "amazon-attribution", coupon_id: "sample-coupon", product_id: "sample-product" }, version));
  }
  const dtcRevenue = version === 1 ? 128.4 : 240;
  const dtcOrders = version === 1 ? 2 : 4;
  const amazonRevenue = version === 1 ? 80 : 150;
  const amazonOrders = version === 1 ? 1 : 2;
  return {
    events,
    reports: [
      {
        channel: "dtc",
        source: "shopify",
        periodStart: month.periodStart,
        periodEnd: month.periodEnd,
        currency: "USD",
        attributedRevenue: dtcRevenue,
        attributedOrders: dtcOrders,
        importedAt: at.toISOString(),
        sample: true,
      },
      {
        channel: "amazon",
        source: "amazon_attribution",
        periodStart: month.periodStart,
        periodEnd: month.periodEnd,
        currency: "USD",
        attributedRevenue: amazonRevenue,
        attributedOrders: amazonOrders,
        importedAt: at.toISOString(),
        sample: true,
      },
    ],
    surveyAnswers: [
      { channel: "dtc", prompt: "Flavor", answer: version === 1 ? "Strawberry" : "Vanilla", createdAt: month.occurredAt },
    ],
    posts: [
      { channel: "dtc", source: "instagram", createdAt: month.occurredAt },
      { channel: "amazon", source: "amazon_review", createdAt: month.occurredAt },
    ],
    points: [{ points: version === 1 ? 25 : 40, actionKey: "complete_survey", createdAt: month.occurredAt }],
    actionReports: [],
    tokiConnected: false,
  };
}
