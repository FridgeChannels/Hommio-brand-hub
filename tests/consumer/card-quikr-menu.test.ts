import type { IncomingMessage, ServerResponse } from "node:http";
import { expect, it, vi } from "vitest";
import { handleConsumerCards } from "../../src/api/consumer-cards.js";

const { rpc, cardContext } = vi.hoisted(() => ({ rpc: vi.fn(), cardContext: vi.fn() }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: () => ({ rpc }) }));
vi.mock("../../src/api/registered-card.js", () => ({ cardContext }));

async function read(channel: string | null) {
  cardContext.mockResolvedValue(channel && { channel, brand: "Test brand" });
  rpc.mockImplementation(async (name: string) => name === "hommio_card_quikr_menu" ? {error: {code: "PGRST202"}} : { data: [{ shortcut: "support", title: "Contact us", url: "https://example.com/help" }] });
  const res = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
  await handleConsumerCards({ method: "GET", headers: {} } as IncomingMessage, res as unknown as ServerResponse,
    new URL("https://test.example/api/consumer/cards/QA-MENU/quikr?view=menu"));
  return { status: res.writeHead.mock.calls[0][0], body: JSON.parse(res.end.mock.calls[0][0]) };
}

it.each(["dtc", "amazon"])("returns the registered %s menu without exposing unresolved URLs", async channel => {
  const { status, body } = await read(channel);
  expect(status).toBe(200);
  expect(body).toMatchObject({ sn: "QA-MENU", channel, brand: "Test brand" });
  expect(body.shortcuts).toContainEqual({ id: "support", label: "Contact us" });
  expect(body.shortcuts.some((item: { id: string }) => item.id === "coupons")).toBe(channel === "dtc");
  expect(body.shortcuts.every((item: object) => !("url" in item))).toBe(true);
});
it("rejects an unregistered card even if the menu read returns rows", async () => {
  expect((await read(null)).status).toBe(404);
});

it("uses one registered-card read on upgraded databases", async () => {
  rpc.mockReset().mockResolvedValue({data:{brand:"One",channel:"dtc",communityAvailable:false,rows:[{shortcut:"products",title:"Find food"}]}});
  cardContext.mockClear();
  const res = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
  await handleConsumerCards({ method:"GET", headers:{} } as IncomingMessage, res as unknown as ServerResponse,
    new URL("https://test.example/api/consumer/cards/QA-MENU/quikr?view=menu"));
  expect(cardContext).not.toHaveBeenCalled();
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(JSON.parse(res.end.mock.calls[0][0]).communityAvailable).toBe(false);
  expect(JSON.parse(res.end.mock.calls[0][0]).shortcuts[0].label).toBe("Find food");
});

async function readVoiceCapability(customerId: number | null) {
  cardContext.mockResolvedValue(customerId && { customer_id: customerId, channel: "dtc" });
  const res = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
  await handleConsumerCards({ method: "GET", headers: {} } as IncomingMessage, res as unknown as ServerResponse,
    new URL("https://test.example/api/consumer/cards/QA-VOICE/quikr?view=voice"));
  return { status: res.writeHead.mock.calls[0][0], body: JSON.parse(res.end.mock.calls[0][0]) };
}

it("enables recording for every registered brand with a Groq key, even with a legacy list", async () => {
  vi.stubEnv("OPENROUTER_API_KEY", "test-key");
  vi.stubEnv("QUIKR_VOICE_BRANDS", "824");
  try {
    for (const customerId of [824, 826]) {
      expect(await readVoiceCapability(customerId)).toEqual({ status: 200, body: { enabled: true } });
    }
    expect((await readVoiceCapability(null)).status).toBe(404);
    vi.stubEnv("OPENROUTER_API_KEY", "");
    expect(await readVoiceCapability(826)).toEqual({ status: 200, body: { enabled: false } });
  } finally { vi.unstubAllEnvs(); }
});
