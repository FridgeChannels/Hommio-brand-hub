import type { IncomingMessage, ServerResponse } from "node:http";
import { expect, it, vi } from "vitest";
import { handleBrandConsoleApi } from "../../src/api/brand-console.js";
const { identity } = vi.hoisted(() => ({ identity: vi.fn(async () => 32) }));
vi.mock("../../src/api/tenant-context.js", () => ({ getRequestCustomerId: identity }));
vi.mock("../../src/api/membership-premises.js", () => ({
  loadTokiStatus: async (workspace: {console: {tokiConnected: boolean}}, id: number) => { workspace.console.tokiConnected = id === 32; },
}));
it("reads the signed-in brand's actual Toki state for Membership", async () => {
  const read = async () => {
    const res = { writeHead: vi.fn(), end: vi.fn() };
    await handleBrandConsoleApi({method:"GET",url:"/api/brand-console?view=membership&channel=dtc"} as IncomingMessage, res as unknown as ServerResponse, "/api/brand-console");
    return JSON.parse(res.end.mock.calls[0][0]);
  };
  expect((await read()).membership.source).toBe("toki");
  identity.mockResolvedValueOnce(33);
  expect((await read()).membership.consumer).toBeNull();
});
