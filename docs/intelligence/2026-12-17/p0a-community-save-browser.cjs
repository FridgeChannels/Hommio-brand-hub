const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
const ui='http://127.0.0.1:5173',hub='http://127.0.0.1:4180',sn='DEMO-P0A-SAVED',postId='90170000-0000-4000-8000-000000000031';
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});try{
  async function local(origin){
   const ctx=await browser.newContext({serviceWorkers:'block'});await ctx.route('**/*',route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
   const page=await ctx.newPage();page.setDefaultTimeout(6500);return {ctx,page};
  }
  const account=await local(hub),credentials=JSON.parse(fs.readFileSync(path.join(require('./local-drill-result.json').runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
  await account.page.goto(hub+'/login');await account.page.locator('[type=email]').fill(credentials.email);await account.page.locator('[type=password]').fill(credentials.password);
  await account.page.locator('button[type=submit]').click();await account.page.waitForURL(hub+'/brand/**');
  const params=new URLSearchParams({channel:'dtc',view:'bookmarks',cardSn:sn});
  async function brand(expected){
   const resp=await account.ctx.request.get(hub+'/api/admin/intelligence/evidence?'+params);assert.equal(resp.status(),200);const data=await resp.json();
   await account.page.goto(hub+'/brand/analytics/card-evidence?sn='+sn+'&view=bookmarks');
   if(expected===null){assert.equal(data.coverage,'unknown');await account.page.getByText('No verified bookmark changes available for this card.').waitFor();return data;}
   const post=data.posts.find(p=>p.postId===postId);assert.ok(post);assert.equal(post.currentSaved,expected);assert.equal(post.everSaved,true);
   await account.page.locator('[data-bookmark-state]').filter({hasText:new RegExp('^'+(expected?'Saved':'Not saved')+'$')}).waitFor();
   return post;
  }
  const before=await brand(null),steps=[];const api=ui+'/api/consumer/cards/'+sn+'/community';
  for(const expected of [true,false]){
   const device=await local(ui);await device.page.goto(ui+'/p/'+sn+'/community');
   const toggle=device.page.getByRole('button',{name:'Save post: Pantry vanilla tips'});await toggle.waitFor();
   assert.equal(await toggle.getAttribute('aria-pressed'),String(!expected));
   const done=device.page.waitForResponse(r=>r.url()===api&&r.request().method()==='POST');
   await toggle.click();const response=await done;assert.equal(response.status(),200);const sent=response.request().postDataJSON(),body=await response.json();
   assert.match(sent.operationId,/^[0-9a-f-]{36}$/);assert.equal(body.eventId,sent.operationId);assert.equal(body.saved,expected);
   await device.page.getByText(expected?'Post saved':'Post removed from saved',{exact:true}).waitFor();
   const read=await brand(expected);assert.equal(read.lastEventId,sent.operationId);steps.push({sent,body,brand:read});
   if(!expected){const retry=await device.ctx.request.post(api,{data:steps[0].sent});assert.equal(retry.status(),200);assert.equal((await retry.json()).saved,false);}
   await device.ctx.close();
  }
  const end=await brand(false);assert.equal(end.saves,1);assert.equal(end.unsaves,1);
  const proof={at:new Date().toISOString(),sn,before,steps,afterDelayedRetry:end};
  fs.writeFileSync(path.join(__dirname,'p0a-community-save-browser.json'),JSON.stringify(proof,null,2)+'\n');console.log(steps.map(s=>s.brand));
 }finally{await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1});
