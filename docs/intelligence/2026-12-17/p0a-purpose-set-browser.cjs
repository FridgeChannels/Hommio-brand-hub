const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const ui='http://127.0.0.1:5173',hub='http://127.0.0.1:4180',sn='DEMO-P0A-PURPOSE-'+Date.now().toString(36).toUpperCase();
const dir=__dirname,card=ui+'/p/'+sn,list=card+'/shopping',api=ui+'/api/consumer/cards/'+sn+'/shopping';
const pg='/private/tmp/hommio-p0a-db',steps=[];
const verifyCount=process.argv.includes('--count'),counts=[];
function fixture(file,...variables){execFileSync(pg,['-v','card_sn='+sn,...variables],{input:fs.readFileSync(path.join(dir,file)),encoding:'utf8'});}
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});try{
  async function page(origin){const ctx=await browser.newContext({serviceWorkers:'block'});await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());return ctx.newPage();}
  const admin=await page(hub),visitor=await page(ui);
  const credentials=JSON.parse(fs.readFileSync(path.join(require('./local-drill-result.json').runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
  await admin.goto(hub+'/login');await admin.locator('[type=email]').fill(credentials.email);await admin.locator('[type=password]').fill(credentials.password);
  await admin.locator('button[type=submit]').click();await admin.waitForURL(hub+'/brand/**');
  async function reports(listCoverage,recipeCoverage){
   const result={};for(const [view,coverage] of [['ingredients',listCoverage],['recipes',recipeCoverage]]){
    const res=await admin.request.get(hub+'/api/admin/intelligence/evidence?'+new URLSearchParams({view,channel:'dtc',cardSn:sn}));
    assert.equal(res.status(),200);result[view]=await res.json();assert.equal(result[view].coverage,coverage,view);
    await admin.goto(hub+'/brand/analytics/card-evidence?'+new URLSearchParams({sn,view}));
    if(coverage==='unknown') await admin.getByText(view==='ingredients'?'No verified recipe additions available for this card.':'No verified recipe reading available for this card.').waitFor();
    else if(view==='ingredients'){
     for(const item of result.ingredients.items) await admin.locator('[data-ingredient]').filter({has:admin.getByRole('heading',{name:item.ingredientName,exact:true})}).locator('[data-ingredient-state]').getByText(item.currentPending===null?'Unknown':item.currentPending?'Yes':'No',{exact:true}).waitFor();
    }else await admin.locator('[data-recipe-qualified]').getByText(String(result.recipes.recipes[0].qualified),{exact:true}).waitFor();
   }
   return result;
  }
  // The opening checkpoint is a local fixture. Subsequent changes use the normal scheduled worker.
  function initialCheckpoint(){
   const statement=[
    "select gen_random_uuid() as batch \\gset",
    ...['prepare','reserve','fill'].map(stage=>"select hi.list_checkpoint(9017,:'card_sn',:'batch','"+stage+"');"),
    "select hi.refresh_list_count(9017,scope_id,id) from hi.subject where customer_id=9017 and channel='dtc' and sn=:'card_sn' and kind='card';"
   ].join('\n');
   const results=execFileSync(pg,['-v','card_sn='+sn],{input:statement,encoding:'utf8'}).trim().split('\n');
   assert.equal(JSON.parse(results.at(-1)).state,'published');
  }
  async function count(stage,expected){
   if(!verifyCount)return;
   await admin.goto(hub+'/brand/analytics/card-evidence?sn='+sn);
   if(expected===null)await admin.getByText('No verified count available.',{exact:true}).waitFor();
   else await admin.locator('#card-evidence-count').getByText(String(expected),{exact:true}).waitFor({timeout:30000});
   const response=await admin.request.get(hub+'/api/admin/intelligence/evidence?channel=dtc&cardSn='+sn);
   assert.equal(response.status(),200);const data=await response.json();assert.equal(data.result,expected);
   counts.push({stage,coverage:data.coverage,result:data.result,watermark:data.watermark,reason:data.reason});
  }
  async function submit(click,captured){
   const pending=visitor.waitForResponse(r=>r.url()===api && r.request().method()==='POST');await click();const response=await pending;
   const request=response.request().postDataJSON(),body=await response.json();assert.equal(response.status(),200);assert.equal(request.action,'list_batch');assert.equal(body.state,'applied');assert.equal(body.captured,captured);
   return {operation:request.operationId,receipt:body.receipt,captured:body.captured};
  }
  async function openRecipe(full){
   await visitor.goto(list+'/recipes');const observation=r=>r.url().endsWith('/recipe-observation') && r.request().method()==='POST';
   const start=visitor.waitForResponse(r=>observation(r) && !r.request().postDataJSON().startEventId);
   await visitor.getByRole('button',{name:/Vanilla overnight oats/}).click();const opened=await (await start).json();
   if(!full)return opened;
   const finish=await visitor.waitForResponse(r=>observation(r) && r.request().postDataJSON().startEventId===opened.eventId);
   return {opened:opened.eventId,qualified:(await finish.json()).eventId};
  }
  async function checkItem(captured,wantChecked){
   await visitor.goto(list);const checkedGroup=visitor.getByRole('button',{name:/Purchased \(\d+\)/});
   if(!wantChecked && (await checkedGroup.getAttribute('aria-expanded'))!=='true')await checkedGroup.click();
   const checkbox=visitor.getByRole('checkbox',{name:'Vanilla purchased'});assert.equal(await checkbox.isChecked(),!wantChecked);
   return submit(()=>checkbox.click(),captured);
  }
  fixture('p0a-purpose-set-fixture.sql');
  const absent=await openRecipe(false);assert.equal(absent.eventId,undefined);
  await visitor.getByRole('button',{name:'Add ingredients to list'}).click();
  const add=await submit(()=>visitor.getByRole('button',{name:'Add 2 items to list'}).click(),true);
  steps.push({stage:'list_before_combination',add,brand:await reports('observed','unknown')});
  if(verifyCount)initialCheckpoint();await count('initial',2);
  fixture('p0a-purpose-set-transition.sql','-v','stage=both');
  await count('after_renewal',2);
  const kept=await reports('observed','unknown');assert.deepEqual(kept.ingredients,steps[0].brand.ingredients);
  const qualified=await openRecipe(true);assert.ok(qualified.qualified);
  const checked=await checkItem(true,true);const both=await reports('observed','observed');
  assert.equal(both.ingredients.items.find(i=>i.ingredientName==='Vanilla').currentPending,false);
  assert.equal(both.recipes.recipes[0].qualified,1);steps.push({stage:'both',qualified,checked,brand:both});
  await count('checked',1);
  fixture('p0a-purpose-set-transition.sql','-v','stage=list_only');
  const serviceOnly=await openRecipe(false);assert.ok(serviceOnly.eventId);
  const unchecked=await checkItem(true,false);const partial=await reports('observed','unknown');
  assert.equal(partial.ingredients.items.find(i=>i.ingredientName==='Vanilla').currentPending,true);steps.push({stage:'list_only',serviceOnly,unchecked,brand:partial});
  await count('unchecked',2);
  fixture('p0a-purpose-set-transition.sql','-v','stage=withdraw');
  const withdrawnRecipe=await openRecipe(false),withdrawnChange=await checkItem(false,true);
  assert.ok(withdrawnRecipe.eventId);steps.push({stage:'withdraw',withdrawnRecipe,withdrawnChange,brand:await reports('unknown','unknown')});
  await count('interrupted',null);
  fixture('p0a-purpose-set-transition.sql','-v','stage=resume');
  await count('resumed',null);
  const beforeNew=await reports('unknown','unknown');const fresh=await openRecipe(true);const resumed=await reports('unknown','observed');
  assert.ok(fresh.qualified);assert.equal(resumed.recipes.recipes[0].starts,1);assert.equal(resumed.recipes.recipes[0].qualified,1);
  steps.push({stage:'resume',beforeNew,fresh,brand:resumed});
  fs.writeFileSync(path.join(dir,verifyCount?'p0a-list-renewal-browser.json':'p0a-purpose-set-browser.json'),JSON.stringify({at:new Date().toISOString(),sn,steps,...(verifyCount?{counts}:{})},null,2)+'\n');console.log(sn,steps.map(s=>[s.stage,s.brand.ingredients.coverage,s.brand.recipes.coverage]));
 }finally{await browser.close()}
})().catch(e=>{console.error(sn,e.message);process.exitCode=1});
