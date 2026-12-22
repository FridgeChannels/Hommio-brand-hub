import type { IncomingMessage, ServerResponse } from "node:http";
import { createClient } from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";
import { handleIntegrationStatus } from "../../src/api/admin-integration-status.js";
import { AuthError } from "../../src/lib/auth/errors.js";

const { authorize, database, hasSecret } = vi.hoisted(() => ({
  authorize: vi.fn(), database: vi.fn(), hasSecret: vi.fn(),
}));
vi.mock("../../src/api/tenant-context.js", () => ({ getRequestCustomerId: authorize }));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: database }));
vi.mock("../../src/clients/secrets.client.js", () => ({
  hasSecret, klaviyoOauthTokenRef: (id: number) => "KLAVIYO_TOKEN_" + id,
}));

const path = "/api/admin/integration-status";
let rows: Record<string, Array<{ customer_id: number; [key: string]: unknown }>>;
let requests: { table: string; url: URL; method?: string }[];
let unavailableTable: string;

beforeEach(() => {
  rows = {};
  requests = [];
  unavailableTable = "";
  authorize.mockReset().mockResolvedValue(824);
  hasSecret.mockReset().mockResolvedValue(true);
  database.mockReturnValue(createClient("https://testing.supabase.co", "test", {
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input));
        const table = url.pathname.split("/").at(-1)!;
        requests.push({ table, url, method: init?.method });
        if (table === unavailableTable) return Response.json({ message: "Fixture unavailable" }, { status: 400 });
        return Response.json((rows[table] ?? []).filter(row =>
          (table === "customer"
            ? url.searchParams.get("auth_user_id") === "eq." + row.auth_user_id
            : url.searchParams.get("customer_id") === "eq." + row.customer_id) &&
          (!url.searchParams.has("provider") || url.searchParams.get("provider") === "eq." + row.provider)
        ));
      },
    },
    auth: { persistSession: false },
  }));
});

async function read(query = "channel=dtc", method = "GET") {
  const result = { status: 0, body: null as unknown, setHeader: vi.fn() };
  const res = {
    setHeader: result.setHeader,
    writeHead(status: number) { result.status = status; },
    end(data: string) { result.body = JSON.parse(data); },
  } as unknown as ServerResponse;
  await handleIntegrationStatus({ method } as IncomingMessage, res, new URL("http://localhost" + path + "?customer_id=5&" + query));
  return result;
}

it("exposes only configured DTC facts for the real tenant and uses read-only queries", async () => {
  rows.customer_shopify_config = [
    { customer_id: 824, shop_domain: "test.myshopify.com", access_token_ref: "access-ref", status: "active" },
    { customer_id: 5, shop_domain: "other.myshopify.com", access_token_ref: "different-ref", status: "active" },
  ];
  rows.customer_klaviyo_config = [
    { customer_id: 824, oauth_token_ref: "account-ref", account_name: "QA list", account_email: "masked@example.com", token_expires_at: "2000-01-01T00:00:00Z" },
  ];
  rows.hommio_integration = [
    { customer_id: 824, provider: "toki", status: "rejected", checked_at: "2026-12-02T00:00:00Z" },
    { customer_id: 824, provider: "unknown_provider", status: "ready" },
    { customer_id: 5, provider: "toki", status: "ready", secret_ref: "stored-ref" },
  ];
  const result = await read();
  expect(result.status).toBe(200);
  expect(result.setHeader).toHaveBeenCalledWith("Cache-Control", "private, no-store");
  expect(result.body).toEqual({ channel: "dtc", providers: {
    shopify: { status: "connected", shop: "test.myshopify.com" },
    klaviyo: { status: "refresh_required", account: "QA list" },
    toki: { status: "disconnected" },
  } });
  expect(hasSecret.mock.calls.flat().sort()).toEqual(["access-ref", "account-ref"]);
  expect(requests.map(({ table }) => table).sort()).toEqual(["customer_klaviyo_config", "customer_shopify_config", "hommio_integration"]);
  expect(requests.every(({ url, method }) => url.searchParams.get("customer_id") === "eq.824" && method === "GET")).toBe(true);
  expect(requests.find(({ table }) => table === "hommio_integration")?.url.searchParams.get("provider")).toBe("eq.toki");
});

