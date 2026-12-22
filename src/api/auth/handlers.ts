import type { IncomingMessage, ServerResponse } from "node:http";
import { createClient, isAuthRetryableFetchError } from "@supabase/supabase-js";
import { readJsonBody, json, errorJson } from "../http.js";
import { createSupabaseServer } from "../../lib/supabase/server.js";
import { getSupabase } from "../../lib/supabase/admin.js";
import { forgetCurrentCustomer, getCurrentCustomer, rememberLoginCustomer, resolveWorkspaceCustomer } from "../../lib/auth/getCurrentCustomer.js";
import { INVITED_ACCOUNT_STATUS, WORKSPACE_MEMBER_STATUS, WORKSPACE_READONLY_STATUS } from "../../lib/auth/types.js";
import { ensureCurrentCustomer } from "../../lib/auth/ensureCurrentCustomer.js";
import { workspaceAccount } from "../tenant-context.js";
import { brandTeam, selectTeam, TEAM_COOKIE } from "../../lib/auth/brand-team.js";
import { safeRedirectPath } from "../../lib/auth/safe-redirect.js";
import { readCookie, serializeCookie, appendSetCookies } from "../../lib/supabase/cookies.js";
import { requireApiKey } from "../../lib/auth/api-key.js";
import { env } from "../../config/env.js";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function retryTemporaryAuthFailure<T extends { error: unknown }>(request: () => Promise<T>): Promise<T> {
  let result = await request();
  for (const delay of [150, 350]) {
    if (!isAuthRetryableFetchError(result.error)) break;
    await sleep(delay);
    result = await request();
  }
  return result;
}

function redirect(res: ServerResponse, location: string): void {
  const headers: Record<string, string | string[]> = { Location: location };
  const setCookie = res.getHeader("Set-Cookie");
  if (setCookie) headers["Set-Cookie"] = setCookie as string | string[];
  res.writeHead(302, headers);
  res.end();
}

function clearPostLoginRedirectCookie(res: ServerResponse): void {
  appendSetCookies(res, [
    serializeCookie("post_login_redirect", "", {
      path: "/",
      maxAge: 0,
      sameSite: "lax",
    }),
  ]);
}

// A first-login claim can only succeed once. Older databases may lack the migration.
const seenDashboardCustomers = new Set<number>();
let retryFirstLoginColumnAt = 0;

async function claimFirstDashboardLogin(customerId: number): Promise<boolean> {
  if (seenDashboardCustomers.has(customerId) || Date.now() < retryFirstLoginColumnAt) return false;
  const { data, error } = await getSupabase()
    .from("customer")
    .update({ setup_first_login_seen_at: new Date().toISOString() })
    .eq("id", customerId)
    .is("setup_first_login_seen_at", null)
    .select("id")
    .maybeSingle();

  if (error) {
    const missingSetupColumn =
      (error.code === "42703" || error.code === "PGRST204")
      && error.message.includes("setup_first_login_seen_at");
    if (missingSetupColumn) {
      retryFirstLoginColumnAt = Date.now() + 60_000;
      console.warn("[auth] setup first-login migration is pending; continuing without automatic setup");
      return false;
    }
    throw error;
  }
  if (seenDashboardCustomers.size >= 2048) seenDashboardCustomers.delete(seenDashboardCustomers.values().next().value!);
  seenDashboardCustomers.add(customerId);
  return Boolean(data);
}

export async function handleAuthLogin(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  try {
    const body = await readJsonBody<{ email?: string; password?: string }>(req);
    const email = body.email?.trim();
    const password = body.password;

    if (!email || !password) {
      errorJson(res, 400, "Email and password are required");
      return;
    }

    const supabase = createSupabaseServer(req, res);
    const { data, error } = await retryTemporaryAuthFailure(() => supabase.auth.signInWithPassword({ email, password }));
    if (error) {
      if (isAuthRetryableFetchError(error)) errorJson(res, 503, "Sign-in is temporarily unavailable. Try again.");
      else errorJson(res, 401, error.message);
      return;
    }
    if (!data.user) {
      errorJson(res, 401, "Sign-in failed");
      return;
    }

    await sleep(500);
    const account = await ensureCurrentCustomer(data.user);
    let customer = await resolveWorkspaceCustomer(account);
    let selected: string | undefined;
    if (account.status === INVITED_ACCOUNT_STATUS) {
      const list = await brandTeam(data.user.id, "list");
      selected = list?.workspaces?.[0]?.id;
      const brand = selected && await brandTeam(data.user.id, "open", selected);
      if (brand) customer = {...account, ...brand, status: WORKSPACE_MEMBER_STATUS};
    }
    if (!customer) {
      await supabase.auth.signOut({ scope: "local" });
      errorJson(res, 403, "This account has no assigned workspace");
      return;
    }
    if (selected || readCookie(req, TEAM_COOKIE)) selectTeam(res, selected ?? "");
    if (account.auth_user_id === data.user.id) rememberLoginCustomer(account);

    json(res, 200, {
      authUser: { id: data.user.id, email: data.user.email },
      customer,
    });
  } catch (err) {
    errorJson(res, 500, err instanceof Error ? err.message : "Sign-in failed");
  }
}

