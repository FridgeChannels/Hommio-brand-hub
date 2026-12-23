import { hasSecret } from "../clients/secrets.client.js";
import { tokiCardAction } from "./card-loyalty.js";
import { refreshCardKlaviyoAfterLogin } from "./card-klaviyo.js";
import { createHash, createHmac, randomBytes, timingSafeEqual, randomUUID } from "node:crypto";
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
import { consumerNavigationError, errorJson, json } from "./http.js";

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
type Simulation = { sn:string; token:string; ms:number; key:string }
const simPath=(sn:string)=>'/sim/api/consumer/cards/'+sn
async function simCall(operation:string,args:Record<string,unknown>){
  const {data,error}=await getSupabase().rpc("hommio_sim_features",{operation,args})
  if(error)throw error
  return data
}

// Resolve the opaque visit server-side. No ordinary account cookies, marketing writes or device IDs from the client.
export async function simulationFeature(req:IncomingMessage,res:ServerResponse,sn:string,area:string){
  const token=req.headers['x-sim-visit']
  const ms=Number(req.headers['x-sim-elapsed']??0)
  if(typeof token!=='string'||!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(token)||
     !Number.isSafeInteger(ms)||ms<0)return errorJson(res,403,"Invalid visit.")
  const ctx=await simCall('context',{sn,token})
  if(!ctx)return errorJson(res,403,"Visit unavailable.")
  if(area==='access')return json(res,200,{sn,active:true})
  const card=await cardContext(sn)
  if(!card||card.customer_id!==ctx.customer||card.channel!=='dtc')return errorJson(res,403,"Card unavailable.")
  const scope:Simulation={sn,token,ms,key:ctx.key}
  if(area==='connect')return cardAccount(req,res,card,'connect',scope)
  if(!['me','disconnect','earn-actions'].includes(area))return errorJson(res,404,"Unknown action.")
  const name='hommio_sim_'+ctx.key
  const session=readCookie(req,name)
  const result=await simCall(area,{sn,token,ms,hash:session?hash(session):null})
  if(!result)return errorJson(res,403,"Visit unavailable.")
  if(area==='disconnect')cookie(res,name,'',0,simPath(sn))
  if(area==='me'&&!result.connected){
    const config=await getShopifyConfigByCustomerId(card.customer_id,{activeOnly:true})
    result.canConnect=Boolean(registeredCustomerCallback()&&config && await credentialsAvailable(config)&&
      /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/i.test(config.shop_domain))
  }
  json(res,200,result)
}

async function credentialsAvailable(config: Awaited<ReturnType<typeof getShopifyConfigByCustomerId>>) {
  if (!config?.shopify_customer_account_client_id) return false;
  const ref = config.shopify_customer_account_client_secret_ref;
  if (config.customer_account_type === "public") return true;
  return ref ? hasSecret(ref) : config.customer_account_type !== "confidential";
}

