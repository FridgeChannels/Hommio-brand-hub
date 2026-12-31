import { buildSampleFacts, countProductActivity, trackedQuikrJumps, eachDay, readDashboardFacts, type DashboardChannel, type DashboardFacts, type FactEvent, type MetricReading } from "../hommio/dashboard-facts.js";
import {amazonActivity} from "./amazon-activity.js";
import { amazonAnswers, loadPreviewCardSerials, loadDashboardFacts, loadQuikrJumpEvents, loadLiveCommunityInventory, loadLiveDashboardFacts, loadLiveDashboardProducts, replaceSampleFacts } from "../repositories/hommio-dashboard-facts.repo.js";
import workspaceTime from "../lib/workspace-time.cjs";

export function monthRange(at = new Date()): { from: string; to: string } {
  const first = `${workspaceTime.day(at).slice(0, 7)}-01`;
  const from = workspaceTime.startOfDay(first);
  const next = workspaceTime.startOfDay(`${workspaceTime.addDays(first, 32).slice(0, 7)}-01`);
  const to = new Date(Date.parse(next) - 1).toISOString();
  return { from, to };
}

export function sampleVersion(facts: DashboardFacts): 1 | 2 | null {
  const versions = facts.events
    .map((event) => event.properties.sample_version)
    .filter((version): version is 1 | 2 => version === 1 || version === 2);
  if (versions.includes(2)) return 2;
  if (versions.includes(1)) return 1;
  return null;
}

export async function readBrandDashboard(customerId: number, channel: DashboardChannel, at = new Date()): Promise<{
  from: string;
  to: string;
  sample: boolean;
  sampleVersion: 1 | 2 | null;
  readings: MetricReading[];
}> {
  const range = monthRange(at);
  const previewCards = await loadPreviewCardSerials(customerId);
  const [facts,quikrEvents] = await Promise.all([
    loadDashboardFacts(customerId, previewCards),
    channel === "dtc" ? loadQuikrJumpEvents(customerId,range.from,at.toISOString(),previewCards) : undefined,
  ]);
  const readings = readDashboardFacts({channel,...range,facts,quikrEvents});
  return {
    ...range,
    sample: readings.some((reading) => reading.sample) || sampleVersion(facts) !== null,
    sampleVersion: sampleVersion(facts),
    readings,
  };
}

const LIVE_METRICS = new Set([
  "active_household", "total_card_opens", "revenue_household", "cumulative_revenue", "recommendation_clicks",
  "dtc_jump", "amazon_jump", "amazon_visiting_cards", "repeat_visit_rate", "product_impressions", "related_product_clicks", "verified_attributed_sales", "repurchase_rate", "revenue_report",
  "points_issued", "points_action_completion",
  "search_volume", "search_hit_rate",
]);

function summarizeLiveActivity(events: FactEvent[], from: string, to: string, channel:DashboardChannel) {
  const searchesByDay = new Map<string, number>();
  const completionsByDay = new Map<string, number>();
  const terms = new Map<string, { label: string; searches: number; misses: number }>();
  let searches = 0, hits = 0, misses = 0, completed = 0, claims = 0, storeVisits = 0;
  for (const event of events) {
    const date = workspaceTime.day(event.occurredAt);
    switch (event.name) {
      case "quikr_search": {
        const missed = event.properties.outcome === "none";
        searches++;
        hits += Number(event.properties.outcome === "hit");
        misses += Number(missed);
        searchesByDay.set(date, (searchesByDay.get(date) ?? 0) + 1);
        const query = typeof event.properties.query === "string" ? event.properties.query.trim() : "";
        if (query) {
          const key = query.toLowerCase();
          const term = terms.get(key) ?? { label: query, searches: 0, misses: 0 };
          term.searches++;
          term.misses += Number(missed);
          terms.set(key, term);
        }
        break;
      }
      case "complete_survey":
        completed++;
        completionsByDay.set(date, (completionsByDay.get(date) ?? 0) + 1);
        break;
      case "claim_coupon":
        claims++;
        break;
      case "outbound_jump":
        if (event.properties.coupon_id) storeVisits++;
        break;
    }
  }
  const jumpRate = trackedQuikrJumps(events,channel);
  const days = eachDay(from, to);
  const series = (counts: Map<string, number>) => days.map(date => ({ date, value: counts.get(date) ?? 0 }));
  return {
    search: { searches, hits, misses, terms: [...terms.values()], series: series(searchesByDay), ...(jumpRate ? {jumpRate}:channel==="amazon"?{jumpRate:{numerator:0,denominator:0}}:{}) },
    survey: { completed, series: series(completionsByDay) },
    coupon: { claims, storeVisits },
  };
}

