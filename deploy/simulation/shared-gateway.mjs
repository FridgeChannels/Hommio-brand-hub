import {createServer} from 'node:http';
import {readFile, stat} from 'node:fs/promises';
import {resolve, extname, sep} from 'node:path';
import {createReadStream} from 'node:fs';
import {easternInstant} from './time.mjs';

const origin = process.env.PUBLIC_ORIGIN || 'https://tapnext.hommio.ai';
const root = resolve(process.env.SIM_WEB_ROOT || 'web');
const keys = {'content-type':'application/json',apikey:process.env.SUPABASE_ANON_KEY,authorization:'Bearer '+process.env.SUPABASE_ANON_KEY,'x-hommio-simulation-key':process.env.SIM_GATEWAY_KEY};
const rest = new URL('/rest/v1/rpc/',process.env.SUPABASE_URL);
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const file = name => readFile(new URL(name,import.meta.url));
async function rpc(name,args) {
  const res = await fetch(new URL('hommio_sim_gateway',rest),{method:'POST',headers:keys,body:JSON.stringify({operation:name,args}),signal:AbortSignal.timeout(8000)});
  if (!res.ok) {
    const error=await res.json().catch(()=>({}));
    throw Object.assign(Error('Simulation data unavailable.'),{status:error.code==='22023'?409:503});
  }
  const text=await res.text();
  return text?JSON.parse(text):null;
}
async function readBody(req) {
  if (req.headers['content-type']?.split(';')[0]!=='application/json') throw Object.assign(Error('Use JSON.'),{status:415});
  let size=0;const parts=[];
  for await (const chunk of req) {
    size+=chunk.length;
    if(size>16384) throw Object.assign(Error('Request too large.'),{status:413});
    parts.push(chunk);
  }
  return JSON.parse(Buffer.concat(parts));
}
function reply(res,status,data,type='application/json') {
  res.writeHead(status,{'content-type':type,'cache-control':'no-store'});
  res.end(type==='application/json'?JSON.stringify(data):data);
}
const mime={'.js':'text/javascript','.css':'text/css','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png','.woff2':'font/woff2','.jpg':'image/jpeg','.mp4':'video/mp4'};
const closed='Simulation access is off or this card is unavailable.';
createServer(async(req,res)=>{
 try {
  const url=new URL(req.url,'http://local');
  const path=url.pathname;
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',`default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; font-src 'self' data:; media-src 'self' blob:; connect-src ${origin}/sim/; form-action 'none'; frame-ancestors 'none'; base-uri 'none'`);
  if(req.method==='POST' && (req.headers['sec-fetch-site']==='cross-site'||(req.headers.origin && req.headers.origin!==origin)))return reply(res,403,{error:'Use the simulation entry.'});
  const asset=/^\/sim\/((?:assets|media|rewards)\/[\w.\/-]+)$/.exec(path);
  if(req.method==='GET' && asset){
   const target=resolve(root,asset[1]);
   if(!target.startsWith(root+sep)||!(await stat(target).catch(()=>null))?.isFile())return reply(res,404,{error:'Unavailable.'});
   res.writeHead(200,{'content-type':mime[extname(target)]||'application/octet-stream','cache-control':'public,max-age=31536000,immutable'});
   return createReadStream(target).pipe(res);
  }
  if(req.method==='GET' && ['/sim/entry.js','/sim/shared-browser.js'].includes(path))return reply(res,200,await file(path.split('/').pop()),'text/javascript');
  const entry=/^\/sim\/p\/([A-Z0-9-]{4,80})\/?$/.exec(path);
  if(entry){
   if(req.method==='GET'){
    if(!await rpc('hommio_sim_allowed',{p_sn:entry[1],p_token:null}))return reply(res,403,closed,'text/plain;charset=utf-8');
    return reply(res,200,await file('entry.html'),'text/html;charset=utf-8');
   }
   if(req.method==='POST'){
    const input=await readBody(req);
    if(!uuid.test(input?.request_id)||typeof input.device_id!=='string'||!input.device_id.trim()||input.device_id.length>256)return reply(res,400,{error:'Check the device ID.'});
    let at;try{at=easternInstant(input.simulated_at);}catch(error){return reply(res,400,{error:error.message});}
    const opened=await rpc('hommio_sim_enter',{p_sn:entry[1],p_device:input.device_id,p_at:at,p_request:input.request_id});
    return opened?reply(res,200,{...opened,cardPath:'/sim/app/p/'+entry[1]}):reply(res,403,{error:closed});
   }
  }
  if(req.method==='GET' && /^\/sim\/app\/p\/[A-Z0-9-]{4,80}(?:\/[\w/-]*)?$/.test(path)){
   return reply(res,200,await readFile(resolve(root,'index.html')),'text/html;charset=utf-8');
  }
  const match=/^\/sim\/api\/consumer\/cards\/([A-Z0-9-]{4,80})(?:\/([\w/-]+))?$/.exec(path);
  if(!match)return reply(res,404,{error:'Unavailable.'});
  const [,sn,area='home']=match;
  const token=req.headers['x-sim-visit'];
  if(!uuid.test(token))return reply(res,403,{error:closed});
  const visit={p_sn:sn,p_token:token};
  if(!await rpc('hommio_sim_allowed',visit))return reply(res,403,{error:closed});
  if(req.method==='GET' && area==='observation')return reply(res,200,{enabled:true});
  if(req.method==='GET' && area==='home'){
   const page=await rpc('hommio_sim_catalog',visit);
   return page?reply(res,200,page):reply(res,403,{error:closed});
  }
  if(area==='shopping' && ['GET','POST'].includes(req.method)){
   const input=req.method==='POST'?await readBody(req):null;
   const ms=input?Number(req.headers['x-sim-elapsed']):0;
   if(input && (!uuid.test(input.operationId)||!Number.isSafeInteger(ms)||ms<0))return reply(res,400,{error:'Invalid list operation.'});
   const result=await rpc('hommio_sim_shopping',{...visit,p_operation:input?.operationId??null,p_ms:ms,p_body:input,p_executed:req.headers['x-sim-executed']??null});
   if(!result)return reply(res,403,{error:closed});
   const home=await rpc('hommio_sim_catalog',visit);
   if(!home)return reply(res,403,{error:closed});
   return reply(res,200,{...result,sn,brand:home.brand,channel:home.channel,appearance:home.appearance??null});
  }
  if(req.method==='POST' && ['events','observation'].includes(area)){
   const input=await readBody(req),ms=Number(req.headers['x-sim-elapsed']);
   if(!uuid.test(input.id)||!Number.isSafeInteger(ms)||ms<0||typeof input.name!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(input.name))
    return reply(res,400,{error:'Invalid simulation event.'});
   const at=await rpc('hommio_sim_observe',{...visit,p_id:input.id,p_name:area+'.'+input.name,p_ms:ms,p_data:input.properties??{},p_executed:req.headers['x-sim-executed']??null});
   return at?reply(res,200,{eventId:input.id,simulated_at:at}):reply(res,403,{error:closed});
  }
  return reply(res,501,{error:'This action is unavailable in simulation.'});
 }catch(error){return reply(res,error.status??(error instanceof SyntaxError?400:503),{error:error.status===409?'Simulation state changed. Refresh and try again.':'Simulation request unavailable.'});}
}).listen(Number(process.env.PORT||8080),'0.0.0.0');
