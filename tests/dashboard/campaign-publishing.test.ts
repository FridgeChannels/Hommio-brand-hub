import { createClient } from "@supabase/supabase-js";
import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import { beforeEach, expect, it, vi } from "vitest";
import { handleAdminCampaignsApi } from "../../src/api/admin-campaigns.js";
import { handleAdminSurveysApi } from "../../src/api/admin-surveys.js";
import { handleIntegrationStatus } from "../../src/api/admin-integration-status.js";

const mock=vi.hoisted(()=>({config:vi.fn(), grant:vi.fn(), db:vi.fn(), sync:vi.fn(), secret:vi.fn()}));
vi.mock("../../src/clients/supabase.client.js",()=>({getSupabase:mock.db}));
vi.mock("../../src/clients/secrets.client.js",()=>({hasSecret:mock.secret,klaviyoOauthTokenRef:()=>"fallback"}));
vi.mock("../../src/repositories/customer-klaviyo-config.repo.js",()=>({getKlaviyoConfigByCustomerId:mock.config}));
vi.mock("../../src/klaviyo/klaviyo-oauth.tokens.js",()=>({ensureKlaviyoAccessToken:mock.grant}));
vi.mock("../../src/integrations/toki-activity-delivery.js",()=>({requestTokiRuleSync:mock.sync}));
vi.mock("../../src/api/tenant-context.js",()=>({getRequestCustomerId:async()=>71,assertRequestCanWriteConfig:async()=>{}}));
const id="11111111-1111-4111-8111-111111111111";
const config={oauth_token_ref:"private-ref",scopes:"accounts:read profiles:write events:write"};
const writes:string[]=[];
beforeEach(()=>{
  vi.resetAllMocks();
  writes.length=0;
  mock.config.mockResolvedValue(null);
  mock.secret.mockResolvedValue(true);
  mock.db.mockReturnValue(createClient("https://test.supabase.co","test",{global:{fetch:async(input,init)=>{
    const url=new URL(String(input));
    if(url.pathname.includes("/rpc/")){
      const body=JSON.parse(String(init?.body));
      writes.push(body.p_action);
      return Response.json({id,revision:2});
    }
    return Response.json([]);
  }}}));
});
async function call(route:string,body?:object,channel="dtc"){
  const url=new URL("http://localhost/api/admin/"+route+"?view="+(body?"live":"publishing")+"&provider=klaviyo&channel="+channel+"&customer_id=888");
  const req=Object.assign(Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]),{
    method:body?"POST":"GET",headers:{"content-type":"application/json"}});
  let status=0, result;
  const res={setHeader(){},writeHead(n:number){status=n;},end(v:string){result=JSON.parse(v);}} as unknown as ServerResponse;
  if(route==="integration-status")await handleIntegrationStatus(req as unknown as IncomingMessage,res,url);
  else await (route==="campaigns"?handleAdminCampaignsApi:handleAdminSurveysApi)(req as unknown as IncomingMessage,res,url.pathname,url);
  return {status,body:result};
}
it.each([
  ["campaigns","publish"],["campaigns","resume"],["surveys","publish"],["surveys","resume"],["surveys","save"],
])("blocks DTC %s %s for All customers before any live write",async(route,action)=>{
  const result=await call(route,{id,revision:1,action,data:{priority:2,audience:[],state:"scheduled"}});
  expect(result).toMatchObject({status:409,body:{code:"klaviyo_required",status:"disconnected"}});
  expect(mock.config).toHaveBeenCalledWith(71);
  expect(writes).toEqual([]);
  expect(mock.sync).not.toHaveBeenCalled();
});
it("allows drafts, pause, end, withdrawal, and Amazon without reading any Klaviyo credentials",async()=>{
  for(const [route,action,channel] of [["campaigns","draft","dtc"],["surveys","save","dtc"],["campaigns","pause","dtc"],
    ["campaigns","end","dtc"],["surveys","withdraw","dtc"],["surveys","pause","dtc"],["campaigns","publish","amazon"],["surveys","publish","amazon"]]){
    expect((await call(route,{id,revision:1,action,data:{priority:2,state:"draft"}},channel)).status).toBe(200);
  }
  expect(mock.config).not.toHaveBeenCalled();
});
it("rechecks even after a successful preflight, distinguishes missing permissions and fails closed on an outage",async()=>{
  mock.config.mockResolvedValue(config);
  const result=await call("integration-status");
  expect(result.body).toEqual({status:"connected"});
  expect((await call("campaigns",{action:"publish",data:{priority:2}})).status).toBe(200);
  mock.config.mockResolvedValue({...config,scopes:"profiles:read events:write"});
  expect(await call("surveys",{action:"publish",id,revision:1})).toMatchObject({status:409,body:{status:"permissions_required"}});
  mock.config.mockRejectedValue(new Error("private-ref"));
  const failure=await call("campaigns",{action:"publish",data:{priority:2}});
  expect(failure).toMatchObject({status:503,body:{status:"unknown"}});
  expect(JSON.stringify(failure)).not.toContain("private-ref");
  expect(writes).toEqual(["publish"]);
});
it("refreshes expiring grants and checks the new permissions without waiting for segment sync",async()=>{
  mock.config.mockResolvedValue({...config,token_expires_at:"2020-01-01T00:00:00Z"});
  mock.grant.mockResolvedValueOnce(null).mockResolvedValueOnce({config:{...config,scopes:"profiles:read"}}).mockResolvedValueOnce({config});
  for(const status of ["refresh_required","permissions_required","connected"])expect((await call("integration-status")).body).toEqual({status});
  expect(mock.grant).toHaveBeenCalledTimes(3);
});

