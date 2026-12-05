// Merchant bearer operations in TOKI Public API 1.0.0, https://api.buildwithtoki.com/public/docs
export const TOKI_API_ORIGIN = "https://api.buildwithtoki.com";
export type TokiConfig = { apiKey: string; apiUrl: string; shopDomain?: string };
type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export function tokiConfigFromEnv(env: NodeJS.ProcessEnv = process.env): TokiConfig | null {
  const apiKey = env.TOKI_API_KEY?.trim();
  return apiKey ? { apiKey, apiUrl: (env.TOKI_API_URL?.trim() || TOKI_API_ORIGIN).replace(/\/$/, "") } : null;
}
export function tokiHeaders(apiKey: string): Record<string, string> {
  return { Authorization: `Bearer ${apiKey}`, "Content-Type":"application/json", Accept:"application/json" };
}
function request(config: TokiConfig, path: string, fetcher: FetchLike, body?: object) {
  return fetcher(config.apiUrl + path, {
    method: body ? "POST" : "GET", headers: { ...tokiHeaders(config.apiKey), ...(config.shopDomain ? {"X-Shop-Domain":config.shopDomain} : {}) },
    body: body ? JSON.stringify(body) : undefined, redirect:"error", cache:"no-store",
    signal: AbortSignal.timeout(5000),
  });
}
function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === "object" ? value as Record<string, unknown> : {};
}
export async function probeToki(config: TokiConfig, fetcher: FetchLike = fetch) {
  const response = await request(config, "/external/activities", fetcher);
  const activities = response.ok ? record(await response.json().catch(()=>null)).activities : null;
  const ok = response.ok && Array.isArray(activities);
  const activityIds:string[] = Array.isArray(activities) ? activities.flatMap((a:{id?:unknown})=>typeof a?.id==="string"?[a.id]:[]) : [];
  return {status:response.status, ok, activityIds, body:ok ? "Verified merchant access." : "Could not verify merchant access."};
}
function shopifyId(value: unknown) {
  return typeof value === "string" ? /^(?:gid:\/\/shopify\/Customer\/)?(\d+)$/.exec(value)?.[1] : undefined;
}
export async function findTokiMember(config: TokiConfig, customerId: string, fetcher: FetchLike = fetch) {
  const id = shopifyId(customerId);
  if (!id) throw new Error("Invalid Shopify customer.");
  const response = await request(config,"/external/users?shopifyCustomerId="+id,fetcher);
  if (!response.ok) throw new Error("Member lookup unavailable.");
  const result = record(await response.json());
  if (!Array.isArray(result.users)) throw new Error("Invalid Toki member response.");
  const matches = result.users.filter((user: {shopifyCustomerId?:string})=> shopifyId(user?.shopifyCustomerId)===id);
  if (!matches.length) return null;
  const member = matches[0];
  if (matches.length!==1 || typeof member.id!=="string" || !member.id || typeof member.balance!=="string" ||
      !/^-?\d+(?:\.\d+)?$/.test(member.balance)) throw new Error("Invalid Toki member response.");
  // Keep decimal precision from the ledger, while removing insignificant trailing zeroes.
  const balance = member.balance.includes(".") ? member.balance.replace(/0+$/,"").replace(/\.$/,"") : member.balance;
  return {id:member.id as string, balance, ...(typeof member.email==="string" && member.email.trim()?{email:member.email.trim() as string}:{}), tier:typeof member.currentTier?.name==="string"?member.currentTier.name as string:null};
}
export async function creditTokiAction(config: TokiConfig, memberId: string, action: string, points: number, operation: string, fetcher: FetchLike = fetch) {
  if (!Number.isSafeInteger(points) || points<=0) throw new Error("Invalid earning rate.");
  const response = await request(config,"/external/users/"+encodeURIComponent(memberId)+"/transactions",fetcher,{
    type:"ADDED", source:"manual", amount:String(points), description:`Hommio ${action} (${operation})`,
  });
  if (!response.ok || record(await response.json()).ok!==true) throw new Error("Toki did not confirm this transaction.");
}

export interface TokiCatalogEntry {
  id: string;
  type: string;
  title: string;
  segment: string | null;
  channels: string[];
  markets: string[];
  startsAt: string | null;
  endsAt: string | null;
  points: number | null;
}

export class TokiCatalogAccessError extends Error {}

