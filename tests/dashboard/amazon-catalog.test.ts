import { afterEach, expect, it, vi } from "vitest";

const { account, secrets, rpc, from } = vi.hoisted(() => ({
  account: vi.fn(), from: vi.fn(), secrets: new Map<string, string>(), rpc: vi.fn(),
}));
vi.mock("../../src/repositories/reorder-amazon.repo.js", () => ({ findSellingAccount: account, listSellingAccounts: vi.fn(async()=>[record]) }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: () => ({ rpc, from }) }));
vi.mock("../../src/clients/secrets.client.js", () => ({
  storeSecret: async (ref: string, value: string) => { secrets.set(ref, value); },
  hasSecret: async (ref: string) => secrets.has(ref),
  resolveSecret: async (ref: string) => secrets.get(ref),
}));

import { connectAmazonCatalog, syncAmazonCatalog, startAmazonCatalogSync, listAmazonCatalogSources } from "../../src/services/amazon-catalog.service.js";

const accountId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const buyer = "SELLER824";
const record = {
  id: accountId, customer_id: 824, seller_id: buyer, status: "active",
  marketplace_code: "US", marketplace_domain: "amazon.com", marketplace_id: "ATVPDKIKX0DER",
};
const credentials = { clientId: "app", clientSecret: "secret", refreshToken: "token", brand: "MOSH" };
const listing = (asin: string, status = "BUYABLE") => ({
  summaries: [{ asin, status: [status], marketplaceId: record.marketplace_id, itemName: asin }],
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  secrets.clear();
});

it("validates LWA credentials, traverses the seller's pages, and publishes only buyable listings of the authorized brand", async () => {
  account.mockImplementation(async (customerId: number) => customerId === 824 ? record : null);
  rpc.mockResolvedValue({ data: { count: 1, archived: 0 }, error: null });
  const requests: string[] = [];
  const request = vi.fn(async (target: string | URL, init?: RequestInit) => {
    const url = new URL(target);
    if (url.hostname === "api.amazon.com") {
      expect(Object.fromEntries(init?.body as URLSearchParams)).toEqual({
        grant_type: "refresh_token", client_id: "app", client_secret: "secret", refresh_token: "token",
      });
      return Response.json({ access_token: "access" });
    }
    expect(url.hostname).toBe("sellingpartnerapi-na.amazon.com");
    expect(url.searchParams.get("marketplaceIds")).toBe(record.marketplace_id);
    expect(new Headers(init?.headers).get("x-amz-access-token")).toBe("access");
    requests.push(url.pathname + url.search);
    if (url.pathname.includes("listings")) {
      expect(url.pathname.endsWith("/" + buyer)).toBe(true);
      if (url.searchParams.get("pageSize") === "1") return Response.json({ items: [] });
      if (url.searchParams.get("pageToken") === "next") return Response.json({
        items: [listing("B012345678"), listing("B012345680", "DISCOVERABLE")], numberOfResults: 4,
      });
      return Response.json({ items: [listing("B012345678"), listing("B012345679")], pagination: { nextToken: "next" }, numberOfResults: 4 });
    }
    if (!url.searchParams.has("identifiers")) return Response.json({ items: [] });
    expect(url.searchParams.get("identifiers")).toBe("B012345678,B012345679");
    const item = (asin: string, brand: string) => ({
      asin,
      summaries: [{ marketplaceId: record.marketplace_id, brand, itemName: "Protein bar" }],
      images: [{ marketplaceId: record.marketplace_id, images: [{ variant: "MAIN", link: "https://images.example/bar.png" }] }],
      productTypes: [{ marketplaceId: record.marketplace_id, productType: "GROCERY" }],
      classifications: [{ marketplaceId: record.marketplace_id, classifications: [{ displayName: "Bars" }] }],
    });
    return Response.json({ items: [item("B012345678", "Mosh"), item("B012345679", "Other brand")] });
  });
  vi.stubGlobal("fetch", request);

  expect(await connectAmazonCatalog(824, accountId, credentials)).toEqual({ connected: true });
  expect(await syncAmazonCatalog(824, accountId)).toEqual({ count: 1, archived: 0 });
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith("hommio_save_amazon_catalog", expect.objectContaining({
    p_customer: 824, p_account: accountId, p_seller: buyer, p_marketplace: record.marketplace_id,
    p_products: [expect.objectContaining({
      asin: "B012345678", title: "Protein bar", brand: "Mosh",
      product_types: ["GROCERY"], classifications: ["Bars"], image_url: "https://images.example/bar.png",
    })],
  }));
  expect(requests.some(url => url.includes("pageToken=next"))).toBe(true);
  await expect(syncAmazonCatalog(999, accountId)).rejects.toThrow("active selling account");
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("leaves credentials and catalog untouched if Amazon refuses authorization", async () => {
  account.mockResolvedValue(record);
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json({ access_token: "access" }))
    .mockResolvedValue(Response.json({ errors: [{ message: "sensitive upstream message" }] }, { status: 403 }));
  vi.stubGlobal("fetch", request);
  await expect(connectAmazonCatalog(824, accountId, credentials)).rejects.toThrow(/seller|permission/i);
  expect(secrets.size).toBe(0);
  await expect(syncAmazonCatalog(824, accountId)).rejects.toThrow(/connect/i);
  expect(rpc).not.toHaveBeenCalled();
});

it("does not publish a partially fetched snapshot or reuse credentials for another marketplace", async () => {
  account.mockResolvedValue(record);
  const request = vi.fn(async (target: URL) => {
    if (target.hostname === "api.amazon.com") return Response.json({ access_token: "access" });
    if (target.searchParams.get("pageSize") === "1") return Response.json({ items: [] });
    if (!target.searchParams.has("pageToken")) {
      return Response.json({ items: [listing("B012345678")], pagination: { nextToken: "next" }, numberOfResults: 2 });
    }
    return Response.json({ errors: [] }, { status: 500 });
  });
  vi.stubGlobal("fetch", request);
  await connectAmazonCatalog(824, accountId, credentials);
  await expect(syncAmazonCatalog(824, accountId)).rejects.toThrow(/500/);
  expect(rpc).not.toHaveBeenCalled();
  account.mockResolvedValue({ ...record, marketplace_code: "CA", marketplace_domain: "amazon.ca", marketplace_id: "A2EUQ1WTGCTBG2" });
  await expect(syncAmazonCatalog(824, accountId)).rejects.toThrow(/connect/i);
  expect(rpc).not.toHaveBeenCalled();
});

it("leaves the first import to Products even when an active seller already has credentials", async () => {
  const accounts = {
    select: () => accounts, eq: () => accounts, order: () => accounts,
    range: async () => ({data:[record]}),
  };
  const history = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({data:null,error:null}),
  };
  from.mockImplementation(name=>name==='reorder_selling_account'?accounts:history);
  account.mockResolvedValue(record);
  const request = vi.fn(async (url:URL) => Response.json(url.hostname==='api.amazon.com' ? {access_token:'test'} : {items:[]}));
  vi.stubGlobal('fetch',request);
  await connectAmazonCatalog(824,accountId,credentials);
  request.mockClear();
  rpc.mockResolvedValue({data:true});
  vi.useFakeTimers();
  const stop=startAmazonCatalogSync();
  try {
    await vi.advanceTimersByTimeAsync(900001);
    expect(rpc).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    expect(from).toHaveBeenCalledWith('hommio_amazon_catalog_sync');
    for(const [key,value] of Object.entries({customer_id:824,selling_account_id:accountId,
      marketplace_id:record.marketplace_id,seller_id:buyer}))expect(history.eq).toHaveBeenCalledWith(key,value);
  } finally {stop();vi.useRealTimers();}
});