it("distinguishes an unconfigured Amazon workspace from a saved seller with unknown authorization", async () => {
  rows.reorder_selling_account = [
    { customer_id: 824, status: "inactive", seller_id: "DISABLED" },
    { customer_id: 5, status: "active", seller_id: "OTHER" },
  ];
  expect((await read("channel=amazon")).body).toEqual({ channel: "amazon", providers: {
    amazon: { status: "disconnected", configured: false },
  } });
  rows.reorder_selling_account.push({ customer_id: 824, status: "active", seller_id: "PRIVATE", marketplace_code: "US" });
  expect((await read("channel=amazon")).body).toEqual({ channel: "amazon", providers: {
    amazon: { status: "unknown", configured: true },
  } });
  expect(requests.every(({ table }) => table === "reorder_selling_account")).toBe(true);
  expect(hasSecret).not.toHaveBeenCalled();
});

it("shows verified Amazon credentials only for the current tenant and marketplace", async () => {
  rows.reorder_selling_account = [
    { id: "other", customer_id: 5, status: "active", seller_id: "OTHER1", marketplace_code: "US", marketplace_domain: "amazon.com" },
    { id: "local", customer_id: 824, status: "active", seller_id: "SELLER824", marketplace_code: "US", marketplace_domain: "amazon.com" },
  ];
  expect((await read("channel=amazon")).body).toEqual({ channel: "amazon", providers: {
    amazon: { status: "connected", configured: true },
  } });
  expect(hasSecret).toHaveBeenCalledTimes(1);
  expect(hasSecret.mock.calls[0]?.[0]).toMatch(/^AMAZON_SP_API_[a-f0-9]{64}$/);
});

it("isolates provider failures and reads only the requested provider for details", async () => {
  unavailableTable = "customer_klaviyo_config";
  rows.hommio_integration = [{ customer_id: 824, provider: "toki", status: "ready", secret_ref: "stored-ref" }];
  expect((await read()).body).toEqual({ channel: "dtc", providers: {
    shopify: { status: "disconnected", shop: "" },
    klaviyo: { status: "unknown" },
    toki: { status: "connected" },
  } });
  requests.length = 0;
  expect((await read("channel=dtc&provider=toki")).body).toEqual({ channel: "dtc", providers: {
    toki: { status: "connected" },
  } });
  expect(requests.map(({ table }) => table)).toEqual(["hommio_integration"]);
  expect((await read("channel=amazon&provider=toki")).status).toBe(400);
});

it("rejects unauthorized reads and mutations before accessing provider records", async () => {
  authorize.mockRejectedValueOnce(new AuthError("No active session"));
  expect((await read()).status).toBe(401);
  expect((await read("channel=dtc", "POST")).status).toBe(405);
  expect(requests).toHaveLength(0);
});

it("reads only the real Shopify and Toki prerequisites for the DTC Membership workspace", async () => {
  rows.customer_shopify_config = [
    { customer_id: 824, shop_domain: "qa.myshopify.com", access_token_ref: "current-ref", status: "active" },
  ];
  rows.hommio_integration = [{ customer_id: 5, provider: "toki", status: "ready", secret_ref: "stored-ref" }];
  expect((await read("channel=dtc&view=membership")).body).toEqual({ channel: "dtc", providers: {
    shopify: { status: "connected", shop: "qa.myshopify.com" }, toki: { status: "disconnected" },
  } });
  expect(requests.map(({table})=>table).sort()).toEqual(["customer_shopify_config","hommio_integration"]);
  expect(hasSecret).toHaveBeenCalledExactlyOnceWith("current-ref");
  expect((await read("channel=amazon&view=membership")).status).toBe(400);
});

