import { createHash } from "node:crypto";
import { hasSecret, resolveSecret, storeSecret } from "../clients/secrets.client.js";
import { getSupabase } from "../clients/supabase.client.js";
import { findSellingAccount, listSellingAccounts, type ReorderSellingAccountRow } from "../repositories/reorder-amazon.repo.js";

const marketplaces: Record<string, [id: string, suffix: string, region: "na" | "eu" | "fe"]> = {
  CA: ["A2EUQ1WTGCTBG2", "ca", "na"],
  US: ["ATVPDKIKX0DER", "com", "na"],
  MX: ["A1AM78C64UM0Y8", "com.mx", "na"],
  BR: ["A2Q3Y263D00KWC", "com.br", "na"],
  IE: ["A28R8C7NBKEWEA", "ie", "eu"],
  ES: ["A1RKKUPIHCS9HS", "es", "eu"],
  UK: ["A1F83G8C2ARO7P", "co.uk", "eu"],
  FR: ["A13V1IB3VIYZZH", "fr", "eu"],
  BE: ["AMEN7PMS3EDWL", "com.be", "eu"],
  NL: ["A1805IZSGTT6HS", "nl", "eu"],
  DE: ["A1PA6795UKMFR9", "de", "eu"],
  IT: ["APJ6JRA9NG5V4", "it", "eu"],
  SE: ["A2NODRKZP88ZB9", "se", "eu"],
  ZA: ["AE08WJ6YKNBMC", "co.za", "eu"],
  PL: ["A1C3SOZRARQ6R3", "pl", "eu"],
  EG: ["ARBP9OOSHTCHU", "eg", "eu"],
  TR: ["A33AVAJ2PDY3EV", "com.tr", "eu"],
  SA: ["A17E79C6D8DWNP", "sa", "eu"],
  AE: ["A2VIGQ35RCS4UG", "ae", "eu"],
  IN: ["A21TJRUUN4KGV", "in", "eu"],
  SG: ["A19VAU5U5O7RUS", "sg", "fe"],
  AU: ["A39IBJ37TRP1C6", "com.au", "fe"],
  JP: ["A1VC38T7YXB528", "co.jp", "fe"],
};

function scopeOf(account: ReorderSellingAccountRow) {
  const marketplace = marketplaces[account.marketplace_code === "GB" ? "UK" : account.marketplace_code];
  const domain = account.marketplace_domain?.replace(/^www\./, "");
  if (!marketplace || domain !== "amazon." + marketplace[1] ||
      (account.marketplace_id && account.marketplace_id !== marketplace[0]) ||
      !/^[A-Z0-9]{5,32}$/.test(account.seller_id) || account.status !== "active") return null;
  const [marketplaceId, , region] = marketplace;
  const scopeKey = createHash("sha256").update(
    JSON.stringify([account.customer_id, account.id, account.seller_id, marketplaceId]),
  ).digest("hex");
  return { account, domain, marketplaceId, region, ref: "AMAZON_SP_API_" + scopeKey };
}

type Scope = NonNullable<ReturnType<typeof scopeOf>>;
type CredentialInput = { clientId?: unknown; clientSecret?: unknown; refreshToken?: unknown; brand?: unknown };

function credential(value: unknown, maxLength: number) {
  return typeof value === "string" && value.trim().length <= maxLength ? value.trim() : "";
}

function credentialsOf(input: CredentialInput) {
  const clientId = credential(input.clientId, 500);
  const clientSecret = credential(input.clientSecret, 1500);
  const refreshToken = credential(input.refreshToken, 4000);
  const brand = credential(input.brand, 200);
  if (!clientId || !clientSecret || !refreshToken || !brand) {
    throw new Error("Enter the LWA Client ID, Client Secret, Refresh Token, and the Amazon catalog brand.");
  }
  return { clientId, clientSecret, refreshToken, brand };
}

async function getScope(customerId: number, accountId: unknown) {
  if (typeof accountId !== "string" || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(accountId)) {
    throw new Error("Choose an active selling account.");
  }
  const account = await findSellingAccount(customerId, accountId);
  const scope = account && scopeOf(account);
  if (!scope) throw new Error("Choose an active selling account with a valid Amazon marketplace.");
  return scope;
}

export async function listAmazonCatalogSources(customerId: number) {
  const accounts = await listSellingAccounts(customerId);
  return Promise.all(accounts.filter(account => account.status === "active").map(async account => {
    const scope = scopeOf(account);
    return {
      id: account.id,
      label: account.label,
      marketplace: account.marketplace_code,
      sellerId: account.seller_id,
      eligible: Boolean(scope),
      connected: scope ? await hasSecret(scope.ref) : false,
    };
  }));
}

