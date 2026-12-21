const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const sn='DEMO-P0A-INGREDIENT-V2',ui='http://127.0.0.1:5173',hub='http://127.0.0.1:4180';
const recipe='90170000-0000-4000-8000-000000000021',list=ui+'/p/'+sn+'/shopping',endpoint=ui+'/api/consumer/cards/'+sn+'/shopping';
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});try{
  async function device(origin){
   const ctx=await browser.newContext({serviceWorkers:'block'});await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
   const p=await ctx.newPage();p.setDefaultTimeout(8000);return p;
  }
  const admin=await device(hub),a=await device(ui),b=await device(ui);
  const credentials=JSON.parse(fs.readFileSync(path.join(require('./local-drill-result.json').runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
  await admin.goto(hub+'/login');await admin.locator('[type=email]').fill(credentials.email);await admin.locator('[type=password]').fill(credentials.password);
  await admin.locator('button[type=submit]').click();await admin.waitForURL(hub+'/brand/**');
  async function brand(){
   const url=hub+'/api/admin/intelligence/evidence?channel=dtc&view=ingredients&cardSn='+sn;
   const res=await admin.request.get(url);assert.equal(res.status(),200);const data=await res.json();
   await admin.goto(hub+'/brand/analytics/card-evidence?sn='+sn+'&view=ingredients');
   if(!data.items.length) await admin.getByText('No verified recipe additions available for this card.').waitFor();
   for(const item of data.items){
    const panel=admin.locator('[data-ingredient]').filter({has:admin.getByRole('heading',{name:item.ingredientName,exact:true})});
    await panel.locator('[data-ingredient-state]').getByText(item.currentPending===true?'Yes':item.currentPending===false?'No':'Unknown',{exact:true}).waitFor();
   }
   return data;
  }
  async function submit(p,click){
   const pending=p.waitForResponse(r=>r.url()===endpoint && r.request().method()==='POST');
   await click();const response=await pending,body=await response.json(),request=response.request().postDataJSON();
   assert.equal(response.status(),200);assert.equal(request.action,'list_batch');assert.equal(body.state,'applied');assert.equal(body.captured,true);
   return {request,body};
  }
  if(process.argv.includes('--readback')){
   const saved=require('./p0a-recipe-list-browser.json');assert.deepEqual(await brand(),saved.after);
   const original=await admin.request.get(hub+'/api/admin/intelligence/evidence?channel=dtc&view=ingredients&cardSn=DEMO-P0A-INGREDIENT');
   const legacy=await original.json();assert.equal(legacy.items.length,2);assert.ok(legacy.items.every(i=>i.value===null && i.selectedServings==null));
   const anon=await b.request.get(hub+'/api/admin/intelligence/evidence?channel=dtc&view=ingredients&cardSn='+sn);assert.equal(anon.status(),401);
   console.log('Saved run matches authenticated brand page; old portions stay unknown; signed-out request denied.');return;
  }
  const before=await brand();assert.equal(before.coverage,'unknown');
  await a.goto(list+'/recipes');await a.getByRole('button',{name:/Vanilla overnight oats/}).click();
  await a.getByLabel('Servings',{exact:true}).selectOption('2');
  await a.getByRole('button',{name:'Add ingredients to list'}).click();
  const add=await submit(a,()=>a.getByRole('button',{name:'Add 2 items to list'}).click());
  const added=await brand();assert.equal(added.items.length,2);assert.ok(added.items.every(i=>i.currentPending && i.selectedServings===2 && i.amountKnown===false && i.batchId===add.request.operationId && i.recipeId===recipe));
  await b.goto(list);const vanilla=added.items.find(i=>i.ingredientName==='Vanilla');assert.ok(vanilla);
  const row=b.locator('#shopping-item-'+vanilla.itemId);await row.getByRole('button',{name:'Edit Vanilla',exact:true}).click();
  const remove=await submit(b,()=>b.getByRole('button',{name:'Delete item'}).click());
  await a.goto(list);await a.getByRole('checkbox',{name:'Rolled oats purchased'}).waitFor();assert.equal(await a.locator('#shopping-item-'+vanilla.itemId).count(),0);
  const after=await brand();assert.equal(after.items.length,2);assert.equal(after.items.find(i=>i.ingredientName==='Rolled oats').currentPending,true);
  assert.equal(after.items.find(i=>i.ingredientName==='Vanilla').currentPending,false);
  const retry=await a.request.post(endpoint,{data:add.request});assert.deepEqual(await retry.json(),add.body);assert.deepEqual(await brand(),after);
  const proof={at:new Date().toISOString(),card:sn,servingsSelected:2,before,add,added,remove,after,replay:'unchanged'};
  fs.writeFileSync(path.join(__dirname,'p0a-recipe-list-browser.json'),JSON.stringify(proof,null,2)+'\n');console.log(JSON.stringify(after));
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
