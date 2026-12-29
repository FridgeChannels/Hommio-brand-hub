import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { beforeEach, expect, it, vi } from "vitest";
import { handleAdminQuikrApi } from "../../src/api/admin-quikr.js";
import { outboundPolicy } from "../../src/api/card-outbound.js";

const { shortcuts, resolveOutbound } = vi.hoisted(() => ({
  shortcuts: vi.fn(), resolveOutbound: vi.fn(),
}));
vi.mock("../../src/api/tenant-context.js", () => ({
  getRequestCustomerId: async () => 824,
  assertRequestCanWriteConfig: vi.fn(),
}));
vi.mock("../../src/api/card-quikr-shortcuts.js", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/api/card-quikr-shortcuts.js")>(),
  getCardQuikrShortcuts: shortcuts,
  readQuikrDocumentForSearch: vi.fn(),
  saveQuikrShortcut: vi.fn(),
}));
vi.mock("../../src/api/card-outbound.js", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/api/card-outbound.js")>(), cardOutboundPolicy: resolveOutbound,
}));

const listLinks = vi.hoisted(() => vi.fn(async () => [
  {id:"link-a",channel:"dtc",title:"Wholesale",purpose:"Bulk order information",url:"https://qa.example.com/wholesale",keywords:["buy in bulk"]},
]));
const saveLink = vi.hoisted(() => vi.fn());
vi.mock("../../src/repositories/hommio-quikr.repo.js", () => ({
  listQuikrLinks: listLinks, refreshQuikrSnapshot: vi.fn(), invalidateQuikrSnapshot: vi.fn(), saveCustomQuikrLink: saveLink,
}));

async function request(query: string) {
  const url = new URL("http://localhost/api/admin/quikr?view=shortcuts&" + query);
  const response = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
  await handleAdminQuikrApi({ method: "GET" } as IncomingMessage,
    response as unknown as ServerResponse, url.pathname, url);
  expect(response.writeHead.mock.calls[0]?.[0]).toBe(200);
  return JSON.parse(response.end.mock.calls[0][0]);
}

const stored = [
  { id: "tracking", label: "Track my order", url: "https://support.qa.example.com/track" },
  { id: "subscription", label: "Subscription", url: "https://qa.example.com/account" },
];

beforeEach(() => {
  vi.clearAllMocks();
  shortcuts.mockResolvedValue(stored);
  resolveOutbound.mockResolvedValue(outboundPolicy({ shopOrigins: ["https://qa.example.com"], dtcTag: "utm_source=qa" }));
});

it("compares the saved address to the current brand's formal card resolver", async () => {
  expect(await request("delivery=1&channel=dtc")).toEqual({
    shortcuts: [
      { ...stored[0], cardUrl: null, linkIssue: "domain_not_verified" },
      { ...stored[1], cardUrl: "https://qa.example.com/account?utm_source=qa" },
    ],
  });
  expect(shortcuts).toHaveBeenCalledWith(824, "dtc");
  expect(resolveOutbound).toHaveBeenCalledWith({ customer_id: 824 });
});

it("keeps the original channel-specific shortcut response for existing callers", async () => {
  expect(await request("channel=amazon")).toEqual({ shortcuts: stored });
  expect(shortcuts).toHaveBeenCalledWith(824, "amazon");
  expect(resolveOutbound).not.toHaveBeenCalled();
});

it("includes persisted custom links in the authenticated current-channel configuration", async () => {
  expect(await request("delivery=1&channel=dtc&links=1")).toMatchObject({
    links: [{id:"link-a",title:"Wholesale",description:"Bulk order information",
      url:"https://qa.example.com/wholesale",cardUrl:"https://qa.example.com/wholesale?utm_source=qa",keywords:["buy in bulk"]}],
  });
  expect(listLinks).toHaveBeenCalledWith(824, "dtc");
});

