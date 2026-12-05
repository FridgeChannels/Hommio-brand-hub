import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { beforeEach, expect, it, vi } from "vitest";
import { createWorkspace } from "../../src/brand-console/workflows.js";
import { handleAdminSurveysApi } from "../../src/api/admin-surveys.js";

const { rpc, from, currentCustomer } = vi.hoisted(() => ({
  rpc: vi.fn(), from: vi.fn(), currentCustomer: vi.fn(),
}));
const boxId = "11111111-1111-4111-8111-111111111111";

vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: () => ({ rpc, from }) }));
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
