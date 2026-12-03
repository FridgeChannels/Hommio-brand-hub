import type { IncomingMessage, ServerResponse } from "node:http";
import { expect, it, vi } from "vitest";
import { handleConsumerCards } from "../../src/api/consumer-cards.js";

const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: () => ({ rpc, from }) }));
vi.mock("../../src/api/registered-card.js", () => ({
  cardContext: async () => ({ customer_id: 824, sn: "QA-CARD", channel: "dtc" }),
}));
vi.mock("../../src/api/card-outbound.js", () => ({
  cardOutbound: async () => (url: unknown) => url,
  publicUrl: (url: unknown) => url,
}));

it("returns authoritative shopping items during a staggered recommendations rollout", async () => {
  const item = { id: "item", label: "coffee", purchased: false, revision: 1 };
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    order: vi.fn(),
  };
  query.order.mockReturnValueOnce(query).mockResolvedValueOnce({ data: [item] });
  from.mockReturnValue(query);
  rpc.mockResolvedValue({ data: null, error: { code: "PGRST202" } });
  const res = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
  await handleConsumerCards(
    { method: "GET" } as IncomingMessage,
    res as unknown as ServerResponse,
    new URL("https://test.example/api/consumer/cards/QA-CARD/shopping"),
  );
  expect(res.writeHead.mock.calls[0]?.[0]).toBe(200);
  expect(JSON.parse(res.end.mock.calls[0]?.[0])).toEqual({ items: [item], recommendations: [] });
});
