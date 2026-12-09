import { tokiCardAction } from "./card-loyalty.js";
import { refreshCardKlaviyoAfterLogin } from "./card-klaviyo.js";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { getShopifyConfigByCustomerId } from "../repositories/customer-shopify-config.repo.js";
import {
  appendSetCookies,
  readCookie,
  serializeCookie,
} from "../lib/supabase/cookies.js";
import {
  buildCustomerAuthorizationUrl,
  discoverCustomerAccountApi,
  discoverOpenIdConfiguration,
  exchangeCustomerAuthorizationCode,
  fetchShopifyCustomerProfile,
  generateCodeChallenge,
  generateCodeVerifier,
  generateOAuthNonce,
} from "../shopify/customer-account.api.js";
import { getCustomerOAuthAppConfig } from "./shopify-customer-oauth.js";
import { errorJson, json } from "./http.js";

import { cardContext, consumerOrigin, registeredCustomerCallback, type CardContext } from "./registered-card.js";

const callbackPath = "/api/consumer/shopify/callback";
const ttl = 7 * 24 * 60 * 60;
const secret = () => randomBytes(32).toString("base64url");
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
function cookie(
  res: ServerResponse,
  name: string,
  value: string,
  seconds: number,
  path: string,
) {
  appendSetCookies(res, [
    serializeCookie(name, value, {
      path,
      maxAge: seconds,
      httpOnly: true,
      sameSite: "lax",
      secure: consumerOrigin().startsWith("https:"),
    }),
  ]);
}
const sessionName = (sn: string) => "hommio_session_" + sn;
function redirect(res: ServerResponse, to: string) {
  res.writeHead(302, { Location: to });
  res.end();
}
export async function cardAccount(
  req: IncomingMessage,
  res: ServerResponse,
  card: CardContext,
  action: "me" | "connect" | "disconnect",
) {
  if (card.channel !== "dtc") {
    if (action === "me") json(res, 200, { connected: false });
    else errorJson(res, 404, "Shopify is unavailable for this channel.");
    return;
  }
  const db = getSupabase();
  const name = sessionName(card.sn);
  const token = readCookie(req, name);
  const returnTo = "/p/" + encodeURIComponent(card.sn) + "/coupons";
  // Local sign-out must work even when the brand has disconnected its shop.
  if (action === "disconnect") {
    if (token) {
      const tokenHash = hash(token);
      const { error } = await db.rpc("hommio_disconnect_card_session", {
        p_customer: card.customer_id, p_sn: card.sn, p_hash: tokenHash,
      });
      if (error?.code === "PGRST202" || error?.code === "42883") {
        const legacy = await db.from("hommio_device_session").delete()
          .eq("token_hash", tokenHash).eq("sn", card.sn).eq("customer_id", card.customer_id);
        if (legacy.error) throw legacy.error;
      } else if (error) throw error;
    }
    cookie(res, name, "", 0, "/api/consumer");
    json(res, 200, { connected: false });
    return;
  }
  const config = await getShopifyConfigByCustomerId(card.customer_id, { activeOnly: true });
  const redirectUri = registeredCustomerCallback();
  const canConnect = Boolean(redirectUri && config?.shopify_customer_account_client_id &&
    /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(config.shop_domain));
  if (action === "connect") {
    if (!canConnect || !config?.shopify_customer_account_client_id || !redirectUri) {
      if (req.headers.accept?.includes("text/html")) {
        redirect(res, returnTo + "?connect=unavailable");
      } else {
        errorJson(res, 409, "This brand has not connected Shopify customer accounts.");
      }
      return;
    }
    const state = secret(),
      proof = secret(),
      verifier = generateCodeVerifier();
    let provider;
    try {
      provider = await discoverOpenIdConfiguration(config.shop_domain);
    } catch {
      redirect(res, returnTo + "?connect=shop_unavailable");
      return;
    }
    const { error } = await db
      .from("hommio_device_oauth")
      .insert({
        state_hash: hash(state),
        browser_hash: hash(proof),
        verifier,
        sn: card.sn,
        customer_id: card.customer_id,
        shop_domain: config.shop_domain,
        expires_at: new Date(Date.now() + 600_000).toISOString(),
      });
    if (error) throw error;
    cookie(res, "hommio_oauth_" + state, proof, 600, callbackPath);
    redirect(
      res,
      buildCustomerAuthorizationUrl({
        authorizationEndpoint: provider.authorization_endpoint,
        clientId: config.shopify_customer_account_client_id,
        redirectUri,
        state,
        nonce: generateOAuthNonce(),
        codeChallenge: generateCodeChallenge(verifier),
      }),
    );
    return;
  }
  if (!token) {
    json(res, 200, { connected: false, canConnect });
    return;
  }
  const { data, error } = await db
    .from("hommio_device_session")
    .select("email,shop_domain")
    .eq("token_hash", hash(token))
    .eq("sn", card.sn)
    .eq("customer_id", card.customer_id)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (error) throw error;
  json(
    res,
    200,
    data && config?.shop_domain === data.shop_domain
      ? { connected: true, email: data.email }
      : { connected: false, canConnect },
  );
}
export async function cardOAuthCallback(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
) {
  const state = url.searchParams.get("state") ?? "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(state)) {
    errorJson(res, 400, "Invalid Shopify connection.");
    return;
  }
  const key = "hommio_oauth_" + state;
  const proof = readCookie(req, key);
  if (!proof) {
    errorJson(
      res,
      400,
      "Continue on the browser that started this connection.",
    );
    return;
  }
  const db = getSupabase();
  const { data: attempt, error } = await db
    .from("hommio_device_oauth")
    .delete()
    .eq("state_hash", hash(state))
    .eq("browser_hash", hash(proof))
    .gt("expires_at", new Date().toISOString())
    .select("customer_id,sn,shop_domain,verifier")
    .maybeSingle();
  if (error) throw error;
  cookie(res, key, "", 0, callbackPath);
  if (!attempt) {
    errorJson(res, 400, "Shopify connection expired. Please connect again.");
    return;
  }
  const returnTo = "/p/" + encodeURIComponent(attempt.sn) + "/coupons";
  const code = url.searchParams.get("code");
  if (!code || url.searchParams.has("error")) {
    redirect(res, returnTo + "?connect=cancelled");
    return;
  }
  try {
    const card = await cardContext(attempt.sn);
    const shop = await getShopifyConfigByCustomerId(attempt.customer_id, {
      activeOnly: true,
    });
    if (
      !shop ||
      card?.channel !== "dtc" ||
      card.customer_id !== attempt.customer_id ||
      shop.shop_domain !== attempt.shop_domain
    )
      throw new Error("Shop changed");
    const [config, oidc, api] = await Promise.all([
      getCustomerOAuthAppConfig(shop.shop_domain),
      discoverOpenIdConfiguration(shop.shop_domain),
      discoverCustomerAccountApi(shop.shop_domain),
    ]);
    if (config.customerId !== card.customer_id)
      throw new Error("Shop mismatch");
    const origin = consumerOrigin();
    const token = await exchangeCustomerAuthorizationCode({
      tokenEndpoint: oidc.token_endpoint,
      clientId: config.clientId,
      clientSecret: config.clientSecret,
      redirectUri: origin + callbackPath,
      code,
      codeVerifier: attempt.verifier,
      origin,
    });
    const profile = await fetchShopifyCustomerProfile(
      api.graphql_api,
      token.access_token,
      origin,
    );
    const raw = secret();
    const tokenHash = hash(raw);
    const { error: writeError } = await db
      .from("hommio_device_session")
      .insert({
        token_hash: tokenHash,
        customer_id: card.customer_id,
        sn: card.sn,
        shop_domain: shop.shop_domain,
        shopify_customer_id: profile.id,
        email: profile.email,
        expires_at: new Date(Date.now() + ttl * 1000).toISOString(),
      });
    if (writeError) throw writeError;
    const old = readCookie(req, sessionName(card.sn));
    if (old) {
      const { error: revokeError } = await db
        .from("hommio_device_session")
        .delete()
        .eq("token_hash", hash(old))
        .eq("sn", card.sn)
        .eq("customer_id", card.customer_id);
      if (revokeError) throw revokeError;
    }
    if(card.toki) await tokiCardAction(req,card,"connect_shopify",{id:randomUUID()},tokenHash).catch(()=>undefined);
    cookie(res, sessionName(card.sn), raw, ttl, "/api/consumer");
    redirect(res, returnTo + "?connect=success");
    void refreshCardKlaviyoAfterLogin(card, tokenHash).catch(() => {});
  } catch {
    redirect(res, returnTo + "?connect=failed");
  }
}
