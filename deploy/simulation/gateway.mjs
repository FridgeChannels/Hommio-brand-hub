import {createHash,timingSafeEqual} from 'node:crypto';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {easternInstant} from './time.mjs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const run=process.env.SIM_RUN, rest=process.env.SIM_REST_ORIGIN, api=process.env.SIM_CARD_ORIGIN;
const sns=new Set((process.env.SIM_CARDS ?? '').split(',').filter(Boolean));
if (!run || !rest || !api || !sns.size) throw Error('Configure the isolated runtime first.');
const key=process.env.SIM_REST_KEY;
const headers={'Content-Type':'application/json',...(key && {Authorization:'Bearer '+key,apikey:key})};
const file=name=>readFile(new URL(name,import.meta.url));
function json(res,status,data){res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(data));}
async function body(req){
 const chunks=[];let size=0;
 for await(const chunk of req){size+=chunk.length;if(size>8*1024*1024)throw Error('oversize');chunks.push(chunk);}
 return Buffer.concat(chunks);
}
async function rpc(name,args){
 const response=await fetch(rest+'/rpc/'+name,{method:'POST',headers,body:JSON.stringify(args),signal:AbortSignal.timeout(8000)});
 if(!response.ok){const detail=await response.json().catch(()=>({}));throw Error(detail.code==='22023'?'conflict':'storage');}
 const text=await response.text();return text?JSON.parse(text):null;
}
function sourceKey(path,payload){
 const id=path==='shopping'?payload.operationId: ['events','observation'].includes(path)?payload.id:null;
 return typeof id==='string' && uuid.test(id)?id:null;
}
const app=createServer(async(req,res)=>{
 try {
  const url=new URL(req.url,'http://local');
  if(url.pathname==='/ready' && req.method==='GET'){
   const [cards,backend]=await Promise.all([
    fetch(rest+'/hommio_card?select=sn&limit=1',{headers,signal:AbortSignal.timeout(3000)}),
    fetch(api+'/ready',{signal:AbortSignal.timeout(3000)})
   ]);
   return json(res,cards.ok && backend.ok?200:503,{ready:cards.ok && backend.ok});
  }
  if(url.pathname==='/sim/report' && req.method==='GET'){
   const expected=process.env.SIM_REPORT_KEY;
   const supplied=Buffer.from(req.headers.authorization??'');
   const wanted=Buffer.from('Basic '+Buffer.from('brand:'+expected).toString('base64'));
   if(!expected || supplied.length!==wanted.length || !timingSafeEqual(supplied,wanted)){
    res.setHeader('WWW-Authenticate','Basic realm="Hommio simulation report"');return json(res,401,{error:'Simulation brand access required.'});
   }
   const day=url.searchParams.get('date'), offset=Number(url.searchParams.get('offset')??'0');
   if((day&&!/^\d{4}-\d{2}-\d{2}$/.test(day))||!Number.isSafeInteger(offset)||offset<0||offset>2147483647)return json(res,400,{error:'Invalid date or offset.'});
   const events=await rpc('sim_report',{p_run:run,p_day:day,p_offset:offset});
   return json(res,200,{timezone:'America/New_York',next_offset:events.length===200?offset+200:null,events});
  }
  const entry=/^\/sim\/p\/([A-Z0-9-]{4,80})$/.exec(url.pathname);
  if(req.method==='GET' && ['/sim/browser.js','/sim/entry.js'].includes(url.pathname)){
   res.writeHead(200,{'content-type':'text/javascript','cache-control':'no-store'});return res.end(await file(url.pathname.split('/').pop()));
  }
  if(entry && sns.has(entry[1])){
   if(req.method==='GET'){res.writeHead(200,{'content-type':'text/html;charset=utf-8','cache-control':'no-store'});return res.end(await file('entry.html'));}
   if(req.method!=='POST')return json(res,405,{error:'Use POST.'});
   if(req.headers['sec-fetch-site']==='cross-site'||req.headers['content-type']?.split(';')[0]!=='application/json')return json(res,403,{error:'Use the simulation form.'});
   const data=JSON.parse(await body(req));
   if(!data || !uuid.test(data.request_id)||typeof data.device_id!=='string'||!data.device_id.trim()||data.device_id.length>256)return json(res,400,{error:'Enter a device ID.'});
   let at;try{at=easternInstant(data.simulated_at);}catch(e){return json(res,400,{error:e.message});}
   const visit=await rpc('sim_visit_open',{p_run:run,p_sn:entry[1],p_device:data.device_id,p_at:at,p_request:data.request_id});
   return visit?json(res,200,visit):json(res,404,{error:'Card not registered.'});
  }
  const match=/^\/api\/consumer\/cards\/([A-Z0-9-]{4,80})(?:\/([a-zA-Z0-9/-]+))?$/.exec(url.pathname);
  if(!match||!sns.has(match[1])||!['GET','POST'].includes(req.method))return json(res,404,{error:'Unavailable.'});
  const [,sn,path='home']=match;
  if(['connect','disconnect'].includes(path))return json(res,403,{error:'External accounts are disabled in simulation.'});
  const write=req.method==='POST';
  const bytes=write?await body(req):null;
  let link, action, payload={};
  if(write){
   if(req.headers['sec-fetch-site']==='cross-site')return json(res,403,{error:'Visit required.'});
   if(req.headers['content-type']?.includes('application/json'))payload=JSON.parse(bytes);
   const token=req.headers['x-sim-visit'], ms=Number(req.headers['x-sim-elapsed']);
   const name=path==='events'||path==='observation'?payload?.name:payload?.action??payload?.step??path;
   if(req.headers['x-sim-executed'] && !Number.isFinite(Date.parse(req.headers['x-sim-executed'])))return json(res,400,{error:'Invalid action time.'});
   if(!payload || typeof name!=='string'||name.length>100||!uuid.test(token)||!Number.isSafeInteger(ms)||ms<0)return json(res,400,{error:'Valid simulation visit required.'});
   const source=sourceKey(path,payload);
   // Status lookups must never overwrite the business submission.
   action=(/(?:_status|_archive)$/.test(name)?null:source)??req.headers['x-sim-action'];
   if(!uuid.test(action))return json(res,400,{error:'Invalid action ID.'});
   const claimed=await rpc('sim_action_claim',{p_run:run,p_sn:sn,p_token:token,p_id:action,p_path:path,p_name:name,p_ms:ms,p_source:source,
     p_hash:createHash('sha256').update(bytes).digest('hex'),p_executed:req.headers['x-sim-executed']??null});
   link=claimed?.visit;
   if(path==='observation' && claimed?.status===200 && claimed.receipt)return json(res,200,{enabled:true,eventId:source,receiptId:claimed.receipt});
   if(!link)return json(res,403,{error:'Visit does not belong to this card.'});
  }
  const forward={};
  for(const k of ['content-type','cookie','x-quikr-recording','x-quikr-turn','user-agent','accept','origin'])if(typeof req.headers[k]==='string')forward[k]=req.headers[k];
  const response=await fetch(api+url.pathname+url.search,{method:req.method,headers:forward,body:bytes??undefined,redirect:'manual',signal:AbortSignal.timeout(30000)});
  const result=Buffer.from(await response.arrayBuffer());
  if(write){
   let data;try{data=JSON.parse(result);}catch{}
   await rpc('sim_action_finish',{p_visit:link,p_id:action,p_path:path,p_status:response.status,p_receipt:uuid.test(data?.receiptId)?data.receiptId:null,
     p_outcome:typeof data?.state==='string'?data.state.slice(0,80):null});
  }
  res.statusCode=response.status;
  for(const k of ['content-type','cache-control','etag','vary'])if(response.headers.has(k))res.setHeader(k,response.headers.get(k));
  const cookies=response.headers.getSetCookie();if(cookies.length)res.setHeader('set-cookie',cookies);
  res.end(result);
 }catch(error){json(res,error instanceof SyntaxError?400:error.message==='oversize'?413:error.message==='conflict'?409:503,{error:error.message==='conflict'?'Conflicting simulation action.':'Simulation request unavailable.'});}
});
app.listen(Number(process.env.PORT||8080),'0.0.0.0');
