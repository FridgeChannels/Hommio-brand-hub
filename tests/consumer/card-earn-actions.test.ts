import type { IncomingMessage, ServerResponse } from "node:http";
import { beforeEach, expect, it, vi } from "vitest";
import { handleConsumerCards } from "../../src/api/consumer-cards.js";

const { rpc, currentTokiMember } = vi.hoisted(() => ({ rpc: vi.fn(), currentTokiMember: vi.fn() }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: () => ({ rpc }) }));
vi.mock("../../src/api/card-loyalty.js", async original => ({
  ...await original<object>(), currentTokiMember,
}));

beforeEach(() => {
  rpc.mockReset();
  currentTokiMember.mockReset();
});

async function read(headers = {}) {
  const res = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
  const handled = await handleConsumerCards({ method: "GET", headers } as IncomingMessage,
    res as unknown as ServerResponse,
    new URL("https://test.example/api/consumer/cards/qa-earn/earn-actions?shopper=untrusted"));
  expect(handled).toBe(true);
  expect(res.setHeader).toHaveBeenCalledWith("Cache-Control", "private, no-store");
  return { status: res.writeHead.mock.calls[0]?.[0], body: JSON.parse(res.end.mock.calls[0]?.[0]) };
}

it("reads Hommio progress in one database request without a provider call", async () => {
  const model = { provider: "hommio", state: "ready", tasks: [{ key: "monthly_nfc_goal", points: 5, state: "available", progress: 3, target: 4 }] };
  rpc.mockResolvedValue({ data: model });
  expect(await read()).toEqual({ status: 200, body: model });
  expect(rpc).toHaveBeenCalledExactlyOnceWith("hommio_card_earn_actions", { p_sn: "QA-EARN", p_hash: null, p_shopper: null });
  expect(currentTokiMember).not.toHaveBeenCalled();
});

it("supplies only the verified Toki shopper for personal progress", async () => {
  rpc.mockResolvedValueOnce({ data: { provider: "toki", state: "verify_member", customer: 42, tasks: [] } });
  const model = { provider: "toki", state: "ready", tasks: [{ key: "open_card", state: "pending", points: 2 }] };
  rpc.mockResolvedValueOnce({ data: model });
  currentTokiMember.mockResolvedValue({ state: "member", shopper: "123" });
  expect(await read({ cookie: "hommio_session_QA-EARN=signed-session" })).toEqual({ status: 200, body: model });
  expect(currentTokiMember).toHaveBeenCalledWith(expect.anything(), { sn: "QA-EARN", customer_id: 42 });
  expect(rpc).toHaveBeenLastCalledWith("hommio_member_earn_actions", { p_sn: "QA-EARN", p_hash: expect.stringMatching(/^[a-f0-9]{64}$/), p_shopper: "123" });
});

it("keeps a chosen Toki program unavailable when verification fails", async () => {
  rpc.mockResolvedValue({ data: { provider: "toki", state: "verify_member", customer: 42, tasks: [] } });
  currentTokiMember.mockRejectedValue(new Error("Provider unreachable"));
  expect(await read({ cookie: "hommio_session_QA-EARN=signed-session" })).toEqual({
    status: 200, body: { provider: "toki", state: "unavailable", tasks: [] },
  });
});

it("rejects cards that cannot use Earn points", async () => {
  rpc.mockResolvedValue({ data: null });
  expect((await read()).status).toBe(404);
});
