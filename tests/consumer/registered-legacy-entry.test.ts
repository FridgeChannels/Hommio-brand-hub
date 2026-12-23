import { describe, it, expect, vi } from "vitest";
import type { IncomingMessage, ServerResponse } from "node:http";
import { handleGetTapContext } from "../../src/api/tap-context.js";
import { handleShopifyCustomerOAuthStart, handleShopifyCustomerUnlink } from "../../src/api/shopify-customer-oauth.js";

const legacyIdentity = vi.hoisted(() => vi.fn());
vi.mock("../../src/services/tap-context.service.js", () => ({
  TapContextError: class extends Error {},
  resolveTapContextBySn: vi.fn(async () => ({ sn: "TEST-1", magnetId: 7, shopDomain: "brand.myshopify.com", boundShopifyCustomerId: "legacy-owner" })),
}));
vi.mock("../../src/repositories/magnet.repo.js", () => ({ getMagnetById: async () => ({id:7,sn:"TEST-1",customer_id:1}), getMagnetBySn: async () => ({id:7,sn:"TEST-1",customer_id:1}) }));
vi.mock("../../src/repositories/fc-user-identity.repo.js", () => ({findLatestIdentityByMagnetId: legacyIdentity, unlinkShopifyCustomerIdentity: legacyIdentity}));
vi.mock("../../src/clients/supabase.client.js", () => ({ getSupabase: () => ({rpc: (_: string, args: {p_sn:string}) => ({
  maybeSingle: async () => ({data: args.p_sn === "TEST-1" ? {sn:"TEST-1"} : null, error:null}),
})})}));
function reply() {
  const headers: Record<string, string> = {};
  const result = {status:0, body:"", headers,
    setHeader: (key:string,v:string) => {headers[key]=v},
    writeHead: (status:number, values:Record<string,string>) => {result.status=status;Object.assign(headers,values)},
    end: (v="") => {result.body=v},
  };
  return {result,res:result as unknown as ServerResponse};
}
describe("old links after a card enters the shared-device experience", () => {
  it("keeps a historical customer ID out of the public tap response", async () => {
    vi.stubEnv("HOMMIO_CONSUMER_ORIGIN","https://cards.example.test");
    const {res,result}=reply();
    await handleGetTapContext(res,"test-1");
    expect(result.body).not.toContain("legacy-owner");
    expect(result.status).toBe(409);
  });
  it("moves old login and unlink links for the registered card to the current device account", async () => {
    vi.stubEnv("HOMMIO_CONSUMER_ORIGIN","https://cards.example.test");
    const req={headers:{}} as IncomingMessage;
    for(const handle of [handleShopifyCustomerOAuthStart,handleShopifyCustomerUnlink]) {
      const {res,result}=reply();
      await handle(req,res,new URL("https://brand.example.test/?shop=brand.myshopify.com&magnet_id=7"));
      expect(result.headers.Location).toBe("https://cards.example.test/p/TEST-1/me");
    }
    expect(legacyIdentity).not.toHaveBeenCalled();
  });
});

it("keeps a provider diagnostic out of the shopper's redirect",async()=>{
  const {handleShopifyCustomerOAuthCallback}=await import("../../src/api/shopify-customer-oauth.js");
  const {res,result}=reply();
  await handleShopifyCustomerOAuthCallback(res,new URL("https://cards.example/shopify/customer/callback?state=old&error=QA-internal-detail"));
  expect(result.headers.Location).not.toContain("QA-internal-detail");
  expect(result.headers.Location).toContain("login=error");
});

it("clears stale sign-in diagnostics from a successful return link", async () => {
  const { appendQueryToUrl } = await import("../../src/lib/auth/safe-redirect.js");
  const target = "https://cards.example/wallet?offer=tea&error=QA-internal&error_description=QA-detail";
  const result = new URL(appendQueryToUrl(target, { shopify_login: "success", error: undefined }));
  expect(result.searchParams.get("offer")).toBe("tea");
  expect(result.searchParams.has("error")).toBe(false);
  expect(result.searchParams.has("error_description")).toBe(false);
});
