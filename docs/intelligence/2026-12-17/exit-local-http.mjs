/** H02-T local-only browser check. Launch with local-list-run.py. */
import assert from 'node:assert/strict';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {chromium, devices} from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = process.env.H02T_ROOT;
const db = process.env.H02T_DB;
assert(/^\/private\/tmp\/hommio-hi-pg17\.[\w]+$/.test(root) && /^h02t_exit_[0-9a-f]{10}$/.test(db));
assert.equal(process.env.HOMMIO_ENV_FILE, '/dev/null');
const socket = path.join(root, 'socket');
const rest = process.env.H02T_REST;
const service = path.join(socket, db+'.sock');
const sql = statement => execFileSync(path.join(root, 'binroot/bin/psql'),
  ['-XqAt','-v','ON_ERROR_STOP=1','-h',socket,'-p','55471','-U','supabase_admin','-d',db,'-c',statement],
  {encoding:'utf8'}).trim();
assert.equal(sql("select current_setting('data_directory')||'|'||current_setting('listen_addresses')"), root+'/data|');
assert.equal(sql("select count(*) from pg_proc where proname in ('hommio_edit_kitchen_batch','hommio_edit_list') and prosrc like '%PT409%' and prosrc not like '%40001%'"),'2');


function exchange(socketPath, method, target, headers = {}, body) {
  return new Promise((resolve,reject) => {
    const req = http.request({socketPath,path:target,method,headers,timeout:4000}, res => {
      const chunks = [];
      res.on('data', data => chunks.push(data));
      res.on('error',reject);
      res.on('end',()=>resolve({status:res.statusCode,headers:res.headers,body:Buffer.concat(chunks)}));
    });
    req.on('timeout',()=>req.destroy(new Error('local HTTP timeout')));
    req.on('error',reject);
    req.end(body);
  });
}