const catalogQuery = `query HommioRedemptionDirectory {
  shop { id domain publicDomain }
  publishedModuleSettings { type }
  loyaltySettings {
    loyaltySettings {
      redemptionOptionsSettings {
        options {
          id amountToSpend rewardName rewardMessage segment
          configuration { __typename }
          availabilitySettings { enabled channels markets { handle } }
          scheduling { startDate endDate }
        }
      }
    }
  }
}`;

function nonemptyString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export class TokiCatalogShopError extends Error {}

const couponTypes: Record<string, string> = {
  TokiDiscountReward: "discount",
  TokiFreeShippingReward: "freeShipping",
  TokiFreeGiftReward: "gift",
  TokiCollectibleReward: "collectible",
  TokiCustomReward: "custom",
  TokiShopifyStoreCreditReward: "shopifyStoreCredit",
  TokiTremendousReward: "tremendous",
};

export async function readTokiRedemptionCatalog(config: TokiConfig, shop: string, fetcher: FetchLike = fetch) {
  const response = await fetcher(config.apiUrl + "/external/graphql", {
    method: "POST", headers: { ...tokiHeaders(config.apiKey), "X-Shop-Domain": shop },
    body: JSON.stringify({ query: catalogQuery }),
    redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000),
  });
  if (response.status === 401 || response.status === 403) throw new TokiCatalogAccessError("Toki did not authorize the shop's redemption directory.");
  if (!response.ok) throw new Error("Toki could not return the redemption directory.");
  const result = record(await response.json());
  if (Array.isArray(result.errors) && result.errors.length) {
    if (result.errors.some(error => ["FORBIDDEN", "UNAUTHENTICATED", "INSUFFICIENT_SCOPE"].includes(String(record(record(error).extensions).code)))) {
      throw new TokiCatalogAccessError("Toki did not grant permission to read this directory.");
    }
    throw new Error("Toki returned an incomplete redemption directory.");
  }

  const data = record(result.data);
  const owner = record(data.shop);
  const shopId = nonemptyString(owner.id);
  if (!shopId || nonemptyString(owner.domain)?.toLowerCase() !== shop.toLowerCase()) {
    throw new TokiCatalogShopError("The Toki key did not resolve to the connected Shopify shop.");
  }
  const storefrontUrl = "https://" + (typeof owner.publicDomain === "string" && /^[a-z0-9][a-z0-9.-]*\.[a-z0-9]+$/i.test(owner.publicDomain) ? owner.publicDomain : shop);
  const walletPublished = Array.isArray(data.publishedModuleSettings) &&
    data.publishedModuleSettings.some(module => ["wallet_v2", "wallet_v2_expanded"].includes(String(record(module).type)));
  const settings = record(record(data.loyaltySettings).loyaltySettings).redemptionOptionsSettings;
  const options = settings === null ? null : record(settings).options;
  if (options !== null && !Array.isArray(options)) throw new Error("Invalid Toki redemption directory.");

  const ids = new Set<string>();
  const entries = (options ?? []).map((raw): TokiCatalogEntry => {
    const rule = record(raw);
    const id = nonemptyString(rule.id);
    const points = rule.amountToSpend;
    const rewardType = nonemptyString(record(rule.configuration).__typename);
    if (!id || !rewardType || typeof points !== "number" || !Number.isFinite(points) || points < 0 || ids.has(id)) {
      throw new Error("Invalid Toki redemption rule.");
    }
    ids.add(id);
    const type = couponTypes[rewardType] ?? rewardType;
    const schedule = record(rule.scheduling);
    const availability = record(rule.availabilitySettings);
    return {
      id, type, title: nonemptyString(rule.rewardName) ?? nonemptyString(rule.rewardMessage) ?? type,
      segment: nonemptyString(rule.segment), points,
      channels: availability.enabled === true && Array.isArray(availability.channels)
        ? availability.channels.filter(channel => typeof channel === "string") : [],
      markets: availability.enabled === true && Array.isArray(availability.markets)
        ? availability.markets.flatMap(market => typeof record(market).handle === "string" ? [String(record(market).handle)] : []) : [],
      startsAt: nonemptyString(schedule.startDate), endsAt: nonemptyString(schedule.endDate),
    };
  });
  return { shopId, storefrontUrl, walletPublished, entries };
}
