import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { beforeEach, expect, it, vi } from "vitest";
import { handleConsumerCards } from "../../src/api/consumer-cards.js";

const { rpc, from, cardContext } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn(), cardContext: vi.fn() }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: () => ({ rpc, from }) }));
vi.mock("../../src/api/registered-card.js", () => ({
  cardContext,
}));
vi.mock("../../src/api/card-outbound.js", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/api/card-outbound.js")>(),
  cardOutbound: async () => (url: unknown) => url,
}));

const item = { id: "item", label: "coffee", purchased: false, revision: 1 };
const appearance = { name: "Current QA", primaryColor: "#4FE9EB" };
const summary = { sn: "QA-CARD", brand: "Current QA", channel: "dtc", outboundPolicy: 1, appearance, items: [item], detailsDeferred: true, communityAvailable: true };

beforeEach(() => {
  rpc.mockReset();
  from.mockReset();
  cardContext.mockReset().mockResolvedValue({ customer_id: 824, sn: "QA-CARD", channel: "dtc", brand: "Registered QA" });
});

function stubItems() {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    order: vi.fn(),
  };
  query.order.mockReturnValueOnce(query).mockResolvedValueOnce({ data: [item] });
  const visible = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    limit: vi.fn().mockResolvedValue({ data: [{ id: "visible-post" }], error: null }) };
  from.mockImplementation(table => table === "hommio_visible_community_post" ? visible : query);
}

async function getShopping(search = "") {
  const res = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
  await handleConsumerCards(
    { method: "GET" } as IncomingMessage,
    res as unknown as ServerResponse,
    new URL("https://test.example/api/consumer/cards/QA-CARD/shopping" + search),
  );
  return { status: res.writeHead.mock.calls[0]?.[0], data: JSON.parse(res.end.mock.calls[0]?.[0]) };
}

it("returns authoritative shopping items during a staggered recommendations rollout", async () => {
  stubItems();
  rpc.mockImplementation((name: string) => Promise.resolve(name === "hommio_for_you_presentation"
    ? { data: { appearance }, error: null }
    : { data: null, error: { code: "PGRST202" } }));
  const result = await getShopping();
  expect(result.status).toBe(200);
  expect(result.data).toEqual({
    sn: "QA-CARD", brand: "Current QA", channel: "dtc", outboundPolicy: 1, appearance,
    items: [item], recommendations: [], communityAvailable: true,
  });
});

it("keeps the shopping summary available before the scoped RPC reaches the database", async () => {
  stubItems();
  rpc.mockImplementation((name: string) => {
    if (name === "hommio_card_shopping_list") return Promise.resolve({ data: null, error: { code: "PGRST202" } });
    if (name === "hommio_for_you_presentation") return Promise.resolve({ data: { appearance }, error: null });
    throw Error("Unexpected RPC: " + name);
  });
  expect(await getShopping("?view=list")).toEqual({
    status: 200,
    data: summary,
  });
  expect(rpc.mock.calls).toEqual([
    ["hommio_card_shopping_list", { p_sn: "QA-CARD" }],
    ["hommio_for_you_presentation", { p_customer: 824, p_channel: "dtc" }],
  ]);
});

it("reads the saved shopping summary with one scoped database request", async () => {
  rpc.mockResolvedValue({ data: summary, error: null });
  expect(await getShopping("?view=list")).toEqual({ status: 200, data: summary });
  expect(rpc).toHaveBeenCalledExactlyOnceWith("hommio_card_shopping_list", { p_sn: "QA-CARD" });
  expect(cardContext).not.toHaveBeenCalled();
  expect(from).not.toHaveBeenCalled();
});

it("returns the registration error when the scoped read has no card", async () => {
  rpc.mockResolvedValue({ data: null, error: null });
  expect(await getShopping("?view=list")).toEqual({ status: 404, data: { error: "This card has not been registered." } });
  expect(rpc).toHaveBeenCalledExactlyOnceWith("hommio_card_shopping_list", { p_sn: "QA-CARD" });
  expect(cardContext).not.toHaveBeenCalled();
});

it("returns a refreshable conflict for a permanently stale list revision", async () => {
  rpc.mockResolvedValue({ error: { code: "PT409", message: "item_changed" } });
  const payload = JSON.stringify({ action: "remove", id: "10000000-0000-4000-8000-000000000001",
    operationId: "20000000-0000-4000-8000-000000000002", revision: 1 });
  const req = Object.assign(Readable.from([Buffer.from(payload)]), {
    method: "POST", headers: { "content-type": "application/json" },
  });
  const res = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
  await handleConsumerCards(req as IncomingMessage, res as unknown as ServerResponse,
    new URL("https://test.example/api/consumer/cards/QA-CARD/shopping"));
  expect(res.writeHead.mock.calls[0][0]).toBe(409);
  expect(JSON.parse(res.end.mock.calls[0][0])).toEqual({ error: "The list changed. Please refresh." });
});
