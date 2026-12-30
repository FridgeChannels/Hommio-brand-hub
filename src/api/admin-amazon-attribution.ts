import {adsConfigured,adsSelection,finishConsent,callbackPath} from "./amazon-ads-consent.js";
import type {IncomingMessage,ServerResponse} from "node:http";
import {getCurrentCustomer} from "../lib/auth/getCurrentCustomer.js";
import {brandChannels} from "./brand-channel.js";
import {readJsonBody,json,errorJson} from "./http.js";
import {ReportError} from "../services/amazon-attribution.js";
import {attributionAction} from "../services/amazon-attribution-sync.js";

export async function adminAttribution(req:IncomingMessage,res:ServerResponse){
  res.setHeader("Cache-Control","private, no-store");
  const current=await getCurrentCustomer(req,res);
  if(!current)return errorJson(res,401,"Sign in to continue.");
  if(Number(current.customer.status)!==1 || !brandChannels(current.customer.product_line).includes("amazon"))
    return errorJson(res,403,"Amazon administrator access required.");
  if(!["GET","POST"].includes(req.method??""))return errorJson(res,405,"Method not allowed.");
  if(req.method==="POST" && req.headers["sec-fetch-site"]==="cross-site")return errorJson(res,403,"Same-origin JSON required.");
  const owner={customer:Number(current.customer.id),user:current.authUser.id};
  const url=new URL(req.url??"/","https://localhost");
  if(url.pathname===callbackPath){
    const status=req.method==="GET"?await finishConsent(req,res,owner,url.searchParams).catch(()=>"failed"):"failed";
    res.writeHead(303,{"Referrer-Policy":"no-referrer",Location:"/brand/settings/integrations/amazon?channel=amazon&ads="+status});
    res.end();
    return;
  }
  let body:Parameters<typeof attributionAction>[1]={action:"status"};
  if(req.method==="POST"){
    if(!/^application\/json(?:;|$)/i.test(req.headers["content-type"]??""))
      return errorJson(res,403,"Same-origin JSON required.");
    try{body=await readJsonBody(req,3000000);}
    catch{return errorJson(res,400,"Choose a valid CSV or Excel file up to 2 MB.");}
  }
  try{
    if(["authorize","profiles","campaigns","confirm","discover","cancel"].includes(body.action)){
      json(res,200,await adsSelection(req,res,owner,body));
      return;
    }
    const result=await attributionAction(owner.customer,body);
    json(res,200,body.action==="status"?{...result,oauth:adsConfigured()}:result);
  }
  catch(e){
    if(e instanceof ReportError)return errorJson(res,400,e.message);
    errorJson(res,502,"Attribution unavailable. Check the database and Ads connection, then retry.");
  }
}