export async function handleAuthLogout(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const message = "Could not sign out. Try again.";
  try {
    const supabase = createSupabaseServer(req, res);
    const { error } = await retryTemporaryAuthFailure(() => supabase.auth.signOut({ scope: "local" }));
    if (isAuthRetryableFetchError(error)) {
      errorJson(res, 503, message);
      return;
    }
    if (error) throw error;
    if (readCookie(req, TEAM_COOKIE)) selectTeam(res, "");
    forgetCurrentCustomer(req);
    json(res, 200, { ok: true });
  } catch {
    errorJson(res, 500, message);
  }
}

export async function handleAuthMe(
  req: IncomingMessage,
  res: ServerResponse,
  options?: { readOnly?: boolean },
): Promise<void> {
  try {
    const current = await getCurrentCustomer(req, res);
    if (!current) {
      errorJson(res, 401, "Unauthorized");
      return;
    }

    res.setHeader("Cache-Control", "private, no-store");
    const isFirstLogin = options?.readOnly || current.customer.status === WORKSPACE_READONLY_STATUS || current.customer.status === WORKSPACE_MEMBER_STATUS
      ? false : await claimFirstDashboardLogin(Number(current.customer.id));

    json(res, 200, { ...workspaceAccount(current), isFirstLogin });
  } catch (err) {
    errorJson(res, 500, err instanceof Error ? err.message : "Failed to load user profile");
  }
}

const EMAIL_OTP_TYPES = new Set([
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "email",
]);

async function finishAuthCallback(
  req: IncomingMessage,
  res: ServerResponse,
  url?: URL,
): Promise<void> {
  if (readCookie(req, TEAM_COOKIE)) selectTeam(res, "");
  const current = await getCurrentCustomer(req, res);
  if (!current) {
    await sleep(500);
  }

  const queryRedirect = url ? safeRedirectPath(url.searchParams.get("next")) : null;
  const cookieRedirect = safeRedirectPath(readCookie(req, "post_login_redirect"));
  clearPostLoginRedirectCookie(res);
  redirect(res, queryRedirect ?? cookieRedirect ?? "/");
}

export async function handleAuthCallback(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
): Promise<void> {
  try {
    const supabase = createSupabaseServer(req, res);
    const tokenHash = url.searchParams.get("token_hash");
    const otpType = url.searchParams.get("type");
    const code = url.searchParams.get("code");

    console.log("[auth/callback] query:", { tokenHash: !!tokenHash, otpType, code: !!code });

    if (tokenHash && otpType && EMAIL_OTP_TYPES.has(otpType)) {
      const { error } = await supabase.auth.verifyOtp({
        token_hash: tokenHash,
        type: otpType as "signup" | "invite" | "magiclink" | "recovery" | "email_change" | "email",
      });
      if (error) {
        console.log("[auth/callback] verifyOtp error:", error.message);
        redirect(res, `/login?error=${encodeURIComponent(error.message)}`);
        return;
      }
      await finishAuthCallback(req, res, url);
      return;
    }

    if (code) {
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (error) {
        console.log("[auth/callback] exchangeCodeForSession error:", error.message);
        redirect(res, `/login?error=${encodeURIComponent(error.message)}`);
        return;
      }
      await finishAuthCallback(req, res, url);
      return;
    }

    redirect(res, "/login?error=invalid_callback");
  } catch (err) {
    const message = err instanceof Error ? err.message : "callback_failed";
    console.log("[auth/callback] exception:", message);
    redirect(res, `/login?error=${encodeURIComponent(message)}`);
  }
}

export async function handleAuthImpersonateLink(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  if (!requireApiKey(req, res)) return;

  try {
    const body = await readJsonBody<{ email?: string; next?: string }>(req);
    const email = body.email?.trim().toLowerCase();
    if (!email) {
      errorJson(res, 400, "email is required");
      return;
    }

    const next = safeRedirectPath(body.next) ?? "/";
    const siteUrl = env.publicSiteUrl || `http://localhost:${env.port}`;
    const redirectTo = `${siteUrl.replace(/\/$/, "")}/api/auth/callback?next=${encodeURIComponent(next)}`;

    const admin = createClient(env.supabaseUrl(), env.supabaseServiceRoleKey(), {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { data, error } = await admin.auth.admin.generateLink({
      type: "magiclink",
      email,
      options: { redirectTo },
    });

    if (error) {
      errorJson(res, 400, error.message);
      return;
    }

    const hashedToken = data?.properties?.hashed_token;
    if (!hashedToken) {
      errorJson(res, 500, "Failed to generate login link");
      return;
    }

    const url = `${siteUrl.replace(/\/$/, "")}/api/auth/callback?token_hash=${encodeURIComponent(hashedToken)}&type=magiclink&next=${encodeURIComponent(next)}`;

    json(res, 200, {
      url,
      expires_in: 300,
      email,
    });
  } catch (err) {
    errorJson(res, 500, err instanceof Error ? err.message : "Failed to issue login link");
  }
}
