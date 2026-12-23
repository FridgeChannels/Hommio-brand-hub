import { reviewScheduledLaunches } from "../services/campaign-launches.js";
import { isProviderSetupReturn, redirectToProviderPage } from "./brand-oauth-return.js";
import { refreshKlaviyoDirectory, requestKlaviyoDirectorySync } from "../klaviyo/segment-sync.js";
import { randomBytes, randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { getKlaviyoMultiBrandOAuthApp, getKlaviyoOAuthApp } from "../klaviyo/oauth-app.js";
import { readJsonBody, json, errorJson } from "./http.js";
import { assertRequestCanWriteConfig, getRequestCustomerId, requireCurrentCustomer } from "./tenant-context.js";
import { AuthError } from "../lib/auth/errors.js";
import {
  deleteSecret,
  storeSecret,
  klaviyoOauthTokenRef,
  klaviyoOauthRefreshRef,
} from "../clients/secrets.client.js";
import {
  generateCodeChallenge,
  generateCodeVerifier,
} from "../shopify/customer-account.api.js";
import * as klaviyoConfigRepo from "../repositories/customer-klaviyo-config.repo.js";
import { fetchKlaviyoAccountInfo } from "../clients/klaviyo.client.js";
import { disconnectKlaviyoAuthorization } from "../services/brand-config.service.js";
import {
  KLAVIYO_DEFAULT_SCOPES,
  resolveOAuthScopes,
} from "../klaviyo/klaviyo-oauth.tokens.js";

const KLAVIYO_AUTHORIZE_URL = "https://www.klaviyo.com/oauth/authorize";
const KLAVIYO_TOKEN_URL = "https://a.klaviyo.com/oauth/token";
export const klaviyoInstallPath = "/api/klaviyo/oauth/install";
const OAUTH_SESSION_TTL_MS = 10 * 60 * 1000;

const oauthSessions = new Map<
  string,
  { customerId: number; codeVerifier: string; createdAt: number; setup: boolean; verifyWorkspace: boolean }
>();

function getBasicAuthorizationHeader(clientId: string, clientSecret: string): string {
  return `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`;
}

interface KlaviyoTokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  token_type?: string;
  error?: string;
  error_description?: string;
}

async function exchangeCodeForTokens(
  customerId: number,
  code: string,
  codeVerifier: string,
): Promise<KlaviyoTokenResponse> {
  const app = getKlaviyoOAuthApp(customerId);
  if (!app) throw new Error("Klaviyo OAuth app is not configured");
  const { clientId, clientSecret, redirectUri } = app;

  const res = await fetch(KLAVIYO_TOKEN_URL, {
    method: "POST",
    headers: {
      Authorization: getBasicAuthorizationHeader(clientId, clientSecret),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      code_verifier: codeVerifier,
      redirect_uri: redirectUri,
    }),
  });

  const raw = await res.text();
  let data = {} as KlaviyoTokenResponse;
  try {
    data = JSON.parse(raw) as KlaviyoTokenResponse;
  } catch {
    // keep empty object
  }
  if (!res.ok || !data.access_token) {
    const detail = data.error_description || data.error || raw;
    throw new Error(`Klaviyo OAuth token exchange failed: ${detail}`);
  }
  return data;
}

export async function handleKlaviyoOAuthStart(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  try {
    const body = await readJsonBody<{ returnTo?: string }>(req);
    await assertRequestCanWriteConfig(req, res, "admin");
    const customerId = await getRequestCustomerId(req, res);

    const app = getKlaviyoOAuthApp(customerId);
    if (!app) {
      errorJson(res, 400, "Klaviyo OAuth app is not configured for this brand.");
      return;
    }

    json(res, 200, {
      authorizeUrl: klaviyoAuthorizeUrl(customerId, app, resolveOAuthScopes(customerId), isProviderSetupReturn("klaviyo", body.returnTo)),
    });
  } catch (err) {
    const status = err instanceof AuthError ? 401 : 500;
    errorJson(res, status, err instanceof Error ? err.message : "Failed to start Klaviyo OAuth");
  }
}

function klaviyoAuthorizeUrl(
  customerId: number,
  app: { clientId: string; redirectUri: string },
  scopes: string,
  setup: boolean,
  verifyWorkspace = false,
): string {
  const codeVerifier = generateCodeVerifier();
  const state = randomBytes(24).toString("hex");
  const now = Date.now();
  for (const [key, session] of oauthSessions) {
    if (now - session.createdAt <= OAUTH_SESSION_TTL_MS) break;
    oauthSessions.delete(key);
  }
  oauthSessions.set(state, { customerId, codeVerifier, createdAt: now, setup, verifyWorkspace });

  const params = new URLSearchParams({
    response_type: "code",
    client_id: app.clientId,
    redirect_uri: app.redirectUri,
    scope: scopes,
    state,
    code_challenge_method: "S256",
    code_challenge: generateCodeChallenge(codeVerifier),
  });
  return `${KLAVIYO_AUTHORIZE_URL}?${params.toString()}`;
}

export async function handleKlaviyoOAuthInstall(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    const { customer } = await requireCurrentCustomer(req, res);
    if (Number(customer.status) !== 1) {
      errorJson(res, 403, "A workspace administrator is required to connect Klaviyo.");
      return;
    }
    const customerId = Number(customer.id);
    const app = getKlaviyoOAuthApp(customerId);
    if (!app) {
      errorJson(res, 404, "The Klaviyo installation link is unavailable for this workspace.");
      return;
    }
    res.writeHead(302, { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
      Location: klaviyoAuthorizeUrl(customerId, app, resolveOAuthScopes(customerId), false, true) });
    res.end();
  } catch (err) {
    if (!(err instanceof AuthError)) {
      errorJson(res, 503, "Brand Hub could not verify your session. Please try again.");
      return;
    }
    res.writeHead(302, { "Cache-Control": "no-store", Location: "/login?" + new URLSearchParams({ next: klaviyoInstallPath }) });
    res.end();
  }
}

