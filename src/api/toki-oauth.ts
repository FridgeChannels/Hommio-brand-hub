import { fillTokiRewards } from "../services/toki-rewards.js";
import { membershipSyncTime } from "../integrations/toki-binding.js";
import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { getSupabase } from "../clients/supabase.client.js";
import { getShopifyConfigByCustomerId } from "../repositories/customer-shopify-config.repo.js";
import { readCookie, appendSetCookies, serializeCookie } from "../lib/supabase/cookies.js";
import { AuthError } from "../lib/auth/errors.js";
import { tokiAuthorizeUrl, exchangeTokiGrant, redemptionUrl, readMembershipDirectory } from "../integrations/toki-program.js";
import { resolveTokiSecret } from "../integrations/toki-credentials.js";
import { TOKI_API_ORIGIN, TokiCatalogShopError } from "../integrations/toki-client.js";
import { assertRequestCanWriteConfig, getRequestCustomerId } from "./tenant-context.js";
import { errorJson, json, readJsonBody } from "./http.js";

const callbackPath="/api/toki/oauth/callback", cookieName="hommio_toki_consent";
const hash=(state:string)=>createHash("sha256").update(state).digest("hex");
type AuthorizationFailure = "denied" | "invalid_code" | "invalid_state" | "shop_mismatch" | "token_rejected" | "membership_unavailable" | "connection_changed";
function callbackUri() {
  const url=new URL(process.env.TOKI_OAUTH_REDIRECT_URI || callbackPath, "https://brandhub.hommio.ai");
  if (url.pathname!==callbackPath || url.search || url.hash || url.username || url.password ||
      (url.protocol!=="https:" && !(process.env.NODE_ENV!=="production" && url.protocol==="http:" && ["localhost","127.0.0.1"].includes(url.hostname)))) {
    throw new Error("Invalid Toki callback configuration.");
  }
  return url.href;
}
function consentCookie(res:ServerResponse,value:string,age:number){
  appendSetCookies(res,[serializeCookie(cookieName,value,{httpOnly:true,secure:callbackUri().startsWith("https:"),path:callbackPath,sameSite:"lax",maxAge:age})]);
}
function finish(res:ServerResponse,result:string) {
  res.writeHead(302,{Location:"/brand/settings/integrations/toki?toki_oauth="+result,"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer"});
  res.end();
}