type AnalyticsPeriod = { from: string; to: string; overview: boolean };

export function analyticsPeriod(params: URLSearchParams, at: Date): AnalyticsPeriod | null {
  if (["range", "days", "from", "to"].some(key => params.getAll(key).length > 1)) return null;
  const days = params.get("days");
  if (days !== null && (params.has("range") || !["7", "30", "90"].includes(days))) return null;
  const range = days ?? params.get("range") ?? "month";
  if (range !== "custom" && (params.has("from") || params.has("to"))) return null;

  const today = workspaceTime.day(at);
  let last = today;
  let first = today.slice(0, 7) + "-01";
  switch (range) {
    case "month": break;
    case "last-month":
      last = workspaceTime.addDays(first, -1);
      first = last.slice(0, 7) + "-01";
      break;
    case "today": first = today; break;
    case "yesterday": first = last = workspaceTime.addDays(today, -1); break;
    case "7": case "30": case "90":
      first = workspaceTime.addDays(today, 1 - Number(range));
      break;
    case "custom":
      first = params.get("from") ?? "";
      last = params.get("to") ?? "";
      if (!workspaceTime.startOfDay(first) || !workspaceTime.startOfDay(last) ||
          last > today || first > last || last > workspaceTime.addDays(first, 365)) return null;
      break;
    default: return null;
  }
  return {
    from: workspaceTime.startOfDay(first),
    to: last === today ? at.toISOString() : workspaceTime.endOfDay(last),
    overview: days !== null,
  };
}

function productCoverage(events: FactEvent[]) {
  const measured = new Set<string>();
  const clicks = events.filter(event=>event.name==="recommendation_click");
  for(const event of events){
    if(event.sn && (event.name==="product_tracking_ready" || event.name==="product_impression")) measured.add(event.sn);
  }
  const unmeasured = clicks.some(event=>!event.sn || !measured.has(event.sn));
  const impressions = events.some(event=>event.name==="product_impression");
  const quickClicks = clicks.filter(event=>event.properties.quick_click===true).length;
  const gaps = unmeasured || (!impressions && clicks.length>quickClicks);
  return {coverage:gaps ? "partial" : measured.size ? "active" : "unavailable", quickClicks};
}

