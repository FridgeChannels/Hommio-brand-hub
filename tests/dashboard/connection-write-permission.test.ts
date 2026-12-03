import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { expect, it, vi } from "vitest";
import { handleAdminConnectionsApi } from "../../src/api/admin-connections.js";
import { getCurrentCustomer } from "../../src/lib/auth/getCurrentCustomer.js";
import { saveTokiConnection } from "../../src/api/brand-store.js";

vi.mock("../../src/lib/auth/getCurrentCustomer.js", () => ({ getCurrentCustomer: vi.fn() }));
vi.mock("../../src/api/membership-premises.js", () => ({ bindMembershipPremises: vi.fn() }));
vi.mock("../../src/api/brand-store.js", () => ({ saveTokiConnection: vi.fn() }));

it.each([2, 3])("keeps connection settings read-only for account status %i", async status => {
  vi.mocked(getCurrentCustomer).mockResolvedValue({ customer: { id: 824, status } } as never);
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({action:"disconnect-toki"}))]), { method: "POST" });
  const res = { writeHead: vi.fn(), end: vi.fn(), setHeader: vi.fn() };
  await handleAdminConnectionsApi(req as IncomingMessage, res as unknown as ServerResponse, "/api/admin/connections");
  expect(res.writeHead.mock.calls[0][0]).toBeGreaterThanOrEqual(400);
  expect(saveTokiConnection).not.toHaveBeenCalled();
});
