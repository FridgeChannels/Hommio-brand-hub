import { buildSampleFacts, readDashboardFacts, type DashboardChannel, type DashboardFacts, type MetricReading } from "../hommio/dashboard-facts.js";
import { loadDashboardFacts, loadLiveDashboardFacts, replaceSampleFacts } from "../repositories/hommio-dashboard-facts.repo.js";

export function monthRange(at = new Date()): { from: string; to: string } {
  const from = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1)).toISOString();
  const to = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 0, 23, 59, 59)).toISOString();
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
  const facts = await loadDashboardFacts(customerId);
  const readings = readDashboardFacts({ channel, ...range, facts });
  return {
    ...range,
    sample: readings.some((reading) => reading.sample) || sampleVersion(facts) !== null,
    sampleVersion: sampleVersion(facts),
    readings,
  };
}

const LIVE_METRICS = new Set([
  "active_household", "revenue_household", "cumulative_revenue", "recommendation_clicks",
  "dtc_jump", "amazon_jump", "related_product_clicks", "verified_attributed_sales", "repurchase_rate", "revenue_report",
]);

export async function readLiveBrandDashboard(customerId: number, channel: DashboardChannel, at = new Date()) {
  const { from } = monthRange(at);
  const nextMonth = Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1);
  const to = new Date(Math.min(nextMonth - 1, at.getTime())).toISOString();
  const facts = await loadLiveDashboardFacts(customerId, channel, from, new Date(nextMonth).toISOString());
  return { from, to, readings: readDashboardFacts({ channel, from, to, facts }).filter(reading => LIVE_METRICS.has(reading.key)) };
}

export async function syncSampleDashboard(customerId: number, version: 1 | 2, at = new Date()): Promise<void> {
  await replaceSampleFacts(customerId, buildSampleFacts(version, at));
}