export async function readLiveBrandDashboard(customerId: number, channel: DashboardChannel, { from, to, overview }: AnalyticsPeriod, externalSales=false) {
  const first = workspaceTime.day(from);
  const last = workspaceTime.day(to);
  const until = workspaceTime.startOfDay(workspaceTime.addDays(last, 1));
  if (overview) {
    const facts = await loadLiveDashboardFacts(customerId, channel, from, until, true, until, externalSales);
    return { from, to, readings: readDashboardFacts({ channel, from, to, facts }).filter(reading => LIVE_METRICS.has(reading.key)) };
  }
  const [facts, inventory, catalog, answers] = await Promise.all([
    loadLiveDashboardFacts(customerId, channel, from, until, false, to, externalSales),
    loadLiveCommunityInventory(customerId, channel).catch(() => null),
    loadLiveDashboardProducts(customerId, channel).catch(() => null),
    channel==="amazon" ? amazonAnswers(customerId,from,until).catch(()=>null) : null,
  ]);
  // A source report has no daily breakdown. Never allocate part of its revenue to a shorter range.
  const intersecting = facts.reports.filter(report => report.periodStart <= last && report.periodEnd >= first);
  const included = intersecting.filter(report => report.periodStart >= first && report.periodEnd <= last);
  const partialReports = intersecting.length - included.length;
  const readings = readDashboardFacts({ channel, from, to, facts: { ...facts, reports: included } }).filter(reading =>
    LIVE_METRICS.has(reading.key) || (channel === "dtc" && ["product_impressions", "checkout_starts"].includes(reading.key)));
  const events = facts.events.filter(event => event.occurredAt >= from && event.occurredAt <= to);
  const { search, survey, coupon } = summarizeLiveActivity(events, from, to,channel);
  const productActivity = countProductActivity(events);
  const hasImpressions = catalog?.some(({ id }) => (productActivity.get(id)?.impressions ?? 0) > 0);
  const rankedProducts = catalog?.map(({ id, title }) => {
    const counts = productActivity.get(id);
    return {
      label: title, impressions: hasImpressions ? counts?.impressions ?? 0 : null,
      clicks: counts?.clicks ?? 0, visits: counts?.visits ?? 0,
    };
  }) ?? null;
  const reports = included
    .map(report => ({
      source: report.source, start: report.periodStart, end: report.periodEnd,
      currency: report.currency, revenue: report.attributedRevenue, orders: report.attributedOrders,
    }));
  const productTracking = channel === "dtc" ? productCoverage(events) : undefined;
  const activity = channel==="amazon"
    ? amazonActivity(answers?.filter(a=>Date.parse(a.created_at)<=Date.parse(to))??null,events,eachDay(from,to),facts.previewCards)
    : {survey};
  const analytics = { from, to, productTracking, readings, reports, partialReports, search, ...activity,
    recipeEngagement:facts.recipeEngagement, products:rankedProducts, coupon:channel==="dtc"?coupon:undefined };
  if (!inventory?.enabled) return { ...analytics, community: inventory };

  const engagement = new Map<string, { impressions: number; contentClicks: number }>();
  const totals = { impressions: 0, contentClicks: 0 };
  for (const { name, sn, properties } of events) {
    if (name !== "community_impression" && name !== "community_content_click") continue;
    const postId = properties.post_id;
    if (!sn || /^(QTEST-|PREVIEW-|sample-)/i.test(sn) || typeof postId !== "string" || !postId) continue;
    const field = name === "community_impression" ? "impressions" : "contentClicks";
    const counts = engagement.get(postId) ?? { impressions: 0, contentClicks: 0 };
    counts[field]++;
    totals[field]++;
    engagement.set(postId, counts);
  }
  const clicks = events.filter(event => event.name === "community_product_click");
  const clicksByPost = new Map<string, number>();
  const clicksByProduct = new Map<string, number>();
  for (const { properties } of clicks) {
    const { post_id, product_id } = properties;
    if (typeof post_id === "string") clicksByPost.set(post_id, (clicksByPost.get(post_id) ?? 0) + 1);
    if (typeof product_id === "string") clicksByProduct.set(product_id, (clicksByProduct.get(product_id) ?? 0) + 1);
  }
  const titles = new Map<string, string>();
  const posts = inventory.posts.map(post => {
    if (post.product_id && post.product_title) titles.set(post.product_id, post.product_title);
    return {
      title: post.title?.trim() || post.author?.trim() || "Untitled post",
      source: post.source,
      rating: post.rating,
      imageUrl: post.image_url,
      productTitle: post.product_title,
      ...(engagement.get(String(post.id)) ?? { impressions: 0, contentClicks: 0 }),
      productClicks: clicksByPost.get(String(post.id)) ?? 0,
    };
  });
  const products = [...titles].map(([id, title]) => ({ title, clicks: clicksByProduct.get(id) ?? 0 }))
    .filter(product => product.clicks > 0).sort((a, b) => b.clicks - a.clicks);
  return { ...analytics, community: { enabled: true, total: inventory.total, ...totals, productClicks: clicks.length, posts, products } };
}

export async function syncSampleDashboard(customerId: number, version: 1 | 2, at = new Date()): Promise<void> {
  await replaceSampleFacts(customerId, buildSampleFacts(version, at));
}
