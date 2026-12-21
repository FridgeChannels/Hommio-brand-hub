const assert=require('node:assert/strict'), fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process'),{chromium}=require('playwright');
const ui='http://127.0.0.1:5173',hub='http://127.0.0.1:4180', pg='/private/tmp/hommio-p0a-db';
const sn='DEMO-P0A-STOCK-'+Date.now().toString(36).toUpperCase();
function fixture(name){execFileSync(pg,['-v','card_sn='+sn],{input:fs.readFileSync(path.join(__dirname,name))});}
(async()=>{
 fixture('p0a-stock-fixture.sql');fixture('p0a-stock-review.sql');
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const ctx=await browser.newContext({serviceWorkers:'block'});
  await ctx.route('**/*',r=>[ui,hub].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
  const brand=await ctx.newPage(),consumer=await ctx.newPage(),proof=[];
  const creds=JSON.parse(fs.readFileSync(path.join(require('./local-drill-result.json').runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
  await brand.goto(hub+'/login');await brand.locator('[type=email]').fill(creds.email);await brand.locator('[type=password]').fill(creds.password);await brand.locator('[type=submit]').click();await brand.waitForURL(hub+'/brand/**');
  for(const [title,answer,state] of [['Household stock check','We still have enough','Still have stock'],['Update household stock','We are ready to restock','Ready to restock']]){
   await consumer.goto(ui+'/p/'+sn+'/coupons?tab=earn');
   await consumer.getByRole('button',{name:/Get coupon.*Pantry 10% voucher/}).click();
   await consumer.getByRole('button',{name:new RegExp(title)}).click();await consumer.getByLabel(answer,{exact:true}).check();
   const submitted=consumer.waitForResponse(r=>r.url().includes('/earn-surveys/')&&r.request().method()==='POST');
   await consumer.getByRole('button',{name:'Submit answers'}).click();const resp=await submitted,posted=resp.request().postDataJSON(),awarded=await resp.json();
   assert.equal(resp.status(),200);assert.equal(awarded.points,1);
   await brand.goto(hub+'/brand/analytics/card-evidence?'+new URLSearchParams({sn,view:'survey'}));
   await brand.locator('[data-stock-state]').getByText(state,{exact:true}).waitFor({timeout:18000});
   const report=await brand.request.get(hub+'/api/admin/intelligence/evidence?'+new URLSearchParams({channel:'dtc',view:'survey',cardSn:sn}));
   assert.equal(report.status(),200);const body=await report.json();assert.equal(body.stock.length,1);
   assert.equal(body.stock[0].state,state==='Still have stock'?'still_have_stock':'ready_to_restock');
   assert.equal(body.stock[0].title,'Vanilla Oat Bites');assert.equal(body.subject,'card');
   const replay=await ctx.request.post(resp.url(),{data:posted});assert.deepEqual(await replay.json(),awarded);
   proof.push({title,answer,operation:posted.operationId,formVersion:posted.formVersion,stock:body.stock[0],historyRows:body.statements.length});
  }
  fs.writeFileSync(path.join(__dirname,'p0a-stock-browser.json'),JSON.stringify({at:new Date().toISOString(),sn,proof},null,2)+'\n');
  console.log(sn,proof.map(x=>x.stock.state));
 }finally{await browser.close();}
})().catch(e=>{console.error(sn,e.message);process.exitCode=1;});
