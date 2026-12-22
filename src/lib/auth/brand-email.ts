import { graphConfig, sendGraphMail } from "./graph-mail.js";
import { createHash, randomBytes } from "node:crypto";
import { getSupabase } from "../supabase/admin.js";

export function mailOrigin() {
  const address = process.env.HOMMIO_AUTH_ORIGIN;
  if (!address || !graphConfig()) return null;
  const url = new URL(address);
  if (url.origin !== address || (url.protocol !== "https:" &&
    !(process.env.NODE_ENV !== "production" && /^http:\/\/(127\.0\.0\.1|localhost):4180$/.test(address)))) return null;
  return address;
}

export function validMailbox(email: string) {
  return email.length <= 254 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)
    && !email.endsWith("@shopify.hommio.invalid");
}

// Short-lived process-local limits supplement the provider's quotas.
const buckets = new Map<string, {expires:number; count:number}>();
export function allowMailRequest(key:string, max:number, ms=60000) {
  const now=Date.now();
  let bucket=buckets.get(key);
  if (!bucket || bucket.expires<=now) {
    if (buckets.size>=5000) {
      for (const [id,item] of buckets) if (item.expires<=now) buckets.delete(id);
      if (buckets.size>=5000) return false;
    }
    bucket={expires:now+ms,count:0};
    buckets.set(key,bucket);
  }
  return ++bucket.count<=max;
}

const escapeHtml=(s:string)=>s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
function label(value:string|undefined,fallback:string) {
  return !value || /[@\r\n]|https?:|www\./i.test(value) ? fallback : value.trim().slice(0,80) || fallback;
}

export async function sendBrandMail(email:string, kind:"invite"|"reset"|"setup", token:string,
  details?:{brand:string;inviter?:string}) {
  const origin=mailOrigin();
  if (!origin || !validMailbox(email)) throw new Error("Email delivery is not configured.");
  const url=origin+"/login#"+kind+"="+encodeURIComponent(token);
  const brand=label(details?.brand,"your workspace");
  const invited=kind==="invite";
  const subject=invited ? "You've been invited to join "+brand+" on HOMMIO" : kind==="setup" ? "Set your HOMMIO Brand Hub password" : "Reset your HOMMIO Brand Hub password";
  const intro=invited ? label(details?.inviter,"A workspace admin")+" invited you to join "+brand+" as a Member."
    : kind==="setup" ? "Your workspace membership is ready. Set your first password to sign in to Brand Hub." : "We received a request to reset your Brand Hub password.";
  const action=invited?"Accept invitation":kind==="setup"?"Set password":"Reset password";
  const note=(invited?"This invitation expires in 24 hours. ":"This link can be used once. ")+
    "If you weren't expecting this email, you can ignore it.";
  const html='<div style="font:16px/1.6 Arial,sans-serif;color:#152238;max-width:520px;margin:auto">'+
    '<strong>HOMMIO Brand Hub</strong><h2>'+escapeHtml(subject)+'</h2><p>'+escapeHtml(intro)+'</p>'+
    '<p><a style="display:inline-block;background:#152238;color:white;border-radius:6px;padding:10px 20px" href="'+
    escapeHtml(url)+'">'+action+'</a></p><p style="font-size:14px;color:#555">'+note+'</p></div>';
  await sendGraphMail(email,subject,html);
}

export function hashInvitation(token:string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function invitation(action:"invite"|"resend"|"cancel"|"inspect"|"accept"|"recover"|"failed",
  actor:string|null, email:string|null=null, hash:string|null=null, id:string|null=null) {
  const {data,error}=await getSupabase().rpc("hommio_invitation",{
    p_action:action,p_actor:actor,p_email:email,p_hash:hash,p_id:id,
  });
  if(error) throw error;
  return data;
}

export async function inviteMember(actor:string,action:"invite"|"resend",email:string|null,id:string|null) {
  const token=randomBytes(32).toString("hex");
  const hash=hashInvitation(token);
  const item=await invitation(action,actor,email,hash,id);
  if (!item) return false;
  try {
    await sendBrandMail(item.email,"invite",token,item);
  } catch {
    // Never cancel a newer resend when delivery of the previous message fails.
    await invitation("failed",actor,null,hash,item.id);
    throw new Error("Delivery failed");
  }
  return true;
}
