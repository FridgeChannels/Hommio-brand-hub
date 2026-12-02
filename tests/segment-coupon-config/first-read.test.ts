import { createClient } from "@supabase/supabase-js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { expect, it, vi } from "vitest";
import { handleGetSegmentCouponConfig } from "../../src/api/segment-coupon-config.js";

const signedIn = { id: 44, status: 1, auth_user_id: "verified-user" };
const queries: URL[] = [];
const db = createClient("http://localhost:54321", "test", { global: { fetch: async input => {
  const url = new URL(String(input));
  queries.push(url);
  if (!url.pathname.endsWith("/customer")) {
    const table = url.pathname.split("/").pop();
    return Response.json(table === "customer_packages" ? { packages: { code: "other" } }
      : table === "klaviyo_segment" ? [{ segment_id: "demo", name: "Demo segment" }] : []);
  }
  return Response.json({
    ...signedIn, packages: [{ plan: { code: "other" } }],
    segments: [{ segment_id: "s1", name: "Returning customers", is_active: true }],
    configs: [], campaigns: [], bindings: [],
  });
} } });
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: () => db }));
vi.mock("../../src/lib/auth/getCurrentCustomer.js", async importActual => ({
  ...await importActual<typeof import("../../src/lib/auth/getCurrentCustomer.js")>(),
  getCurrentCustomer: async (_req: unknown, _res: unknown, lookup?: (id: string) => Promise<unknown>) =>
    ({ customer: lookup ? await lookup("verified-user") : signedIn }),
}));

it("loads saved segment rows with the verified identity in one cold read", async () => {
  const res = { writeHead: vi.fn(), end: vi.fn() };
  await handleGetSegmentCouponConfig({} as IncomingMessage, res as unknown as ServerResponse, new URL("http://localhost/api/segment-coupon-config"));
  const body = JSON.parse(res.end.mock.calls[0][0]);
  expect(body.items?.[0]?.name).toBe("Returning customers");
  expect(queries).toHaveLength(1);
  expect(queries[0].searchParams.get("auth_user_id")).toBe("eq.verified-user");
  expect(queries[0].searchParams.get("configs.discount_type")).toBe("eq.percentage");
});

it("uses the configured demo data for read-only accounts even on the first visit", async () => {
  signedIn.status = 2;
  queries.length = 0;
  try {
    const res = { writeHead: vi.fn(), end: vi.fn() };
    await handleGetSegmentCouponConfig({} as IncomingMessage, res as unknown as ServerResponse, new URL("http://localhost/api/segment-coupon-config"));
    const body = JSON.parse(res.end.mock.calls[0][0]);
    expect(body.customerId).toBe(5);
    expect(body.items.map((item: {name: string}) => item.name)).toEqual(["Demo segment"]);
    expect(queries.slice(1).every(url => url.searchParams.get("customer_id") === "eq.5")).toBe(true);
  } finally { signedIn.status = 1; }
});