it("automatically updates only previously synced, connected active accounts that win the polling lease", async () => {
  const query = {
    select: () => query, eq: () => query, order: () => query,
    maybeSingle: async () => ({data:{started_at:'2026-12-29T00:00:00Z'},error:null}),
    range: async () => ({ data: [record, {...record, status:'inactive'}, {...record, customer_id:825}] }),
  };
  from.mockReturnValue(query);
  account.mockResolvedValue(record);
  const request = vi.fn(async (url:URL) => Response.json(url.hostname==='api.amazon.com' ? {access_token:'test'} : {items:[]}));
  vi.stubGlobal('fetch',request);
  await connectAmazonCatalog(824,accountId,credentials);
  request.mockClear();
  rpc.mockResolvedValueOnce({data:true}).mockResolvedValueOnce({data:{count:0,archived:0}}).mockResolvedValueOnce({data:false});
  vi.useFakeTimers();
  const stop=startAmazonCatalogSync();
  try {
    await vi.advanceTimersByTimeAsync(1);
    expect(rpc.mock.calls.map(row=>row[0])).toEqual(['hommio_claim_amazon_poll','hommio_save_amazon_catalog']);
    expect(rpc.mock.calls[0][1]).toEqual({p_customer:824,p_account:accountId});
    await vi.advanceTimersByTimeAsync(900000);
    expect(rpc).toHaveBeenCalledTimes(3);
    expect(request).toHaveBeenCalledTimes(2);
  } finally {stop();vi.useRealTimers();}
});


it('shows only the active Amazon catalog count and latest import for the selected seller',async()=>{
  const q={select:vi.fn().mockReturnThis(),eq:vi.fn().mockReturnThis(),order:vi.fn().mockReturnThis(),
    limit:vi.fn().mockResolvedValue({count:45,data:[{catalog_saved_at:'2026-12-30T00:00:00Z'}]})};
  from.mockReturnValueOnce(q);
  expect(await listAmazonCatalogSources(824)).toMatchObject([{count:45,syncedAt:'2026-12-30T00:00:00Z'}]);
  expect(from).toHaveBeenCalledWith('hommio_product');
  for(const [key,value] of Object.entries({customer_id:824,channel:'amazon',status:'active',amazon_seller_id:buyer,
    amazon_selling_account_id:accountId,amazon_marketplace_id:record.marketplace_id}))expect(q.eq).toHaveBeenCalledWith(key,value);
  expect(q.limit).toHaveBeenCalledWith(1);
});
