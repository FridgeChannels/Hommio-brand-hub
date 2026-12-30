import { listingOffers, completeFbaStock, type ListingDetails } from "./amazon-offers.js";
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
    const [connected, catalog] = await Promise.all([
      scope ? hasSecret(scope.ref) : false,
      scope ? getSupabase().from("hommio_product").select("catalog_saved_at", { count: "exact" })
        .eq("customer_id", customerId).eq("channel", "amazon").eq("status", "active")
        .eq("amazon_selling_account_id", account.id).eq("amazon_marketplace_id", scope.marketplaceId)
        .eq("amazon_seller_id", account.seller_id)
        .order("catalog_saved_at", { ascending: false, nullsFirst: false }).limit(1) : null,
    ]);
    return {
      id: account.id,
      label: account.label,
      marketplace: account.marketplace_code,
      sellerId: account.seller_id,
      eligible: Boolean(scope),
      connected,
      count: catalog?.count ?? null,
      syncedAt: catalog?.data?.[0]?.catalog_saved_at ?? null,
    };
  }));
}

type Transport = (target: URL, init: RequestInit) => Promise<Response>;
async function amazonRequest(url: URL, init: RequestInit, transport: Transport = fetch) {
  for (let attempt = 0; ; attempt++) {
    const response = await transport(url, { ...init, redirect: "error", signal: AbortSignal.timeout(15_000) }).catch(() => {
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

type LwaCredentials = Omit<ReturnType<typeof credentialsOf>, "brand">;
async function amazonClient(scope: Pick<Scope, "region" | "marketplaceId">, credentials: LwaCredentials, environment: "production" | "sandbox" = "production", transport?: Transport) {
  const tokenResponse = await amazonRequest(new URL("https://api.amazon.com/auth/o2/token"), {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
    body: new URLSearchParams({
      grant_type: "refresh_token", client_id: credentials.clientId,
      client_secret: credentials.clientSecret, refresh_token: credentials.refreshToken,
    }),
  }, transport);
  if (!tokenResponse.ok) throw new Error("Amazon could not exchange these credentials. Check the LWA application and seller authorization.");
  const payload = await tokenResponse.json().catch(() => null) as { access_token?: unknown } | null;
  const accessToken = payload?.access_token;
  if (typeof accessToken !== "string" || !accessToken) throw new Error("Amazon did not return an access token.");
  return async <T>(path: string, query: Record<string, string>): Promise<T> => {
    const url = new URL(path, `https://${environment === "sandbox" ? "sandbox." : ""}sellingpartnerapi-${scope.region}.amazon.com`);
    url.search = new URLSearchParams({ marketplaceIds: scope.marketplaceId, ...query }).toString();
    const response = await amazonRequest(url, {
      headers: {
        "x-amz-access-token": accessToken,
        "x-amz-date": new Date().toISOString().replace(/[-:]|\.\d{3}/g, ""),
        "user-agent": "Hommio/1.0 (Language=JavaScript)",
      },
    }, transport);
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
type SellerListing = { title: string; offers: ReturnType<typeof listingOffers> };
type Listing = ListingDetails & { summaries?: (MarketData & { asin?: string; itemName?: string; status?: string[] })[] };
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
  const listings = new Map<string, SellerListing>();
  const seen = new Set<string>();
  let pageToken: string | undefined;
  let read = 0;
  do {
    deadline.throwIfAborted();
    const page = await call<Page<Listing>>(listingsPath(scope), {
      pageSize: "20", includedData: "summaries,offers,fulfillmentAvailability", ...(pageToken && { pageToken }),
    });
    const items = itemsOf(page);
    read += items.length;
    for (const item of items) {
      const summary = item.summaries?.find(row => row.marketplaceId === scope.marketplaceId);
      if (!summary || !Array.isArray(summary.status)) throw new Error("Amazon did not return the listing status for this marketplace.");
      if (!summary.status.includes("BUYABLE")) continue;
      if (!summary.asin || !/^[A-Z0-9]{10}$/.test(summary.asin)) throw new Error("Amazon returned a buyable listing without a valid ASIN.");
      const entry = listings.get(summary.asin) ?? { title: summary.itemName?.trim() || "", offers: [] };
      if (!entry.offers.some(o => o.sku === item.sku)) entry.offers.push(...listingOffers(item, scope.marketplaceId));
      listings.set(summary.asin, entry);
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

function catalogProduct(item: CatalogItem, marketplaceId: string, title: string, brand: string) {
  const { asin } = item;
  const forMarket = (row: MarketData) => row.marketplaceId === marketplaceId;
  const images = item.images?.find(forMarket)?.images ?? [];
  const image = images.find(value => value.variant === "MAIN") ?? images[0];
  return {
    asin, title, brand,
    image_url: image?.link?.startsWith("https://") ? image.link : null,
    product_types: unique((item?.productTypes ?? []).filter(forMarket).map(row => row.productType)),
    classifications: unique(item?.classifications?.find(forMarket)?.classifications?.map(row => row.displayName) ?? []),
  };
}

// Static fixture from Amazon's catalogItems_2022-04-01 model. Never enter the seller sync path.
export async function readAmazonSandbox(credentials: LwaCredentials) {
  const asin = "B07N4M94X4";
  const [marketplaceId, , region] = marketplaces.US;
  const call = await amazonClient({ marketplaceId, region }, credentials, "sandbox");
  const item = await call<CatalogItem>(catalogPath + "/" + asin, {
    includedData: "classifications,dimensions,identifiers,images,productTypes,relationships,salesRanks,summaries,vendorDetails",
  });
  const summary = item?.summaries?.find(row => row.marketplaceId === marketplaceId);
  if (item?.asin !== asin || !summary?.brand?.trim() || !summary.itemName?.trim()) {
    throw new Error("Amazon did not return the expected US sandbox sample.");
  }
  return catalogProduct(item, marketplaceId, summary.itemName, summary.brand);
}

async function enrichListings(
  call: Awaited<ReturnType<typeof amazonClient>>, scope: Scope, listings: Map<string, SellerListing>, brand: string, deadline: AbortSignal,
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
      const summary = item?.summaries?.find(row => row.marketplaceId === scope.marketplaceId);
      if (!item || !summary) throw new Error("Amazon did not return catalog details for every buyable listing.");
      if (!summary.brand || brandKey(summary.brand) !== brandKey(brand)) continue;
      const listing = listings.get(asin)!;
      const title = summary.itemName?.trim() || listing.title;
      if (!title) throw new Error("Amazon returned a listing without a product name.");
      matches.push({ ...catalogProduct(item, scope.marketplaceId, title, summary.brand), amazon_offers: listing.offers });
    }
  }
  await completeFbaStock(call, scope.marketplaceId, matches, deadline);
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
    return await runCatalogImport(scope.account, credentials, startedAt, (name, args) => getSupabase().rpc(name, args));
  } finally {
    runningSyncs.delete(scope.ref);
  }
}

// A test transport still traverses the normal token, listings, catalog and commit paths.
// The caller must provide the destination explicitly, including for simulated runs.
export async function runCatalogImport(
  account: ReorderSellingAccountRow, credentials: ReturnType<typeof credentialsOf>, startedAt: string,
  publish: (name: string, args: Record<string, unknown>) => PromiseLike<{data: unknown; error: unknown}>,
  transport?: Transport,
) {
  const scope = scopeOf(account);
  if (!scope) throw new Error("Invalid selling account.");
  const customerId = account.customer_id;
  const deadline = AbortSignal.timeout(180_000);
  const call = await amazonClient(scope, credentials, transport ? "sandbox" : "production", transport);
  const listings = await readListings(call, scope, deadline);
  const products = await enrichListings(call, scope, listings, credentials.brand, deadline);
  deadline.throwIfAborted();
  const { data, error } = await publish("hommio_save_amazon_catalog", {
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
}

async function pollAmazonCatalogs() {
  const db = getSupabase();
  for (let start = 0; ; start += 100) {
    const { data, error } = await db.from("reorder_selling_account").select("*")
      .eq("status", "active").order("customer_id").order("id").range(start, start + 99);
    if (error) throw error;
    for (const account of (data ?? []) as ReorderSellingAccountRow[]) {
      const scope = scopeOf(account);
      if (!scope || runningSyncs.has(scope.ref)) continue;
      try {
        if (!await hasSecret(scope.ref)) continue;
        // Authorization verifies access. Only a completed first import opts this seller into refreshes.
        const previous = await db.from("hommio_amazon_catalog_sync").select("started_at")
          .eq("customer_id", account.customer_id).eq("selling_account_id", account.id)
          .eq("marketplace_id", scope.marketplaceId).eq("seller_id", account.seller_id).maybeSingle();
        if (previous.error) throw previous.error;
        if (!previous.data) continue;
        const claim = await db.rpc("hommio_claim_amazon_poll", { p_customer: account.customer_id, p_account: account.id });
        if (claim.error) throw claim.error;
        if (claim.data === true) await syncAmazonCatalog(account.customer_id, account.id);
      } catch {
        console.warn("Amazon scheduled sync failed for account", account.id);
      }
    }
    if (!data || data.length < 100) break;
  }
}

export function startAmazonCatalogSync(run = pollAmazonCatalogs) {
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try { await run(); }
    catch { console.warn("Amazon scheduled catalog scan failed"); }
    finally { busy = false; }
  };
  void tick();
  const timer = setInterval(tick, 15 * 60_000);
  timer.unref();
  return () => clearInterval(timer);
}
