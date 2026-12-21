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
assert(/^\/private\/tmp\/hommio-hi-pg17\.[\w]+$/.test(root) && /^h02t_share_[0-9a-f]{10}$/.test(db));
assert.equal(process.env.HOMMIO_ENV_FILE, '/dev/null');
const socket = path.join(root, 'socket');
const rest = process.env.H02T_REST;
const service = path.join(socket, db+'.sock');
const sql = statement => execFileSync(path.join(root, 'binroot/bin/psql'),
  ['-XqAt','-v','ON_ERROR_STOP=1','-h',socket,'-p','55471','-U','supabase_admin','-d',db,'-c',statement],
  {encoding:'utf8'}).trim();
assert.equal(sql("select current_setting('data_directory')||'|'||current_setting('listen_addresses')"), root+'/data|');
assert.equal(sql("select count(*) from pg_proc where proname in ('hommio_edit_kitchen_batch','hommio_edit_list') and prosrc like '%PT409%' and prosrc not like '%40001%'"),'2');
assert.equal(sql("select count(*) from hommio_list_operation where sn='SHARED-LOCAL'"),'0');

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

const blocked = new Set();
const pair = crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'});
const jwk = {...pair.publicKey.export({format:'jwk'}),alg:'ES256',kid:'local-test-identity',use:'sig'};
const project = process.env.SUPABASE_URL;
// Only the test issuer's public keys and PostgREST over the private socket are available.
globalThis.fetch = async (input, options={}) => {
  const req = new Request(input, options);
  const u = new URL(req.url);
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
const {serveStatic} = await import('../../../src/api/serve-static.ts');
const {primeSessionVerification} = await import('../../../src/lib/auth/getCurrentCustomer.ts');
const restErrors = [];
await primeSessionVerification();
const server = http.createServer(async (req,res)=>{
  const u = new URL(req.url,'https://brand.test');
  try {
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
const receipts = [];
const brandReads = [];
const failures = [];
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
        const t = performance.now();
        const r = await exchange(service,req.method(),u.pathname+u.search,await req.allHeaders(),req.postDataBuffer());
        if(r.status>=400) failures.push([name,u.pathname,r.status]);
        if (!brand && u.pathname===list && req.method()==='POST') {
          const post=req.postDataJSON();
          receipts.push({device:name,http:r.status,elapsedMs:Math.round(performance.now()-t),id:post.operationId,
            action:post.action,changes:post.changes?.map(({action,id,label,purchased,revision})=>({action,id,label,purchased,revision})),
            returned:r.status===409?JSON.parse(r.body).error:undefined});
        }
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
function brandCookie(user) {
  const b = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const exp=Math.floor(Date.now()/1000)+1800;
  const claims={sub:user,email:'test-'+user.slice(-3)+'@example.invalid',role:'authenticated',aud:'authenticated',exp,iat:exp-1800,iss:project+'/auth/v1'};
  const msg=b({alg:'ES256',kid:jwk.kid,typ:'JWT'})+'.'+b(claims);
  const signature=crypto.sign('sha256',Buffer.from(msg),{key:pair.privateKey,dsaEncoding:'ieee-p1363'}).toString('base64url');
  return {name:'sb-h02t-auth-token',url:brandOrigin,value:'base64-'+b({access_token:msg+'.'+signature,token_type:'bearer',
    refresh_token:'isolated-fixture',expires_in:1800,expires_at:exp,user:{id:user,email:claims.email,aud:claims.aud}})};
}
const brandPath='/api/admin/campaigns/audience?view=live&source=sn&scope=estimate&channel=dtc';
async function estimate(cookie) {
  const groups=[{id:'00000000-0000-4000-8000-000000000777',name:'Cold Brew',type:'custom',cardScope:'all',batchIds:[],
    filters:[[{filter:'shopping_list_interest',operator:'contains',values:['item:cold brew']}]],exclusions:[]}];
  const r=await exchange(service,'POST','/api/admin/campaigns/audience/preview?view=live&source=sn&mode=estimate&channel=dtc',
    {cookie:cookie.name+'='+cookie.value,'content-type':'application/json'},JSON.stringify({groups}));
  assert.equal(r.status,200,r.body.toString());return JSON.parse(r.body);
}
const idY='00000000-0000-4000-8000-000000000333';
const queryScope="customer_id=1 and sn='SHARED-LOCAL'";
async function brandRead(cookie, url=brandPath) {
  const headers=cookie?{cookie:cookie.name+'='+cookie.value}:{};
  const r=await exchange(service,'GET',url,headers);
  return {status:r.status,body:JSON.parse(r.body)};
}
function containsCold(body) {
  return body.filters.find(f=>f.key==='shopping_list_interest')?.options?.find(v=>v.value==='item:cold brew')?.label??null;
}
const owner=brandCookie('00000000-0000-4000-8000-000000000111');
const other=brandCookie('00000000-0000-4000-8000-000000000222');
async function measure(step, expectedRows, expectedName) {
  const readBefore=await brandRead(owner);
  assert.equal(readBefore.status,200,JSON.stringify(readBefore.body));
  const rows=JSON.parse(sql("select coalesce(json_agg(json_build_object('id',id,'label',label,'purchased',purchased,'revision',revision) order by created_at,id),'[]') from hommio_list_item where "+queryScope));
  const n=rows.filter(r=>r.label==='Cold Brew'&&!r.purchased).length;
  assert.equal(n,expectedRows,step);
  const dim=Number(sql("select count(*) from hommio_dimension_value where "+queryScope+" and dimension_key='shopping_ingredient' and value='cold brew'"));
  assert.equal(dim,Number(expectedName));
  const before=await estimate(owner);
  sql("select public.hommio_refresh_banner_audience_snapshot(1,'dtc')");
  const current=await brandRead(owner);
  assert.equal(current.status,200);
  assert.equal(containsCold(current.body),'List item · cold brew',step);
  const after=await estimate(owner);
  assert.equal(after.unique,Number(expectedName),JSON.stringify(after));
  const live=await brandRead(owner,brandPath.replace('&scope=estimate',''));
  assert.equal(live.status,200);
  const hit=live.body.find(f=>f.key==='shopping_list_interest').options.find(v=>v.value==='item:cold brew');
  assert.equal(hit.cards,Number(expectedName),step);
  assert(!current.body.filters.find(f=>f.key==='shopping_list_interest').options.some(v=>v.value==='item:note paper'));
  const tags=sql("select coalesce((tags->'shopping_list_interest') ? 'item:cold brew',false) from public.hommio_bulk_audience_cards(1,'dtc',true) where sn='SHARED-LOCAL'");
  assert.equal(tags,expectedName?'t':'f');
  const ledger=sql("select count(*) filter(where jsonb_typeof(request)='object')||'|'||count(*) filter(where jsonb_typeof(request)='array') from hommio_list_operation where "+queryScope);
  brandReads.push({step,currentItems:n,shoppingIngredientSet:dim,brandBeforeRefresh:containsCold(readBefore.body),brandAfterRefresh:containsCold(current.body),beforeRefreshCards:before.unique??null,afterRefreshCards:after.unique,liveCatalogCards:hit.cards,snapshotId:after.snapshotId,lastUpdated:after.lastUpdated,cardMatched:tags==='t',parentAndChild:ledger,rows});
}
const one=async (page,method,path,body)=>page.evaluate(async ({method,path,body})=>{
  const r=await fetch(path,{method,headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});return {status:r.status,body:await r.json()};
},{method,path,body});
async function submit(page, action, status=200) {
  const waiting=page.waitForResponse(r=>new URL(r.url()).pathname===list&&r.request().method()==='POST',{timeout:6000});
  await action();
  const result=await waiting;
  const data=await result.json();
  assert.equal(result.status(),status,JSON.stringify(data));
  return {body:data,request:result.request().postDataJSON()};
}
async function openShopping(page) {
  await page.goto(route,{waitUntil:'domcontentloaded'});
  await page.getByRole('textbox',{name:'Add an item'}).waitFor({timeout:7000});
}
const add = (p,label) => async ()=>{
  await p.getByRole('textbox',{name:'Add an item'}).fill(label);
  await p.getByRole('button',{name:'Add item',exact:true}).click();
};
try {
  const a=await makeContext('A'), b=await makeContext('B'), brand=await makeContext('Brand',true);
  const A=await a.newPage(),B=await b.newPage();
  for(const p of [A,B]) p.setDefaultTimeout(4500);
  assert.equal((await brandRead(null)).status,401);
  await brand.addCookies([owner]);
  await Promise.all([openShopping(A),openShopping(B)]);
  await measure('baseline',0,false);
  const added=await submit(A,add(A,'Cold Brew'));
  const item=added.body.items.find(r=>r.label==='Cold Brew');
  assert.equal(item.revision,1);
  await measure('A added',1,true);
  const stale=await submit(B,add(B,'Discard stale edit'),409);
  assert.equal(stale.body.error,'The list changed. Please refresh.');
  await B.getByRole('checkbox',{name:'Cold Brew purchased',exact:true}).waitFor();
  assert.equal((await one(A,'POST',list,added.request)).status,200);
  await B.getByRole('button',{name:'Edit Note paper'}).click();
  const editor=B.getByRole('textbox',{name:'Item text'});
  await editor.fill('Cold Brew');
  await submit(B,()=>editor.press('Enter'));
  await measure('B renamed second item',2,true);
  await openShopping(A);

  // Original older row Y is first by creation, but interface order can differ.
  const checks=A.getByRole('checkbox',{name:'Cold Brew purchased',exact:true});
  assert.equal(await checks.count(),2);
  const checked=await submit(A,()=>A.locator('#shopping-item-'+item.id).getByRole('checkbox').click());
  const checkedId=checked.request.changes[0].id;
  await measure('A marked purchased',1,true);
  await openShopping(B);
  await B.locator('#shopping-item-'+idY).getByRole('button',{name:'Edit Cold Brew',exact:true}).click();
  await submit(B,()=>B.getByRole('button',{name:'Delete item'}).click());
  await measure('B removed pending item',0,false);
  await openShopping(A);
  await A.getByRole('button',{name:/Purchased \(1\)/}).click();
  const undone=await submit(A,()=>A.getByRole('checkbox',{name:'Cold Brew purchased'}).click());
  assert.equal(undone.request.changes[0].id,checkedId);
  await measure('A returned checked item to pending',1,true);
  const final=await one(B,'GET',list+'?view=list');
  assert.equal(final.status,200);assert.equal(final.body.items.length,1);assert.equal(final.body.items[0].id,checkedId);
  // Both the single-item contract and batch contract must give finite conflicts only on fixed functions.
  const staleSingle={action:'remove',id:checkedId,revision:1,operationId:crypto.randomUUID()};
  const legacyResult=await one(B,'POST',list,staleSingle);
  assert.equal(legacyResult.status,409);
  const stored=JSON.parse(sql("select json_build_object('op',operation_id,'request',request) from hommio_list_operation where "+queryScope+" and request->>1='add'"));
  const legacyReplay={action:'add',id:stored.request[0],label:stored.request[2],operationId:stored.op};
  assert.equal((await one(A,'POST',list,legacyReplay)).status,200);
  assert.equal((await one(A,'POST',list,{...legacyReplay,label:'Another label'})).status,409);
  const altered={...added.request,changes:[{...added.request.changes[0],label:'Different'}]};
  assert.equal((await one(A,'POST',list,altered)).status,409);
  const alt=await brandRead(other);
  assert.equal(alt.status,200);assert.equal(containsCold(alt.body),null);
  assert.equal(containsCold((await brandRead(owner,brandPath.replace('channel=dtc','channel=amazon'))).body),null);
  assert.equal(sql("select count(*) from hommio_list_operation where "+queryScope),'10');

  const brandPage=await brand.newPage();
  await brandPage.goto(brandOrigin+brandPath);
  const visible=await brandPage.locator('body').innerText();
  assert(visible.includes('List item · cold brew'));
  const extraUi=await inspectBrandPage(brandPage);
  assert.equal(extraUi.verified,true);
  const evidence={database:db,card:'SHARED-LOCAL',engine:browser.version(),deviceProfiles:['Pixel 7','iPhone 13 (Chromium)'],
    fixtureIdentity:'Local ES256 signed brand session; local JWKS, actual application identity & customer lookup',
    posted:receipts,steps:brandReads,legacyConflict:legacyResult,brandUi:extraUi,
    finalSharedItem:final.body.items[0],sameIdAsAdded:checkedId===item.id,otherBrandCold:null,otherChannelCold:null,unsignedBrand:401,
    privateListDeltas:Number(sql('select count(*) from hi.list_delta')),externalRequestsSent:0};
  fs.writeFileSync(path.join(here,'local-list-browser-result.json'),JSON.stringify(evidence,null,2)+'\n');
  console.log('Completed browser edits, local brand readback, HTTP conflict and replay; API, browser and database checked.');
} catch(e) {
  console.error('Completed steps',brandReads.map(s=>s.step),'HTTP observations',receipts.map(r=>[r.device,r.http]),'recent misses',failures.slice(-9),'REST errors',restErrors.slice(-12));
  throw e;
} finally {
  await browser.close();
  await new Promise(resolve=>server.close(resolve));
}

async function inspectBrandPage(page) {
  await page.goto(brandOrigin+'/brand/magnets/campaigns/new?step=audience',{waitUntil:'domcontentloaded'});
  try {
    await page.getByLabel('Targeting method').first().waitFor({timeout:5500});
    await page.getByRole('button',{name:'Add Filter',exact:true}).click();
    const filter=page.locator('[data-key="filter"]').first();
    await filter.selectOption('shopping_list_interest',{timeout:3000});
    const target=page.locator('input[data-key="value"][value="item:cold brew"]');
    await target.waitFor({timeout:3000});
    const label=await target.locator('..').innerText();
    assert.match(label,/cold brew/i);
    if (!await target.isChecked()) await target.check();
    await page.waitForFunction(()=>document.querySelector('.ab-summary-total dd')?.textContent==='1',null,{timeout:5500});
    await page.screenshot({path:path.join(here,'local-list-brand.png'),fullPage:true});
    return {verified:true,field:label.trim(),summary:'Matched magnets',displayed:1};
  } catch(e) {
    console.log('Brand UI remaining',e.message.slice(0,160), (await page.locator('body').innerText()).slice(-500));
    return {verified:false,reason:'Audience form field not verified',httpValueVerified:true};
  }
}
