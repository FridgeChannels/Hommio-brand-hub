import type { IncomingMessage, ServerResponse } from "node:http";
import { beforeEach, expect, it, vi } from "vitest";
import { handleConsumerCards } from "../../src/api/consumer-cards.js";

const { rpc, cardContext } = vi.hoisted(() => ({ rpc: vi.fn(), cardContext: vi.fn() }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: () => ({ rpc }) }));
vi.mock("../../src/api/registered-card.js", () => ({ cardContext }));

vi.mock("../../src/api/card-outbound.js", async importOriginal => ({...await importOriginal<object>(),cardOutbound:async()=>()=>null}));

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

it("shows a personal sign-in requirement for a Toki earning survey on a shared card", async () => {
  rpc.mockResolvedValueOnce({data:{toki:true},error:null});
  rpc.mockResolvedValueOnce({data:[{title:"Tea",points:7,requiresLogin:true}],error:null});
  expect(await read()).toEqual({status:200,body:{surveys:[{title:"Tea",points:7,requiresLogin:true}]}});
  expect(rpc).toHaveBeenLastCalledWith("hommio_toki_earn_surveys", {
    p_sn:"QA-EARN",p_id:null,p_hash:null,p_tier:null,
  });
});

it("serves member-targeted banners using the current session, and generic banners to guests",async()=>{
  cardContext.mockResolvedValue({sn:"QA-EARN",channel:"dtc",toki:true,tier_targeted:true,customer_id:1});
  rpc.mockResolvedValue({data:{brand:"QA",channel:"dtc",banners:[],products:[]},error:null});
  const res = {setHeader:vi.fn(), writeHead:vi.fn(),end:vi.fn()};
  await handleConsumerCards({method:"GET",headers:{}} as IncomingMessage,res as unknown as ServerResponse,
    new URL("https://test.example/api/consumer/cards/QA-EARN"));
  expect(res.writeHead.mock.calls[0]?.[0]).toBe(200);
  expect(rpc).toHaveBeenCalledWith("hommio_toki_storefront_home",{p_sn:"QA-EARN",p_hash:null,p_tier:null});
});
