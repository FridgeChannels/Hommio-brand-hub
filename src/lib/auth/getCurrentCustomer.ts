import type { IncomingMessage, ServerResponse } from "node:http";
import type { JWK } from "@supabase/supabase-js";
import { supabaseFetch } from "../../clients/supabase.client.js";
import { env } from "../../config/env.js";
import { createSupabaseServer } from "../supabase/server.js";
import { getSupabase } from "../supabase/admin.js";
import { ensureCurrentCustomer } from "./ensureCurrentCustomer.js";
import type { CurrentCustomer, CustomerRecord, WorkspaceAuthUser } from "./types.js";
import { readCookie } from "../supabase/cookies.js";
import { brandTeam, membershipId, selectTeam, TEAM_COOKIE } from "./brand-team.js";
import { INVITED_ACCOUNT_STATUS, WORKSPACE_MEMBER_STATUS, WORKSPACE_READONLY_STATUS } from "./types.js";

export const CUSTOMER_SELECT = "id, auth_user_id, nickname, email, avatar_url, status, product_line";
const AUTH_CACHE_TTL_MS = 20_000;
const SESSION_REFRESH_SKEW_MS = 15_000;

type CachedIdentity = {
  authUser: WorkspaceAuthUser;
  customer: CustomerRecord;
  expiresAt: number;
};

const identityCache = new Map<string, CachedIdentity>();
const scopedIdentities = new WeakMap<IncomingMessage, CurrentCustomer>();
let signingKeys: { keys: JWK[]; expires: number } | undefined;

export function isReadonlyWorkspaceRequest(req: IncomingMessage): boolean {
  return scopedIdentities.get(req)?.customer.status === WORKSPACE_READONLY_STATUS;
}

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

function rememberIdentity(req: IncomingMessage, authUser: WorkspaceAuthUser, customer: CustomerRecord, verifiedUntil: number) {
  const key = sessionCookieKey(req);
  const now = Date.now();
  if (!key || verifiedUntil <= now) return;
  identityCache.set(key, {
    authUser,
    customer,
    expiresAt: Math.min(now + AUTH_CACHE_TTL_MS, verifiedUntil),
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

export function loadCustomer(authUserId: string): Promise<CustomerRecord | null> {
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

export async function resolveWorkspaceCustomer(account: CustomerRecord): Promise<CustomerRecord | null> {
  // Member is a per-request role, never a stored customer status.
  if (account.status === WORKSPACE_MEMBER_STATUS || account.status === INVITED_ACCOUNT_STATUS) return null;
  if (account.status !== WORKSPACE_READONLY_STATUS) return account;

  const { data, error } = await getSupabase().from("hommio_brand_readonly_member")
    .select("workspace:customer!brand_customer_id(id,nickname,avatar_url,status,product_line)")
    .eq("member_customer_id", account.id)
    .maybeSingle<{ workspace: Pick<CustomerRecord, "id" | "nickname" | "avatar_url" | "status" | "product_line"> | null }>();
  if (error) throw error;
  const workspace = data?.workspace;
  if (workspace?.status !== 1) return null;
  const { id, nickname, avatar_url, product_line } = workspace;
  return { ...account, id, nickname, avatar_url, product_line };
}

async function resolveAuthUser(
  supabase: ReturnType<typeof createSupabaseServer>,
): Promise<{ user: WorkspaceAuthUser; verifiedUntil: number } | null> {
  const { data: { session } } = await supabase.auth.getSession();
  const expiresAtMs = (session?.expires_at ?? 0) * 1000;
  if (session?.user?.id && expiresAtMs > Date.now() + SESSION_REFRESH_SKEW_MS) {
    const options = signingKeys && signingKeys.expires > Date.now() ? { jwks: { keys: signingKeys.keys } } : undefined;
    const { data, error } = await supabase.auth.getClaims(session.access_token, options);
    const claims = data?.claims;
    if (error || !claims || claims.sub !== session.user.id) return null;
    const verifiedUntil = claims.exp * 1000;
    if (!Number.isFinite(verifiedUntil) || verifiedUntil <= Date.now()) return null;
    return { user: {
      id: claims.sub,
      email: claims.email,
      user_metadata: claims.user_metadata ?? {},
      app_metadata: claims.app_metadata ?? {},
    }, verifiedUntil };
  }
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();
  if (userError || !user?.id) return null;
  return { user, verifiedUntil: 0 };
}

/**
 * 服务端唯一用户入口：从 Session Cookie 解析 auth user，并关联 customer。
 */
export async function getCurrentCustomer(
  req: IncomingMessage,
  res: ServerResponse,
  lookupCustomer: (authUserId: string) => Promise<CustomerRecord | null> = loadCustomer,
): Promise<CurrentCustomer | null> {
  const scoped = scopedIdentities.get(req);
  if (scoped) return scoped;
  const supabase = createSupabaseServer(req, res);
  const selected = readCookie(req, TEAM_COOKIE);
  const cached = cachedIdentity(req);
  const verified = cached ? null : await resolveAuthUser(supabase);
  const user = cached?.authUser ?? verified?.user;
  if (!user) return null;

  let account = cached?.customer;
  if (!account) {
    // A joined first read is keyed to the original account, never the selected brand.
    const lookup = selected ? loadCustomer : lookupCustomer;
    const fromLogin = loginCustomers.get(user.id);
    if (fromLogin) loginCustomers.delete(user.id);
    account = fromLogin ?? await lookup(user.id) ?? undefined;
    if (!account) {
      await sleep(150);
      account = await lookup(user.id) ?? await ensureCurrentCustomer(user);
    }
    if (account.auth_user_id !== user.id) throw new Error("Customer record does not match authenticated user");
    rememberIdentity(req, user, account, verified?.verifiedUntil ?? 0);
  }

  const sharedOnly = account.status === INVITED_ACCOUNT_STATUS;
  if (user.app_metadata?.hommio_member_only === true && !sharedOnly) return null;
  let workspace = await resolveWorkspaceCustomer(account);
  if (selected) {
    const brand = (account.status === 1 || sharedOnly) && membershipId.test(selected)
      ? await brandTeam(user.id, "open", selected) : null;
    if (!brand) {
      selectTeam(res, "");
      return null;
    }
    workspace = { ...account, id: brand.id, nickname: brand.nickname, product_line: brand.product_line,
      avatar_url: brand.avatar_url, status: WORKSPACE_MEMBER_STATUS };
  }
  if (!workspace) return null;
  const expected = req.headers["x-hommio-workspace"];
  if (expected && expected !== String(workspace.id)) return null;
  const current = { authUser: user, customer: workspace, supabase, ...(sharedOnly ? {sharedOnly:true} : {}) };
  if (selected || workspace.status === WORKSPACE_READONLY_STATUS) scopedIdentities.set(req, current);
  return current;
}