function setupResult(res: ServerResponse, status: number, title: string, detail: string) {
  res.writeHead(status, { "Content-Type":"text/html; charset=utf-8", "Cache-Control":"no-store",
    "Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" });
  res.end(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Hommio | Customer sign-in</title><main style="font:16px/1.6 system-ui;color:#183832;margin:12vh auto;max-width:32rem;padding:24px">
    Hommio · Shopify Customer Account API<h1>${title}</h1><p>${detail}</p>
    <p>Close this tab and return to Brand Hub.</p></main></html>`);
}

// Display-only receipt for a refresh of the exact successful admin callback.
// A process restart invalidates it. It cannot authorize a request or create a session.
const resultKey = randomBytes(32);
const resultCookie = "hommio_setup_result";
function resultSignature(state:string, code:string, expires:string) {
  return createHmac("sha256",resultKey).update(JSON.stringify([state,code,expires])).digest("hex");
}
function showVerified(res:ServerResponse) {
  return setupResult(res,200,"Sign-in verified","Shopify confirmed the customer account. No card session was created.");
}

async function recordSetup(attempt: {customer_id:number;shop_domain:string;setup_revision:string;setup_callback_url:string}, success: boolean) {
  const now = new Date().toISOString();
  const {data,error} = await getSupabase().from("customer_shopify_config").update({
    customer_account_verified_at:success ? now : null,
    customer_account_verified_callback:success ? attempt.setup_callback_url : null,
    customer_account_failed_at:success ? null : now,
  }).eq("customer_id",attempt.customer_id).eq("shop_domain",attempt.shop_domain)
    .eq("customer_account_revision",attempt.setup_revision).eq("status","active").select("customer_id").maybeSingle();
  if (error) throw error;
  return !!data;
}

export async function cardAccount(
  req: IncomingMessage,
  res: ServerResponse,
  card: CardContext,
  action: "me" | "connect" | "disconnect",
  simulation?: Simulation,
  setup?: string | null,
) {
  if (card.channel !== "dtc") {
    if (action === "me") json(res, 200, { connected: false });
    else consumerNavigationError(req, res, 404, "Sign-in is unavailable on this magnet.");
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
  const canConnect = Boolean(redirectUri && config && await credentialsAvailable(config) &&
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
    let test;
    if (setup != null) {
      if (simulation || !config.customer_account_revision || !/^[A-Za-z0-9_-]{43}$/.test(setup))
        return errorJson(res,400,"Invalid sign-in test.");
      const {data,error} = await db.from("hommio_device_oauth").delete()
        .eq("state_hash",hash("setup:"+setup)).eq("customer_id",card.customer_id).eq("sn",card.sn)
        .eq("shop_domain",config.shop_domain).eq("setup_revision",config.customer_account_revision)
        .eq("setup_callback_url",redirectUri).gt("expires_at",new Date().toISOString()).select("*").maybeSingle();
      if (error) throw error;
      if (!data) return errorJson(res,400,"Test expired or settings changed. Start again in Brand Hub.");
      test = data;
    }
    const state = (simulation?'sim_':'')+secret(),
      proof = secret(),
      verifier = generateCodeVerifier();
    let provider;
    try {
      provider = await discoverOpenIdConfiguration(config.shop_domain);
    } catch {
      if (test) {
        await recordSetup(test,false);
        return setupResult(res,502,"Shopify unavailable","Check customer accounts in Shopify and retry.");
      }
      redirect(res, returnTo + "?connect=shop_unavailable");
      return;
    }
    if(simulation){
      const started=await simCall("start",{sn:card.sn,token:simulation.token,state_hash:hash(state),
        browser_hash:hash(proof),verifier,shop_domain:config.shop_domain})
      if(!started)return errorJson(res,403,"Visit unavailable.")
    }else{
      const { error } = await db.from("hommio_device_oauth").insert({
        ...(test && {setup_revision:test.setup_revision,setup_callback_url:test.setup_callback_url}),
        state_hash: hash(state),
        browser_hash: hash(proof),
        verifier,
        sn: card.sn,
        customer_id: card.customer_id,
        shop_domain: config.shop_domain,
        expires_at: new Date(Date.now() + 600_000).toISOString(),
      });
      if (error) throw error;
    }
    cookie(res, "hommio_oauth_" + state, proof, 600, callbackPath);
    const authorize=buildCustomerAuthorizationUrl({
        authorizationEndpoint: provider.authorization_endpoint,
        clientId: config.shopify_customer_account_client_id,
        redirectUri,
        state,
        nonce: generateOAuthNonce(),
        codeChallenge: generateCodeChallenge(verifier),
      });
    if(simulation)json(res,200,{authorize});
    else redirect(res,authorize);
    return;
  }
  if (!token) {
    json(res, 200, { connected: false, canConnect });
    return;
  }
  const { data, error } = await db
    .from("hommio_device_session")
    .select("shop_domain")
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
      ? { connected: true }
      : { connected: false, canConnect },
  );
}
export async function cardOAuthCallback(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
) {
  const state = url.searchParams.get("state") ?? "";
  const simulation=/^sim_[A-Za-z0-9_-]{43}$/.test(state);
  if (!simulation && !/^[A-Za-z0-9_-]{43}$/.test(state)) {
    consumerNavigationError(req, res, 400, "Sign-in couldn’t finish. Open your magnet and try again.");
    return;
  }
  const key = "hommio_oauth_" + state;
  const proof = readCookie(req, key);
  const code = url.searchParams.get("code");
  if (!proof) {
    const receipt = readCookie(req,resultCookie)?.match(/^(\d{13})\.([a-f0-9]{64})$/);
    if (!simulation && code && !url.searchParams.has("error") && receipt && Number(receipt[1]) > Date.now()
        && timingSafeEqual(Buffer.from(receipt[2]!),Buffer.from(resultSignature(state,code,receipt[1]!)))) {
      return showVerified(res);
    }
    consumerNavigationError(
      req, res, 400,
      "Open your magnet in the browser where you started signing in and try again.",
    );
    return;
  }
  const db = getSupabase();
  const { data: attempt, error } = simulation
    ? {data:await simCall('consume',{state_hash:hash(state),browser_hash:hash(proof)}),error:null}
    : await db
    .from("hommio_device_oauth")
    .delete()
    .eq("state_hash", hash(state))
    .eq("browser_hash", hash(proof))
    .gt("expires_at", new Date().toISOString())
    .select("*")
    .maybeSingle();
  if (error) throw error;
  cookie(res, key, "", 0, callbackPath);
  if (!attempt) {
    consumerNavigationError(req, res, 400, "Sign-in expired. Open your magnet and try again.");
    return;
  }
  const returnTo = (simulation?"/sim/app":"")+"/p/" + encodeURIComponent(attempt.sn) + "/coupons";
  if (!code || url.searchParams.has("error")) {
    if (attempt.setup_revision) {
      const failed = url.searchParams.has("error") && url.searchParams.get("error") !== "access_denied";
      if (failed) await recordSetup(attempt,false);
      return setupResult(res,400,failed ? "Sign-in failed" : "Test cancelled","No new sign-in was verified.");
    }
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
    if (attempt.setup_revision && (shop.customer_account_revision !== attempt.setup_revision ||
        registeredCustomerCallback() !== attempt.setup_callback_url))
      return setupResult(res,409,"Settings changed","Start a new test with the current settings.");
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
    if (attempt.setup_revision) {
      if (!profile.id) throw new Error("Missing customer");
      if (!await recordSetup(attempt,true))
        return setupResult(res,409,"Settings changed","Test the current credentials again.");
      const expires = String(Date.now()+120_000);
      cookie(res,resultCookie,expires+"."+resultSignature(state,code,expires),120,callbackPath);
      return showVerified(res);
    }
    const raw = secret();
    const tokenHash = hash(raw);
    if(simulation){
      const bound=await simCall('bind',{sn:card.sn,token:attempt.visit_token,shop_domain:shop.shop_domain,
        customer:profile.id,hash:tokenHash})
      if(!bound?.key)throw Error('Visit expired')
      cookie(res,'hommio_sim_'+bound.key,raw,ttl,simPath(card.sn))
      redirect(res,returnTo+'?connect=success')
      return
    }
    const { error: writeError } = await db
      .from("hommio_device_session")
      .insert({
        token_hash: tokenHash,
        customer_id: card.customer_id,
        sn: card.sn,
        shop_domain: shop.shop_domain,
        shopify_customer_id: profile.id,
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
    if (attempt.setup_revision) {
      await recordSetup(attempt,false);
      return setupResult(res,400,"Sign-in failed","Check the credentials and callback URL, then retry.");
    }
    redirect(res, returnTo + "?connect=failed");
  }
}
