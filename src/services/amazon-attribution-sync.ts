import {randomUUID} from "node:crypto";
import {getSupabase} from "../clients/supabase.client.js";
import {deleteSecret,resolveSecret,storeSecret} from "../clients/secrets.client.js";
import {automaticAttribution,adsReport,importArgs,uploadedReport,reportScope,ReportError,type AdsCredentials} from "./amazon-attribution.js";

const table="hommio_amazon_ads_source";
const sixHours=6*3600000;
type Source={id:string;customer_id:number;market:string;campaign:string;secret_ref:string;next_poll:string};
type Payload={action:string;market?:string;campaign?:string;csv?:string;xlsx?:string;id?:string} & Partial<AdsCredentials>;
const failure=(e:unknown)=>e instanceof ReportError?e.message:"Sync failed. Check the connection and retry.";
async function publish(args:ReturnType<typeof importArgs>){
  if(!args.p_rows.length)return {days:0,rows:0};
  const {data,error}=await getSupabase().rpc("hommio_import_amazon_attribution",args);
  if(error)throw new ReportError("Report not saved. Check for overlapping reports, newer imports or mixed currencies.");
  return {days:Number(data),rows:args.p_rows.length};
}
async function refresh(source:Source,auth?:AdsCredentials,initial?:Awaited<ReturnType<typeof adsReport>>,started=new Date()){
  const scope=reportScope(source);
  const update=async(values:Record<string,unknown>)=>{
    const {error}=await getSupabase().from(table).update(values).eq("id",source.id).eq("secret_ref",source.secret_ref);
    if(error)throw error;
  };
  try{
    const credentials=auth??JSON.parse(await resolveSecret(source.secret_ref)) as AdsCredentials;
    const rows=initial??await adsReport(scope,credentials);
    const result=await publish(importArgs(source.customer_id,scope,"api",started.toISOString(),rows,source.secret_ref));
    await update({last_success:new Date().toISOString(),last_error:null});
    return result;
  }catch(e){
    await update({last_error:failure(e)});
    throw e;
  }
}
export async function attributionAction(customer:number,body:Payload){
  const db=getSupabase();
  const started=new Date();
  if(body.action==="status"){
    const {data,error}=await db.from(table).select("id,market,campaign,profile,last_success,last_error,next_poll,seller_id")
      .eq("customer_id",customer).order("campaign");
    if(error)throw error;
    if(!data.some(row=>row.seller_id))return {sources:data};
    const active=await db.rpc("hommio_amazon_auto_tags",{p_customer:customer});
    if(active.error)throw active.error;
    return {sources:data.map(row=>({...row,matched:active.data.some((t:{campaign:string})=>t.campaign===row.campaign)}))};
  }
  if(body.action==="sync"||body.action==="stop"){
    const {data,error}=await db.from(table).select("*").eq("customer_id",customer).eq("id",body.id).single();
    if(error||!data?.secret_ref)throw new ReportError("Choose a connected campaign.");
    if(body.action==="sync")return refresh(data);
    const stopped=await db.from(table).update({next_poll:null,secret_ref:null,last_error:null})
      .eq("customer_id",customer).eq("id",data.id).eq("secret_ref",data.secret_ref).select("id").single();
    if(stopped.error)throw stopped.error;
    await deleteSecret(data.secret_ref);
    return {stopped:true};
  }
  const scope=reportScope(body);
  if(body.action==="import"){
    const rows=await uploadedReport(scope,body);
    return publish(importArgs(customer,scope,body.xlsx?"xlsx":"csv",started.toISOString(),rows));
  }
  if(body.action!=="connect"&&body.action!=="activate")throw new ReportError("Unknown report action.");
  const auth={profile:body.profile??"",clientId:body.clientId??"",clientSecret:body.clientSecret??"",refreshToken:body.refreshToken??""};
  const tag=body.action==="activate"?await automaticAttribution(customer,scope.market,auth):null;
  if(tag)scope.campaign=tag.campaign;
  const rows=await adsReport(scope,auth);
  const key={customer_id:customer,market:scope.market,campaign:scope.campaign};
  const prior=await db.from(table).select("secret_ref,profile").match(key).maybeSingle();
  if(prior.error)throw prior.error;
  if(prior.data?.profile && prior.data.profile!==auth.profile)throw new ReportError("This campaign is already assigned to another Ads profile.");
  const ref="AMAZON_ADS_"+randomUUID().replaceAll("-","");
  await storeSecret(ref,JSON.stringify(auth));
  const saved=await db.from(table).upsert({...key,secret_ref:ref,profile:auth.profile,
    ...(tag&&{seller_id:tag.seller,publisher_id:tag.publisher,tag_template:tag.template}),
    next_poll:new Date(Date.now()+sixHours).toISOString()},{onConflict:"customer_id,market,campaign"}).select("*").single();
  if(saved.error){await deleteSecret(ref);throw saved.error;}
  if(prior.data?.secret_ref)await deleteSecret(prior.data.secret_ref);
  const result=await refresh(saved.data,auth,rows,started);
  if(!tag)return result;
  const active=await db.rpc("hommio_amazon_auto_tags",{p_customer:customer});
  return {...result,automatic:true,matched:active.data?.some((t:{campaign:string})=>t.campaign===tag.campaign)??false};
}

export async function pollAttribution(){
  const db=getSupabase();
  const due=await db.from(table).select("*").lte("next_poll",new Date().toISOString()).order("next_poll").limit(50);
  if(due.error)throw due.error;
  for(const source of due.data as Source[]){
    const claim=await db.from(table).update({next_poll:new Date(Date.now()+sixHours).toISOString()})
      .eq("id",source.id).eq("next_poll",source.next_poll).eq("secret_ref",source.secret_ref).select("id").maybeSingle();
    if(claim.error)throw claim.error;
    if(claim.data)await refresh(source).catch(()=>console.warn("Amazon Attribution sync failed",source.id));
  }
}
export function startAttributionSync(run=pollAttribution){
  let busy=false;
  async function tick(){
    if(busy)return;
    busy=true;
    try{await run();}catch{console.warn("Amazon Attribution scan failed");}finally{busy=false;}
  }
  void tick();
  const timer=setInterval(tick,60000);
  timer.unref();
  return ()=>clearInterval(timer);
}
