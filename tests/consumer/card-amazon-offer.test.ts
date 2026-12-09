import type { IncomingMessage, ServerResponse } from "node:http";
import { expect, it, vi } from "vitest";
import { handleConsumerCards } from "../../src/api/consumer-cards.js";

const { getDatabase } = vi.hoisted(() => ({ getDatabase: vi.fn() }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: getDatabase }));

it("serves the correct synchronized Amazon seller link on the registered card and disables it when unavailable", async () => {
  const sellerUrl = "https://www.amazon.com/dp/B012345678?smid=SELLER824";
  let active = true;
  const rpc = vi.fn((name: string) => {
    switch (name) {
      case "hommio_card_home_read":
        return { error: { code: "PGRST202" } };
      case "hommio_card_program_context":
        return { maybeSingle: async () => ({ data: { customer_id: 824, channel: "amazon", sn: "TEST-AMAZON" } }) };
      case "hommio_storefront_home":
        return {
          data: {
            brand: "QA Brand", channel: "amazon",
            banners: [{ destinationType: "product", productId: "product", url: sellerUrl, imageUrl: "https://images.example/banner.webp" }],
            products: [{ id: "product", title: "Bar", url: sellerUrl }],
          },
        };
      case "hommio_for_you_presentation":
        return { data: { amazonOffers: { [sellerUrl]: active } } };
      default: throw new Error("Unexpected RPC " + name);
    }
  });
  const empty = { data: [], error: null };
  const chain = { select: () => chain, eq: () => chain, maybeSingle: async () => empty };
  getDatabase.mockReturnValue({ rpc, from: () => chain });
  const req = { method: "GET", headers: {} } as IncomingMessage;
  const res = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
  const read = async () => {
    await handleConsumerCards(req, res as unknown as ServerResponse, new URL("https://fixture/api/consumer/cards/TEST-AMAZON"));
    expect(res.writeHead.mock.lastCall?.[0]).toBe(200);
    return JSON.parse(res.end.mock.lastCall![0]);
  };
  expect(await read()).toMatchObject({
    outboundPolicy: 1, banners: [{ url: sellerUrl }], products: [{ url: sellerUrl }],
  });
  expect(rpc).toHaveBeenCalledWith("hommio_for_you_presentation", { p_customer: 824, p_channel: "amazon" });
  active = false;
  expect(await read()).toMatchObject({ banners: [{ url: null }], products: [{ url: null }] });
});
