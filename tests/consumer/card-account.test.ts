import { beforeEach, describe, expect, it, vi } from "vitest";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createHash } from "node:crypto";

// Only the storage transport and Shopify are replaced. Cookie handling, state consumption,
// tenant checks, callback, session lookup and sign-out run through the real handlers.
const simRpc = vi.hoisted(()=>vi.fn())
const rows = vi.hoisted(() => ({
  customer_shopify_config: [] as Record<string, any>[],
  hommio_device_session: [] as Record<string, any>[],
  hommio_device_oauth: [] as Record<string, any>[],
}));
const shop = vi.hoisted(() => ({
  customer_id: 1,
  shop_domain: "first.myshopify.com",
  status:"active",customer_account_revision:"v1",customer_account_type:"public",
  shopify_customer_account_client_id: "app",
}));
const refreshKlaviyo = vi.hoisted(() => vi.fn<(...args: unknown[]) => Promise<void>>());
vi.mock("../../src/api/card-klaviyo.js", () => ({ refreshCardKlaviyoAfterLogin: refreshKlaviyo }));
vi.mock("../../src/clients/supabase.client.js", () => ({
  getSupabase: () => ({
    rpc: (name: string, args: { p_sn: string; p_customer: number; p_hash: string }) => {
      if (name === 'hommio_sim_features') return simRpc(args)
      if (name === "hommio_disconnect_card_session") {
        rows.hommio_device_session = rows.hommio_device_session.filter(row =>
          row.customer_id !== args.p_customer || row.sn !== args.p_sn || row.token_hash !== args.p_hash);
        return { error: null };
      }
      return { maybeSingle: () => ({ data: { customer_id: 1, sn: args.p_sn, channel: "dtc" } }) };
    },
    from: (table: keyof typeof rows) => {
      const filters: ((row: Record<string, any>) => boolean)[] = [];
      let patch = {};
      let deletion = false;
      function execute() {
        const matches = rows[table].filter((r) => filters.every((f) => f(r)));
        if (deletion)
          rows[table] = rows[table].filter((r) => !matches.includes(r));
        matches.forEach(row=>Object.assign(row,patch));
        return matches;
      }
      const q = {
        insert: (r: Record<string, any>) => {
          rows[table].push(r);
          return { error: null };
        },
        update: (data: object) => {patch=data; return q;},
        delete: () => {
          deletion = true;
          return q;
        },
        select: () => q,
        eq: (k: string, v: unknown) => {
          filters.push((r) => r[k] === v);
          return q;
        },
        gt: (k: string, v: string) => {
          filters.push((r) => r[k] > v);
          return q;
        },
        maybeSingle: () => ({ data: execute()[0] ?? null }),
        then: (done: (v: unknown) => void) =>
          done({ data: execute(), error: null }),
      };
      return q;
    },
  }),
}));
vi.mock("../../src/repositories/customer-shopify-config.repo.js", () => ({
  getShopifyConfigByCustomerId: () => shop,
}));
vi.mock("../../src/api/shopify-customer-oauth.js", () => ({
  getCustomerOAuthAppConfig: () => ({
    customerId: 1,
    clientId: "app",
    clientSecret: null,
  }),
}));
vi.mock("../../src/shopify/customer-account.api.js", async (original) => ({
  ...(await original<
    typeof import("../../src/shopify/customer-account.api.js")
  >()),
  discoverOpenIdConfiguration: () => ({
    authorization_endpoint: "https://shop.example/authorize",
    token_endpoint: "https://shop.example/token",
  }),
  discoverCustomerAccountApi: () => ({
    graphql_api: "https://shop.example/graphql",
  }),
  exchangeCustomerAuthorizationCode: ({ code }: { code: string }) => ({
    access_token: "token-" + code,
  }),
  fetchShopifyCustomerProfile: (_: string, token: string) => ({
    id: token === "token-bad-profile" ? "" : token,
    email: token.slice(6) + "@example.test",
  }),
}));
import {
  cardAccount,
  simulationFeature,
  cardOAuthCallback,
} from "../../src/api/card-account.js";
import type { CardContext } from "../../src/api/registered-card.js";
const card: CardContext = {
  sn: "TEST-1",
  customer_id: 1,
  channel: "dtc",
  brand: "Fixture",
  box_id: "box",
};
function request(cookie = "") {
  return { headers: { cookie } } as IncomingMessage;
}
function response() {
  const headers = new Map<string, string | string[]>();
  const result = {
    status: 0,
    body: "",
    getHeader: (k: string) => headers.get(k),
    setHeader: (k: string, v: string | string[]) => headers.set(k, v),
    writeHead: (status: number, h: Record<string, string>) => {
      result.status = status;
      for (const [k, v] of Object.entries(h)) headers.set(k, v);
    },
    end: (v = "") => {
      result.body = v;
    },
    location: () => String(headers.get("Location")),
    cookies: () =>
      ((headers.get("Set-Cookie") ?? []) as string[]).map(
        (v) => v.split(";")[0]!,
      ),
  };
  return { result, res: result as unknown as ServerResponse };
}
async function start() {
  const { result, res } = response();
  await cardAccount(request(), res, card, "connect");
  const state = new URL(result.location()).searchParams.get("state")!;
  return { state, cookie: result.cookies()[0]! };
}
async function complete(state: string, cookie: string, code: string) {
  const { result, res } = response();
  await cardOAuthCallback(
    request(cookie),
    res,
    new URL(
      "https://consumer.example/api/consumer/shopify/callback?" +
        new URLSearchParams({ state, code }),
    ),
  );
  return result;
}
async function account(cookie = "", target = card) {
  const { result, res } = response();
  await cardAccount(request(cookie), res, target, "me");
  return JSON.parse(result.body);
}
describe("Shopify connection on one browser and one registered card", () => {
  beforeEach(() => {
    rows.hommio_device_oauth = [];
    rows.hommio_device_session = [];
    refreshKlaviyo.mockReset().mockResolvedValue(undefined);
    vi.stubEnv("HOMMIO_CONSUMER_ORIGIN", "https://consumer.example");
  });
  it("consumes an admin test once and verifies only the same revision without a session or loyalty effects",async()=>{
    const callback="https://consumer.example/api/consumer/shopify/callback";
    rows.customer_shopify_config=[{...shop}];
    for (const scenario of ["cancel","stale","failed","valid"]) {
      const ticket=scenario.padEnd(43,"x");
      rows.hommio_device_oauth.push({state_hash:createHash("sha256").update("setup:"+ticket).digest("hex"),
        sn:card.sn,customer_id:1,shop_domain:shop.shop_domain,setup_revision:"v1",setup_callback_url:callback,
        expires_at:new Date(Date.now()+60000).toISOString()});
      const {res,result}=response();
      await cardAccount(request(),res,card,"connect",undefined,ticket);
      const retry=response();
      await cardAccount(request(),retry.res,card,"connect",undefined,ticket);
      expect(retry.result.status).toBe(400);
      const state=new URL(result.location()).searchParams.get("state")!;
      if(scenario==="stale")shop.customer_account_revision="v2";
      const reply=await complete(state,result.cookies()[0]!,scenario==="cancel"?"":scenario==="failed"?"bad-profile":"alice");
      shop.customer_account_revision="v1";
      expect((await complete(state,result.cookies()[0]!,"replay")).status).toBe(400);
      expect(reply.body).not.toContain("alice");
      if (scenario==="failed") {
        expect(reply.status).toBe(400);
        expect(rows.customer_shopify_config[0]!.customer_account_failed_at).toBeTruthy();
      }
      if (scenario==="valid") {
        expect(reply.status).toBe(200);
        const receipt=reply.cookies().join("; ");
        const revisit=await complete(state,receipt,"alice");
        expect(revisit.status).toBe(200);
        expect(revisit.body).toContain("Sign-in verified");
        expect((await complete(state,receipt,"different")).status).toBe(400);
        expect((await complete("z".repeat(43),receipt,"alice")).status).toBe(400);
        const time=vi.spyOn(Date,"now").mockReturnValue(Date.now()+121_000);
        try { expect((await complete(state,receipt,"alice")).status).toBe(400); }
        finally { time.mockRestore(); }
        expect((await complete(state,"","alice")).status).toBe(400);
        expect(rows.customer_shopify_config[0]!.customer_account_failed_at).toBeNull();
        expect(rows.customer_shopify_config[0]!.customer_account_verified_callback).toBe(callback);
      }
      expect(Boolean(rows.customer_shopify_config[0]!.customer_account_verified_at)).toBe(scenario==="valid");
      expect(rows.hommio_device_session).toHaveLength(0);
      expect(refreshKlaviyo).not.toHaveBeenCalled();
    }
  });
  it("requires the browser that started OAuth, consumes state once, and separates two accounts and logout", async () => {
    const a = await start(),
      b = await start();
    expect((await complete(a.state, b.cookie, "alice")).status).toBe(400);
    expect(rows.hommio_device_oauth).toHaveLength(2);
    const connectedA = await complete(a.state, a.cookie, "alice");
    const cookieA = connectedA
      .cookies()
      .find((s) => s.startsWith("hommio_session_"))!;
    expect(cookieA).toBeTruthy();
    expect(rows.hommio_device_session[0]!.shopify_customer_id).toBe("token-alice");
    expect(rows.hommio_device_session[0]!.email).toBeUndefined();
    expect(rows.hommio_device_session[0]!.token_hash).toBe(
      createHash("sha256").update(cookieA.split("=")[1]!).digest("hex"),
    );
    expect((await complete(a.state, a.cookie, "replay")).status).toBe(400);
    expect(await account()).toEqual({ connected: false, canConnect: true });
    expect(await account(cookieA)).toEqual({
      connected: true,
    });
    expect(await account(cookieA, { ...card, sn: "TEST-2" })).toEqual({
      connected: false, canConnect: true,
    });
    const cookieB = (await complete(b.state, b.cookie, "bob"))
      .cookies()
      .find((s) => s.startsWith("hommio_session_"))!;
    expect(await account(cookieB)).toEqual({
      connected: true,
    });
    await cardAccount(request(cookieB), response().res, card, "disconnect");
    expect(await account(cookieB)).toEqual({ connected: false, canConnect: true });
    expect(await account(cookieA)).toEqual({
      connected: true,
    });
  });
  it("does not bind an expired flow or an Amazon card", async () => {
    const a = await start();
    rows.hommio_device_oauth[0]!.expires_at = "2000-01-01T00:00:00Z";
    expect((await complete(a.state, a.cookie, "alice")).status).toBe(400);
    const { result, res } = response();
    await cardAccount(
      request(),
      res,
      { ...card, channel: "amazon" },
      "connect",
    );
    expect(result.status).toBe(404);
    expect(rows.hommio_device_session).toHaveLength(0);
  });
  it("exposes a sign-in action only when both the brand and the consumer callback are ready", async () => {
    expect(await account()).toMatchObject({ canConnect: true });
    vi.stubEnv("HOMMIO_CONSUMER_ORIGIN", "http://127.0.0.1:5173");
    expect(await account()).toMatchObject({ canConnect: false });
    vi.stubEnv("HOMMIO_CONSUMER_ORIGIN", "https://consumer.example");
    const original = shop.shopify_customer_account_client_id;
    try {
      shop.shopify_customer_account_client_id = "";
      expect(await account()).toMatchObject({ canConnect: false });
    } finally {
      shop.shopify_customer_account_client_id = original;
    }
  });
  it("returns to the card wallet with a visible result after approval or cancellation", async () => {
    const first = await start();
    expect((await complete(first.state, first.cookie, "alice")).location()).toBe("/p/TEST-1/coupons?connect=success");
    const second = await start();
    expect((await complete(second.state, second.cookie, "")).location()).toBe("/p/TEST-1/coupons?connect=cancelled");
  });
  it("redirects before the saved card session finishes background Klaviyo refresh", async () => {
    let finishRefresh!: () => void;
    refreshKlaviyo.mockImplementation(() => new Promise<void>(resolve => { finishRefresh = resolve; }));
    const attempt = await start();
    const connected = await complete(attempt.state, attempt.cookie, "alice");
    expect(connected.location()).toBe("/p/TEST-1/coupons?connect=success");
    expect(refreshKlaviyo).toHaveBeenCalledWith(expect.objectContaining({ customer_id: 1, sn: "TEST-1" }),
      rows.hommio_device_session[0]!.token_hash);
    finishRefresh();
  });
  it("keeps a successful login when the Klaviyo refresh rejects", async () => {
    refreshKlaviyo.mockRejectedValue(new Error("provider unavailable"));
    const attempt = await start();
    const connected = await complete(attempt.state, attempt.cookie, "alice");
    expect(connected.location()).toBe("/p/TEST-1/coupons?connect=success");
    const session = connected.cookies().find(cookie => cookie.startsWith("hommio_session_"))!;
    expect(await account(session)).toMatchObject({ connected: true });
  });
});

