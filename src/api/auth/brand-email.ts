import type { IncomingMessage, ServerResponse } from "node:http";
import { randomBytes } from "node:crypto";
import { hash as bcryptHash } from "bcryptjs";
import { createClient } from "@supabase/supabase-js";
import { env } from "../../config/env.js";
import { createSupabaseServer } from "../../lib/supabase/server.js";
import { getSupabase } from "../../lib/supabase/admin.js";
import { selectTeam } from "../../lib/auth/brand-team.js";
import { ensureCurrentCustomer } from "../../lib/auth/ensureCurrentCustomer.js";
import { allowMailRequest, hashInvitation, invitation, mailOrigin, sendBrandMail, validMailbox } from "../../lib/auth/brand-email.js";
import { errorJson, json, readJsonBody } from "../http.js";

// Do not use an ambient browser session or the shared service client to change passwords.
function isolatedAuth() {
  return createClient(env.supabaseUrl(),env.supabaseAnonKey(),{
    auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
  }).auth;
}

async function needsFirstPassword(email:string) {
  const {data,error}=await getSupabase().rpc("hommio_first_password_member",{p_email:email});
  if(error) throw error;
  return data===true;
}

async function sendPasswordLink(email:string,kind:"reset"|"setup") {
  const {data,error}=await getSupabase().auth.admin.generateLink({type:"recovery",email});
  if (error || !data?.properties.hashed_token || data.user.email?.toLowerCase()!==email) throw new Error("Recovery unavailable");
  await sendBrandMail(email,kind,data.properties.hashed_token);
}

async function requestPasswordLink(email:string,setup:boolean) {
  if(setup ? await needsFirstPassword(email) : await invitation("recover",null,email))
    await sendPasswordLink(email,setup ? "setup" : "reset");
}

async function invitePassword(hash:string,digest:string|null=null) {
  const {data,error}=await getSupabase().rpc("hommio_invitation_first_password",{p_hash:hash,p_digest:digest});
  if(error) throw error;
  return data;
}

const invalid="This link has expired or is no longer valid. Request a new email.";
const unavailable="Email service is unavailable. Try again later.";

async function verifyRecovery(token:string) {
  const auth=isolatedAuth();
  const {data,error}=await auth.verifyOtp({type:"recovery",token_hash:token});
  if(error || !data?.session || !data.user?.email) return null;
  return {auth,userId:data.user.id,email:data.user.email.toLowerCase(),expires:Date.now()+5*60_000};
}

type Recovery = NonNullable<Awaited<ReturnType<typeof verifyRecovery>>>;
const resetRetries=new Map<string,{recovery:Recovery,timer:NodeJS.Timeout}>();

// The form keeps only a one-use reference. Provider credentials stay in the isolated client.
function holdReset(token:string,recovery:Recovery) {
  const remaining=recovery.expires-Date.now();
  if(remaining<=0 || resetRetries.size>=500) return null;
  const retry=randomBytes(32).toString("hex");
  const key=hashInvitation(token+":"+retry);
  const timer=setTimeout(()=>{
    resetRetries.delete(key);
    void recovery.auth.signOut({scope:"local"}).catch(()=>{});
  },remaining).unref();
  resetRetries.set(key,{recovery,timer});
  return retry;
}

async function resumeReset(token:string,retry:unknown) {
  if(typeof retry!=="string" || !/^[a-f0-9]{64}$/.test(retry)) return null;
  const key=hashInvitation(token+":"+retry);
  const pending=resetRetries.get(key);
  if(!pending) return null;
  resetRetries.delete(key);
  clearTimeout(pending.timer);
  if(pending.recovery.expires>Date.now()) return pending.recovery;
  await pending.recovery.auth.signOut({scope:"local"});
  return null;
}

