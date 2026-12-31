import type { IncomingMessage,ServerResponse } from "node:http";
import { getCurrentCustomer } from "../lib/auth/getCurrentCustomer.js";
import { getSupabase } from "../clients/supabase.client.js";
import { brandChannels } from "./brand-channel.js";
import { errorJson,json } from "./http.js";

export async function adminAffiliate(req:IncomingMessage,res:ServerResponse){
  res.setHeader("Cache-Control","private, no-store");
  const current=await getCurrentCustomer(req,res);
  if(!current)return errorJson(res,401,"Sign in to continue.");
  if(!brandChannels(current.customer.product_line).includes("amazon"))return errorJson(res,403,"Amazon access required.");
  if(req.method!=="GET"){
    res.setHeader("Allow","GET");
    return errorJson(res,405,"Method not allowed.");
  }
  const customer_id=Number(current.customer.id);
  const db=getSupabase();
  const {data,error}=await db.from("hommio_affiliate_partnership")
    .select("market,platform,status,dashboard_url,partner_id,verified_at")
    .eq("customer_id",customer_id).order("created_at",{ascending:false});
  if(error)return errorJson(res,503,"Partnerships unavailable.");
  json(res,200,{partners:(data??[]).filter(row=>row.status!=="pending")});
}
