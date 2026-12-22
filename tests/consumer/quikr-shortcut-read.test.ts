import type { IncomingMessage, ServerResponse } from "node:http";
import { Readable } from "node:stream";
import { beforeEach, expect, it, vi } from "vitest";
import { handleConsumerCards } from "../../src/api/consumer-cards.js";
import { outboundResolver } from "../../src/api/card-outbound.js";

const { rpc, cardContext, cardOutbound, readGuide, matchGuide, listLinks, insertEvent, upsertEvent, lookupEvent, lookupScope } = vi.hoisted(() => ({
  rpc: vi.fn(), cardContext: vi.fn(), cardOutbound: vi.fn(), readGuide: vi.fn(), matchGuide: vi.fn(),
  listLinks: vi.fn(), insertEvent: vi.fn(), upsertEvent: vi.fn(), lookupEvent: vi.fn(), lookupScope: vi.fn(),
}));
vi.mock("../../src/clients/supabase.client.js", () => ({
  getSupabase: () => ({ rpc, from: () => ({
    insert: insertEvent,
    upsert: upsertEvent,
    select: () => {
      const query = { eq: (column: string, value: string | number) => {
        lookupScope(column, value);
        return query;
      }, maybeSingle: lookupEvent };
      return query;
    },
  }) }),
}));
vi.mock("../../src/api/registered-card.js", () => ({ cardContext }));
vi.mock("../../src/api/card-outbound.js", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/api/card-outbound.js")>(),
  cardOutbound,
}));
vi.mock("../../src/api/card-quikr-shortcuts.js", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/api/card-quikr-shortcuts.js")>(), readQuikrDocumentForSearch: readGuide,
}));
vi.mock("../../src/repositories/hommio-quikr.repo.js", () => ({ refreshQuikrSnapshot: vi.fn(), listQuikrLinks: listLinks }));
vi.mock("../../src/hommio/quikr-interpret.js", async importOriginal => ({
  ...await importOriginal<typeof import("../../src/hommio/quikr-interpret.js")>(), matchQuikrGuide: matchGuide,
}));

const card = { sn: "QA-CARD", brand: "QA", channel: "dtc", customer_id: 824, box_id: "qa-box" };
const shortcuts = [
  { shortcut: "products", title: "Find a bar", url: null },
  { shortcut: "tracking", title: "Track my order", url: "https://shop.example/pages/track?utm_source=old" },
];

async function readShortcuts() {
  const headers = vi.fn(), writeHead = vi.fn(), end = vi.fn();
  await handleConsumerCards(
    { method: "GET" } as IncomingMessage,
    { setHeader: headers, writeHead, end } as unknown as ServerResponse,
    new URL("https://consumer.example/api/consumer/cards/QA-CARD/quikr"),
  );
  return { status: writeHead.mock.calls[0]?.[0], data: JSON.parse(end.mock.calls[0]?.[0]) };
}

beforeEach(() => {
  rpc.mockReset();
  readGuide.mockReset();
  matchGuide.mockReset();
  listLinks.mockReset().mockResolvedValue([]);
  insertEvent.mockReset().mockResolvedValue({ error: null });
  upsertEvent.mockReset().mockResolvedValue({ error: null });
  lookupEvent.mockReset().mockResolvedValue({ data: null, error: null });
  lookupScope.mockClear();
  cardContext.mockReset().mockResolvedValue(card);
  cardOutbound.mockReset().mockResolvedValue(outboundResolver({
    shopOrigins: ["https://shop.example"], dtcTag: "utm_source=test-card",
  }));
});

it("does not publish an old DTC subscription destination that requires private credentials", async () => {
  rpc.mockResolvedValue({ data: [...shortcuts,
    { shortcut: "subscription", title: "My subscription", url: "https://shop.example/account?token=placeholder" },
  ], error: null });
  const result = await readShortcuts();
  expect(result.status).toBe(200);
  expect(result.data.shortcuts.find((item: { id: string }) => item.id === "subscription")).toEqual({
    id: "subscription", label: "My subscription", url: null,
  });
  expect(result.data.shortcuts.find((item: { id: string }) => item.id === "tracking").url)
    .toBe("https://shop.example/pages/track?utm_source=test-card");
});

