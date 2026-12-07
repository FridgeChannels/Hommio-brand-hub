import type { IncomingMessage, ServerResponse } from "node:http";
import { expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  requireCurrentCustomer: vi.fn().mockResolvedValue({ customer: { id: 824, status: 1 } }),
  getRequestCustomerId: vi.fn(),
  from: vi.fn(() => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null }) }) }) })),
}));
vi.mock("../../src/api/tenant-context.js", () => state);
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: () => ({ from: state.from }) }));

import { handleAdminCouponsApi } from "../../src/api/admin-coupons.js";

it.each([["GET", ""], ["PUT", ""], ["GET", "?view=live"]])("returns 404 for obsolete wallet settings %s %s without accessing brand data", async (method, query) => {
  const path = "/api/admin/coupons/wallet-settings";
  const response = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
  await handleAdminCouponsApi({ method } as IncomingMessage, response as unknown as ServerResponse,
    path, new URL(path + query, "https://unit.test"));
  expect(response.writeHead.mock.lastCall?.[0]).toBe(404);
  expect(state.requireCurrentCustomer).not.toHaveBeenCalled();
  expect(state.getRequestCustomerId).not.toHaveBeenCalled();
  expect(state.from).not.toHaveBeenCalled();
});