it("reads the persisted Shopify domain independently of the credential store on the first screen", async () => {
  rows.customer_shopify_config = [{ customer_id: 824, shop_domain: "current.myshopify.com", access_token_ref: "access-ref", status: "active" }];
  const result = await read("channel=dtc&provider=shopify&view=shop");
  expect(result.body).toEqual({ channel: "dtc", providers: { shopify: { status: "unknown", shop: "current.myshopify.com" } } });
  expect(hasSecret).not.toHaveBeenCalled();
  expect(requests.map(({ table }) => table)).toEqual(["customer_shopify_config"]);
});

it("joins the stored Shopify domain to the verified brand identity in the first database request", async () => {
  const customer = { id: 824, auth_user_id: "verified-824", nickname: "QA 824", email: null, avatar_url: null, status: 1 };
  rows.customer = [
    { customer_id: 824, ...customer, customer_shopify_config: { shop_domain: "ours.myshopify.com", access_token_ref: "internal", status: "active" } },
    { customer_id: 5, id: 5, auth_user_id: "other-auth", customer_shopify_config: { shop_domain: "other.myshopify.com" } },
  ];
  authorize.mockImplementationOnce(async (_req, _res, lookup) => {
    if (!lookup) return customer.id;
    const result = await lookup(customer.auth_user_id);
    expect(result?.auth_user_id).toBe(customer.auth_user_id);
    expect(result).not.toHaveProperty("customer_shopify_config");
    return result.id;
  });
  const result = await read("channel=dtc&provider=shopify&view=shop&auth_user_id=other-auth");
  expect(result.body).toEqual({ channel: "dtc", providers: { shopify: { status: "unknown", shop: "ours.myshopify.com" } } });
  expect(hasSecret).not.toHaveBeenCalled();
  expect(requests.map(({ table }) => table)).toEqual(["customer"]);
  expect(requests[0].url.searchParams.get("select")).toContain("customer_shopify_config(shop_domain,status,access_token_ref)");
});

it("reads the active same-shop membership directory and exposes configured benefits even before the first member visit",async()=>{
  rows.customer_shopify_config=[{customer_id:824,shop_domain:"qa.myshopify.com",access_token_ref:"current",status:"active"}];
  rows.hommio_integration=[{customer_id:824,provider:"toki",status:"ready",secret_ref:"stored-ref",toki_shop_domain:"qa.myshopify.com"}];
  rows.hommio_toki_membership=[{customer_id:824,tier_id:"gold",name:"Gold",benefits:["Free shipping"]}];
  expect((await read("channel=dtc&view=membership")).body).toMatchObject({membershipLevels:[{tier_id:"gold",name:"Gold",benefits:["Free shipping"]}]});
  const query=requests.find(r=>r.table==="hommio_toki_membership")?.url.searchParams;
  expect(query?.get("shop_domain")).toBe("eq.qa.myshopify.com");
  expect(query?.get("is_active")).toBe("eq.true");
});