it('simulated Shopify uses the real authorization flow, consumes state once and never writes a live session',async()=>{
  vi.stubEnv("HOMMIO_CONSUMER_ORIGIN", "https://consumer.example")
  const sn='VOL-O156-B02-02AE4F2562D1E88D003BC6C75FA9E9DA'
  const ticket='13cfc76a-7361-4a6b-a8d5-646ceaea589e'
  const key='a'.repeat(64)
  let pending:any,session:string|undefined
  const originalSessions=rows.hommio_device_session.slice()
  const writes=refreshKlaviyo.mock.calls.length
  simRpc.mockImplementation(({operation, args:a})=>{
    let data:any=null
    if(operation==='consume'){
      if(pending && pending.state_hash===a.state_hash&&pending.browser_hash===a.browser_hash){
        data={...pending,sn,customer_id:1,visit_token:ticket}
        pending=null
      }
    }else if(a.token===ticket){
      if(operation==='context')data={key,customer:1}
      if(operation==='start'){pending=a;data={started:true}}
      if(operation==='me')data={connected:!!session&&session===a.hash}
      if(operation==='bind'){session=a.hash;data={key};expect(a.customer).toBe('token-alice');expect(a.email).toBeUndefined()}
      if(operation==='disconnect'){session=undefined;data={connected:false}}
    }
    return {data,error:null}
  })
  async function feature(operation:string,cookie=''){
    const req=request(cookie)
    req.headers['x-sim-visit']=ticket
    const {result,res}=response()
    await simulationFeature(req,res,sn,operation)
    return result
  }
  expect(JSON.parse((await feature('me')).body)).toEqual({connected:false,canConnect:true})
  const challenge=await feature('connect')
  const state=new URL(JSON.parse(challenge.body).authorize).searchParams.get('state')!
  const proof=challenge.cookies()[0]!
  expect((await complete(state,'','alice')).status).toBe(400)
  const done=await complete(state,proof,'alice')
  expect(done.location()).toBe('/sim/app/p/'+sn+'/coupons?connect=success')
  expect((await complete(state,proof,'alice')).status).toBe(400)
  const cookie=done.cookies().find(c=>c.startsWith('hommio_sim_'))!
  expect(cookie).toBeTruthy()
  expect(JSON.parse((await feature('me',cookie)).body).connected).toBe(true)
  expect(JSON.parse((await feature('me')).body).connected).toBe(false)
  await feature('disconnect',cookie)
  expect(JSON.parse((await feature('me',cookie)).body).connected).toBe(false)
  expect(rows.hommio_device_session).toEqual(originalSessions)
  expect(refreshKlaviyo.mock.calls).toHaveLength(writes)
})

it("returns readable sign-in guidance for a browser opening an expired callback",async()=>{
  const {res,result}=response();
  await cardOAuthCallback({headers:{accept:"text/html"}} as IncomingMessage,res,new URL("https://cards.example/api/consumer/shopify/callback"));
  expect(result.status).toBe(400);
  expect(result.body).toContain("Open your magnet");
  expect(result.body).not.toMatch(/"error"|invalid|callback/i);
});
