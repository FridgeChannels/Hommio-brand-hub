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
async function postEvent(name = "open_card", properties?: Record<string, unknown>) {
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ id: eventId, name, properties }))]), {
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
  expect(await postEvent()).toBe(200);
  expect(rpc).toHaveBeenCalledExactlyOnceWith("hommio_record_card_open", {
    p_customer: 824, p_sn: "QA-CARD", p_event: eventId,
  });
  expect(from).not.toHaveBeenCalled();
});

it("retains existing open tracking before the database migration is installed", async () => {
  rpc.mockResolvedValue({ error: { code: "PGRST202" } });
  const upsert = vi.fn().mockResolvedValue({ error: null });
  from.mockReturnValue({ upsert });
  expect(await postEvent()).toBe(200);
  expect(from).toHaveBeenCalledWith("hommio_event");
  expect(upsert).toHaveBeenCalledWith(
    expect.objectContaining({ id: eventId, name: "open_card", sn: "QA-CARD", customer_id: 824 }),
    { onConflict: "id", ignoreDuplicates: true },
  );
});

const productId = "d92e048e-b9db-4562-8bac-c84fbe77d34e";

it("records a DTC impression only for a product currently featured by the registered card's brand", async () => {
  const placement = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), or: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValueOnce({ data: { product_id: productId }, error: null })
      .mockResolvedValueOnce({ data: null, error: null }),
  };
  const upsert = vi.fn().mockResolvedValue({ error: null });
  from.mockImplementation(table => table === "hommio_product_list_item" ? placement : { upsert });

  expect(await postEvent("product_impression", { product_id: productId, customer_id: 99, sample: true })).toBe(200);
  expect(from).toHaveBeenCalledWith("hommio_product_list_item");
  expect(placement.eq).toHaveBeenCalledWith("customer_id", 824);
  expect(placement.eq).toHaveBeenCalledWith("channel", "dtc");
  expect(placement.eq).toHaveBeenCalledWith("product_id", productId);
  expect(upsert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    id: eventId, sn: "QA-CARD", customer_id: 824, channel: "dtc", name: "product_impression",
    properties: { source: "registered_card", product_id: productId },
  }), { onConflict: "id", ignoreDuplicates: true });

  expect(await postEvent("product_impression", { product_id: productId })).toBe(404);
  expect(upsert).toHaveBeenCalledTimes(1);
});

it("does not query or record a DTC impression without a valid product identifier", async () => {
  expect(await postEvent("product_impression", { product_id: "unfinished" })).toBe(400);
  expect(from).not.toHaveBeenCalled();
});

it.each(["community_impression","community_content_click"])("validates %s against the registered card's visible feed", async name => {
  const feed = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValueOnce({ data: { id: productId } }).mockResolvedValue({ data: null }),
  };
  const upsert = vi.fn().mockResolvedValue({error:null});
  from.mockImplementation(table => table === "hommio_visible_community_post" ? feed : {upsert});
  expect(await postEvent(name,{post_id:"invalid"})).toBe(400);
  expect(await postEvent(name,{post_id:productId,customer_id:99, product_id:productId,query:"ignored"})).toBe(200);
  expect(feed.eq).toHaveBeenCalledWith("customer_id",824);
  expect(feed.eq).toHaveBeenCalledWith("channel","dtc");
  expect(feed.eq).toHaveBeenCalledWith("id",productId);
  expect(upsert).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    id:eventId, name, sn:"QA-CARD", customer_id:824, channel:"dtc", properties:{source:"registered_card",post_id:productId}
  }), {onConflict:"id",ignoreDuplicates:true});
  expect(await postEvent(name,{post_id:productId})).toBe(404);
  expect(upsert).toHaveBeenCalledTimes(1);
});

it("checks the active Shopify collection for list impressions and preserves early clicks",async()=>{
  const upsert=vi.fn().mockResolvedValue({error:null});
  from.mockReturnValue({upsert});
  rpc.mockResolvedValue({data:[{products:[{id:productId}]}],error:null});
  expect(await postEvent("product_impression",{placement:"product_list",product_id:productId})).toBe(200);
  expect(rpc).toHaveBeenCalledWith("hommio_read_for_you_collection_groups",{p_customer:824});
  rpc.mockResolvedValue({data:[{products:[]}],error:null});
  expect(await postEvent("product_impression",{placement:"product_list",product_id:productId})).toBe(404);
  expect(await postEvent("recommendation_click",{product_id:productId,quick_click:true})).toBe(200);
  expect(upsert.mock.calls.at(-1)?.[0].properties.quick_click).toBe(true);
});