export async function handleTokiOAuth(req:IncomingMessage,res:ServerResponse,url:URL):Promise<void> {
  res.setHeader("Cache-Control","private, no-store");
  if(req.method==="POST" && req.headers["sec-fetch-site"]==="cross-site") return errorJson(res,403,"Use Brand Hub to update this integration.");
  const callback=url.pathname===callbackPath;
  let stage:AuthorizationFailure="invalid_state";
  let saveFailure:((result:AuthorizationFailure)=>Promise<void>)|undefined;
  try {
    if (callback) {
      if (req.method!=="GET") return errorJson(res,405,"Use the Toki authorization callback.");
      const state=url.searchParams.get("state");
      if (!state || !/^[a-f0-9]{64}$/.test(state) || readCookie(req,cookieName)!==state) return finish(res,"invalid_state");
      consentCookie(res,"",0);
      await assertRequestCanWriteConfig(req,res,"admin");
      const customer=await getRequestCustomerId(req,res), db=getSupabase();
      const stateHash=hash(state);
      const ticket=await db.rpc("hommio_toki_take_auth",{p_customer:customer,p_hash:stateHash});
      if (ticket.error || !ticket.data) return finish(res,"invalid_state");
      saveFailure=async result=>{
        await db.from("hommio_toki_oauth").update({last_result:result})
          .eq("customer_id",customer).eq("state_hash",stateHash).eq("consumed",true);
      };
      if (url.searchParams.has("error")) {
        stage="denied";
        throw new Error("Toki denied authorization");
      }
      const code=url.searchParams.get("code");
      if (!code) {
        stage="invalid_code";
        throw new Error("Toki returned no authorization code");
      }
      const {clientId,clientSecret,shop,codeVerifier}=ticket.data;
      if (typeof codeVerifier!=="string" || !/^[A-Za-z0-9_-]{43}$/.test(codeVerifier)) throw new Error("Stale Toki authorization ticket");
      stage="token_rejected";
      const grant=await exchangeTokiGrant({clientId,clientSecret},{code,redirectUri:callbackUri(),codeVerifier});
      stage="membership_unavailable";
      const directory=await readMembershipDirectory({apiKey:grant.accessToken,apiUrl:TOKI_API_ORIGIN},shop);
      stage="connection_changed";
      const {error}=await db.rpc("hommio_toki_activate_oauth",{p_customer:customer,p_shop:shop,p_provider_shop:directory.shopId,
        p_hash:stateHash,p_grant:grant,p_tiers:directory.tiers});
      if(error)throw error;
      await fillTokiRewards(customer,shop);
      return finish(res,"success");
    }
    if (!["/api/toki/oauth/start","/api/toki/settings"].includes(url.pathname)) return errorJson(res,404,"Unknown Toki operation.");
    const isSettings=url.pathname==="/api/toki/settings";
    if (req.method!=="POST" && !(isSettings && req.method==="GET")) return errorJson(res,405,"Unsupported method.");
    await assertRequestCanWriteConfig(req, res, req.method === "GET" && url.searchParams.get("view") === "rewards" ? "operations" : "admin");
    const customer=await getRequestCustomerId(req,res), db=getSupabase();
    if (isSettings && req.method==="GET") {
      const rewardsOnly=url.searchParams.get("view")==="rewards";
      const fields="status,toki_shop_domain,toki_redemption_url,toki_reauthorization_required";
      const [integration,store,attempt]=await Promise.all([
        db.from("hommio_integration").select(rewardsOnly?fields:fields+",secret_ref,checked_at,toki_memberships_synced_at")
          .eq("customer_id",customer).eq("provider","toki").maybeSingle<{
            status:string; toki_shop_domain:string|null; toki_redemption_url:string|null;
            toki_reauthorization_required:boolean; secret_ref?:string|null; checked_at?:string|null; toki_memberships_synced_at?:string|null;
          }>(),
        db.from("customer_shopify_config").select("shop_domain").eq("customer_id",customer).eq("status","active").maybeSingle(),
        rewardsOnly?null:db.from("hommio_toki_oauth").select("shop_domain,last_result,consumed").eq("customer_id",customer).maybeSingle(),
      ]);
      if(store.error) throw store.error;
      const {data,error}=integration;
      if (error && !["42703","PGRST204"].includes(error.code)) throw error;
      if (rewardsOnly && error) return json(res,200,{connected:false});
      const previous=error ? await db.from("hommio_integration").select("status,toki_shop_domain,secret_ref")
        .eq("customer_id",customer).eq("provider","toki").maybeSingle() : null;
      if(previous?.error) throw previous.error;
      const saved=data??previous?.data;
      const storeChanged=Boolean(saved?.status==="ready" && saved.toki_shop_domain!==store.data?.shop_domain?.toLowerCase());
      const needsReconnect=data?.toki_reauthorization_required===true;
      const connected=saved?.status==="ready" && !storeChanged && !needsReconnect;
      if (rewardsOnly) return json(res,200,connected && store.data?.shop_domain
        ? {connected,shop:store.data.shop_domain,redemptionUrl:data?.toki_redemption_url??null}
        : {connected:false});
      const sameAttempt=attempt?.data?.shop_domain===store.data?.shop_domain?.toLowerCase() ? attempt?.data : null;
      const authorizationResult=sameAttempt?.last_result??(!connected&&sameAttempt?.consumed?"incomplete":null);
      return json(res,200,{callbackUrl:callbackUri(),shop:store.data?.shop_domain??null,redemptionUrl:storeChanged?null:data?.toki_redemption_url??null,
        syncedAt:data && !storeChanged && data.status==="ready" ? membershipSyncTime(data,customer) : null,
        connected,storeChanged,needsReconnect,authorizationResult,oauthAvailable:!error,usesOAuth:saved?.secret_ref==="HOMMIO_TOKI_OAUTH_"+customer});
    }
    if (req.headers["content-type"]?.split(";")[0]!=="application/json") return errorJson(res,415,"Send a JSON request.");
    const body=await readJsonBody<Record<string,unknown>>(req,16384);
    const store=await getShopifyConfigByCustomerId(customer,{activeOnly:true});
    const shop=store?.shop_domain?.toLowerCase();
    if (!shop) return errorJson(res,409,"Connect the Shopify store where Toki is installed first.");
    if (isSettings && body.action==="sync-memberships") {
      const {data,error}=await db.from("hommio_integration").select("secret_ref,toki_provider_shop_id,checked_at")
        .eq("customer_id",customer).eq("provider","toki").eq("status","ready").eq("toki_shop_domain",shop).maybeSingle();
      if (error || !data) return errorJson(res,409,"Connect Toki for this Shopify store.");
      const started=new Date().toISOString();
      const apiKey=await resolveTokiSecret(customer,data.secret_ref);
      const directory=await readMembershipDirectory({apiKey,apiUrl:TOKI_API_ORIGIN},shop);
      const saved=await db.rpc("hommio_toki_refresh_memberships",{p_customer:customer,p_shop:shop,p_provider_shop:directory.shopId,p_checked:data.checked_at,p_started:started,p_tiers:directory.tiers});
      if (saved.error) throw saved.error;
      return json(res,200,{count:directory.tiers.filter(t=>t.is_active).length,syncedAt:started});
    }
    let destination;
    try { destination=redemptionUrl(body.redemptionUrl); } catch { return errorJson(res,400,"Enter the full HTTPS rewards page."); }
    if (isSettings) {
      const {data,error}=await db.from("hommio_integration").update({toki_redemption_url:destination})
        .eq("customer_id",customer).eq("provider","toki").eq("status","ready").eq("toki_shop_domain",shop)
        .eq("toki_reauthorization_required",false).select("toki_redemption_url").maybeSingle();
      if (error || !data) return errorJson(res,409,"Connect Toki for this Shopify store before saving.");
      return json(res,200,{redemptionUrl:data.toki_redemption_url});
    }
    const clientId=typeof body.clientId==="string"?body.clientId.trim():"";
    const clientSecret=typeof body.clientSecret==="string"?body.clientSecret.trim():"";
    if (!clientId || !clientSecret) return errorJson(res,400,"Enter the Toki Client ID and Client Secret.");
    const state=randomBytes(32).toString("hex"), redirect=callbackUri();
    if (req.headers.origin && req.headers.origin!==new URL(redirect).origin) {
      return errorJson(res,409,"Open Brand Hub at "+new URL(redirect).origin+" to start authorization in the same browser.");
    }
    const codeVerifier=randomBytes(32).toString("base64url");
    const {error}=await db.rpc("hommio_toki_begin_pkce_auth",{p_customer:customer,p_shop:shop,p_hash:hash(state),p_client:clientId,
      p_secret:clientSecret,p_url:destination,p_verifier:codeVerifier});
    if (error) throw error;
    consentCookie(res,state,600);
    json(res,200,{authorizeUrl:tokiAuthorizeUrl(clientId,state,redirect,codeVerifier)});
  } catch (error) {
    if (callback) {
      const outcome=error instanceof TokiCatalogShopError?"shop_mismatch":stage;
      await saveFailure?.(outcome).catch(()=>{});
      return finish(res,outcome);
    }
    errorJson(res,error instanceof AuthError?error.statusCode:503,"Could not complete Toki setup. Verify the store and try again.");
  }
}
