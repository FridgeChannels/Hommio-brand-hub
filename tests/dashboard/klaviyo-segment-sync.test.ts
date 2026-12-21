import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchKlaviyoSegments, fetchShopperSegments, KlaviyoRequestError } from "../../src/klaviyo/segments-api.js";
import { readCardKlaviyoSegments, refreshCardKlaviyoAfterLogin } from "../../src/api/card-klaviyo.js";
import type { IncomingMessage } from "node:http";
const { rpc, checkedAccess } = vi.hoisted(() => ({ rpc: vi.fn(), checkedAccess: vi.fn() }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: () => ({ rpc }) }));
vi.mock("../../src/klaviyo/segment-sync.js", () => ({ checkedKlaviyoAccess: checkedAccess }));
const token = { accessToken:"test-token", revision:"2026-04-15" };
const page = (data: unknown[], next: string|null = null) => Response.json({data,links:{next}});
const segment = (id: string) => ({type:"segment",id,attributes:{name:id,is_active:true,is_processing:false}});
afterEach(() => { vi.unstubAllGlobals(); rpc.mockReset(); checkedAccess.mockReset(); });
describe("Klaviyo segment evidence", () => {
  it("reads every catalog page, retains provider state and uses ID-only relations", async () => {
    const fetcher=vi.fn().mockResolvedValueOnce(page([segment("A")],"https://a.klaviyo.com/api/segments?page%5Bcursor%5D=next"))
      .mockResolvedValueOnce(page([{...segment("B"),attributes:{name:"Paused",is_active:false,is_processing:true}}]));
    vi.stubGlobal("fetch",fetcher);
    expect(await fetchKlaviyoSegments(token)).toEqual([
      {segment_id:"A",name:"A",is_active:true,is_processing:false},{segment_id:"B",name:"Paused",is_active:false,is_processing:true}]);
    expect(new Headers(fetcher.mock.calls[1][1].headers).get("Authorization")).toBe("Bearer test-token");
  });
  it("rejects partial, cyclic, and foreign-host pagination before calling the next URL", async () => {
    for (const next of ["https://elsewhere.test/","https://a.klaviyo.com/api/users","https://a.klaviyo.com/api/segments?cursor=a"]) {
      const fetcher=vi.fn().mockImplementation(async()=>page([segment("A")],next));
      vi.stubGlobal("fetch",fetcher);
      await expect(fetchKlaviyoSegments(token)).rejects.toThrow();
      expect(fetcher.mock.calls.length).toBeLessThanOrEqual(2);
    }
    vi.stubGlobal("fetch",vi.fn().mockResolvedValue(page([{id:"A"}])));
    await expect(fetchKlaviyoSegments(token)).rejects.toThrow();
  });
  it("reads every relationship page for the verified profile ID",async()=>{
    const fetcher=vi.fn().mockResolvedValueOnce(page([{type:"segment",id:"VIP"}],"https://a.klaviyo.com/api/profiles/profile-1/relationships/segments?page%5Bcursor%5D=b"))
      .mockResolvedValueOnce(page([{type:"segment",id:"Other"}]));vi.stubGlobal("fetch",fetcher);
    expect(await fetchShopperSegments(token,"profile-1")).toEqual({profileId:"profile-1",segments:["VIP","Other"]});
    expect(fetcher).toHaveBeenCalledTimes(2);
    for (const [url] of fetcher.mock.calls) expect(new URL(url).pathname).toBe("/api/profiles/profile-1/relationships/segments");
  });
  it("keeps an absent or disappeared profile unknown and accepts confirmed empty membership",async()=>{
    const fetcher=vi.fn().mockResolvedValueOnce(new Response(null,{status:404})).mockResolvedValueOnce(page([]));
    vi.stubGlobal("fetch",fetcher);
    expect(await fetchShopperSegments(token,null)).toBeNull();
    expect(await fetchShopperSegments(token,"a@example.com")).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
    expect(await fetchShopperSegments(token,"P")).toBeNull();
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(await fetchShopperSegments(token,"P")).toEqual({profileId:"P",segments:[]});
  });
  it("preserves Retry-After on provider throttling",async()=>{
    vi.stubGlobal("fetch",vi.fn().mockResolvedValue(new Response(null,{status:429,headers:{"Retry-After":"40"}})));
    await expect(fetchKlaviyoSegments(token)).rejects.toMatchObject({status:429,retryAfterSeconds:40} satisfies Partial<KlaviyoRequestError>);
  });
  it("does not read provider or database for a guest",async()=>{
    const fetcher=vi.fn();vi.stubGlobal("fetch",fetcher);
    expect(await readCardKlaviyoSegments({headers:{}} as IncomingMessage,{sn:"A",customer_id:5})).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });
  it("expires an unproven personal result immediately", async () => {
    rpc.mockResolvedValueOnce({data:null});
    const deadline = vi.fn();
    const req = {headers:{cookie:"hommio_session_A=local"}} as IncomingMessage;
    const start = Date.now();
    expect(await readCardKlaviyoSegments(req,{sn:"A",customer_id:5},deadline)).toBeNull();
    expect(deadline.mock.calls[0]?.[0]).toBeGreaterThanOrEqual(start);
    expect(checkedAccess).not.toHaveBeenCalled();
  });
  it("refreshes only a validated card's shopper and saves the linked profile's memberships", async () => {
    const fetcher = vi.fn().mockResolvedValue(page([{type:"segment",id:"VIP"}]));
    vi.stubGlobal("fetch", fetcher);
    const card = {sn:"A",customer_id:5};
    const session = {p_customer:5,p_sn:"A",p_hash:"session-hash"};
    rpc.mockResolvedValueOnce({data:null});
    await refreshCardKlaviyoAfterLogin(card, session.p_hash);
    expect(rpc).toHaveBeenCalledExactlyOnceWith("hommio_verified_klaviyo_identity", session);
    expect(fetcher).not.toHaveBeenCalled();

    const shopper = {
      tokenRef:"auth-ref", shop:"qa.example", account:"account-1", shopper:"customer-1", basis:["proof-id"],
      profileId:"profile-1", started:"2026-12-09T00:00:00Z", segments:null,
    };
    rpc.mockResolvedValueOnce({data:shopper}).mockResolvedValueOnce({data:true});
    checkedAccess.mockResolvedValueOnce(token);
    await refreshCardKlaviyoAfterLogin(card, session.p_hash);
    expect(checkedAccess).toHaveBeenCalledExactlyOnceWith(5, "auth-ref");
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(new URL(fetcher.mock.calls[0][0]).pathname).toBe("/api/profiles/profile-1/relationships/segments");
    expect(rpc).toHaveBeenCalledWith("hommio_save_verified_klaviyo_membership", {
      ...session, p_basis:shopper.basis,
      p_profile:"profile-1", p_segments:["VIP"], p_started:shopper.started,
    });
  });
});
