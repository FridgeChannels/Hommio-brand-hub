import {createHash,randomBytes} from "node:crypto";
import type {IncomingMessage,ServerResponse} from "node:http";
import {getSupabase} from "../clients/supabase.client.js";
import {appendSetCookies,readCookie,serializeCookie} from "../lib/supabase/cookies.js";
import {adsCampaigns,adsProfiles,adsRegion,reportScope,ReportError,type AdsLogin} from "../services/amazon-attribution.js";
import {attributionAction} from "../services/amazon-attribution-sync.js";

export const callbackPath="/api/admin/amazon-attribution/callback";
const hosts={NA:"www.amazon.com",EU:"eu.account.amazon.com",FE:"apac.account.amazon.com"};
type Region=keyof typeof hosts;
type Owner={customer:number;user:string};
type Pending={region:Region;login:AdsLogin};
const random=()=>randomBytes(32).toString("base64url");
const fail=()=>new ReportError("Amazon Ads authorization expired. Connect again.");
function config(){
  const clientId=process.env.AMAZON_ADS_CLIENT_ID;
  const clientSecret=process.env.AMAZON_ADS_CLIENT_SECRET;
  const uri=process.env.AMAZON_ADS_REDIRECT_URI;
  if(!clientId||!clientSecret||!uri||!URL.canParse(uri))return;
  const url=new URL(uri);
  if(url.protocol!=="https:"||uri!==url.origin+callbackPath)return;
  return {clientId,clientSecret,uri,origin:url.origin};
}
export const adsConfigured=()=>Boolean(config());
const digest=(value:string)=>createHash("sha256").update(value);
const cookieName="hommio_ads_grant";
function key(owner:Owner,nonce:string,state:string){
  return digest(JSON.stringify([owner.customer,owner.user,nonce,state])).digest("hex");
}
function setGrant(res:ServerResponse,value:string){
  appendSetCookies(res,[serializeCookie(cookieName,value,{path:"/api/admin/amazon-attribution",
    secure:true,httpOnly:true,sameSite:"lax",maxAge:value?600:0})]);
}
async function issue(res:ServerResponse,owner:Owner,state:string,payload:unknown){
  const nonce=random();
  const {error}=await getSupabase().rpc("hommio_ads_consent_ticket",
    {p_action:"save",p_key:key(owner,nonce,state),p_value:JSON.stringify(payload)});
  if(error)throw error;
  setGrant(res,nonce);
}
async function ticket<T>(req:IncomingMessage,owner:Owner,state:string,take:boolean):Promise<T>{
  const nonce=readCookie(req,cookieName);
  if(!nonce||!state)throw fail();
  const {data,error}=await getSupabase().rpc("hommio_ads_consent_ticket",
    {p_action:take?"take":"read",p_key:key(owner,nonce,state)});
  if(error||!data)throw fail();
  return JSON.parse(data) as T;
}
export async function startConsent(req:IncomingMessage,res:ServerResponse,owner:Owner,region:Region){
  const app=config();
  if(!app||req.headers.origin!==app.origin||!Object.hasOwn(hosts,region))
    throw new ReportError("Open the configured Brand Hub site to authorize Amazon Ads.");
  const state=random(),verifier=random();
  await issue(res,owner,state,{region,verifier});
  const url=new URL("https://"+hosts[region]+"/ap/oa");
  url.search=new URLSearchParams({client_id:app.clientId,scope:"advertising::campaign_management",response_type:"code",
    redirect_uri:app.uri,state,code_challenge:digest(verifier).digest("base64url"),code_challenge_method:"S256"}).toString();
  return {authorizeUrl:url.href};
}
export async function finishConsent(req:IncomingMessage,res:ServerResponse,owner:Owner,params:URLSearchParams){
  const app=config(),state=params.get("state")??"",code=params.get("code");
  if(!app||!/^[A-Za-z0-9_-]{43}$/.test(state))throw fail();
  const {region,verifier}=await ticket<{region:Region;verifier:string}>(req,owner,state,true);
  if(!code||params.has("error")){setGrant(res,"");return "cancelled";}
  const response=await fetch("https://api.amazon.com/auth/o2/token",{method:"POST",redirect:"error",
    signal:AbortSignal.timeout(15000),body:new URLSearchParams({grant_type:"authorization_code",code,
      client_id:app.clientId,client_secret:app.clientSecret,redirect_uri:app.uri,code_verifier:verifier})});
  if(!response.ok)throw fail();
  const token=await response.json() as {refresh_token?:string};
  if(!token.refresh_token)throw fail();
  await issue(res,owner,"choose",{region,login:{clientId:app.clientId,clientSecret:app.clientSecret,refreshToken:token.refresh_token}});
  return "choose";
}

type Selection={action:string;region?:Region;profile?:string;campaign?:string;market?:string} & Partial<AdsLogin>;
export async function adsSelection(req:IncomingMessage,res:ServerResponse,owner:Owner,body:Selection){
  if(body.action==="authorize")return startConsent(req,res,owner,body.region??"NA");
  if(body.action==="discover"){
    const region=adsRegion(reportScope({market:body.market,campaign:"discovery"}).market);
    const login={clientId:body.clientId??"",clientSecret:body.clientSecret??"",refreshToken:body.refreshToken??""};
    const profiles=await adsProfiles(region,login);
    if(profiles.length)await issue(res,owner,"choose",{region,login});
    return {profiles};
  }
  if(body.action==="cancel"){
    await ticket(req,owner,"choose",true);
    setGrant(res,"");
    return {cancelled:true};
  }
  const {login,region}=await ticket<Pending>(req,owner,"choose",false);
  if(body.action==="campaigns")return {campaigns:await adsCampaigns(region,{...login,profile:body.profile??""})};
  const profiles=await adsProfiles(region,login);
  if(body.action==="profiles")return {profiles};
  const account=profiles.find(p=>p.id===body.profile);
  if(!account||body.action!=="confirm")throw new ReportError("Choose an authorized Ads account.");
  const automatic=body.campaign===undefined;
  const scope=reportScope({market:account.market,campaign:automatic?"auto":body.campaign});
  // Claim before the first write so double submission cannot create competing connections.
  await ticket(req,owner,"choose",true);
  try {
    const result=await attributionAction(owner.customer,{action:automatic?"activate":"connect",...scope,...login,profile:account.id});
    setGrant(res,"");
    return result;
  } catch(error) {
    await issue(res,owner,"choose",{region,login});
    throw error;
  }
}

// Expire temporary credentials even if periodic report imports are disabled.
export function startAdsConsentCleanup(){
  const purge=async()=>{
    try {
      const {error}=await getSupabase().rpc("hommio_ads_consent_ticket",{p_action:"purge"});
      if(error)throw error;
    } catch { console.warn("Amazon Ads pending grant cleanup failed"); }
  };
  void purge();
  const timer=setInterval(purge,5*60_000);
  timer.unref();
  return ()=>clearInterval(timer);
}
