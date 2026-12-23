import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { beforeEach, expect, it, vi } from "vitest";
import { createWorkspace } from "../../src/brand-console/workflows.js";
import { handleAdminSurveysApi } from "../../src/api/admin-surveys.js";

const { rpc, from, currentCustomer, syncToki } = vi.hoisted(() => ({
  rpc: vi.fn(), from: vi.fn(), currentCustomer: vi.fn(), syncToki: vi.fn(),
}));
const boxId = "11111111-1111-4111-8111-111111111111";

// The publishing fixtures represent a brand with a current Klaviyo grant.
vi.mock("../../src/repositories/customer-klaviyo-config.repo.js", () => ({
  getKlaviyoConfigByCustomerId: async () => ({oauth_token_ref:"qa-grant", scopes:"profiles:write events:write"}),
}));
vi.mock("../../src/clients/secrets.client.js", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/clients/secrets.client.js")>(),
  hasSecret: async (ref: string) => ref === "qa-grant",
}));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: () => ({ rpc, from }) }));
vi.mock("../../src/integrations/toki-activity-delivery.js", () => ({ requestTokiRuleSync: syncToki }));
vi.mock("../../src/lib/auth/getCurrentCustomer.js", () => ({ getCurrentCustomer: currentCustomer }));
vi.mock("../../src/api/brand-store.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/api/brand-store.js")>()),
  freshWorkspace: async () => {
    const workspace = createWorkspace();
    workspace.console.boxes[0].id = boxId;
    return workspace;
  },
}));

beforeEach(() => {
  vi.resetAllMocks();
  currentCustomer.mockResolvedValue({ customer: { id: 824, status: 1 } });
});

async function call(method: "GET" | "POST" = "POST") {
  const payload = {
    channel: "dtc",
    title: "QA form",
    startsAt: "2026-12-01T00:00:00.000Z",
    endsAt: "2026-12-31T00:00:00.000Z",
    audience: [{ kind: "batch", boxId }],
    questions: [{ prompt: "Fit?", required: true, options: ["Yes", "No"] }],
  };
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(payload))]), { method });
  const res = { writeHead: vi.fn(), end: vi.fn() };
  const url = new URL("http://localhost/api/admin/surveys");
  await handleAdminSurveysApi(req as unknown as IncomingMessage, res as unknown as ServerResponse, url.pathname, url);
  return { status: res.writeHead.mock.calls[0]?.[0], body: JSON.parse(res.end.mock.calls[0]?.[0]) };
}

it.each([
  ["55000", "This survey has responses. Create a new survey to make changes.", 409,
    "This survey has responses. Create a new survey to make changes."],
  ["PGRST202", "Database could not find public.hommio_save_survey", 503,
    "Survey saving is unavailable until the database update is installed."],
])("handles survey database error %s through the admin save endpoint", async (code, message, status, text) => {
  rpc.mockResolvedValue({ data: null, error: { code, message } });
  expect(await call()).toEqual({ status, body: { error: text } });
  expect(from).not.toHaveBeenCalled();
});

it.each([2, 3])("blocks survey configuration saves for read-only account status %s", async (status) => {
  currentCustomer.mockResolvedValue({ customer: { id: 824, status } });
  rpc.mockResolvedValue({ data: { id: "22222222-2222-4222-8222-222222222222", questions: [] }, error: null });
  expect(await call()).toEqual({ status: 401, body: { error: "This account is read-only" } });
  expect((await call("GET")).status).toBe(200);
  expect(rpc).not.toHaveBeenCalled();
  expect(from).not.toHaveBeenCalled();
});

