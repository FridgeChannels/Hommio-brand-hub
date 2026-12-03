import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthError } from "../../src/lib/auth/errors.js";

const state = vi.hoisted(() => ({
  requireCurrentCustomer: vi.fn(),
  readWalletSettings: vi.fn(),
  saveWalletSettings: vi.fn(),
}));
vi.mock("../../src/api/tenant-context.js", () => ({
  requireCurrentCustomer: state.requireCurrentCustomer,
  getRequestCustomerId: vi.fn(),
}));
vi.mock("../../src/repositories/wallet-settings.repo.js", () => ({
  readWalletSettings: state.readWalletSettings,
  saveWalletSettings: state.saveWalletSettings,
}));
import { handleAdminCouponsApi } from "../../src/api/admin-coupons.js";

const path = "/api/admin/coupons/wallet-settings";
async function call(method: string, body?: Record<string, unknown>) {
  const req = Object.assign(
    Readable.from(body ? [Buffer.from(JSON.stringify(body))] : []),
    { method },
  );
  const response = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
  await handleAdminCouponsApi(
    req as IncomingMessage,
    response as unknown as ServerResponse,
    path,
    new URL(path, "https://unit.test"),
  );
  return {
    status: response.writeHead.mock.calls[0][0],
    body: JSON.parse(response.end.mock.calls[0][0]),
  };
}

describe("authenticated DTC wallet settings", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    state.requireCurrentCustomer.mockResolvedValue({
      customer: { id: 824, status: 1 },
    });
  });
  it("uses the authenticated customer even if the body contains another tenant", async () => {
    state.saveWalletSettings.mockResolvedValue({
      logoUrl: null,
      shopUrl: "https://brand.test/",
    });
    const settings = {
      logoUrl: null,
      shopUrl: "https://brand.test/",
      customerId: 999,
    };
    expect((await call("PUT", settings)).status).toBe(200);
    expect(state.saveWalletSettings).toHaveBeenCalledWith(824, settings);
    state.readWalletSettings.mockResolvedValue(settings);
    expect((await call("GET")).body).toMatchObject({
      canEdit: true,
      shopUrl: "https://brand.test/",
    });
    expect(state.readWalletSettings).toHaveBeenCalledWith(824);
  });
  it("blocks anonymous access and preserves read-only access", async () => {
    state.requireCurrentCustomer.mockRejectedValueOnce(
      new AuthError("Unauthorized"),
    );
    expect((await call("GET")).status).toBe(401);
    state.requireCurrentCustomer.mockResolvedValue({
      customer: { id: 830, status: 2 },
    });
    state.readWalletSettings.mockResolvedValue({
      logoUrl: null,
      shopUrl: null,
    });
    expect((await call("GET")).body.canEdit).toBe(false);
    expect((await call("PUT", {})).status).toBe(403);
    expect(state.saveWalletSettings).not.toHaveBeenCalled();
  });
});
