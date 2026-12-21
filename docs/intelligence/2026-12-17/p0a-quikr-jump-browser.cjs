const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const host='http://127.0.0.1:5173',hub='http://127.0.0.1:4180',sn='DEMO-P0A-QA',pageUrl=host+'/p/'+sn+'/quikr',api=host+'/api/consumer/cards/'+sn;
const db=q=>execFileSync('/private/tmp/hommio-p0a-db',['-c',q],{encoding:'utf8'}).trim();
const uuid=id=>{assert.match(id,/^[0-9a-f-]{36}$/);return id};
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});try{
 const ctx=await browser.newContext(),admin=await browser.newContext();
 for(const c of [ctx,admin]){c.setDefaultTimeout(7500);await c.route('**/*',r=>[host,hub].includes(new URL(r.request().url()).origin)?r.continue():r.abort());}
 const page=await ctx.newPage(),brand=await admin.newPage();
 const clicks=[];
 page.on('request',r=>{if(r.method()==='POST' && r.url()===api+'/events' && r.postDataJSON().name==='quikr_open')clicks.push(r.postDataJSON());});
 await page.goto(pageUrl);await page.getByRole('button',{name:'Type',exact:true}).click();
 await page.getByRole('textbox',{name:'Ask Quikr'}).fill('Any discounts today?');
 const response=page.waitForResponse(r=>r.url()===api+'/quikr'&&r.request().method()==='POST');
 await page.getByRole('button',{name:'Search',exact:true}).click();const result=await (await response).json();const search=uuid(result.searchId);
 const match=result.results.find(x=>x.id==='shortcut:coupons');assert.ok(match,JSON.stringify(result.results.map(x=>x.id)));
 const linked=page.waitForResponse(r=>r.url()===api+'/events'&&r.request().postDataJSON()?.name==='quikr_open');
 await page.locator('.quikr-turn').last().getByRole('link',{name:new RegExp(match.title,'i')}).click();
 const clicked=await linked;assert.equal(clicked.status(),200);await page.waitForURL('**/coupons');
 assert.equal(clicks[0].properties.search_id,search,'result click must identify its own search');
 await page.goto(pageUrl);
 const quick=page.waitForResponse(r=>r.url()===api+'/events'&&r.request().postDataJSON()?.name==='quikr_open');
 await page.getByRole('list',{name:'Suggested requests'}).getByRole('button',{name:/coupon/i}).click();
 assert.equal((await quick).status(),200);await page.waitForURL('**/coupons');
 assert.equal(clicks.length,2);assert.equal(clicks[1].properties.search_id,undefined);assert.equal(clicks[1].properties.entry,'shortcut');
 const repeat=await ctx.request.post(api+'/events',{data:clicks[0]});assert.equal(repeat.status(),200);
 const invalid={id:require('node:crypto').randomUUID(),name:'quikr_open',properties:{search_id:search,candidate_id:'not-returned',entry:'search_result'}};
 assert.equal((await ctx.request.post(api+'/events',{data:invalid})).status(),400);
 assert.equal((await ctx.request.post(api+'/events',{data:{...invalid,properties:{...clicks[0].properties,entry:'shortcut'}}})).status(),400);
 assert.equal(db("select count(*) from public.hommio_event where id='"+uuid(invalid.id)+"'"),'0');
 // The server offered a shortcut. Products subsequently loaded by the browser aren't in its candidate set.
 await page.goto(pageUrl);await page.getByRole('button',{name:'Type',exact:true}).click();
 await page.getByRole('textbox',{name:'Ask Quikr'}).fill('Browse catalog');
 const expanded=page.waitForResponse(r=>r.url()===api+'/quikr'&&r.request().method()==='POST');
 await page.getByRole('button',{name:'Search',exact:true}).click();const catalog=await (await expanded).json();
 const parent=uuid(catalog.searchId);assert.ok(catalog.results.some(item=>item.id==='shortcut:products'),JSON.stringify(catalog.results.map(x=>x.id)));
 const nextClick=page.waitForResponse(r=>r.url()===api+'/events'&&r.request().postDataJSON()?.name==='quikr_open');
 await page.locator('.quikr-turn').last().getByRole('link',{name:/Vanilla Oat Bites/i}).click();
 assert.equal((await nextClick).status(),200);assert.equal(clicks[2].properties.entry,'expanded_catalog');assert.equal(clicks[2].properties.search_id,undefined);assert.equal(clicks[2].properties.parent_search_id,parent);
 const rows=JSON.parse(db("select jsonb_agg(jsonb_build_object('id',id,'name',name,'search',properties->>'search_id','candidate',properties->>'candidate_id','entry',properties->>'entry','upstream',properties->>'parent_search_id','returned',properties->'result_ids') order by occurred_at) from public.hommio_event where customer_id=9017 and sn='DEMO-P0A-QA' and id in ('"+[search,parent,...clicks.map(x=>uuid(x.id))].join("','")+"')"));assert.equal(rows.length,5);assert.equal(rows[1].search,search);assert.equal(rows[2].entry,'shortcut');assert.equal(rows[4].entry,'expanded_catalog');assert.equal(rows[4].upstream,parent);
 const creds=JSON.parse(fs.readFileSync(path.join(require('./local-drill-result.json').runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
 await brand.goto(hub+'/login');await brand.locator('[type=email]').fill(creds.email);await brand.locator('[type=password]').fill(creds.password);
 await brand.locator('button[type=submit]').click();await brand.waitForURL(hub+'/brand/**');
 const url=hub+'/api/admin/dashboard-metrics?channel=dtc',get=async url=>{const r=await admin.request.get(url);assert.equal(r.status(),200);return r.json()};
 const live=await get(url+'&view=live-overview'),compat=await get(url);
 const rate=live.search.jumpRate,reading=compat.readings.find(r=>r.key==='search_jump_rate');assert.ok(rate && rate.numerator>0);
 assert.equal(reading.display,Math.round(rate.numerator*100/rate.denominator)+'%');
 fs.writeFileSync(path.join(__dirname,'p0a-quikr-jump-result.json'),JSON.stringify({at:new Date().toISOString(),rows,rate,compat:reading.display},null,2)+'\n');console.log({rows,rate,compat:reading.display});
 }finally{await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1});