async function amazonRequest(url: URL, init: RequestInit) {
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(url, { ...init, redirect: "error", signal: AbortSignal.timeout(15_000) }).catch(() => {
      throw new Error("Amazon could not be reached. Try again.");
    });
    if (attempt >= 2 || (response.status !== 429 && response.status !== 503)) return response;
    const retryAfter = response.headers.get("retry-after");
    const delay = retryAfter && /^\d+$/.test(retryAfter) ? Number(retryAfter) * 1000 : 600 * 2 ** attempt;
    if (delay > 10_000) return response;
    await response.body?.cancel();
    await new Promise(resolve => setTimeout(resolve, delay));
  }
}

async function amazonClient(scope: Scope, credentials: ReturnType<typeof credentialsOf>) {
  const tokenResponse = await amazonRequest(new URL("https://api.amazon.com/auth/o2/token"), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
    body: new URLSearchParams({
      grant_type: "refresh_token", client_id: credentials.clientId,
      client_secret: credentials.clientSecret, refresh_token: credentials.refreshToken,
    }),
  });
  if (!tokenResponse.ok) throw new Error("Amazon could not exchange these credentials. Check the LWA application and seller authorization.");
  const payload = await tokenResponse.json().catch(() => null) as { access_token?: unknown } | null;
  const accessToken = payload?.access_token;
  if (typeof accessToken !== "string" || !accessToken) throw new Error("Amazon did not return an access token.");
  return async <T>(path: string, query: Record<string, string>): Promise<T> => {
    const url = new URL(path, `https://sellingpartnerapi-${scope.region}.amazon.com`);
    url.search = new URLSearchParams({ marketplaceIds: scope.marketplaceId, ...query }).toString();
    const response = await amazonRequest(url, {
      headers: {
        "x-amz-access-token": accessToken,
        "x-amz-date": new Date().toISOString().replace(/[-:]|\.\d{3}/g, ""),
        "user-agent": "Hommio/1.0 (Language=JavaScript)",
      },
    });
    if (response.status === 401 || response.status === 403) {
      throw new Error("Amazon denied access. Check the seller, marketplace, and Product Listing permissions.");
    }
    if (!response.ok) throw new Error(`Amazon catalog request failed (${response.status}). Try again.`);
    return response.json() as Promise<T>;
  };
}

const listingsPath = (scope: Scope) => "/listings/2021-08-01/items/" + scope.account.seller_id;
const catalogPath = "/catalog/2022-04-01/items";
type Page<T> = { items?: T[]; numberOfResults?: number; pagination?: { nextToken?: string } };
type MarketData = { marketplaceId: string };
type Listing = { summaries?: (MarketData & { asin?: string; itemName?: string; status?: string[] })[] };
type CatalogItem = {
  asin: string;
  summaries?: (MarketData & { brand?: string; itemName?: string })[];
  productTypes?: (MarketData & { productType: string })[];
  classifications?: (MarketData & { classifications?: { displayName?: string; parent?: { displayName?: string } }[] })[];
  images?: (MarketData & { images?: { variant?: string; link: string }[] })[];
};

function itemsOf<T>(page: Page<T>): T[] {
  if (Array.isArray(page.items)) return page.items;
  if (page.numberOfResults === 0 && !page.pagination?.nextToken) return [];
  throw new Error("Amazon returned an incomplete product catalog.");
}

export async function connectAmazonCatalog(customerId: number, accountId: unknown, input: CredentialInput) {
  const scope = await getScope(customerId, accountId);
  const credentials = credentialsOf(input);
  const call = await amazonClient(scope, credentials);
  itemsOf(await call<Page<Listing>>(listingsPath(scope), { pageSize: "1", includedData: "summaries" }));
  itemsOf(await call<Page<CatalogItem>>(catalogPath, { keywords: credentials.brand, pageSize: "1" }));
  try {
    await storeSecret(scope.ref, JSON.stringify(credentials));
  } catch {
    throw new Error("Could not save Amazon authorization.");
  }
  return { connected: true };
}

