import {forwardSimulation} from './feature-bridge.mjs';
import {simulationCard,observation} from './card-flow.mjs';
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
// Only anonymous GETs for server-selected card content. Never forward browser credentials.
async function readGuest(sn, suffix) {
  const path='/api/consumer/cards/'+sn;
  const target=new URL(path+suffix,origin);
  if(target.pathname!==path && !target.pathname.startsWith(path+'/'))throw Error('Invalid guest route');
  const response=await fetch(target,{redirect:'error',signal:AbortSignal.timeout(9000)});
  if(!response.ok) throw Object.assign(Error('Card content unavailable.'),{status:response.status===404?404:503});
  const page=await response.json();
  if(!page || (page.sn && page.sn!==sn))throw Error('Card identity mismatch');
  return page;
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
  res.setHeader('Content-Security-Policy',`default-src 'none'; script-src 'self' 'unsafe-inline' https://cdn.shopify.com/storefront/; frame-src 'self' about:; style-src 'self' 'unsafe-inline'; img-src 'self' https: data: blob:; font-src 'self' data:; media-src 'self' blob:; connect-src ${origin}/sim/ https://*.myshopify.com/api/ https://cdn.shopify.com/storefront/; form-action 'none'; frame-ancestors 'none'; base-uri 'none'`);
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
    return opened?reply(res,200,{...opened,simulatedStart:at,observation,cardPath:'/sim/app/p/'+entry[1]}):reply(res,403,{error:closed});
   }
  }
  const app=/^\/sim\/app\/p\/([A-Z0-9-]{4,80})(?:\/[\w/-]*)?$/.exec(path);
  if(req.method==='GET' && app){
   if(!await rpc('hommio_sim_allowed',{p_sn:app[1],p_token:null}))return reply(res,403,closed,'text/plain;charset=utf-8');
   return reply(res,200,await readFile(resolve(root,'index.html')),'text/html;charset=utf-8');
  }
  const match=/^\/sim\/api\/consumer\/cards\/([A-Z0-9-]{4,80})(?:\/([\w/-]+))?$/.exec(path);
  if(!match)return reply(res,404,{error:'Unavailable.'});
  const [,sn,area='home']=match;
  const token=req.headers['x-sim-visit'];
  if(!uuid.test(token))return reply(res,403,{error:closed});
  const visit={p_sn:sn,p_token:token};
  if(!['GET','POST'].includes(req.method))return reply(res,405,{error:'Unsupported method.'});
  const input=req.method==='POST'?await readBody(req):undefined;
  if(req.method==='POST' && (!input || typeof input!=='object' || Array.isArray(input)))return reply(res,400,{error:'Invalid card request.'});
  const clock={p_ms:Number(req.headers['x-sim-elapsed']),p_executed:req.headers['x-sim-executed']??null};
  if(req.method==='POST' && (!Number.isSafeInteger(clock.p_ms)||clock.p_ms<0||!Number.isFinite(Date.parse(clock.p_executed))))
    return reply(res,400,{error:'Invalid action time.'});
  const session={visit,rpc,read:suffix=>readGuest(sn,suffix),
    features:()=>forwardSimulation({origin,visit,req,res,area,input})};
  const result=await simulationCard(session,area,req.method,url.searchParams,input,clock);
  return reply(res,200,result);
 }catch(error){
  const status=error.status??(error instanceof SyntaxError?400:503);
  if(status===403 && error.message.startsWith('Simulation access'))res.setHeader('X-Sim-Expired','1');
  return reply(res,status,{error:status===409?'Invalid or conflicting card action.':error.status && status<500?error.message:'Simulation request unavailable.'});
 }
}).listen(Number(process.env.PORT||8080),'0.0.0.0');