it("checks the Shopify credential and reads same-shop levels concurrently in one Membership response", async () => {
  rows.customer_shopify_config = [{ customer_id: 824, shop_domain: "qa.myshopify.com", access_token_ref: "current", status: "active" }];
  rows.hommio_integration = [{ customer_id: 824, provider: "toki", status: "ready", secret_ref: "stored-ref", toki_shop_domain: "qa.myshopify.com" }];
  rows.hommio_toki_membership = [{ customer_id: 824, name: "Gold" }];
  let finishCheck!: (exists: boolean) => void;
  hasSecret.mockImplementationOnce(() => new Promise<boolean>(resolve => { finishCheck = resolve; }));
  const response = read("channel=dtc&view=membership");
  try {
    await vi.waitFor(() => {
      expect(hasSecret).toHaveBeenCalledExactlyOnceWith("current");
      expect(requests.some(({ table }) => table === "hommio_toki_membership")).toBe(true);
    }, { timeout: 500 });
  } finally {
    finishCheck?.(true);
  }
  expect((await response).body).toMatchObject({
    providers: { shopify: { status: "connected" }, toki: { status: "connected" } },
    membershipLevels: [{ name: "Gold" }],
  });

  hasSecret.mockResolvedValueOnce(false);
  const disconnected = (await read("channel=dtc&view=membership")).body;
  expect(disconnected).toMatchObject({ providers: { shopify: { status: "disconnected" } } });
  expect(disconnected).not.toHaveProperty("membershipLevels");

  rows.hommio_integration[0].toki_shop_domain = "other.myshopify.com";
  requests.length = 0;
  expect((await read("channel=dtc&view=membership")).body).toMatchObject({
    providers: { shopify: { status: "connected" }, toki: { status: "unknown" } },
    membershipLevels: null,
  });
  expect(requests.some(({ table }) => table === "hommio_toki_membership")).toBe(false);
});

it("reports an authorization renewal to Membership without showing stale tiers",async()=>{
  rows.customer_shopify_config=[{customer_id:824,shop_domain:"qa.myshopify.com",access_token_ref:"current",status:"active"}];
  rows.hommio_integration=[{customer_id:824,provider:"toki",status:"ready",secret_ref:"stored-ref",toki_shop_domain:"qa.myshopify.com",toki_reauthorization_required:true}];
  expect((await read("channel=dtc&view=membership")).body.providers.toki.status).toBe("refresh_required");
  expect(requests.some(row=>row.table==="hommio_toki_membership")).toBe(false);
});

it("distinguishes a detached Toki program from an expired authorization without exposing the reference", async () => {
  const query = "channel=dtc&provider=toki";
  const program = { customer_id: 824, provider: "toki", status: "ready", toki_reauthorization_required: true };
  rows.hommio_integration = [{...program, secret_ref: null}];
  expect((await read(query)).body).toEqual({ channel: "dtc", providers: { toki: {status: "disconnected"} } });
  expect(requests[0].url.searchParams.get("select")?.split(",")).toContain("secret_ref");
  rows.hommio_integration = [{...program, secret_ref: "stored-ref"}];
  expect((await read(query)).body).toEqual({ channel: "dtc", providers: { toki: {status: "refresh_required"} } });
});

it("reports a failed Klaviyo segment grant even when the access token has not expired", async () => {
  rows.customer_klaviyo_config = [{ customer_id:824, oauth_token_ref:"stored", token_expires_at:"2099-01-01",
    segment_sync_status:"authorization",segment_synced_at:"2026-12-20T14:00:00Z" }];
  expect((await read("channel=dtc&provider=klaviyo")).body).toMatchObject({providers:{klaviyo:{
    status:"refresh_required",syncStatus:"authorization",syncedAt:"2026-12-20T14:00:00Z"
  }}});
});

it("withholds a previous store's membership sync time from read-only settings", async () => {
  rows.customer_shopify_config = [{customer_id:824,shop_domain:"current.myshopify.com",status:"active",access_token_ref:"current"}];
  const integration = {customer_id:824,provider:"toki",status:"ready",secret_ref:"stored-ref",
    toki_shop_domain:"other.myshopify.com",toki_memberships_synced_at:"2026-12-20T03:00:00Z"};
  rows.hommio_integration=[integration];
  const query="channel=dtc&provider=toki&view=settings";
  expect((await read(query)).body).toEqual({channel:"dtc",providers:{toki:{status:"refresh_required"}}});
  integration.toki_shop_domain="current.myshopify.com";
  expect((await read(query)).body).toEqual({channel:"dtc",providers:{toki:{status:"connected",syncedAt:integration.toki_memberships_synced_at}}});
});
