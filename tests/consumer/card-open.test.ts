import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { beforeEach, expect, it, vi } from "vitest";
import { handleConsumerCards } from "../../src/api/consumer-cards.js";

const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: () => ({ rpc, from }) }));
vi.mock("../../src/api/registered-card.js", () => ({
  cardContext: async () => ({ customer_id: 824, sn: "QA-CARD", channel: "dtc" }),
}));

const eventId = "429cecfd-7af7-4436-97ea-f6eff938ab84";
async function openCard() {
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ id: eventId, name: "open_card" }))]), {
    method: "POST", headers: { "content-type": "application/json" },
  }) as unknown as IncomingMessage;
  const res = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
  await handleConsumerCards(req, res as unknown as ServerResponse,
    new URL("https://test.example/api/consumer/cards/QA-CARD/events"));
  return res.writeHead.mock.calls[0]?.[0];
}

beforeEach(() => { rpc.mockReset(); from.mockReset(); });

it("uses the database clock and actual card owner for opening events", async () => {
  rpc.mockResolvedValue({ error: null });
  expect(await openCard()).toBe(200);
  expect(rpc).toHaveBeenCalledExactlyOnceWith("hommio_record_card_open", {
    p_customer: 824, p_sn: "QA-CARD", p_event: eventId,
  });
  expect(from).not.toHaveBeenCalled();
});

it("retains existing open tracking before the database migration is installed", async () => {
  rpc.mockResolvedValue({ error: { code: "PGRST202" } });
  const upsert = vi.fn().mockResolvedValue({ error: null });
  from.mockReturnValue({ upsert });
  expect(await openCard()).toBe(200);
  expect(from).toHaveBeenCalledWith("hommio_event");
  expect(upsert).toHaveBeenCalledWith(
    expect.objectContaining({ id: eventId, name: "open_card", sn: "QA-CARD", customer_id: 824 }),
    { onConflict: "id", ignoreDuplicates: true },
  );
});
