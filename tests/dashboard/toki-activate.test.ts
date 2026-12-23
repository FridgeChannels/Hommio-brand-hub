import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { expect, it, vi } from "vitest";
import { handleAdminConnectionsApi } from "../../src/api/admin-connections.js";
import { TokiCatalogShopError } from "../../src/integrations/toki-client.js";

const mock = vi.hoisted(() => ({ discover:vi.fn(),
  catalog: vi.fn(), probe: vi.fn(), rpc: vi.fn(), loadTokiStatus: vi.fn(),
  bindMembershipPremises: vi.fn(async (workspace: { shopifyConnected: boolean }) => {
    workspace.shopifyConnected = true;
  }),
}));
vi.mock("../../src/services/toki-rewards.js",()=>({fillTokiRewards:mock.discover}));
vi.mock("../../src/api/tenant-context.js", () => ({ getRequestCustomerId: async () => 71, assertRequestCanWriteConfig: async () => {} }));
vi.mock("../../src/api/membership-premises.js", () => ({
  bindMembershipPremises: mock.bindMembershipPremises,
  loadTokiStatus: mock.loadTokiStatus,
}));
vi.mock("../../src/repositories/customer-shopify-config.repo.js", () => ({
  getShopifyConfigByCustomerId: async () => ({ shop_domain: "tea.myshopify.com" }),
}));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: () => ({ rpc: mock.rpc }) }));
vi.mock("../../src/integrations/toki-client.js", async original => ({
  ...await original<typeof import("../../src/integrations/toki-client.js")>(),
  probeToki: mock.probe, readTokiRedemptionCatalog: mock.catalog,
}));
async function activate() {
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ action: "connect-toki", apiKey: "sample" }))]), {
    method: "POST", headers: {},
  });
  const res = { writeHead: vi.fn(), end: vi.fn(), setHeader: vi.fn() };
  await handleAdminConnectionsApi(req as unknown as IncomingMessage, res as unknown as ServerResponse, "/api/admin/connections");
  return { status: res.writeHead.mock.calls[0]?.[0], body: JSON.parse(res.end.mock.calls[0]?.[0]) };
}

it("confirms same-store catalog access before locking the program and saves a complete priced snapshot", async () => {
  mock.rpc.mockReset().mockResolvedValue({ error: null });
  mock.probe.mockResolvedValue({ ok: true, activityIds: ["activity-1"] });
  mock.catalog.mockRejectedValueOnce(new TokiCatalogShopError("Shop mismatch."));
  expect(await activate()).toMatchObject({ status: 409 });
  expect(mock.rpc).not.toHaveBeenCalled();
  expect(mock.discover).not.toHaveBeenCalled();
  mock.catalog.mockResolvedValueOnce({ shopId: "toki-shop", storefrontUrl: "https://tea.example", walletPublished: true,
    entries: [{ id: "r1", title: "Tea", points: 120 }] });
  expect(await activate()).toMatchObject({ status: 200, body: { toki: { connected: true } } });
  expect(mock.discover).toHaveBeenCalledExactlyOnceWith(71,"tea.myshopify.com");
  expect(mock.rpc).toHaveBeenCalledExactlyOnceWith("hommio_activate_toki_catalog", expect.objectContaining({
    p_customer: 71, p_shop: "tea.myshopify.com", p_toki_shop_id: "toki-shop", p_entries: [{ id: "r1", title: "Tea", points: 120 }],
  }));
});

it("reads the saved Toki connection without loading activation prerequisites", async () => {
  mock.bindMembershipPremises.mockClear();
  mock.loadTokiStatus.mockImplementationOnce(async (workspace: { console: { tokiConnected: boolean } }) => {
    workspace.console.tokiConnected = true;
  });
  const req = { method: "GET", headers: {} };
  const res = { writeHead: vi.fn(), end: vi.fn(), setHeader: vi.fn() };
  await handleAdminConnectionsApi(req as unknown as IncomingMessage, res as unknown as ServerResponse, "/api/admin/connections");
  expect(res.writeHead.mock.calls[0]?.[0]).toBe(200);
  expect(JSON.parse(res.end.mock.calls[0]?.[0])).toMatchObject({ toki: { connected: true, error: null } });
  expect(mock.loadTokiStatus).toHaveBeenCalledExactlyOnceWith(expect.anything(), 71);
  expect(mock.bindMembershipPremises).not.toHaveBeenCalled();
});

it("disconnects only the authenticated store and reports a failed switch without claiming success", async () => {
  const disconnect = async (headers: Record<string,string>) => {
    const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ action:"disconnect-toki", customerId:999 }))]), {
      method:"POST", headers,
    });
    const res = { writeHead:vi.fn(),end:vi.fn(),setHeader:vi.fn() };
    await handleAdminConnectionsApi(req as IncomingMessage, res as unknown as ServerResponse, "/api/admin/connections");
    return { status:res.writeHead.mock.calls[0][0],body:JSON.parse(res.end.mock.calls[0][0]) };
  };
  const headers = {"content-type":"application/json"};
  mock.rpc.mockReset().mockResolvedValueOnce({error:{message:"private error"}}).mockResolvedValue({error:null});
  expect((await disconnect({...headers,"sec-fetch-site":"cross-site"})).status).toBe(403);
  expect(mock.rpc).not.toHaveBeenCalled();
  const failed = await disconnect(headers);
  expect(failed.status).toBe(503);
  expect(JSON.stringify(failed)).not.toContain("private error");
  expect(await disconnect(headers)).toMatchObject({status:200,body:{toki:{connected:false}}});
  expect(mock.rpc).toHaveBeenLastCalledWith("hommio_disconnect_toki",{p_customer:71});
});