it("preflights future DTC starts, counting both formats without touching already live or other brands' content",async()=>{
  const { scheduledCounts, reviewScheduledLaunches } = await import("../../src/services/campaign-launches.js");
  const paused:string[]=[];
  const paths:string[]=[];
  const now=Date.now();
  mock.db.mockReturnValue(createClient("https://test.supabase.co","test",{global:{fetch:async(input,init)=>{
    const u=new URL(String(input)),q=u.searchParams;
    const banner=u.pathname.endsWith('/hommio_campaign');
    const field=banner?'status':'lifecycle_state';
    expect(q.get("channel")).toBe("eq.dtc");
    expect(q.get(field)).toBe(banner?"eq.published":"eq.scheduled");
    expect(q.getAll('starts_at').some(s=>s.startsWith("gt."))).toBe(true);
    if(init?.method==="HEAD"){
      expect(q.get("customer_id")).toBe("eq.71");
      return new Response(null,{headers:{"content-range":banner?"0-1/2":"0-0/1"}});
    }
    if(init?.method==="PATCH"){
      expect(q.get('customer_id')).toBe('eq.71');
      expect(q.get("revision")).toBe("eq.4");
      expect(q.get("id")).toBe("eq."+id);
      expect(JSON.parse(String(init.body))).toEqual({[field]:"paused"});
      paused.push(field);
      return Response.json([]);
    }
    paths.push(u.pathname);
    expect(q.getAll('starts_at').some(s=>s.startsWith('lte.'))).toBe(true);
    return Response.json([71,72].map(customer_id=>({customer_id,id,revision:4,starts_at:new Date(now+30_000).toISOString()})));
  }}}));
  mock.config.mockImplementation(async customer=>customer===71?null:config);
  expect(await scheduledCounts(71)).toEqual({banners:2,surveys:1});
  await reviewScheduledLaunches();
  expect(paths.length).toBe(2);
  expect(mock.config).toHaveBeenCalledTimes(2);
  expect(paused.sort()).toEqual(["lifecycle_state","status"]);
});

it("guards an upcoming survey whose database schedule survives a draft-shaped edit",async()=>{
  const db=createClient("https://test.supabase.co","test",{global:{fetch:async(input,init)=>{
    const u=new URL(String(input));
    if(u.pathname.includes("/rpc/")){
      writes.push("save");
      return Response.json({id,revision:2});
    }
    expect(init?.method).toBe("GET");
    expect(u.searchParams.get("id")).toBe("eq."+id);
    expect(u.searchParams.get("customer_id")).toBe("eq.71");
    expect(u.searchParams.get("channel")).toBe("eq.dtc");
    return Response.json([{id}]);
  }}});
  mock.db.mockReturnValue(db);
  expect(await call("surveys",{id,revision:1,action:"save",data:{state:"draft"}}))
    .toMatchObject({status:409,body:{status:"disconnected"}});
  expect(writes).toEqual([]);
});
