const RECHARGE_BASE = "https://api.rechargeapps.com";

export type RechargeConfig = { apiToken: string };

export type RechargeSubscription = {
  id: number;
  status: string;
  customerId: number;
  externalCustomerId: string | null;
  productTitle: string | null;
  nextChargeScheduledAt: string | null;
};

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export function rechargeConfigFromEnv(env: NodeJS.ProcessEnv = process.env): RechargeConfig | null {
  const apiToken = env.RECHARGE_API_TOKEN?.trim();
  if (!apiToken) return null;
  return { apiToken };
}

export function rechargeHeaders(token: string): Record<string, string> {
  return {
    "X-Recharge-Access-Token": token,
    "X-Recharge-Version": "v2",
    Accept: "application/json",
  };
}

export async function listSubscriptionsForShopifyCustomer(
  config: RechargeConfig,
  shopifyCustomerId: string,
  fetchImpl: FetchLike = fetch,
): Promise<RechargeSubscription[]> {
  const url = new URL("/subscriptions", RECHARGE_BASE);
  url.searchParams.set("external_customer_id", shopifyCustomerId);
  url.searchParams.set("limit", "50");
  const response = await fetchImpl(url.toString(), { headers: rechargeHeaders(config.apiToken) });
  if (!response.ok) {
    throw new Error(`Recharge ${response.status}: ${await response.text()}`);
  }
  const body = await response.json() as { subscriptions?: Array<Record<string, unknown>> };
  return (body.subscriptions ?? []).map(toSubscription);
}

export async function probeRecharge(config: RechargeConfig, fetchImpl: FetchLike = fetch) {
  const url = new URL("/subscriptions", RECHARGE_BASE);
  url.searchParams.set("limit", "1");
  const response = await fetchImpl(url.toString(), { headers: rechargeHeaders(config.apiToken) });
  const text = await response.text();
  if (!response.ok) throw new Error(`Recharge ${response.status}: ${text}`);
  const body = JSON.parse(text) as { subscriptions?: unknown[] };
  return { ok: true, sampleCount: body.subscriptions?.length ?? 0 };
}

function toSubscription(row: Record<string, unknown>): RechargeSubscription {
  return {
    id: Number(row.id),
    status: String(row.status ?? ""),
    customerId: Number(row.customer_id),
    externalCustomerId: row.external_customer_id == null ? null : String(row.external_customer_id),
    productTitle: row.product_title == null ? null : String(row.product_title),
    nextChargeScheduledAt: row.next_charge_scheduled_at == null ? null : String(row.next_charge_scheduled_at),
  };
}
