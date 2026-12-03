import type { IncomingMessage, ServerResponse } from "node:http";
import { beforeEach, expect, it, vi } from "vitest";
import { handleConsumerCards } from "../../src/api/consumer-cards.js";

const { rpc, cardContext } = vi.hoisted(() => ({ rpc: vi.fn(), cardContext: vi.fn() }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: () => ({ rpc }) }));
vi.mock("../../src/api/registered-card.js", () => ({ cardContext }));

beforeEach(() => {
  rpc.mockReset();
  cardContext.mockReset();
});

async function read() {
  const res = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
  await handleConsumerCards(
    { method: "GET", headers: {} } as IncomingMessage,
    res as unknown as ServerResponse,
    new URL("https://test.example/api/consumer/cards/QA-EARN/earn-surveys"),
  );
  return { status: res.writeHead.mock.calls[0]?.[0], body: JSON.parse(res.end.mock.calls[0]?.[0]) };
}

it("returns registered DTC surveys in one database request", async () => {
  const surveys = [{ id: "qa-survey", title: "Coffee", questions: [], points: 10 }];
  rpc.mockResolvedValue({ data: { surveys }, error: null });
  cardContext.mockResolvedValue({ channel: "dtc" });
  expect(await read()).toEqual({ status: 200, body: { surveys } });
  expect(rpc).toHaveBeenCalledExactlyOnceWith("hommio_card_earn_page", { p_sn: "QA-EARN" });
  expect(cardContext).not.toHaveBeenCalled();
});

it("treats an unknown or non-DTC card as unavailable", async () => {
  rpc.mockResolvedValue({ data: null, error: null });
  expect((await read()).status).toBe(404);
  expect(cardContext).not.toHaveBeenCalled();
});

it("keeps the former read contract during a staggered upgrade", async () => {
  rpc.mockResolvedValueOnce({ data: null, error: { code: "PGRST202" } });
  rpc.mockResolvedValueOnce({ data: [], error: null });
  cardContext.mockResolvedValue({ channel: "dtc" });
  expect(await read()).toEqual({ status: 200, body: { surveys: [] } });
});