async function readListings(call: Awaited<ReturnType<typeof amazonClient>>, scope: Scope, deadline: AbortSignal) {
  const listings = new Map<string, string>();
  const seen = new Set<string>();
  let pageToken: string | undefined;
  let read = 0;
  do {
    deadline.throwIfAborted();
    const page = await call<Page<Listing>>(listingsPath(scope), {
      pageSize: "20", includedData: "summaries", ...(pageToken && { pageToken }),
    });
    const items = itemsOf(page);
    read += items.length;
    for (const item of items) {
      const summary = item.summaries?.find(row => row.marketplaceId === scope.marketplaceId);
      if (!summary || !Array.isArray(summary.status)) throw new Error("Amazon did not return the listing status for this marketplace.");
      if (!summary.status.includes("BUYABLE")) continue;
      if (!summary.asin || !/^[A-Z0-9]{10}$/.test(summary.asin)) throw new Error("Amazon returned a buyable listing without a valid ASIN.");
      if (!listings.has(summary.asin)) listings.set(summary.asin, summary.itemName?.trim() || "");
    }
    pageToken = page.pagination?.nextToken;
    if (pageToken && (seen.has(pageToken) || !items.length || seen.size >= 1000)) {
      throw new Error("Amazon returned an incomplete product catalog.");
    }
    if (pageToken) seen.add(pageToken);
    if (!pageToken && typeof page.numberOfResults === "number" && read < page.numberOfResults) {
      throw new Error("Amazon returned an incomplete product catalog.");
    }
  } while (pageToken);
  return listings;
}

const brandKey = (value: string) => value.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
const unique = (values: (string | undefined)[]) => [...new Set(values.map(v => v?.trim()).filter((v): v is string => Boolean(v)))];

async function enrichListings(
  call: Awaited<ReturnType<typeof amazonClient>>, scope: Scope, listings: Map<string, string>, brand: string, deadline: AbortSignal,
) {
  const asins = [...listings.keys()];
  const matches = [];
  for (let offset = 0; offset < asins.length; offset += 20) {
    deadline.throwIfAborted();
    const batch = asins.slice(offset, offset + 20);
    const page = await call<Page<CatalogItem>>(catalogPath, {
      identifiers: batch.join(","), identifiersType: "ASIN", pageSize: "20",
      includedData: "summaries,images,productTypes,classifications",
    });
    const items = new Map(itemsOf(page).map(item => [item.asin, item]));
    for (const asin of batch) {
      const item = items.get(asin);
      const forMarket = (row: MarketData) => row.marketplaceId === scope.marketplaceId;
      const summary = item?.summaries?.find(forMarket);
      if (!summary) throw new Error("Amazon did not return catalog details for every buyable listing.");
      if (!summary.brand || brandKey(summary.brand) !== brandKey(brand)) continue;
      const title = summary.itemName?.trim() || listings.get(asin);
      if (!title) throw new Error("Amazon returned a listing without a product name.");
      const images = item?.images?.find(forMarket)?.images ?? [];
      const image = images.find(value => value.variant === "MAIN") ?? images[0];
      matches.push({
        asin, title, brand: summary.brand,
        image_url: image?.link?.startsWith("https://") ? image.link : null,
        product_types: unique((item?.productTypes ?? []).filter(forMarket).map(row => row.productType)),
        classifications: unique(item?.classifications?.find(forMarket)?.classifications?.map(row => row.displayName) ?? []),
      });
    }
  }
  return matches;
}

const runningSyncs = new Set<string>();

export async function syncAmazonCatalog(customerId: number, accountId: unknown) {
  const scope = await getScope(customerId, accountId);
  if (runningSyncs.has(scope.ref)) throw new Error("This Amazon catalog is already syncing.");
  runningSyncs.add(scope.ref);
  const startedAt = new Date().toISOString();
  try {
    if (!(await hasSecret(scope.ref))) throw new Error("Connect this selling account in Integrations before syncing.");
    let credentials: ReturnType<typeof credentialsOf>;
    try {
      credentials = credentialsOf(JSON.parse(await resolveSecret(scope.ref)));
    } catch {
      throw new Error("Reconnect this selling account in Integrations before syncing.");
    }
    const deadline = AbortSignal.timeout(180_000);
    const call = await amazonClient(scope, credentials);
    const listings = await readListings(call, scope, deadline);
    const products = await enrichListings(call, scope, listings, credentials.brand, deadline);
    deadline.throwIfAborted();
    const { data, error } = await getSupabase().rpc("hommio_save_amazon_catalog", {
      p_customer: customerId,
      p_account: scope.account.id,
      p_seller: scope.account.seller_id,
      p_marketplace: scope.marketplaceId,
      p_domain: scope.domain,
      p_marketplace_code: scope.account.marketplace_code,
      p_started_at: startedAt,
      p_products: products,
    });
    if (error) throw new Error("Could not save this Amazon catalog. Check the selling account and try again.");
    return data as { count: number; archived: number };
  } finally {
    runningSyncs.delete(scope.ref);
  }
}
