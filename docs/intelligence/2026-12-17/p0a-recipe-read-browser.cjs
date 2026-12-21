const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const sn='DEMO-P0A-RECIPE',ui='http://127.0.0.1:5173',hub='http://127.0.0.1:4180';
const recipe='90170000-0000-4000-8000-000000000021';
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});try {
  async function pageAt(origin) {
   const ctx=await browser.newContext({serviceWorkers:'block'});await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
   const p=await ctx.newPage();p.setDefaultTimeout(9000);return p;
  }
  const admin=await pageAt(hub),p=await pageAt(ui);
  const credentials=JSON.parse(fs.readFileSync(path.join(require('./local-drill-result.json').runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
  await admin.goto(hub+'/login');await admin.locator('[type=email]').fill(credentials.email);await admin.locator('[type=password]').fill(credentials.password);
  await admin.locator('button[type=submit]').click();await admin.waitForURL(hub+'/brand/**');
  const reportUrl=hub+'/api/admin/intelligence/evidence?channel=dtc&view=recipes&cardSn='+sn;
  async function report(){
   const res=await admin.request.get(reportUrl);assert.equal(res.status(),200);
   const body=await res.json();return body.recipes.find(row=>row.recipeId===recipe) ?? {starts:0,qualified:0};
  }
  const before=await report(), reads=[],rewards=[];
  const library=ui+'/p/'+sn+'/shopping/recipes';
  const observation=r=>r.url().endsWith('/recipe-observation') && r.request().method()==='POST';
  p.on('response',r=>{if(r.url().endsWith('/recipe-read')) rewards.push(r);});
  for(const quick of [true,false]){
   await p.goto(library);const start=p.waitForResponse(r=>observation(r) && !r.request().postDataJSON().startEventId);
   await p.getByRole('button',{name:/Vanilla overnight oats/}).click();
   const r=await start;assert.equal(r.status(),200);const payload=r.request().postDataJSON(),opened=await r.json();assert.ok(opened.eventId);
   if(quick){await p.goto(library);reads.push({payload,opened});}
   else{
    const done=await p.waitForResponse(r=>observation(r) && r.request().postDataJSON().startEventId===opened.eventId);
    assert.equal(done.status(),200);const completed=await done.json();assert.ok(completed.eventId);
    const replay=await p.request.post(done.url(),{data:done.request().postDataJSON()});assert.deepEqual(await replay.json(),completed);
    reads.push({payload,opened,completed});
   }
  }
  const after=await report();assert.equal(after.starts,before.starts+2);assert.equal(after.qualified,before.qualified+1);
  await admin.goto(hub+'/brand/analytics/card-evidence?sn='+sn+'&view=recipes');await admin.getByRole('heading',{name:'Vanilla overnight oats'}).waitFor();
  assert.equal(await admin.locator('[data-recipe-qualified]').first().innerText(),String(after.qualified));
  const rewardResponses=await Promise.all(rewards.map(async r=>({status:r.status(),body:await r.json().catch(()=>null)})));
  assert.ok(rewardResponses.some(r=>r.status===200 && r.body?.completed===false));
  const proof={at:new Date().toISOString(),sn,before,after,reads,rewardResponses};
  fs.writeFileSync(path.join(__dirname,'p0a-recipe-read-browser.json'),JSON.stringify(proof,null,2)+'\n');console.log(JSON.stringify(proof));
 }finally{await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