async function postCard(resource: string, payload: object) {
  const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(payload))]), {
    method: "POST", headers: { "content-type": "application/json" },
  }) as unknown as IncomingMessage;
  const response = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
  await handleConsumerCards(request, response as unknown as ServerResponse,
    new URL("https://consumer.example/api/consumer/cards/QA-CARD/" + resource));
  return { status: response.writeHead.mock.lastCall?.[0], data: JSON.parse(response.end.mock.lastCall?.[0]) };
}

const subscriptionActions = [
  ["cancel subscription", "Cancel a subscription"],
  ["pause subscription", "Pause a subscription"],
  ["skip next delivery", "Skip the next delivery"],
  ["reschedule next delivery", "Reschedule the next delivery"],
  ["change subscription frequency", "Change subscription frequency"],
  ["swap subscription product", "Swap a subscription product"],
  ["change subscription shipping address", "Update subscription shipping address"],
  ["update subscription payment method", "Update subscription payment method"],
  ["resume my subscription", "Reactivate a subscription"],
  ["change my gift note", "Update gift message"],
] as const;
const publishedActions = subscriptionActions.map(([keyword, title], index) => ({
  id: String(index), channel: "dtc", title, keywords: [keyword], purpose: title,
  url: "https://shop.example/account?action=" + index,
}));

it.each(subscriptionActions)("looks up %s as a published action before any guide or model request", async (keyword, title) => {
  listLinks.mockResolvedValue(publishedActions);
  const expected = publishedActions.find(item => item.title === title)!;
  const response = await postCard("quikr?view=actions", { text: "Please " + keyword });
  const resultId = "link:" + expected.id;
  expect(response).toMatchObject({ status: 200, data: { found: true, result: {
    id: resultId, title, source: "link", url: expected.url + "&utm_source=test-card",
  }, autoNavigate: false, searchId: expect.any(String) } });
  expect(listLinks).toHaveBeenCalledExactlyOnceWith(card.customer_id, card.channel);
  expect(readGuide).not.toHaveBeenCalled();
  expect(matchGuide).not.toHaveBeenCalled();
  expect(insertEvent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: response.data.searchId, properties: {
    query: "Please " + keyword, outcome: "hit", result_ids: [resultId],
  } }));
});

it("matches an exact action title and returns multiple published matches when keywords collide", async () => {
  const skip = publishedActions[2]!;
  const other = { ...skip, id: "other", title: "Skip a gift delivery" };
  listLinks.mockResolvedValue([skip, other]);
  const title = await postCard("quikr?view=actions", { text: "Skip the next delivery" });
  // The configured phrase takes precedence over a title when its normalized wording overlaps.
  expect(title.data.results.map((item: {id:string}) => item.id)).toEqual(["link:2", "link:other"]);
  const exact = await postCard("quikr?view=actions", { text: "Skip a gift delivery" });
  expect(exact.data.result.id).toBe("link:other");
  expect(exact.data.autoNavigate).toBe(false);
});

it.each(["manage my subscription", "Don't skip next delivery", "skip next delivery for order #123456"])("does not log or invoke the guide for an unmatched action probe: %s", async text => {
  listLinks.mockResolvedValue(publishedActions);
  const response = await postCard("quikr?view=actions", { text });
  expect(response).toMatchObject({ status: 200, data: { found: false, results: [] } });
  expect(response.data.searchId).toBeUndefined();
  expect(insertEvent).not.toHaveBeenCalled();
  expect(readGuide).not.toHaveBeenCalled();
  expect(matchGuide).not.toHaveBeenCalled();
});

it.each(["", "https://shop.example/account?token=private", "https://unverified.example/account"])("excludes an unavailable action destination: %s", async url => {
  listLinks.mockResolvedValue([{ ...publishedActions[2]!, url }]);
  const response = await postCard("quikr?view=actions", { text: "skip next delivery" });
  expect(response).toMatchObject({status:200, data:{found:false, results:[]}});
  expect(insertEvent).not.toHaveBeenCalled();
});

