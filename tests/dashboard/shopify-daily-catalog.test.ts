import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it, vi } from "vitest";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
const { claim, readCatalog, apply, selection } = vi.hoisted(() => ({
  claim: vi.fn(), readCatalog: vi.fn(), apply: vi.fn(), selection: vi.fn().mockResolvedValue(null),
}));

vi.mock("../../src/repositories/shopify-catalog-sync.repo.js", () => ({
  claimShopifyCatalogSync: claim, applyShopifyCatalogSync: apply, shopifyCollectionSyncSelection: selection,
}));
vi.mock("../../src/repositories/shopify-catalog.js", () => ({ readShopifyCatalog: readCatalog }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: () => ({ rpc }) }));

import { runDailyShopifyCatalogSync, startDailyShopifyCatalogSync } from "../../src/services/shopify-catalog-sync.service.js";

it("reads the completed DTC notice from the function installed by the catalog migration", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      set time zone 'UTC';
      create role anon;
      create role authenticated;
      create role service_role;
      create table public.customer (id bigint primary key);
      create table public.customer_shopify_config (customer_id bigint, shop_domain text, status text);
      create table public.hommio_product (id uuid);
      insert into public.customer values (824), (825);
      insert into public.customer_shopify_config values
        (824, 'catalog-qa.myshopify.com', 'active'), (825, 'other-qa.myshopify.com', 'active');
    `);
    const migration = new URL("../../supabase/migrations/20261204062000_hommio_shopify_catalog_sync.sql", import.meta.url);
    await db.exec(readFileSync(migration, "utf8"));
    await db.exec(`
      insert into public.hommio_shopify_catalog_sync (customer_id, shop_domain, finished_at, added, updated, removed)
      values (824, 'catalog-qa.myshopify.com', '2026-12-05T09:00:00Z', 1, 2, 3);
      set role service_role;
    `);
    rpc.mockImplementation((name: string, parameters: { p_customer_id: number }) => ({
      async maybeSingle() {
        if (!/^hommio_[a-z_]+$/.test(name)) throw new Error("Unexpected catalog function");
        try {
          const result = await db.query<{ notice: unknown }>(
            `select to_jsonb(notice) as notice from public.${name}($1::bigint) notice`, [parameters.p_customer_id],
          );
          return { data: result.rows[0]?.notice ?? null, error: null };
        } catch (error) {
          return { data: null, error };
        }
      },
    }));
    const { readShopifyCatalogNotice } = await vi.importActual<typeof import("../../src/repositories/shopify-catalog-sync.repo.js")>(
      "../../src/repositories/shopify-catalog-sync.repo.js",
    );

    expect(await readShopifyCatalogNotice(824)).toEqual({ finishedAt: "2026-12-05T09:00:00+00:00", added: 1, updated: 2, removed: 3 });
    expect(await readShopifyCatalogNotice(825)).toBeNull();
    await db.exec("reset role; update public.hommio_shopify_catalog_sync set added = 0, updated = 0, removed = 0; set role service_role;");
    expect(await readShopifyCatalogNotice(824)).toBeNull();
  } finally {
    rpc.mockReset();
    await db.close();
  }
});

it("reads the claimed store and hands a complete Active and Draft snapshot to the transaction", async () => {
  const job = { customer_id: 824, shop_domain: "catalog-qa.myshopify.com", run_id: "run-1", connection_updated_at: null };
  const products = [{ id: "gid://shopify/Product/11", status: "active" }, { id: "gid://shopify/Product/12", status: "draft" }];
  claim.mockReset().mockResolvedValueOnce(job).mockResolvedValueOnce(null);
  readCatalog.mockReset().mockResolvedValue({ products });
  apply.mockReset().mockResolvedValue(true);

  await runDailyShopifyCatalogSync();

  expect(readCatalog).toHaveBeenCalledExactlyOnceWith(824, { dailyForShop: job.shop_domain });
  expect(apply).toHaveBeenCalledExactlyOnceWith(job, products);
});

it("keeps the catalog and notice when a source read fails, then continues with the next brand", async () => {
  const failed = { customer_id: 824, shop_domain: "first-shop.myshopify.com", run_id: "run-1" };
  const other = { customer_id: 825, shop_domain: "other-shop.myshopify.com", run_id: "run-2" };
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  claim.mockReset().mockResolvedValueOnce(failed).mockResolvedValueOnce(other).mockResolvedValueOnce(null);
  readCatalog.mockReset().mockRejectedValueOnce(new Error("Shopify denied a page")).mockResolvedValueOnce({ products: [] });
  apply.mockReset().mockResolvedValue(true);

  try {
    await runDailyShopifyCatalogSync();
    expect(apply).toHaveBeenCalledExactlyOnceWith(other, []);
  } finally {
    warn.mockRestore();
  }
});

it("checks on startup, skips overlap, and stops the production timer cleanly", async () => {
  vi.useFakeTimers();
  let finishClaim!: (value: null) => void;
  const pending = new Promise<null>(resolve => { finishClaim = resolve; });
  claim.mockReset().mockReturnValueOnce(pending).mockResolvedValue(null);
  const stop = startDailyShopifyCatalogSync();

  try {
    expect(claim).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(claim).toHaveBeenCalledTimes(1);
    finishClaim(null);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(claim).toHaveBeenCalledTimes(2);
    stop();
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(claim).toHaveBeenCalledTimes(2);
  } finally {
    stop();
    vi.useRealTimers();
  }
});

it("refreshes profile evidence only after accepted snapshots, without failing the catalog if enrichment fails",async()=>{
  vi.clearAllMocks();
  const job={customer_id:824,shop_domain:'catalog-qa.myshopify.com'};
  const row={gid:'gid://shopify/Product/7',variants:[]};
  claim.mockResolvedValueOnce(job).mockResolvedValueOnce(job).mockResolvedValueOnce(null);
  readCatalog.mockResolvedValue({products:[],profileRows:[row],profileObservedAt:'2026-12-21T00:00:00.000Z'});
  apply.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  rpc.mockResolvedValueOnce({error:{message:'offline'}});
  await runDailyShopifyCatalogSync();
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith('hommio_apply_product_profiles',{p_customer:824,p_shop:job.shop_domain,p_observed:'2026-12-21T00:00:00.000Z',p_rows:[row]});
});

it("announces profile capability when claiming the same daily lease", async () => {
  const repo = await vi.importActual<typeof import("../../src/repositories/shopify-catalog-sync.repo.js")>(
    "../../src/repositories/shopify-catalog-sync.repo.js",
  );
  rpc.mockReturnValueOnce({maybeSingle: async () => ({data:null,error:null})});
  await repo.claimShopifyCatalogSync();
  expect(rpc).toHaveBeenLastCalledWith("hommio_claim_profile_catalog_sync");
});
