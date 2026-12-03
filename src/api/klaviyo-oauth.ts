import { isProviderSetupReturn, providerReturnPage } from "./brand-oauth-return.js";
import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { env } from "../config/env.js";
import { readJsonBody, json, errorJson } from "./http.js";
import { assertRequestCanWriteConfig, getRequestCustomerId } from "./tenant-context.js";
import { AuthError } from "../lib/auth/errors.js";
import {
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
const OAUTH_SESSION_TTL_MS = 10 * 60 * 1000;

const oauthSessions = new Map<
  string,
  { customerId: number; codeVerifier: string; createdAt: number; setup: boolean }
>();

function redirect(res: ServerResponse, location: string): void {
  res.writeHead(302, { Location: location });
  res.end();
}

function getRedirectUri(): string {
  return (
    env.klaviyoOAuthRedirectUri ||
    `${env.shopifyAppHost.replace(/\/$/, "")}/api/klaviyo/callback`
  );
}

function getBasicAuthorizationHeader(clientId: string, clientSecret: string): string {
  return `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}`;
}

function getKlaviyoOAuthAppCredentials(): { clientId: string; clientSecret: string } {
  if (!env.klaviyoClientId || !env.klaviyoClientSecret) {
    throw new Error("Klaviyo OAuth app is not configured");
  }
  return {
    clientId: env.klaviyoClientId,
    clientSecret: env.klaviyoClientSecret,
  };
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
  code: string,
  codeVerifier: string,
): Promise<KlaviyoTokenResponse> {
  const { clientId, clientSecret } = getKlaviyoOAuthAppCredentials();
  const redirectUri = getRedirectUri();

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
    await assertRequestCanWriteConfig(req, res);
    const customerId = await getRequestCustomerId(req, res);

    let appCredentials: ReturnType<typeof getKlaviyoOAuthAppCredentials>;
    try {
      appCredentials = getKlaviyoOAuthAppCredentials();
    } catch {
      errorJson(
        res,
        400,
        "Klaviyo OAuth app is not configured. Set KLAVIYO_CLIENT_ID and KLAVIYO_CLIENT_SECRET in server environment.",
      );
      return;
    }

    const config = await klaviyoConfigRepo.getKlaviyoConfigByCustomerId(customerId);
    const scopes = resolveOAuthScopes(config);

    const codeVerifier = generateCodeVerifier();
    const codeChallenge = generateCodeChallenge(codeVerifier);
    const state = randomBytes(24).toString("hex");

    oauthSessions.set(state, { customerId, codeVerifier, createdAt: Date.now(), setup: isProviderSetupReturn("klaviyo", body.returnTo) });

    const params = new URLSearchParams({
      response_type: "code",
      client_id: appCredentials.clientId,
      redirect_uri: getRedirectUri(),
      scope: scopes,
      state,
      code_challenge_method: "S256",
      code_challenge: codeChallenge,
    });

    json(res, 200, {
      authorizeUrl: `${KLAVIYO_AUTHORIZE_URL}?${params.toString()}`,
    });
  } catch (err) {
    const status = err instanceof AuthError ? 401 : 500;
    errorJson(res, status, err instanceof Error ? err.message : "Failed to start Klaviyo OAuth");
  }
}

export async function handleKlaviyoOAuthCallback(
  res: ServerResponse,
  url: URL,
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
      redirect(res, providerReturnPage("klaviyo", setup, status));
      return;
    }

    if (!code || !state) {
      redirect(res, providerReturnPage("klaviyo", setup, "invalid_callback"));
      return;
    }

    if (!validSession) {
      redirect(res, providerReturnPage("klaviyo", setup, "invalid_state"));
      return;
    }

    const tokenData = await exchangeCodeForTokens(code, session.codeVerifier);
    const customerId = session.customerId;
    const oauthTokenRef = klaviyoOauthTokenRef(customerId);
    const oauthRefreshRef = klaviyoOauthRefreshRef(customerId);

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
      scopes: tokenData.scope ?? existing?.scopes ?? KLAVIYO_DEFAULT_SCOPES,
      oauthTokenRef,
      oauthRefreshRef: tokenData.refresh_token ? oauthRefreshRef : existing?.oauth_refresh_ref,
      tokenExpiresAt,
      accountName,
      accountEmail,
    });

    redirect(res, providerReturnPage("klaviyo", setup, "success"));
  } catch (err) {
    console.error(err);
    redirect(res, providerReturnPage("klaviyo", setup, "failed"));
  }
}

export async function handleKlaviyoOAuthDisconnect(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  try {
    await assertRequestCanWriteConfig(req, res);
    const customerId = await getRequestCustomerId(req, res);
    const config = await disconnectKlaviyoAuthorization(customerId);
    json(res, 200, config);
  } catch (err) {
    const status = err instanceof AuthError ? 401 : 400;
    errorJson(res, status, err instanceof Error ? err.message : "Failed to disconnect Klaviyo");
  }
}
