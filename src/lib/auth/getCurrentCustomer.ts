import type { IncomingMessage, ServerResponse } from "node:http";
import type { JWK, User } from "@supabase/supabase-js";
import { supabaseFetch } from "../../clients/supabase.client.js";
import { env } from "../../config/env.js";
import { createSupabaseServer } from "../supabase/server.js";
import { getSupabase } from "../supabase/admin.js";
import { ensureCurrentCustomer } from "./ensureCurrentCustomer.js";
import type { CurrentCustomer, CustomerRecord } from "./types.js";

export const CUSTOMER_SELECT = "id, auth_user_id, nickname, email, avatar_url, status, product_line";
const AUTH_CACHE_TTL_MS = 20_000;
const SESSION_REFRESH_SKEW_MS = 15_000;

type CachedIdentity = {
  authUser: User;
  customer: CustomerRecord;
  expiresAt: number;
};

const identityCache = new Map<string, CachedIdentity>();
let signingKeys: { keys: JWK[]; expires: number } | undefined;

// Only public verification keys are warmed. The SDK handles rotation, misses and outages.
export async function primeSessionVerification(): Promise<void> {
  try {
    const url = new URL("/auth/v1/.well-known/jwks.json", env.supabaseUrl());
    const response = await supabaseFetch(url, { signal: AbortSignal.timeout(4000) });
    if (!response.ok) return;
    const { keys } = await response.json() as { keys?: JWK[] };
    const maxAge = /(?:^|,)[ ]*max-age=(\d+)/i.exec(response.headers.get("cache-control") ?? "");
    if (Array.isArray(keys) && keys.length && maxAge) {
      const seconds = Math.min(600, Number(maxAge[1])) - Number(response.headers.get("age") ?? 0);
      signingKeys = { keys, expires: Date.now() + seconds * 1000 };
    }
  } catch {
    // Verification still runs through getClaims when the public endpoint is unavailable.
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sessionCookieKey(req: IncomingMessage): string {
  // A channel preference can change without changing the authenticated session.
  return (req.headers.cookie ?? "").split(";").map(part => part.trim())
    .filter(part => part && !part.startsWith("hommio_channel=")).join("; ");
}

export function forgetCurrentCustomer(req: IncomingMessage): void {
  identityCache.delete(sessionCookieKey(req));
}

function cachedIdentity(req: IncomingMessage): CachedIdentity | null {
  const key = sessionCookieKey(req);
  if (!key) return null;
  const hit = identityCache.get(key);
  if (!hit) return null;
  if (hit.expiresAt <= Date.now()) {
    identityCache.delete(key);
    return null;
  }
  return hit;
}

function rememberIdentity(req: IncomingMessage, authUser: User, customer: CustomerRecord) {
  const key = sessionCookieKey(req);
  if (!key) return;
  identityCache.set(key, {
    authUser,
    customer,
    expiresAt: Date.now() + AUTH_CACHE_TTL_MS,
  });
}

// Login has just loaded this customer row. Consume it once after the next
// request independently verifies the user, then resume the normal lookup.
const loginCustomers = new Map<string, CustomerRecord>();

export function rememberLoginCustomer(customer: CustomerRecord): void {
  const id=customer.auth_user_id;
  loginCustomers.set(id,customer);
  setTimeout(() => {
    if(loginCustomers.get(id)===customer) loginCustomers.delete(id);
  },5000).unref();
}

const customerReads = new Map<string, Promise<CustomerRecord | null>>();

function loadCustomer(authUserId: string): Promise<CustomerRecord | null> {
  const pending = customerReads.get(authUserId);
  if (pending) return pending;
  const read = fetchCustomer(authUserId).finally(() => customerReads.delete(authUserId));
  customerReads.set(authUserId, read);
  return read;
}

async function fetchCustomer(authUserId: string): Promise<CustomerRecord | null> {
  if (!authUserId) return null;

  const { data, error } = await getSupabase()
    .from("customer")
    .select(CUSTOMER_SELECT)
    .eq("auth_user_id", authUserId)
    .maybeSingle();

  if (error) throw error;
  return data as CustomerRecord | null;
}

async function resolveAuthUser(
  supabase: ReturnType<typeof createSupabaseServer>,
): Promise<User | null> {
  const { data: { session } } = await supabase.auth.getSession();
  const expiresAtMs = (session?.expires_at ?? 0) * 1000;
  if (session?.user?.id && expiresAtMs > Date.now() + SESSION_REFRESH_SKEW_MS) {
    const options = signingKeys && signingKeys.expires > Date.now() ? { jwks: { keys: signingKeys.keys } } : undefined;
    const { data, error } = await supabase.auth.getClaims(session.access_token, options);
    return !error && data?.claims.sub === session.user.id ? session.user : null;
  }
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError || !user?.id) return null;
  return user;
}

/**
 * 服务端唯一用户入口：从 Session Cookie 解析 auth user，并关联 customer。
 */
export async function getCurrentCustomer(
  req: IncomingMessage,
  res: ServerResponse,
  lookupCustomer: (authUserId: string) => Promise<CustomerRecord | null> = loadCustomer,
): Promise<CurrentCustomer | null> {
  const supabase = createSupabaseServer(req, res);
  const cached = cachedIdentity(req);
  if (cached) {
    return {
      authUser: cached.authUser,
      customer: cached.customer,
      supabase,
    };
  }

  const user = await resolveAuthUser(supabase);
  if (!user?.id) return null;

  const fromLogin = loginCustomers.get(user.id);
  if (fromLogin) loginCustomers.delete(user.id);
  let customer = fromLogin ?? await lookupCustomer(user.id);
  if (!customer) {
    await sleep(150);
    customer = await lookupCustomer(user.id);
  }
  if (!customer) {
    customer = await ensureCurrentCustomer(user);
  }

  if (customer.auth_user_id !== user.id) {
    throw new Error("Customer record does not match authenticated user");
  }

  rememberIdentity(req, user, customer);
  return {
    authUser: user,
    customer,
    supabase,
  };
}
