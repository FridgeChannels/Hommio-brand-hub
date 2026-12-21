import type { IncomingMessage, ServerResponse } from "node:http";
import { beforeEach, describe, expect, it, vi } from "vitest";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("../../src/clients/supabase.client.js", () => ({
  getSupabase: () => ({ rpc }),
}));
import { serveCardCommunity } from "../../src/api/card-community.js";
vi.mock("../../src/api/card-outbound.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../../src/api/card-outbound.js")>();
  return {
    ...real,
    cardOutbound: vi.fn(async () => real.outboundResolver({
      dtcTag: "utm_source=community&private=skip",
      shopOrigins: ["https://store.test"],
    })),
  };
});

async function call(method: "GET" | "POST", body?: unknown) {
  const writeHead = vi.fn(),
    end = vi.fn();
  const card = { sn: "TEST-1", customer_id: 31, channel: "dtc" as const, brand: "Registered QA", box_id: "box" };
  await serveCardCommunity(
    { method } as IncomingMessage,
    { writeHead, end } as unknown as ServerResponse,
    card,
    body,
  );
  return {
    status: writeHead.mock.calls[0]![0],
    body: JSON.parse(end.mock.calls[0]![0]),
  };
}
const postId = "00000000-0000-4000-8000-000000000001";
describe("registered community feed and saves", () => {
  beforeEach(() => rpc.mockReset());
  it("projects only public fields and preserves the matched product and tracked URL", async () => {
    rpc.mockImplementation((name: string) => Promise.resolve(name === "hommio_for_you_presentation" ? {
      data: { appearance: { name: "Current QA" }, dtcTag: "utm_source=community&private=skip", shopOrigins: ["https://store.test"] },
    } : {
      data: {
        posts: [
          {
            id: postId,
            customer_id: 31,
            channel: "dtc",
            title: "  Pantry pairings  ",
            source: "instagram",
            author: "Kitchen",
            author_display_name: "  Test Kitchen  ",
            author_avatar_url: "https://scontent.cdninstagram.com/avatar.png",
            body: "Oats",
            topics: [" Breakfast "],
            saved: true,
            image_url: null,
            source_url: "http://invalid",
            rating: null,
            posted_at: null,
            product_id: "item",
            product_title: "Lemon",
            product_price: "USD 12",
            product_image: "https://store.test/image.webp",
            product_url: "https://store.test/lemon",
          },
        ],
      },
    }));
    const response = await call("GET");
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ sn: "TEST-1", brand: "Current QA", channel: "dtc", outboundPolicy: 1 });
    expect(response.body).not.toHaveProperty("customer_id");
    expect(rpc).toHaveBeenCalledWith("hommio_card_community", {
      p_sn: "TEST-1",
    });
    expect(response.body.posts[0]).toMatchObject({
      id: postId,
      title: "Pantry pairings",
      author: "Kitchen",
      authorDisplayName: "Test Kitchen",
      authorAvatarUrl: "https://scontent.cdninstagram.com/avatar.png",
      tags: ["Breakfast"],
      saved: true,
      original: null,
      product: {
        id: "item",
        title: "Lemon",
        url: "https://store.test/lemon?utm_source=community",
        imageUrl: "https://store.test/image.webp",
        price: "USD 12",
      },
    });
    expect(response.body.posts[0]).not.toHaveProperty("customer_id");
  });
  it("sets an explicit state for this SN, and rejects missing or inaccessible posts", async () => {
    expect((await call("POST", { postId, saved: "false" })).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
    rpc
      .mockResolvedValueOnce({ data: false })
      .mockResolvedValueOnce({ data: null });
    expect(await call("POST", { postId, saved: false })).toEqual({
      status: 200,
      body: { postId, saved: false },
    });
    expect(rpc).toHaveBeenCalledWith("hommio_set_community_save", {
      p_sn: "TEST-1",
      p_post: postId,
      p_saved: false,
    });
    expect((await call("POST", { postId, saved: true })).status).toBe(404);
  });
});

it("uses the operation ID and the committed shared-card state for isolated bookmark changes",async()=>{
  vi.stubEnv("NODE_ENV","development");
  vi.stubEnv("SUPABASE_URL","http://127.0.0.1:58531");
  vi.stubEnv("HOMMIO_CONSUMER_ORIGIN","http://127.0.0.1:5173");
  try {
    const operationId="00000000-0000-4000-8000-000000000099";
    rpc.mockResolvedValue({data:{saved:false,changed:false,replayed:true},error:null});
    expect(await call("POST",{postId,saved:true,operationId})).toEqual({status:200,body:{postId,saved:false}});
    expect(rpc).toHaveBeenLastCalledWith("hommio_demo_community_save",{p_sn:"TEST-1",p_post:postId,p_saved:true,p_operation:operationId});
    rpc.mockResolvedValue({data:{conflict:true},error:null});
    expect((await call("POST",{postId,saved:false,operationId})).status).toBe(409);
    expect((await call("POST",{postId,saved:true,operationId:"invalid"})).status).toBe(400);
  }finally{vi.unstubAllEnvs();}
});