it("uses the registered card's actual brand and channel and validates the action click", async () => {
  const action = publishedActions[2]!;
  cardContext.mockResolvedValue({ ...card, customer_id: 825, channel: "amazon" });
  listLinks.mockResolvedValue([]);
  expect(await postCard("quikr?view=actions", {text:"skip next delivery"})).toMatchObject({status:200, data:{found:false}});
  expect(listLinks).toHaveBeenCalledExactlyOnceWith(825, "amazon");

  cardContext.mockResolvedValue(card);
  listLinks.mockResolvedValue([action]);
  const response = await postCard("quikr?view=actions", {text:"skip next delivery"});
  const candidateId = "link:" + action.id;
  lookupEvent.mockResolvedValue({data:{properties:{query:"skip next delivery",result_ids:[candidateId]}},error:null});
  const open = {id:"21111111-1111-4111-8111-111111111111",name:"quikr_open",properties:{search_id:response.data.searchId,candidate_id:candidateId}};
  expect(await postCard("events", open)).toMatchObject({status:200});
  expect(upsertEvent).toHaveBeenCalledWith(expect.objectContaining({properties:expect.objectContaining({search_id:response.data.searchId,candidate_id:candidateId,query:"skip next delivery"})}),expect.anything());
});

it("identifies a saved DTC search and validates its returned results before recording an open", async () => {
  const resultId = "shortcut:coupons";
  const choice = { id: resultId, source: "link", title: "Find coupons", url: "/p/QA-CARD/coupons" };
  rpc.mockResolvedValue({ data: [], error: null });
  readGuide.mockResolvedValue({ body: "", entries: [] });
  matchGuide.mockResolvedValue({ found: true, result: choice, results: [choice] });
  const search = await postCard("quikr", { text: "Currently active coupons" });
  expect(search).toMatchObject({ status: 200, data: { searchId: expect.stringMatching(/^[a-f0-9-]{36}$/) } });
  expect(insertEvent).toHaveBeenCalledWith(expect.objectContaining({ id: search.data.searchId, properties: {
    query: "Currently active coupons", outcome: "hit", result_ids: [resultId],
  } }));
  lookupEvent.mockResolvedValue({ data: { properties: { query: "Currently active coupons", result_ids: [resultId] } }, error: null });
  const open = { id: "21111111-1111-4111-8111-111111111111", name: "quikr_open",
    properties: { search_id: search.data.searchId, candidate_id: resultId, query: "forged browser query" } };
  expect(await postCard("events", open)).toMatchObject({ status: 200 });
  expect(lookupScope.mock.calls).toEqual(expect.arrayContaining([
    ["customer_id", card.customer_id], ["sn", card.sn], ["channel", "dtc"], ["name", "quikr_search"], ["id", search.data.searchId],
  ]));
  expect(upsertEvent).toHaveBeenCalledWith(expect.objectContaining({ properties: {
    source: "registered_card", search_id: search.data.searchId, candidate_id: resultId, query: "Currently active coupons",
  } }), expect.objectContaining({ onConflict: "id", ignoreDuplicates: true }));

  upsertEvent.mockClear();
  expect(await postCard("events", { ...open, properties: { ...open.properties, candidate_id: "unreturned" } })).toMatchObject({ status: 400 });
  lookupEvent.mockResolvedValue({ data: null, error: null });
  expect(await postCard("events", open)).toMatchObject({ status: 400 });
  expect(upsertEvent).not.toHaveBeenCalled();
  expect(await postCard("events", { ...open, properties: { candidate_id: resultId } })).toMatchObject({ status: 200 });
});

it("returns DTC search results without a tracking identifier when recording fails", async () => {
  rpc.mockResolvedValue({ data: [], error: null });
  readGuide.mockResolvedValue({ body: "", entries: [] });
  matchGuide.mockResolvedValue({ found: false, result: null, results: [] });
  insertEvent.mockResolvedValue({ error: { code: "unavailable" } });
  const response = await postCard("quikr", { text: "Missing guide" });
  expect(response).toEqual({ status: 200, data: { found: false, result: null, results: [] } });
  expect(insertEvent).toHaveBeenCalledWith(expect.objectContaining({ properties: {
    query: "Missing guide", outcome: "none", result_ids: [],
  } }));
});