it("requires the grouped survey write contract so older databases cannot acknowledge discarded groups",async()=>{
  const lookup={eq:vi.fn().mockReturnThis(),gt:vi.fn().mockReturnThis(),limit:async()=>({data:[],error:null})};
  from.mockReturnValue({select:()=>lookup});
  rpc.mockImplementation(async name=>name==="hommio_change_grouped_survey"
    ?{error:{code:"PGRST202"},data:null}:{error:null,data:{id:boxId}});
  const payload={id:boxId,revision:1,action:"save",data:{audience:[],audienceGroups:[{id:boxId}]}};
  const req=Object.assign(Readable.from([Buffer.from(JSON.stringify(payload))]),{method:"POST"});
  const res={setHeader:vi.fn(),writeHead:vi.fn(),end:vi.fn()};
  const url=new URL("http://localhost/api/admin/surveys?view=live&channel=dtc");
  await handleAdminSurveysApi(req as unknown as IncomingMessage,res as unknown as ServerResponse,url.pathname,url);
  expect(res.writeHead.mock.calls[0]?.[0]).toBe(503);
  expect(rpc.mock.calls[0]?.[0]).toBe("hommio_change_grouped_survey");
});

it("requires a typed writer for mixed question configurations", async () => {
  rpc.mockImplementation(async name=>name==="hommio_change_typed_survey"
    ? {error:{code:"PGRST202"},data:null} : {error:null,data:{id:boxId}});
  const payload={action:"save",data:{questions:[
    {prompt:"Choose",required:true,options:["a","b"]},
    {prompt:"Why?",questionType:"text_input",required:true,options:[]},
  ]}};
  const req=Object.assign(Readable.from([Buffer.from(JSON.stringify(payload))]),{method:"POST"});
  const res={setHeader:vi.fn(),writeHead:vi.fn(),end:vi.fn()};
  const url=new URL("http://localhost/api/admin/surveys?view=live&channel=dtc");
  await handleAdminSurveysApi(req as unknown as IncomingMessage,res as unknown as ServerResponse,url.pathname,url);
  expect(res.writeHead.mock.calls[0]?.[0]).toBe(503);
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith("hommio_change_typed_survey", expect.objectContaining({p_data:payload.data}));
});

it.each(["draft", "scheduled"])("wakes DTC reward sync only for a published creation (state: %s)", async (state) => {
  rpc.mockResolvedValue({ data: { id: boxId, revision: 1 }, error: null });
  const payload = { action: "save", data: { state } };
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify(payload))]), { method: "POST" });
  const res = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
  const url = new URL("http://localhost/api/admin/surveys?view=live&channel=dtc");
  await handleAdminSurveysApi(req as unknown as IncomingMessage, res as unknown as ServerResponse, url.pathname, url);
  expect(res.writeHead.mock.calls[0]?.[0]).toBe(200);
  expect(syncToki.mock.calls).toEqual(state === "scheduled" ? [[824]] : []);
});

it.each([
  {points:null,maxPoints:null,toki:false,status:200,saved:{points:null,maxPoints:null}},
  {points:0,maxPoints:0,toki:false,status:200,saved:{points:null,maxPoints:null}},
  {points:3,maxPoints:9,toki:false,status:200,saved:{points:3,maxPoints:9}},
  {points:7,maxPoints:11,toki:false,status:200,saved:{points:7,maxPoints:11}},
  {points:7,maxPoints:11,toki:true,status:400,saved:null},
  {points:-1,maxPoints:null,toki:false,status:400,saved:null},
])('validates optional rewards before the live survey transaction ($points / $maxPoints, Toki $toki)',async({points,maxPoints,toki,status,saved})=>{
  rpc.mockImplementation(async name=>({data:name==="hommio_toki_program"?toki:{id:boxId,revision:1},error:null}));
  const req=Object.assign(Readable.from([Buffer.from(JSON.stringify({action:"save",data:{state:"scheduled",points,maxPoints}}))]),{method:"POST"});
  const res={setHeader:vi.fn(),writeHead:vi.fn(),end:vi.fn()};
  const url=new URL("http://localhost/api/admin/surveys?view=live&channel=dtc");
  await handleAdminSurveysApi(req as unknown as IncomingMessage,res as unknown as ServerResponse,url.pathname,url);
  expect(res.writeHead.mock.calls[0]?.[0]).toBe(status);
  if(saved)expect(rpc).toHaveBeenCalledWith("hommio_change_survey",expect.objectContaining({p_data:{state:"scheduled",...saved}}));
  else expect(rpc.mock.calls.some(call=>call[0]==="hommio_change_survey")).toBe(false);
});