const actionId = "49cf2d60-7fa7-45ac-aea6-b583689a9347";
async function postLink(values: Record<string, unknown>) {
  const url = new URL("http://localhost/api/admin/quikr?view=shortcuts&links=1");
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({
    action:"save-link",create:false,id:actionId,channel:"dtc",title:"Cancel subscription",description:"Continue in the portal",
    url:"https://qa.example.com/account/login",...values,
  }))]), {method:"POST"});
  const response = {setHeader:vi.fn(),writeHead:vi.fn(),end:vi.fn()};
  await handleAdminQuikrApi(req as unknown as IncomingMessage,response as unknown as ServerResponse,url.pathname,url);
  return {status:response.writeHead.mock.calls[0]?.[0], body:JSON.parse(response.end.mock.calls[0][0])};
}

it("writes normalized keywords, supports clearing them and preserves omission for older clients",async()=>{
  for(const [input,keywords] of [[undefined,undefined],[[],[]],[[" Cancel subscription ","cancel subscription","取消订阅"],["Cancel subscription","取消订阅"]]]) {
    expect(await postLink({keywords:input})).toMatchObject({status:200});
    expect(saveLink).toHaveBeenLastCalledWith(824,actionId,expect.objectContaining({channel:"dtc",keywords}),false);
  }
});

it.each([
  [{keywords:["invalid\nphrase"]},/up to 20 keywords/],
  [{url:"https://qa.example.com/account/portal/0123456789abcdef/subscriptions?token=temporary"},/public portal sign-in/],
  [{url:"https://qa.example.com/account/quick_actions/open?code=customer-specific"},/public portal sign-in/],
])("rejects invalid keywords or a private portal URL: %o",async (values,error)=>{
  expect(await postLink(values)).toMatchObject({status:400,body:{error:expect.stringMatching(error)}});
  expect(saveLink).not.toHaveBeenCalled();
});

it("previews a DTC link without writing and rejects an unverified domain at save time", async () => {
  const url = "https://support.other.example/order";
  expect(await postLink({ action: "validate-link", url })).toMatchObject({
    status: 200, body: { cardUrl: null, linkIssue: "domain_not_verified" },
  });
  for (const action of ["save-link", "save-shortcut", "add-link"]) {
    expect(await postLink({ action, url })).toMatchObject({
      status: 400, body: { field: "url", linkIssue: "domain_not_verified" },
    });
  }
  expect(saveLink).not.toHaveBeenCalled();
});

it("reports actionable reasons and rechecks when configuration changes after preview", async () => {
  const url = "https://qa.example.com/pages/help";
  expect(await postLink({ action: "validate-link", url })).toMatchObject({
    status: 200, body: { cardUrl: url + "?utm_source=qa", linkIssue: null },
  });
  const policy = outboundPolicy({ shopOrigins: ["https://qa.example.com"] });
  resolveOutbound.mockResolvedValue(policy);
  expect(await postLink({ url })).toMatchObject({
    status: 400, body: { field: "url", linkIssue: "tracking_not_configured" },
  });
  expect(await postLink({ action: "validate-link", url: "http://qa.example.com" })).toMatchObject({
    status: 200, body: { cardUrl: null, linkIssue: "invalid_url" },
  });
  expect(await postLink({ action: "validate-link", url: url + "?token=private" })).toMatchObject({
    status: 200, body: { cardUrl: null, linkIssue: "private_url" },
  });
  resolveOutbound.mockRejectedValueOnce(new Error("database unavailable"));
  expect(await postLink({ url })).toMatchObject({
    status: 503, body: { field: "url", linkIssue: "verification_unavailable" },
  });
  expect(saveLink).not.toHaveBeenCalled();
});

it("does not load attribution or store credentials for empty Amazon shortcuts",async()=>{
  shortcuts.mockResolvedValueOnce([{id:"support",label:"Order help",url:null}]);
  listLinks.mockResolvedValueOnce([]);
  expect(await request("channel=amazon&delivery=1&links=1")).toMatchObject({
    shortcuts:[{id:"support",cardUrl:null}],links:[],
  });
  expect(resolveOutbound).not.toHaveBeenCalled();
});