let localTranscription;
const blocked = new Set();
const pair = crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const jwk = {...pair.publicKey.export({format:'jwk'}),alg:'ES256',kid:'local-test-identity',use:'sig'};
const project = process.env.SUPABASE_URL;
// Only the test issuer's public keys and PostgREST over the private socket are available.
globalThis.fetch = async (input, options={}) => {
  const req = new Request(input, options);
  const u = new URL(req.url);
  if(u.href==='https://openrouter.ai/api/v1/audio/transcriptions' && localTranscription) {
    assert.equal(req.headers.get('authorization'),'Bearer local-transcription-fixture');
    const content=await req.json();assert.equal(content.input_audio.format,'ogg');
    assert(Buffer.from(content.input_audio.data,'base64').subarray(0,4).equals(Buffer.from('OggS')));
    return localTranscription==='unavailable'?new Response(null,{status:503}):Response.json({text:'Is there a vanilla flavor?'});
  }
  if(u.hostname==='h02t-a.myshopify.com' || u.hostname==='h02t-b.myshopify.com') {
    const origin='https://idp.invalid';
    if(u.pathname==='/.well-known/openid-configuration') return Response.json({authorization_endpoint:origin+'/authorize',token_endpoint:origin+'/token'});
    if(u.pathname==='/.well-known/customer-account-api') return Response.json({graphql_api:origin+'/customer'});
  }
  if(u.origin==='https://idp.invalid'){
    if(u.pathname==='/token'){
      const form=new URLSearchParams(await req.text()); const code=form.get('code');
      assert(['alice','bob','carol','dora'].includes(code));
      assert.equal(form.get('grant_type'),'authorization_code');
      assert(form.get('code_verifier'));
      return Response.json({access_token:'fixture-'+code});
    }
    if(u.pathname==='/customer'){
      const user=req.headers.get('authorization').replace('fixture-','');
      assert(['alice','bob','carol','dora'].includes(user));
      return Response.json({data:{customer:{id:'gid://shopify/Customer/'+({alice:11,bob:22,carol:33,dora:11}[user]),emailAddress:{emailAddress:user+'@example.invalid'}}}});
    }
  }
  assert.equal(u.origin,project,'outbound origin blocked');
  if (u.pathname === '/auth/v1/.well-known/jwks.json') return Response.json({keys:[jwk]});
  if (!u.pathname.startsWith('/rest/v1/')) throw Error('Unavailable local component '+u.pathname);
  const body = ['GET','HEAD'].includes(req.method) ? undefined : Buffer.from(await req.arrayBuffer());
  const r = await exchange(rest,req.method,u.pathname.slice('/rest/v1'.length)+u.search,Object.fromEntries(req.headers),body);
  if(r.status>=400) restErrors.push([u.pathname,r.status,JSON.parse(r.body.toString()||'{}').code]);
  return new Response(!r.body.length || [204,205,304].includes(r.status)?null:r.body,{status:r.status,headers:r.headers});
};
const {handleConsumerCards} = await import('../../../src/api/consumer-cards.ts');
const {handleAdminCampaignsApi} = await import('../../../src/api/admin-campaigns.ts');
const {handleAuthMe} = await import('../../../src/api/auth/handlers.ts');
const {handleAdminDashboardMetricsApi} = await import('../../../src/api/admin-dashboard-metrics.ts');
const {serveStatic} = await import('../../../src/api/serve-static.ts');
const {primeSessionVerification} = await import('../../../src/lib/auth/getCurrentCustomer.ts');
const restErrors = [];
await primeSessionVerification();
const server = http.createServer(async (req,res)=>{
  const u = new URL(req.url,'https://brand.test');
  try {
    if(u.pathname==='/api/admin/dashboard-metrics'){await handleAdminDashboardMetricsApi(req,res,u.pathname,u);return;}
    if(u.pathname==='/api/auth/me'){await handleAuthMe(req,res);return;}
    if (u.pathname.startsWith('/api/consumer/')) {
      if(await handleConsumerCards(req,res,u)) return;
    } else if (u.pathname.startsWith('/api/admin/campaigns')) {
      if(await handleAdminCampaignsApi(req,res,u.pathname,u)) return;
    } else if (!u.pathname.startsWith('/api/') && await serveStatic(u.pathname,res,u.searchParams,req)) return;
    res.writeHead(404);res.end();
  } catch (e) {console.error('Local route error',u.pathname,e.message);res.writeHead(500);res.end();}
});
await new Promise(resolve=>server.listen(service,resolve));
const browser = await chromium.launch({channel:'chrome'});
function brandCookie(user) {
  const b = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const exp=Math.floor(Date.now()/1000)+1800;
  const claims={sub:user,email:'test-'+user.slice(-3)+'@example.invalid',role:'authenticated',aud:'authenticated',exp,iat:exp-1800,iss:project+'/auth/v1'};
  const msg=b({alg:'ES256',kid:jwk.kid,typ:'JWT'})+'.'+b(claims);
  const signature=crypto.sign('sha256',Buffer.from(msg),{key:pair.privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url');
  return {name:'sb-h02t-auth-token',url:brandOrigin,value:'base64-'+b({access_token:msg+'.'+signature,token_type:'bearer',
    refresh_token:'isolated-fixture',expires_in:1800,expires_at:exp,user:{id:user,email:claims.email,aud:claims.aud}})};
}
const webroot = path.join(root,'consumer-ui');
const origin = 'https://household.test';
const brandOrigin = 'https://brand.test';
const list = '/api/consumer/cards/SHARED-LOCAL/shopping';
const route = origin+'/p/SHARED-LOCAL/shopping';
const mime = {'.js':'application/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.woff2':'font/woff2','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg'};

async function makeContext(name,brand=false) {
  const ctx = await browser.newContext(brand?{viewport:{width:1440,height:900},serviceWorkers:'block'}:
    {...devices[name==='A'?'Pixel 7':'iPhone 13'],defaultBrowserType:undefined,serviceWorkers:'block'});
  await ctx.route('**/*',async intercepted=>{
    const req = intercepted.request(), u = new URL(req.url());
    if(u.origin !== (brand?brandOrigin:origin)) {blocked.add(u.origin);return intercepted.abort();}
    try {
      if (brand || u.pathname.startsWith('/api/')) {

        const r = await exchange(service,req.method(),u.pathname+u.search,await req.allHeaders(),req.postDataBuffer());
        
        const headers={...r.headers};
        delete headers['transfer-encoding']; delete headers.connection;
        for(const [key,v] of Object.entries(headers)) if(Array.isArray(v)) headers[key]=v.join('\n');
        return intercepted.fulfill({status:r.status,headers,body:r.body});
      }
      const file=u.pathname.startsWith('/p/')?'index.html':decodeURIComponent(u.pathname).slice(1);
      const abs=path.resolve(webroot,file);
      assert(abs.startsWith(webroot+'/'));
      if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) return intercepted.fulfill({status:404,body:''});
      return intercepted.fulfill({contentType:mime[path.extname(abs)]??'application/octet-stream',path:abs});
    } catch(e) {console.error('Local request failed',u.pathname,e.message);return intercepted.abort();}
  });
  return ctx;
}
const base='/api/consumer/cards/SHARED-LOCAL';
const results={db,utc:new Date().toISOString(),provider:'Deterministic local Shopify responses, test identities only',checks:[]};
const variant=process.env.H02T_VARIANT??'current';
assert(['current','before','installed','restored','enriched','parity-before','parity-installed','parity-restored'].includes(variant));
const name=path.join(here,variant==='current'?'exit-local-http-result.json':'exit-local-http-'+variant+'.json');
async function check(label,fn){
  const start=performance.now();
  try {
    const value=await fn();
    results.checks.push({label,passed:true,ms:Math.round(performance.now()-start),value});
  }catch(e){
    results.checks.push({label,passed:false,message:e.message.slice(0,280),recentDatabaseErrors:restErrors.slice(-4)});
  }
  fs.writeFileSync(name,JSON.stringify(results,null,2)+'\n');
}
async function call(jar,method,url,body,extra={}){
  const headers={...extra};
  if(jar)headers.cookie=[...jar].map(([k,v])=>k+'='+v).join('; ');
  if(body)headers['content-type']='application/json';
  const r=await exchange(service,method,url,headers,body?JSON.stringify(body):undefined);
  for(const raw of r.headers['set-cookie']??[]){
    const first=raw.split(';')[0],i=first.indexOf('=');
    if(jar) {if(!first.slice(i+1))jar.delete(first.slice(0,i));else jar.set(first.slice(0,i),first.slice(i+1));}
  }
  return {http:r.status,loc:r.headers.location,data:r.body.length?JSON.parse(r.body):null};
}
async function connect(jar,who){
  const a=await call(jar,'GET',base+'/connect');
  assert.equal(a.http,302,JSON.stringify(a.data));const url=new URL(a.loc);
  assert.equal(url.origin,'https://idp.invalid');
  const b=await call(jar,'GET','/api/consumer/shopify/callback?'+new URLSearchParams({state:url.searchParams.get('state'),code:who}));
  assert.equal(b.http,302);assert.match(b.loc,/connect=success$/);
}
async function account(jar,who){
  const r=await call(jar,'GET',base+'/me');assert.equal(r.http,200);
  assert.equal(r.data.connected,Boolean(who));
  assert(!Object.hasOwn(r.data,'email'));
  if(who){
    const hash=crypto.createHash('sha256').update(jar.get('hommio_session_SHARED-LOCAL')).digest('hex');
    const number={alice:11,bob:22,carol:33,dora:11}[who];
    assert.equal(sql("select shopify_customer_id from hommio_device_session where email is null and token_hash='"+hash+"' and customer_id=1 and sn='SHARED-LOCAL'"),'gid://shopify/Customer/'+number);
  }
}
const A=new Map(),B=new Map();
try{
  await check('Account · A binds, B stays guest',async()=>{await connect(A,'alice');await account(A,'alice');await account(B,null);return 'A only';});
  await check('Account · second browser binds separately',async()=>{await connect(B,'bob');await account(A,'alice');await account(B,'bob');return 'two distinct accounts';});
  await check('Account · same browser changes person',async()=>{const old=new Map(A);await connect(A,'carol');await account(A,'carol');await account(B,'bob');await account(old,null);
    assert.equal(sql("select count(*) from hommio_device_session where shopify_customer_id='gid://shopify/Customer/11'"),'0');return 'previous device session retired' ;});
  await check('Account · disconnect and rebind',async()=>{assert.equal((await call(A,'POST',base+'/disconnect',{})).http,200);await account(A,null);await account(B,'bob');
    await connect(A,'alice');await account(A,'alice');await account(B,'bob');return 'only requesting browser changed';});
  await check('Shopping · registered & guest share original row',async()=>{for(const jar of [A,new Map()]){
    const r=await call(jar,'GET',base+'/shopping?view=list');assert.equal(r.http,200);assert.equal(r.data.items[0].label,'Note paper');}return 'same registered card';});
  await check('Quikr · menu and ordinary question',async()=>{const m=await call(null,'GET',base+'/quikr?view=menu');assert.equal(m.http,200);
    const r=await call(null,'POST',base+'/quikr',{text:'Where can I get support?'});assert.equal(r.http,200,JSON.stringify(r.data));
    assert.equal(sql("select count(*) from hommio_event where sn='SHARED-LOCAL' and name='quikr_search'"),'1');return {menu:m.data,answerKeys:Object.keys(r.data)};});
  await check('Community · original feed / save / remove',async()=>{
    const p='00000000-0000-4000-8000-000000000771';
    for(const saved of [false,true,false]){
      if(saved || results.communitySaved){const w=await call(A,'POST',base+'/community',{postId:p,saved});assert.equal(w.http,200);}
      const s=await call(B,'GET',base+'/community');assert.equal(s.http,200);assert.equal(s.data.posts.find(post=>post.id===p)?.saved,saved);
      results.communitySaved=true;
    }return 'visible to both, final bookmark removed';});
  await check('Store · catalog product and local destination',async()=>{const id=sql("select id from hommio_product where title='Fixture vanilla'");
    const m=await call(null,'GET',base+'/product?productId='+id);assert.equal(m.http,200,JSON.stringify(m.data));assert.equal(m.data.product.title,'Fixture vanilla');assert.equal(m.data.product.price,'12.50');return m.data;});
  await check('Wallet · balance and earn tasks',async()=>{const x=await call(null,'GET',base+'/records');assert.equal(x.http,200,JSON.stringify(x.data));assert(JSON.stringify(x.data).includes('17'));
    const e=await call(null,'GET',base+'/earn-actions');assert.equal(e.http,200,JSON.stringify(e.data));return {walletKeys:Object.keys(x.data),balance:17,earnKeys:Object.keys(e.data)};});
  await check('For You · registered card first read',async()=>{const r=await call(null,'GET',base);assert.equal(r.http,200,JSON.stringify(r.data));assert.equal(r.data.sn,'SHARED-LOCAL');assert.equal(r.data.banners.length,1);return {brand:r.data.brand,banners:r.data.banners,products:r.data.products?.length};});
  await check('Analytics · authenticated live result',async()=>{const c=brandCookie('00000000-0000-4000-8000-000000000111');const r=await call(new Map([[c.name,c.value]]),'GET','/api/admin/dashboard-metrics?view=live-overview&channel=dtc&days=7');assert.equal(r.http,200);assert(Array.isArray(r.data.readings));return r.data.readings.map(({key,state,display,sample,fraction})=>({key,state,display,sample,fraction}));});
  const ctx=await makeContext('A'),page=await ctx.newPage();
  for (const [route,field] of [['shopping','Note paper'],['community','Local vanilla recipe review'],['coupons','17'],['quikr','Local FAQ']]){
    await check('consumer cold browser paint · '+route,async()=>{
      const tab=await ctx.newPage();try{
        await tab.goto(origin+'/p/SHARED-LOCAL/'+route,{waitUntil:'commit'});
        const el=tab.getByText(field,{exact:false}).first();await el.waitFor({timeout:2200});
        const visible=await tab.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(Math.round(performance.now()))))));
        assert(visible<=1000,field+' took '+visible+' ms');return {field,elapsedMs:visible,within1s:visible<=1000};
      }finally{await tab.close();}
    });
  }
  await page.goto(origin+'/p/SHARED-LOCAL/shopping');await page.getByText('Note paper',{exact:true}).first().waitFor();
  for(const [route,field] of [['community','Local vanilla recipe review'],['coupons','17'],['quikr','Local FAQ'],['shopping','Note paper']]){
    await check('consumer tab switch · '+route,async()=>{
      const link=page.locator('a[href="/p/SHARED-LOCAL/'+route+'"]:visible').first();
      await link.waitFor({timeout:2000});
      await page.evaluate(()=>{document.addEventListener('click',()=>{window.localSwitchStart=performance.now()},{capture:true,once:true});});
      await link.click({timeout:2000});await page.getByText(field,{exact:false}).first().waitFor({timeout:2000});
      const ms=await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(Math.round(performance.now()-window.localSwitchStart))))));
      assert(ms<=1000);return {field,elapsedMs:ms};
    });
  }
  await check('Survey · accepted answers and retry issue one award',async()=>{
    const sid='00000000-0000-4000-8000-000000000781', qid='00000000-0000-4000-8000-000000000782', op='00000000-0000-4000-8000-000000000783';
    sql("insert into hommio_survey(id,customer_id,channel,title,starts_at,ends_at,lifecycle_state,points) values('"+sid+"',1,'dtc','Local tastes',now()-interval '1 day',now()+interval '1 day','scheduled',4);insert into hommio_survey_question(id,survey_id,prompt,required,position,question_type,options) values('"+qid+"','"+sid+"','Flavor?',true,1,'single_choice',array['Vanilla','Other'])");
    const url=base+'/earn-surveys/'+sid;
    const invalid=await call(A,'POST',url,{operationId:op,answers:[]});assert.equal(invalid.http,400,JSON.stringify(invalid.data));
    const body={operationId:op,answers:[{questionId:qid,option:'Vanilla'}]};
    for(const jar of [A,B]){const x=await call(jar,'POST',url,body);assert.equal(x.http,200,JSON.stringify(x.data));assert.equal(x.data.points,4);}
    const answer=sql("select count(*),min(answer) from hommio_survey_response where survey_id='"+sid+"'");
    const award=sql("select count(*),sum(points) from hommio_point_ledger where action_key='complete_survey' and sn='SHARED-LOCAL'");
    assert.equal(answer,'1|Vanilla');assert.equal(award,'1|4');return {answer,award};
  });
  await check('Coupon · one FC assignment across redelivery',async()=>{
    const camp='00000000-0000-4000-8000-000000000784',coupon='00000000-0000-4000-8000-000000000785';
    sql("insert into fc_coupon_campaign(campaign_id,customer_id,name,campaign_key,discount_type,value,shopify_discount_node_id,status) values('"+camp+"',1,'Fixture','fixture','percentage',10,'gid://shopify/DiscountCodeNode/784','active');insert into fc_coupon_code(customer_id,campaign_id,code,status,usage_mode) values(1,'"+camp+"','H02T-ONLY','available','unique');insert into hommio_coupon(id,customer_id,channel,source,external_id,title,status,enabled,campaign_id) values('"+coupon+"',1,'dtc','shopify','local','Fixture voucher','active',true,'"+camp+"');insert into hommio_coupon_unlock(coupon_id,condition_key,audience,points) values('"+coupon+"','points','everyone',4)");
    for(const jar of [A,B]){const r=await call(jar,'POST',base+'/coupons/'+coupon+'/claim',{});assert.equal(r.http,200,JSON.stringify(r.data));assert(r.data.claimed);}
    const count=sql("select count(*) from fc_coupon_assignment where customer_id=1 and campaign_id='"+camp+"' and magnet_id=991");
    assert.equal(count,'1');return {assigned:1};
  });
  await check('Analytics · distinct cards, channel, sample and corrected revenue',async()=>{
    // Attribution periods are workspace calendar dates; UTC can already be tomorrow.
    sql("insert into hommio_event(customer_id,channel,sn,name,occurred_at,properties) values (1,'dtc','SHARED-LOCAL','open_card',now(),'{}'),(1,'dtc','SHARED-LOCAL','open_card',now(),'{}'),(1,'dtc','sample-ignored','open_card',now(),'{}'),(1,'dtc','TEST-PREVIEW','open_card',now(),'{\"sample\":true}'),(1,'amazon','AMZ-OTHER','open_card',now(),'{}');insert into hommio_attribution_report(customer_id,channel,source,period_start,period_end,currency,attributed_revenue,attributed_orders,sample) values(1,'dtc','shopify',(now() at time zone 'America/New_York')::date,(now() at time zone 'America/New_York')::date,'USD',30,1,false)");
    const user=brandCookie('00000000-0000-4000-8000-000000000111'),jar=new Map([[user.name,user.value]]);
    async function read(){const r=await call(jar,'GET','/api/admin/dashboard-metrics?view=live-overview&channel=dtc&days=7');assert.equal(r.http,200);return Object.fromEntries(r.data.readings.map(x=>[x.key,x.display]));}
    const before=await read();assert.equal(before.active_household,'1');assert.match(before.verified_attributed_sales,/30/);
    sql("update hommio_attribution_report set attributed_revenue=22 where customer_id=1 and source='shopify' and period_start=(now() at time zone 'America/New_York')::date");
    const after=await read();assert.match(after.verified_attributed_sales,/22/);
    return {cards:after.active_household,reportedBefore:before.verified_attributed_sales,reportedAfter:after.verified_attributed_sales};
  });
  await check('Store · verified URL, variant and campaign tags',async()=>{
    const id='00000000-0000-4000-8000-000000000786';
    sql("insert into hommio_tracking(customer_id,channel,tag) values(1,'dtc','utm_source=hommio&utm_campaign=local-vanilla') on conflict(customer_id,channel) do update set tag=excluded.tag;insert into hommio_product(id,customer_id,channel,external_id,title,url,status) values('"+id+"',1,'dtc','local-vanilla-variant','Fixture variant','https://h02t-a.myshopify.com/products/vanilla?variant=52','active')");
    const r=await call(A,'GET',base+'/product?view=destination&productId='+id);
    assert.equal(r.http,200);assert(r.data.product.url,'missing verified store URL');
    const dest=new URL(r.data.product.url);assert.equal(dest.origin,'https://h02t-a.myshopify.com');
    assert.equal(dest.searchParams.get('variant'),'52');assert.equal(dest.searchParams.get('utm_campaign'),'local-vanilla');
    return {path:dest.pathname,variant:'52',campaign:'local-vanilla'};
  });
  await check('Brand · cold analytics and navigation to corrected revenue',async()=>{
    const brand=await makeContext('brand',true);await brand.addCookies([brandCookie('00000000-0000-4000-8000-000000000111')]);
    const page=await brand.newPage();
    const selector=()=>page.locator('article').filter({hasText:'Attributed revenue'}).locator('.in-metric-value strong').filter({hasText:'22'}).first();
    await page.addInitScript(()=>{
      const frame=()=>{
        if(location.pathname==='/brand/analytics'){
          const node=[...document.querySelectorAll('article')].filter(article=>article.textContent.includes('Attributed revenue')).map(article=>article.querySelector('.in-metric-value strong')).find(node=>node && /22/.test(node.textContent) && node.checkVisibility());
          if(node && window.localRevenuePaint===undefined){
            requestAnimationFrame(()=>{if(node.isConnected && node.checkVisibility() && /22/.test(node.textContent))window.localRevenuePaint=performance.timeOrigin+performance.now();});
          }
        } else {window.localRevenuePaint=undefined;}
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
    try {
      await page.goto(brandOrigin+'/brand/analytics',{waitUntil:'commit'});
      await page.waitForFunction(()=>Number.isFinite(window.localRevenuePaint),null,{timeout:4500});
      const cold=await page.evaluate(()=>Math.round(window.localRevenuePaint-performance.timeOrigin));
      await page.goto(brandOrigin+'/brand/magnets/campaigns/new?step=audience',{waitUntil:'domcontentloaded'});
      const link=page.locator('a[href="/brand/analytics"]:visible').first();
      await link.waitFor({timeout:2500});
      await page.evaluate(()=>{document.addEventListener('click',()=>sessionStorage.setItem('h02t-brand-click',String(performance.timeOrigin+performance.now())),{capture:true,once:true});});
      await link.click();await page.waitForFunction(()=>Number.isFinite(window.localRevenuePaint),null,{timeout:4500});
      const switched=await page.evaluate(()=>Math.round(window.localRevenuePaint-Number(sessionStorage.getItem('h02t-brand-click'))));
      assert(cold>0 && switched>0 && cold<=1000 && switched<=1000,'brand timings '+cold+' / '+switched);
      return {field:await selector().innerText(),coldMs:cold,switchMs:switched};
    } catch(error){const visible=await page.locator('body').innerText().catch(()=> '');throw new Error(error.message.slice(0,110)+' '+visible.replace(/\s+/g,' ').slice(-230));}
    finally{await brand.close();}
  });
  await check('Quikr · voice transcription, service outage and typed fallback',async()=>{
    const url=base+'/quikr?view=voice';
    assert.equal((await call(A,'GET',url)).data.enabled,false);
    const clip=execFileSync('ffmpeg',['-v','error','-f','lavfi','-i','sine=frequency=300:duration=0.1','-c:a','libopus','-f','ogg','pipe:1']);
    const post=()=>exchange(service,'POST',url,{'content-type':'audio/ogg','x-quikr-recording':'1'},clip);
    const count=()=>sql("select count(*) from hommio_event where sn='SHARED-LOCAL' and name='quikr_search'");
    const initial=count();let status;
    try {
      localTranscription='ok';process.env.OPENROUTER_API_KEY='local-transcription-fixture';
      const ok=await post();assert.equal(ok.status,200);assert.equal(JSON.parse(ok.body).text,'Is there a vanilla flavor?');
      localTranscription='unavailable';const outage=await post();status=outage.status;assert.equal(status,503);
    } finally {localTranscription=undefined;delete process.env.OPENROUTER_API_KEY;}
    assert.equal(count(),initial);
    const text=await call(A,'POST',base+'/quikr',{text:'Is there a vanilla flavor?'});
    assert.equal(text.http,200);assert.equal(Number(count()),Number(initial)+1);
    return {transcribed:true,providerFailure:status,typedFallback:200,searchCountChange:1};
  });
  await check('Account · same customer number at a different shop',async()=>{sql("update customer_shopify_config set shop_domain='h02t-b.myshopify.com' where customer_id=1");try{
    await account(A,null);await account(B,null);await connect(B,'dora');await account(B,'dora');await account(A,null);
    assert.equal(sql("select count(distinct shop_domain) from hommio_device_session where shopify_customer_id='gid://shopify/Customer/11'"),'2');return 'separate source shops';}
    finally{sql("update customer_shopify_config set shop_domain='h02t-a.myshopify.com' where customer_id=1");}});
  if(sql("select exists(select from pg_trigger where tgrelid='customer_shopify_config'::regclass and tgname='hommio_archive_previous_shopify_catalog')")==='t'){
    await check('Store replacement · old catalog unavailable until resync',async()=>{
      const id=sql("select id from hommio_product where title='Fixture vanilla'");
      const r=await call(null,'GET',base+'/product?productId='+id);assert.equal(r.http,404);
      return {afterShopReplacement:r.http};
    });
  }
  delete results.communitySaved;results.failures=results.checks.filter(v=>!v.passed).map(v=>v.label);
  console.log('checks:',results.checks.map(v=>[v.label,v.passed,v.passed?'':v.message]));
  fs.writeFileSync(name,JSON.stringify(results,null,2)+'\n');
  if(results.failures.length)process.exitCode=1;
}finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
