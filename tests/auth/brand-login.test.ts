import { ServerResponse, type IncomingMessage } from "node:http";
import { Readable } from "node:stream";
import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { beforeEach, expect, it, vi } from "vitest";
import { handleAuthLogin } from "../../src/api/auth/handlers.js";

const { signIn, ensureCustomer } = vi.hoisted(() => ({ signIn: vi.fn(), ensureCustomer: vi.fn() }));
vi.mock("../../src/lib/supabase/server.js", () => ({
  createSupabaseServer: () => ({ auth: { signInWithPassword: signIn } }),
}));
vi.mock("../../src/lib/auth/ensureCurrentCustomer.js", () => ({ ensureCurrentCustomer: ensureCustomer }));

const user = { id: "dtc-auth-fixture", email: "brand-login@example.test" };
const credentials = { email: user.email, password: "fixture-password" };
const customer = { id: 51, auth_user_id: user.id, nickname: "QA Brand", status: 1, product_line: "dtc" };

beforeEach(() => {
  signIn.mockReset();
  ensureCustomer.mockReset().mockResolvedValue(customer);
});

async function login() {
  const request = Object.assign(Readable.from([Buffer.from(JSON.stringify(credentials))]), { headers: {} }) as unknown as IncomingMessage;
  const response = new ServerResponse(request);
  const body = vi.spyOn(response, "end");
  await handleAuthLogin(request, response);
  return { status: response.statusCode, body: JSON.parse(String(body.mock.calls[0]?.[0])) };
}

it("opens the correct DTC workspace after two temporary provider failures", async () => {
  const failure = { error: new AuthRetryableFetchError("fetch failed", 0) };
  signIn.mockResolvedValueOnce(failure).mockResolvedValueOnce(failure).mockResolvedValue({ data: { user }, error: null });

  expect(await login()).toEqual({ status: 200, body: { authUser: user, customer } });
  expect(signIn.mock.calls).toEqual([[credentials], [credentials], [credentials]]);
  expect(ensureCustomer).toHaveBeenCalledExactlyOnceWith(user);
});

it("reports an unavailable provider as retryable without loading a workspace", async () => {
  signIn.mockResolvedValue({ error: new AuthRetryableFetchError("fetch failed", 0) });

  expect(await login()).toEqual({ status: 503, body: { error: "Sign-in is temporarily unavailable. Try again." } });
  expect(signIn).toHaveBeenCalledTimes(3);
  expect(ensureCustomer).not.toHaveBeenCalled();
});

it("returns 401 and does not retry rejected credentials", async () => {
  signIn.mockResolvedValue({ error: new AuthApiError("Invalid login credentials", 400, "invalid_credentials") });

  expect(await login()).toEqual({ status: 401, body: { error: "Invalid login credentials" } });
  expect(signIn).toHaveBeenCalledTimes(1);
  expect(ensureCustomer).not.toHaveBeenCalled();
});
