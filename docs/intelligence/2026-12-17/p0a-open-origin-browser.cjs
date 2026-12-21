const {chromium}=require('playwright'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const db=q=>execFileSync('/private/tmp/hommio-p0a-db',['-c',q],{encoding:'utf8'}).trim();
const hub='http://127.0.0.1:4180',consumer='http://127.0.0.1:5173',sn='DEMO-P0A-OPEN';
const base=hub+'/api/admin/intelligence/evidence?channel=dtc&view=opens';
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});try{
 const brand=await browser.newContext(),buyer=await browser.newContext();
 for(const ctx of [brand,buyer]){
  ctx.setDefaultTimeout(10000);
  await ctx.route('**/*',r=>[hub,consumer].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
 }
 const admin=await brand.newPage(),card=await buyer.newPage(),creds=JSON.parse(fs.readFileSync(path.join(require('./local-drill-result.json').runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
 assert.equal((await brand.request.get(base)).status(),401);
 await admin.goto(hub+'/login');await admin.locator('[type=email]').fill(creds.email);await admin.locator('[type=password]').fill(creds.password);
 await admin.locator('button[type=submit]').click();await admin.waitForURL(hub+'/brand/**');
 const read=async(target=sn)=>{const r=await brand.request.get(base+(target?'&cardSn='+target:''));assert.equal(r.status(),200);return r.json()};
 const before=await read(),batchBefore=await read('');
 const url=consumer+'/api/consumer/cards/'+sn+'/events';
 const waiting=card.waitForResponse(r=>r.url()===url && r.request().method()==='POST' && r.request().postDataJSON()?.name==='open_card');
 await card.goto(consumer+'/p/'+sn+'/shopping');const received=await waiting;
 assert.equal(received.status(),200);const packet=received.request().postDataJSON();assert.match(packet.id,/^[0-9a-f-]{36}$/);
 assert.equal((await buyer.request.post(url,{data:packet})).status(),200);
 const changed={...packet,properties:{environment:'production',source:'live'}};
 assert.equal((await buyer.request.post(url,{data:changed})).status(),200);
 assert.equal((await buyer.request.post(url.replace(sn,'DEMO-P0A-QA'),{data:packet})).status(),409);
 const queried=JSON.parse(db("select json_build_object('events',(select count(*) from public.hommio_event where id='"+packet.id+"'),'receipt',r.id,'environment',r.environment,'uses',(select array_agg(u.purpose order by u.purpose) from hi.receipt_use u where (u.customer_id,u.channel,u.scope_id,u.receipt_id)=(r.customer_id,r.channel,r.scope_id,r.id))) from hi.receipt r where r.customer_id=9017 and r.source_kind='registered_open' and r.source_key='"+packet.id+"'"));
 assert.equal(queried.events,1);assert.deepEqual(queried.uses,['analysis','service']);assert.equal(queried.environment,'demo');
 const after=await read(),batchAfter=await read('');
 assert.equal(Object.values(after.periods).reduce((a,b)=>a+b,0),after.verifiedDemoOpens);
 assert.equal(after.openedDemoCards,1);
 for(const [period,opens] of Object.entries(after.periods))assert.equal(after.periodCards[period],opens>0?1:0);
 for(const [a,b] of [[after,before],[batchAfter,batchBefore]]){assert.equal(a.verifiedDemoOpens,b.verifiedDemoOpens+1);assert.equal(a.liveOpens,null);assert.equal(a.unknownSourceOpens,b.unknownSourceOpens);}
 await admin.goto(hub+'/brand/analytics/card-evidence?view=opens&sn='+sn);
 await admin.locator('[data-event=open_card]').filter({hasText:new RegExp('^'+after.verifiedDemoOpens+'$')}).waitFor();
 await admin.getByLabel('Card number').fill('');await admin.getByRole('button',{name:'View card'}).click();await admin.getByRole('heading',{name:'All registered card opens'}).waitFor();
 assert.equal(await admin.locator('[data-event=open_card]').textContent(),String(batchAfter.verifiedDemoOpens));
 fs.writeFileSync(path.join(__dirname,'p0a-open-origin-browser.json'),JSON.stringify({at:new Date().toISOString(),event:packet.id,...queried,before,after,batchBefore,batchAfter,retry:200,clientRelabelRetry:200,crossCard:409,signedOut:401},null,2)+'\n');
 console.log({event:packet.id,receipt:queried.receipt,before:before.verifiedDemoOpens,after:after.verifiedDemoOpens,bulk:batchAfter.verifiedDemoOpens});
 }finally{await browser.close()}
})().catch(err=>{console.error(err.message);process.exitCode=1});
