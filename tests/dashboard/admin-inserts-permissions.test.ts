import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { beforeEach, expect, it, vi } from "vitest";
import { handleAdminInsertsApi } from "../../src/api/admin-inserts.js";
import { createWorkspace } from "../../src/brand-console/workflows.js";
import { AuthError } from "../../src/lib/auth/errors.js";

const { identity, workspace } = vi.hoisted(() => ({ identity: vi.fn(), workspace: vi.fn() }));
vi.mock("../../src/api/tenant-context.js", () => ({ getRequestCustomerId: identity }));
vi.mock("../../src/api/brand-store.js", () => ({ freshWorkspace: workspace }));

beforeEach(() => {
  identity.mockReset().mockResolvedValue(824);
  workspace.mockReset().mockResolvedValue(createWorkspace());
});

async function request(path: string, method: string) {
  const req = Object.assign(Readable.from([Buffer.from("{}")]), { method, headers: {} }) as unknown as IncomingMessage;
  const res = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
  const url = new URL("http://localhost" + path + "?channel=dtc");
  const handled = await handleAdminInsertsApi(req, res as unknown as ServerResponse, url.pathname, url);
  return { handled, status: res.writeHead.mock.lastCall?.[0] };
}

it("rejects brand POST requests at the DTC fulfillment boundary before loading a workspace", async () => {
  expect(await request("/api/admin/batches", "POST")).toEqual({ handled: true, status: 403 });
  expect(await request("/api/admin/orders/quantity", "POST")).toEqual({ handled: true, status: 403 });
  expect(workspace).not.toHaveBeenCalled();
});

it("requires an authenticated brand for the DTC batch listing", async () => {
  identity.mockRejectedValueOnce(new AuthError("Unauthorized"));
  expect(await request("/api/admin/batches", "GET")).toEqual({ handled: true, status: 401 });
  expect(workspace).not.toHaveBeenCalled();
});