export async function handleKlaviyoOAuthCallback(
  res: ServerResponse,
  url: URL,
  req?: IncomingMessage,
): Promise<void> {
  let setup = false;
  try {
    const oauthError = url.searchParams.get("error");
    const state = url.searchParams.get("state");
    const code = url.searchParams.get("code");

    const session = state ? oauthSessions.get(state) : undefined;
    if (state) oauthSessions.delete(state);
    const validSession = session && Date.now() - session.createdAt <= OAUTH_SESSION_TTL_MS;
    setup = Boolean(validSession && session.setup);
    if (oauthError) {
      const status = oauthError === "access_denied" ? "denied" : "failed";
      redirectToProviderPage(res, "klaviyo", setup, status);
      return;
    }

    if (!code || !state) {
      redirectToProviderPage(res, "klaviyo", setup, "invalid_callback");
      return;
    }

    if (!validSession) {
      redirectToProviderPage(res, "klaviyo", setup, "invalid_state");
      return;
    }

    if (session.verifyWorkspace || getKlaviyoMultiBrandOAuthApp(session.customerId)) {
      const current = req && await requireCurrentCustomer(req, res).catch(error => {
        if (error instanceof AuthError) return null;
        throw error;
      });
      if (Number(current?.customer.id) !== session.customerId || Number(current?.customer.status) !== 1) {
        redirectToProviderPage(res, "klaviyo", setup, "invalid_state");
        return;
      }
    }

    const tokenData = await exchangeCodeForTokens(session.customerId, code, session.codeVerifier);
    const customerId = session.customerId;
    const grantId = randomUUID();
    const oauthTokenRef = klaviyoOauthTokenRef(customerId) + "_" + grantId;
    const oauthRefreshRef = klaviyoOauthRefreshRef(customerId) + "_" + grantId;

    await storeSecret(oauthTokenRef, tokenData.access_token!);
    if (tokenData.refresh_token) {
      await storeSecret(oauthRefreshRef, tokenData.refresh_token);
    }

    const tokenExpiresAt =
      tokenData.expires_in != null
        ? new Date(Date.now() + tokenData.expires_in * 1000).toISOString()
        : null;

    const existing = await klaviyoConfigRepo.getKlaviyoConfigByCustomerId(customerId);
    const apiRevision = existing?.api_revision ?? "2026-04-15";

    let accountName: string | null = null;
    let accountEmail: string | null = null;
    try {
      const account = await fetchKlaviyoAccountInfo(tokenData.access_token!, apiRevision);
      accountName = account.name;
      accountEmail = account.email;
    } catch (err) {
      console.error("[klaviyo-oauth] failed to fetch account info", err);
    }

    await klaviyoConfigRepo.upsertKlaviyoConfig({
      customerId,
      apiRevision,
      // A new grant cannot inherit write scopes from a superseded token.
      scopes: tokenData.scope ?? KLAVIYO_DEFAULT_SCOPES,
      oauthTokenRef,
      oauthRefreshRef: tokenData.refresh_token ? oauthRefreshRef : null,
      tokenExpiresAt,
      accountName,
      accountEmail,
    });

    requestKlaviyoDirectorySync(customerId);
    for (const ref of [existing?.oauth_token_ref,existing?.oauth_refresh_ref]) {
      if (ref) await deleteSecret(ref).catch(() => console.warn("[klaviyo-oauth] Superseded grant cleanup pending",customerId));
    }
    redirectToProviderPage(res, "klaviyo", setup, "success");
  } catch (err) {
    console.error(err);
    redirectToProviderPage(res, "klaviyo", setup, "failed");
  }
}

export async function handleKlaviyoSync(req:IncomingMessage,res:ServerResponse) {
  const {host,origin}=req.headers;
  const local=/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host??"");
  if(!host || (origin!=="https://"+host && !(local && origin==="http://"+host)) ||
      !/^application\/json(?:;|$)/i.test(req.headers["content-type"]??""))
    return errorJson(res,403,"Start sync from Brand Hub.");
  try {
    await assertRequestCanWriteConfig(req,res,"admin");
    const directory=await refreshKlaviyoDirectory(await getRequestCustomerId(req,res));
    if(!directory) return errorJson(res,409,"Check your Shopify and Klaviyo connections and try again.");
    json(res,200,{segmentDirectory:directory});
  } catch(err) {
    if(err instanceof AuthError)return errorJson(res,err.statusCode,err.message);
    errorJson(res,503,"Could not sync segments. Try again.");
  }
}

export async function handleKlaviyoOAuthDisconnect(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  try {
    await assertRequestCanWriteConfig(req, res, "admin");
    const customerId = await getRequestCustomerId(req, res);
    const config = await disconnectKlaviyoAuthorization(customerId);
    await reviewScheduledLaunches(customerId).catch(()=>console.warn("Pending campaign starts need a retry."));
    json(res, 200, config);
  } catch (err) {
    const status = err instanceof AuthError ? 401 : 400;
    errorJson(res, status, err instanceof Error ? err.message : "Failed to disconnect Klaviyo");
  }
}
