import { expect, it, vi } from "vitest";

const { claim, readCatalog, apply } = vi.hoisted(() => ({
  claim: vi.fn(), readCatalog: vi.fn(), apply: vi.fn(),
}));

vi.mock("../../src/repositories/shopify-catalog-sync.repo.js", () => ({
  claimShopifyCatalogSync: claim, applyShopifyCatalogSync: apply,
}));
vi.mock("../../src/repositories/shopify-catalog.js", () => ({ readShopifyCatalog: readCatalog }));

import { runDailyShopifyCatalogSync, startDailyShopifyCatalogSync } from "../../src/services/shopify-catalog-sync.service.js";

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
