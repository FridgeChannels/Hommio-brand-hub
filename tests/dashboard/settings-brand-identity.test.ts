import type { IncomingMessage, ServerResponse } from "node:http";
import { createClient } from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";
import { handleGetBrandCollectConfig } from "../../src/api/brand-collect.js";

const { context, database } = vi.hoisted(() => ({ context: vi.fn(), database: vi.fn() }));
vi.mock("../../src/repositories/brand-identity.repo.js", () => ({ readConfiguredBrandName: vi.fn(async (id: number) => id === 824 ? "Configured brand" : null) }));
vi.mock("../../src/api/tenant-context.js", () => ({ getRequestBrandInfoContext: context }));
vi.mock("../../src/brand-collect/lib/supabase.js", () => ({ isSupabaseConfigured: () => true, getSupabase: database }));

const tokens: URL[] = [];
const brandRows = [
  { id: 1, customer_id: 824, magnet_id: 10, magnet_sn: "UNSUPPORTED", brand_name: "Other card" },
  { id: 2, customer_id: 92, magnet_id: 11, magnet_sn: "E2V5TQGYE8", brand_name: "Other brand" },
  { id: 3, customer_id: 824, magnet_id: 10, magnet_sn: "DA9V3EG9QG", brand_name: "Writable card" },
];

beforeEach(() => {
  tokens.length = 0;
  database.mockReturnValue(createClient("https://testing.supabase.co", "test", {
    global: { fetch: async input => {
      const url = new URL(String(input));
      tokens.push(url);
      const filter = url.searchParams;
      if (url.pathname.endsWith("/magnet")) return Response.json(filter.get("customer_id") === "eq.824" ? [{ id: 10 }] : []);
      let data = brandRows.filter(row => {
        if (filter.has("customer_id") && filter.get("customer_id") !== "eq." + row.customer_id) return false;
        if (filter.has("magnet_id") && filter.get("magnet_id") !== "in.(" + row.magnet_id + ")") return false;
        if (filter.has("magnet_sn") && !filter.get("magnet_sn")?.includes(row.magnet_sn)) return false;
        return true;
      });
      if (filter.get("limit") === "1") data = data.slice(0, 1);
      return Response.json(data);
    } },
    auth: { persistSession: false },
  }));
});

async function read(status: number, customerId = 824) {
  context.mockResolvedValue({ customerId, status, customerScopedBrandInfo: status === 3 });
  const result = { status: 0, body: null as unknown };
  const res = { setHeader: vi.fn(), writeHead(s: number) { result.status = s; }, end(body: string) { result.body = JSON.parse(body); } };
  await handleGetBrandCollectConfig({ url: "/api/config?view=brand-hub&customer_id=92" } as IncomingMessage, res as unknown as ServerResponse);
  return result;
}

it("reads only cards within the same legacy SN and current brand ownership filter used by Save", async () => {
  expect(await read(1)).toMatchObject({ status: 200, body: { brand: { brandName: "Configured brand" } } });
  expect(tokens[1].searchParams.get("magnet_sn")).toBe("in.(DA9V3EG9QG,E2V5TQGYE8)");
  expect((await read(1, 93)).body).toEqual({ brand: null });
});

it("uses the current brand's own brand-info rows for status 3 and leaves status 2 unconfigured", async () => {
  expect((await read(3)).body).toMatchObject({ brand: { brandName: "Configured brand" } });
  expect(tokens[0].searchParams.get("customer_id")).toBe("eq.824");
  tokens.length = 0;
  expect((await read(2, 5)).body).toEqual({ brand: null });
  expect(tokens).toHaveLength(0);
});