it("routes DTC survey incentives through the scoped writer and rejects other channels and malformed IDs",async()=>{
  rpc.mockResolvedValue({data:{id:boxId,revision:1},error:null});
  async function save(channel:string,rewardCouponId:unknown){
    const data={state:"draft",points:5,rewardCouponId,questions:[{questionType:"rating"}]};
    const req=Object.assign(Readable.from([Buffer.from(JSON.stringify({action:"save",data}))]),{method:"POST"});
    const res={setHeader:vi.fn(),writeHead:vi.fn(),end:vi.fn()};
    const url=new URL("http://localhost/api/admin/surveys?view=live&channel="+channel);
    await handleAdminSurveysApi(req as unknown as IncomingMessage,res as unknown as ServerResponse,url.pathname,url);
    return res.writeHead.mock.calls[0]?.[0];
  }
  expect(await save("amazon",boxId)).toBe(400);
  expect(await save("dtc","invalid")).toBe(400);
  expect(await save("dtc",boxId)).toBe(200);
  expect(rpc).toHaveBeenCalledTimes(1);
  expect(rpc).toHaveBeenCalledWith("hommio_change_reward_survey",expect.objectContaining({
    p_channel:"dtc",p_data:expect.objectContaining({rewardCouponId:boxId,points:5}),
  }));
});

it.each(["revise","end","delete"])("scopes %s to the signed-in brand, channel and saved revision", async action=>{
  rpc.mockResolvedValue({data:{id:boxId,revision:3},error:null});
  const payload={action,id:boxId,revision:2,data:action==="revise"?{rewardCouponId:boxId,points:12}:{}};
  const invoke=async()=>{
    const req=Object.assign(Readable.from([Buffer.from(JSON.stringify(payload))]),{method:"POST"});
    const res={setHeader:vi.fn(),writeHead:vi.fn(),end:vi.fn()};
    const url=new URL("http://localhost/api/admin/surveys?view=live&channel=dtc");
    await handleAdminSurveysApi(req as unknown as IncomingMessage,res as unknown as ServerResponse,url.pathname,url);
    return res.writeHead.mock.calls[0]?.[0];
  };
  expect(await invoke()).toBe(200);
  expect(rpc).toHaveBeenCalledWith("hommio_manage_survey",{p_customer:824,p_channel:"dtc",p_action:action,p_id:boxId,p_revision:2,p_data:payload.data});
  expect(syncToki.mock.calls).toEqual(action==="delete"?[]:[[824]]);
  currentCustomer.mockResolvedValue({customer:{id:824,status:4}});
  expect(await invoke()).toBe(403);
  for (const status of [2,3]){
    currentCustomer.mockResolvedValue({customer:{id:824,status}});
    expect(await invoke()).toBe(401);
  }
  expect(rpc).toHaveBeenCalledTimes(1);
});

it("uses server time at publish confirmation even when the browser clock is ahead", async () => {
  rpc.mockResolvedValue({ data: { id: boxId, revision: 1 }, error: null });
  const data = { state:"scheduled", startImmediately:true, startsAt:"2099-01-01T00:00:00.000Z" };
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ action:"save",data }))]), { method:"POST" });
  const res = { setHeader:vi.fn(),writeHead:vi.fn(),end:vi.fn() };
  const url = new URL("http://localhost/api/admin/surveys?view=live&channel=dtc");
  const before = Date.now();
  await handleAdminSurveysApi(req as unknown as IncomingMessage, res as unknown as ServerResponse, url.pathname, url);
  const saved = rpc.mock.calls.at(-1)![1].p_data;
  expect(Date.parse(saved.startsAt)).toBeGreaterThanOrEqual(before);
  expect(Date.parse(saved.startsAt)).toBeLessThanOrEqual(Date.now());
  expect(saved).not.toHaveProperty("startImmediately");
});
