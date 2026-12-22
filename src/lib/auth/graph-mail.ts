import { setTimeout as delay } from "node:timers/promises";

const sender = { name: "HOMMIO Brand Hub", address: "noreply@hommio.ai" };
const endpoint = "https://graph.microsoft.com/v1.0/users/" + sender.address + "/sendMail";
const guid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export function graphConfig() {
  const tenant = process.env.HOMMIO_GRAPH_TENANT_ID;
  const client = process.env.HOMMIO_GRAPH_CLIENT_ID;
  const secret = process.env.HOMMIO_GRAPH_CLIENT_SECRET;
  if (!tenant || !guid.test(tenant) || !client || !guid.test(client) || !secret?.trim()) return null;
  return { tenant, client, secret };
}

type Config = NonNullable<ReturnType<typeof graphConfig>>;
type Token = { value: string; expires: number };
let cache: { app: string; token: Promise<Token> } | undefined;

async function requestToken({tenant, client, secret}: Config): Promise<Token> {
  const res = await fetch("https://login.microsoftonline.com/" + tenant + "/oauth2/v2.0/token", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(8000),
    body: new URLSearchParams({
      client_id: client, client_secret: secret, grant_type: "client_credentials",
      scope: "https://graph.microsoft.com/.default",
    }),
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error("Microsoft sign-in failed: " + res.status);
  }
  const data = await res.json() as {access_token?: string; expires_in?: number};
  if (!data.access_token || !data.expires_in || !Number.isFinite(data.expires_in)) {
    throw new Error("Invalid Microsoft token response");
  }
  return { value: data.access_token, expires: Date.now() + (data.expires_in - 60) * 1000 };
}

// Concurrent sends share a single in-flight token request. Never persist tokens.
async function accessToken(config: Config) {
  const app = config.tenant + "/" + config.client;
  const previous = cache;
  if (previous?.app === app) {
    const token = await previous.token;
    if (token.expires > Date.now()) return token;
    if (cache !== previous) return accessToken(config);
  }
  const entry = {app, token: requestToken(config)};
  cache = entry;
  try { return await entry.token; }
  catch (error) {
    if (cache === entry) cache = undefined;
    throw error;
  }
}

export async function sendGraphMail(email: string, subject: string, html: string) {
  const config = graphConfig();
  if (!config) throw new Error("Microsoft Graph mail is not configured.");
  const body = JSON.stringify({
    message: {
      subject, body: {contentType: "HTML", content: html},
      from: {emailAddress: sender},
      toRecipients: [{emailAddress: {address: email}}],
    },
    // Avoid retaining live invitation and password-reset links in Sent Items.
    saveToSentItems: false,
  });
  let refreshed = false;
  let throttled = false;
  for (;;) {
    const token = await accessToken(config);
    const res = await fetch(endpoint, {
      method: "POST", body, redirect: "error", signal: AbortSignal.timeout(10000),
      headers: {Authorization: "Bearer " + token.value, "Content-Type": "application/json"},
    });
    await res.body?.cancel();
    if (res.status === 202) return;
    // Retry only explicit refusals. A timeout could mean the message was already accepted.
    if (res.status === 401 && !refreshed) {
      refreshed = true;
      if (cache && await cache.token === token) cache = undefined;
      continue;
    }
    if (res.status === 429 && !throttled) {
      const seconds = Number(res.headers.get("Retry-After") ?? 1);
      if (Number.isInteger(seconds) && seconds >= 0 && seconds <= 5) {
        throttled = true;
        await delay(seconds * 1000);
        continue;
      }
    }
    console.warn("[brand-email] Microsoft Graph rejected mail", res.status);
    throw new Error("Microsoft Graph sendMail failed: " + res.status);
  }
}