it("starts DTC outbound configuration while saved shortcuts are pending", async () => {
  const pending = Promise.withResolvers<{ data: typeof shortcuts }>();
  rpc.mockReturnValue(pending.promise);
  const request = readShortcuts();
  try {
    await vi.waitFor(() => expect(rpc).toHaveBeenCalledExactlyOnceWith("hommio_card_quikr_links", { p_sn: card.sn }));
    expect(cardOutbound).toHaveBeenCalledExactlyOnceWith(card);
  } finally {
    pending.resolve({ data: shortcuts });
    await request;
  }
  expect(await request).toEqual({
    status: 200,
    data: { shortcuts: [
      { id: "products", label: "Find a bar", url: null },
      { id: "coupons", label: "Find coupons", url: null },
      { id: "subscription", label: "My subscription", url: null },
      { id: "tracking", label: "Track my order", url: "https://shop.example/pages/track?utm_source=test-card" },
      { id: "support", label: "Order help", url: null },
    ] },
  });
});

it("does not start shortcut or outbound reads for an unregistered card", async () => {
  cardContext.mockResolvedValue(null);
  expect(await readShortcuts()).toEqual({ status: 404, data: { error: "This card has not been registered." } });
  expect(rpc).not.toHaveBeenCalled();
  expect(cardOutbound).not.toHaveBeenCalled();
});

it("excludes an old coupon shortcut from Amazon Quikr search", async () => {
  cardContext.mockResolvedValue({ ...card, channel: "amazon" });
  rpc.mockResolvedValue({ data: { products: [] }, error: null });
  readGuide.mockResolvedValue({ body: "", entries: [
    { id: "shortcut:coupons", source: "link", title: "Find coupons", url: "", details: [] },
    { id: "shortcut:products", source: "link", title: "Find a product", url: "", details: [] },
  ] });
  matchGuide.mockResolvedValue({ found: false, result: null });
  const req = Object.assign(Readable.from([Buffer.from(JSON.stringify({ text: "Find coupons" }))]), {
    method: "POST", headers: { "content-type": "application/json" },
  }) as unknown as IncomingMessage;
  const res = { setHeader: vi.fn(), writeHead: vi.fn(), end: vi.fn() };
  await handleConsumerCards(req, res as unknown as ServerResponse,
    new URL("https://consumer.example/api/consumer/cards/QA-CARD/quikr"));
  expect(res.writeHead.mock.lastCall?.[0]).toBe(200);
  expect(matchGuide.mock.lastCall?.[1]).toMatchObject([{ id: "shortcut:products", url: "/p/QA-CARD/quikr" }]);
});

it("accepts scoped local client evidence only on the isolated development stack", async () => {
  const input = { id:"21111111-1111-4111-8111-111111111111", name:"quikr_turn_input", properties: {
    turn_id:"31111111-1111-4111-8111-111111111111", input:"text", branch:"client_shortcut", intent:"products",
    query:"show me products", used:"model_and_guide",
  }};
  try {
    vi.stubEnv("HOMMIO_LOCAL_QUIKR_TRACE", "1");
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SUPABASE_URL", "https://example.invalid");
    expect((await postCard("events", input)).status).toBe(400);
    vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:58531");
    expect((await postCard("events", input)).status).toBe(200);
    expect(upsertEvent).toHaveBeenCalledWith(expect.objectContaining({customer_id:824, properties:{
      version:1, source:"quikr_client", input:"text", branch:"client_shortcut", intent:"products",
      query:"show me products", turn_id:input.properties.turn_id,
    }}), {onConflict:"id",ignoreDuplicates:true});
    expect((await postCard("events", {...input,properties:{...input.properties,turn_id:"bad"}})).status).toBe(400);
    vi.stubEnv("NODE_ENV", "production");
    expect((await postCard("events", input)).status).toBe(400);
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("HOMMIO_LOCAL_QUIKR_TRACE", "0");
    expect((await postCard("events", input)).status).toBe(400);
  } finally { vi.unstubAllEnvs(); }
});
