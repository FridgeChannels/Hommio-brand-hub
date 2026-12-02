import { buildSampleFacts, readDashboardFacts, type DashboardChannel, type DashboardFacts, type MetricReading } from "../hommio/dashboard-facts.js";
import { loadDashboardFacts, replaceSampleFacts } from "../repositories/hommio-dashboard-facts.repo.js";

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

export async function syncSampleDashboard(customerId: number, version: 1 | 2, at = new Date()): Promise<void> {
  await replaceSampleFacts(customerId, buildSampleFacts(version, at));
}
