import { beforeEach, expect, it, vi } from "vitest";
import { syncNextKlaviyoDirectory } from "../../src/klaviyo/segment-sync.js";
const f=vi.hoisted(()=>({rpc:vi.fn(),config:vi.fn(),grant:vi.fn(),account:vi.fn(),store:vi.fn()}));
vi.mock("../../src/clients/supabase.client.js",()=>({getSupabase:()=>({rpc:f.rpc})}));
vi.mock("../../src/repositories/customer-klaviyo-config.repo.js",()=>({getKlaviyoConfigByCustomerId:f.config}));
vi.mock("../../src/klaviyo/klaviyo-oauth.tokens.js",()=>({ensureKlaviyoAccessToken:f.grant}));
vi.mock("../../src/clients/klaviyo.client.js",()=>({fetchKlaviyoAccountInfo:f.account}));
vi.mock("../../src/api/admin-storefront.js",()=>({verifyPublicStorefront:f.store}));
const job={customer_id:3,token_ref:"grant-A",run_id:"run",shop_domain:"qa.myshopify.com"};
beforeEach(()=>{
  vi.resetAllMocks();
  f.rpc.mockImplementation((name)=>name==="hommio_claim_klaviyo_segments"?{maybeSingle:async()=>({data:job})}:{data:true});
  f.config.mockResolvedValue({oauth_token_ref:"grant-A",api_revision:"2026-04-15"});
  f.grant.mockResolvedValue({accessToken:"test",config:{oauth_token_ref:"grant-A"}});
  f.account.mockResolvedValue({id:"account",website:"https://store.example"});
  f.store.mockResolvedValue({origin:"https://store.example"});
});
it("publishes a complete empty snapshot for the authenticated store",async()=>{
  const fetcher=vi.fn().mockResolvedValue(Response.json({data:[],links:{next:null}}));vi.stubGlobal("fetch",fetcher);
  await syncNextKlaviyoDirectory(3);
  expect(f.rpc).toHaveBeenLastCalledWith("hommio_finish_klaviyo_segments",expect.objectContaining({p_account:"account",p_rows:[],p_failure:null,p_shop:"qa.myshopify.com"}));
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("marks a wrong native store and never reads its directory",async()=>{
  const fetcher=vi.fn();vi.stubGlobal("fetch",fetcher);f.account.mockResolvedValue({id:"other",website:"https://other.myshopify.com"});
  await syncNextKlaviyoDirectory(3);expect(fetcher).not.toHaveBeenCalled();
  expect(f.rpc).toHaveBeenLastCalledWith("hommio_finish_klaviyo_segments",expect.objectContaining({p_rows:null,p_failure:"shop_mismatch"}));
});
it("schedules retry after an incomplete paginated snapshot",async()=>{
  vi.stubGlobal("fetch",vi.fn().mockResolvedValueOnce(Response.json({data:[{type:"segment",id:"A",attributes:{name:"One",is_active:true,is_processing:false}}],links:{next:"https://a.klaviyo.com/api/segments?page%5Bcursor%5D=x"}}))
    .mockResolvedValueOnce(new Response(null,{status:429,headers:{"Retry-After":"130"}})));
  await syncNextKlaviyoDirectory(3);
  expect(f.rpc).toHaveBeenLastCalledWith("hommio_finish_klaviyo_segments",expect.objectContaining({p_rows:null,p_retry:130,p_failure:"retry"}));
});
it("refuses a job leased for an old connection",async()=>{
  f.config.mockResolvedValueOnce({oauth_token_ref:"new-grant"});
  await syncNextKlaviyoDirectory(3);expect(f.account).not.toHaveBeenCalled();
  expect(f.rpc).toHaveBeenLastCalledWith("hommio_finish_klaviyo_segments",expect.objectContaining({p_failure:"authorization"}));
});
