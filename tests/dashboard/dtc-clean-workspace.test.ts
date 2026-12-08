import type { IncomingMessage, ServerResponse } from "node:http";
import { expect, it, vi } from "vitest";
import { handleAdminCampaignsApi } from "../../src/api/admin-campaigns.js";
import { freshWorkspace, loadCommunity, loadProducts, loadPromotions, loadRecipes, readProducts } from "../../src/api/brand-store.js";
import { openRecipes } from "../../src/brand-console/admin-recipes.js";
import { openCommunity } from "../../src/brand-console/admin-community.js";

const getSupabase = vi.hoisted(() => vi.fn());
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase }));
vi.mock("../../src/api/tenant-context.js", () => ({ getRequestCustomerId: async () => 51 }));

function database(rows: Record<string, unknown[]> = {}) {
  const writes: string[] = [];
  const filters: [table: string, field: string, value: unknown][] = [];
  getSupabase.mockReturnValue({ from: (table: string) => {
    let start = 0;
    let end = 999;
    const query = {
      select: () => query,
      eq: (field: string, value: unknown) => {
        filters.push([table, field, value]);
        return query;
      },
      returns: () => query,
      order: () => query,
      range: (from: number, to: number) => { start = from; end = to; return query; },
      or: () => query,
      ilike: () => query,
      maybeSingle: async () => ({ data: null, error: null }),
      insert: () => { writes.push(table); return query; },
      upsert: () => { writes.push(table); return query; },
      then: (done: (result: { data: unknown[]; error: null }) => void) => done({ data: (rows[table] ?? []).slice(start, end + 1), error: null }),
    };
    return query;
  } });
  return { writes, filters };
}

it("opens empty DTC workspaces without storing catalog, recipe or promotion examples", async () => {
  const { writes } = database();
  const recipe = await freshWorkspace(51, loadProducts, loadRecipes, loadPromotions);
  const community = await loadCommunity(51);

  expect(writes).toEqual([]);
  expect(openRecipes(recipe, "dtc")).toMatchObject({ recipes: [], products: [], pairings: [] });
  expect(recipe.promotions).toEqual([]);
  expect(openCommunity(community.workspace, community.state, "dtc")).toMatchObject({ availableTags: [], posts: [] });
});

it("reads all existing DTC catalog rows before saving including drafts beyond the first page", async () => {
  const active = Array.from({ length: 1000 }, (_,index) => ({ external_id: `active-${index}`, channel: "dtc", status: "active" }));
  const { filters } = database({ hommio_product: [...active, { external_id: "draft", channel: "dtc", status: "draft" }] });

  const products = await readProducts(51, "dtc");
  expect(products).toHaveLength(1001);
  expect(products.at(-1)).toMatchObject({ id: "draft", status: "draft" });
  expect(filters).toEqual([
    ["hommio_product", "customer_id", 51], ["hommio_product", "channel", "dtc"],
    ["hommio_product", "customer_id", 51], ["hommio_product", "channel", "dtc"],
  ]);
});

it("reads the brand's saved DTC rows and catalog tags without writes", async () => {
  const { writes, filters } = database({
    hommio_product: [{ external_id: "model-1", channel: "dtc", title: "Saved DTC product", tags: ["QA tag"] }],
    hommio_recipe: [{ id: "recipe-1", owner: "brand", title: "Saved DTC recipe", hommio_pairing: [] }],
    hommio_store_promotion: [{ id: "promo-1", channel: "dtc", title: "Saved DTC promotion" }],
  });
  const recipe = await freshWorkspace(51, loadProducts, loadRecipes, loadPromotions);
  const community = await loadCommunity(51);

  expect(writes).toEqual([]);
  expect(filters).toEqual(expect.arrayContaining([
    ["hommio_product", "customer_id", 51],
    ["hommio_recipe", "customer_id", 51],
    ["hommio_store_promotion", "customer_id", 51],
  ]));
  expect(openRecipes(recipe, "dtc")).toMatchObject({ recipes: [{ title: "Saved DTC recipe" }], products: [{ title: "Saved DTC product" }] });
  expect(recipe.promotions).toEqual([{ id: "promo-1", channel: "dtc", title: "Saved DTC promotion" }]);
  expect(openCommunity(community.workspace, community.state, "dtc").availableTags).toEqual(["QA tag"]);
});

it("serves only real promotions from the DTC Campaign editor", async () => {
  const url = new URL("http://localhost/api/admin/campaigns/editor?channel=dtc");
  const request = { method: "GET", headers: {} } as IncomingMessage;
  const open = async () => {
    const response = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
    await handleAdminCampaignsApi(request, response as unknown as ServerResponse, url.pathname, url);
    expect(response.writeHead.mock.lastCall?.[0]).toBe(200);
    return JSON.parse(response.end.mock.lastCall?.[0]);
  };

  const empty = database();
  expect((await open()).promotions).toEqual([]);
  expect(empty.writes).toEqual([]);

  const promotions = [{ id: "saved-1", title: "Saved storefront promotion" }];
  const saved = database({ hommio_store_promotion: promotions.map(row => ({ ...row, channel: "dtc" })) });
  expect((await open()).promotions).toEqual(promotions);
  expect(saved.filters).toContainEqual(["hommio_store_promotion", "customer_id", 51]);
  expect(saved.writes).toEqual([]);
});