export async function handleBrandEmail(req:IncomingMessage,res:ServerResponse,action:string) {
  res.setHeader("Cache-Control","private, no-store");
  const {origin,host,"sec-fetch-site":site}=req.headers;
  if(req.method!=="POST" || !host || (origin!=="https://"+host &&
      !(process.env.NODE_ENV!=="production" && /^(localhost|127\.0\.0\.1):4180$/.test(host) && origin==="http://"+host))
      || (site && site!=="same-origin") || !/^application\/json(?:;|$)/i.test(req.headers["content-type"]??""))
    return errorJson(res,403,"Use the Brand Hub sign-in page.");
  const input=await readJsonBody<Record<string,unknown>>(req,4096).catch(()=>null);
  if (!input) return errorJson(res,400,"Invalid request.");
  const ip=req.socket?.remoteAddress??"local";
  try {
    if (action==="forgot" || action==="request-setup") {
      const email=typeof input.email==="string"?input.email.trim().toLowerCase():"";
      if(!mailOrigin()) return errorJson(res,503,unavailable);
      if (validMailbox(email) && allowMailRequest("forgot:"+ip,20) && allowMailRequest("email:"+email,1)) {
        // Keep the response identical in timing and content for known and unknown addresses.
        void requestPasswordLink(email,action==="request-setup").catch(()=>console.warn("[brand-email] recovery delivery failed"));
      }
      return json(res,200,{ok:true});
    }
    const token=input.token;
    const invalidLink=(status=400)=>json(res,status,action==="reset" ? {error:invalid,requestNewLink:true} : {error:invalid});
    if(typeof token!=="string" || !/^[A-Za-z0-9_-]{32,160}$/.test(token)) return invalidLink();
    if(!allowMailRequest("link:"+ip,60)) return errorJson(res,429,"Try again in a minute.");
    const password=input.password;
    if(action==="reset" || action==="setup") {
      if (typeof password!=="string" || password.length<8 || password.length>256) return errorJson(res,400,"Use at least 8 characters.");
      const resuming=action==="reset" && input.retry!==undefined;
      const recovery=resuming ? await resumeReset(token,input.retry) : await verifyRecovery(token);
      if(!recovery) return invalidLink(resuming ? 410 : 400);
      const {auth,email,userId}=recovery;
      let held=false;
      try {
        if(action==="setup" && !await needsFirstPassword(email))
          return errorJson(res,400,"This setup link has expired or your password is already set. Sign in to continue.");
        if(!await invitation("recover",userId,email)) return invalidLink();
        const result=await auth.updateUser({password});
        if(result.error) {
          const code=result.error.code;
          if(action==="reset" && (code==="same_password" || code==="weak_password")) {
            const retry=holdReset(token,recovery);
            if(retry) {
              held=true;
              const error=code==="same_password" ? "Choose a password different from your current password." : "Choose a stronger password.";
              return json(res,400,{error,retry});
            }
          }
          if(action==="reset") return json(res,400,{error:"Could not reset your password. Request a new link.",requestNewLink:true});
          return errorJson(res,400,"Choose a different password and request a new link.");
        }
      } finally { if(!held) await auth.signOut({scope:"local"}); }
      return json(res,200,action==="setup" ? {ok:true,email} : {ok:true});
    }
    const hash=hashInvitation(token);
    const row=await invitation("inspect",null,null,hash);
    if(!row) return errorJson(res,400,invalid);
    const firstPassword = row.existing && Boolean(await invitePassword(hash));
    if(action==="inspect") return json(res,200,{email:row.email,brand:row.brand,existing:row.existing,firstPassword});
    if(action!=="accept") return errorJson(res,400,invalid);
    if(!allowMailRequest("accept:"+hash,6)) return errorJson(res,429,"Try again in a minute.");
    if(row.existing && !firstPassword) {
      if(password !== undefined && password !== null) return errorJson(res,409,"Account details changed. Reopen the invitation.");
      const {data,error}=await getSupabase().rpc("hommio_accept_email_invitation",{p_hash:hash});
      if(error) throw error;
      if(!data) return errorJson(res,409,invalid);
      return json(res,200,{ok:true,accepted:true});
    }
    if(typeof password!=="string" || password.length<8 || password.length>256)
      return errorJson(res,400,"Use 8 to 256 characters for your password.");
    const email=row.email;
    let committed: {id:string;userId:string} | null = null;
    if(firstPassword) {
      if(Buffer.byteLength(password,"utf8")>72) return errorJson(res,400,"Use a shorter password (maximum 72 UTF-8 bytes).");
      committed=await invitePassword(hash,await bcryptHash(password,12));
      if(!committed) return errorJson(res,409,invalid);
    } else {
      const created=await getSupabase().auth.admin.createUser({
        email,password,email_confirm:true,app_metadata:{hommio_member_only:true},
      });
      if (created.error || !created.data.user) return errorJson(res,409,"Could not create your account. Check your password or reopen the invitation.");
      await ensureCurrentCustomer(created.data.user);
    }
    const auth=isolatedAuth();
    const login=await auth.signInWithPassword({email,password});
    if(login.error || !login.data.session || login.data.user?.email?.toLowerCase()!==email)
      return errorJson(res,401,committed ? "Invitation accepted. Sign in with the password you just set." : "Sign in with your new Brand Hub password.");
    let transferred=false;
    try {
      if(committed && login.data.user.id!==committed.userId) return errorJson(res,409,invalid);
      const grant=committed ?? await invitation("accept",login.data.user.id,null,hash);
      if(!grant) return errorJson(res,409,invalid);
      const {error}=await createSupabaseServer(req,res).auth.setSession(login.data.session);
      if(error) return errorJson(res,409,"Invitation accepted. Please sign in again.");
      transferred=true;
      selectTeam(res,grant.id);
      return json(res,200,{ok:true});
    } finally {
      if (!transferred) await auth.signOut({scope:"local"});
    }
  } catch {
    return errorJson(res,503,unavailable);
  }
}
