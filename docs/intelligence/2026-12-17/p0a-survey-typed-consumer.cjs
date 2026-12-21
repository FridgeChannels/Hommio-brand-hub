const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const origin='http://127.0.0.1:5173',card='DEMO-P0A-TYPED';
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});try{
  const ctx=await browser.newContext({serviceWorkers:'block'});await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const p=await ctx.newPage();p.setDefaultTimeout(6000);await p.goto(origin+'/p/'+card+'/coupons?tab=earn');
  await p.getByRole('button',{name:/Get coupon.*Pantry 10% voucher/}).click();
  await p.getByRole('button',{name:/Pantry choices and rating/}).click();
  await p.getByLabel('Cocoa',{exact:true}).check();await p.getByLabel('Vanilla',{exact:true}).check();
  await p.getByRole('button',{name:'Next'}).click();
  const scale=await p.getByRole('radio').evaluateAll(inputs=>inputs.map(i=>Number(i.value)));assert.deepEqual(scale,[1,2,3,4,5]);
  await p.getByLabel('4',{exact:true}).check();
  const done=p.waitForResponse(r=>r.url()===origin+'/api/consumer/cards/'+card+'/earn-surveys/90170000-0000-4000-8000-000000008302'&&r.request().method()==='POST');
  await p.getByRole('button',{name:'Submit answers'}).click();const response=await done,body=response.request().postDataJSON(),result=await response.json();
  assert.equal(response.status(),200);assert.equal(result.points,2);assert.match(body.formVersion,/^[a-f0-9]{64}$/);
  await p.getByText(/Survey submitted/).first().waitFor();
  const proof={at:new Date().toISOString(),card,operation:body.operationId,formVersion:body.formVersion,answers:body.answers,scale,status:response.status(),result};
  fs.writeFileSync(path.join(__dirname,'p0a-survey-typed-consumer.json'),JSON.stringify(proof,null,2)+'\n');console.log(proof);
 }finally{await browser.close();}
})().catch(err=>{console.error(err.message);process.exitCode=1});
