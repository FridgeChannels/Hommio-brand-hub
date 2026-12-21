const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const hub='http://127.0.0.1:4180',route=hub+'/brand/analytics/list-demand';
const params={shop:'hommio-p0a-demo.myshopify.com',product:'90170000-0000-4000-8000-000000000001'};
const query='?'+new URLSearchParams(params), api=hub+'/api/admin/intelligence/list-demand'+query;
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const auth=await browser.newContext();
  await auth.route('**/*',r=>new URL(r.request().url()).origin===hub?r.continue():r.abort());
  assert.equal((await auth.request.get(api)).status(),401);
  const login=await auth.newPage(),runtime=require('./local-drill-result.json').runtime;
  const user=JSON.parse(fs.readFileSync(path.join(runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
  await login.goto(hub+'/login');await login.locator('[type=email]').fill(user.email);await login.locator('[type=password]').fill(user.password);
  await login.locator('button[type=submit]').click();await login.waitForURL(hub+'/brand/**');
  const data={label:'Do not persist',relation:'product_name',state:'approved',expected:0,catalogRevision:-1};
  assert.equal((await auth.request.post(api,{data})).status(),403);
  assert.equal((await auth.request.post(api,{headers:{origin:hub},data})).status(),409);
  const evidence=require('./p0a-list-history-browser.json').results.find(r=>r.step==='two approved products');
  const samples=[];
  for(const [width,zoom] of [[1280,1],[1440,1],[1920,1],[1000,1],[1280,1.25]]){
   const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
   await ctx.addCookies(await auth.cookies());await ctx.route('**/*',r=>new URL(r.request().url()).origin===hub?r.continue():r.abort());
   const page=await ctx.newPage();page.setDefaultTimeout(8000);
   await page.addInitScript(zoom=>{
    document.addEventListener('DOMContentLoaded',()=>document.documentElement.style.zoom=String(zoom));
    document.addEventListener('submit',e=>{if(e.target.id==='demand-target')window.submitAt=performance.now()},true);
    const draw=()=>{
     const field=document.querySelector('[data-count=productCards]');
     if(!window.seen && field?.textContent==='1' && field.checkVisibility() && document.querySelector('#demand-result h2')?.textContent==='Vanilla Oat Bites'){
      requestAnimationFrame(()=>{if(field.isConnected && !window.seen)window.seen=performance.now()});
     } requestAnimationFrame(draw);
    };requestAnimationFrame(draw);
   },zoom);
   await page.goto(route+query,{waitUntil:'commit'});await page.waitForFunction(()=>window.seen>0);
   const cold=Math.round(await page.evaluate(()=>window.seen));
   await page.goto(hub+'/brand/analytics');await page.getByRole('link',{name:'Shopping list demand',exact:true}).click();
   await page.getByLabel('Shopify store domain').fill(params.shop);await page.getByLabel('Catalog product ID').fill(params.product);
   await page.getByRole('button',{name:'View demand'}).click();await page.waitForFunction(()=>window.seen>window.submitAt);
   const switched=Math.round(await page.evaluate(()=>window.seen-window.submitAt));
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   const history=page.locator('#demand-history');
   await history.locator('[name=cardSn]').fill('DEMO-P0A-QA');
   await history.locator('[name=asOf]').fill(evidence.time);
   await page.evaluate(()=>{
    const form=document.querySelector('#demand-history');
    form.addEventListener('submit',()=>{window.historyStart=performance.now();const verify=()=>{
     const el=document.querySelector('#demand-history-result');
     if(el.checkVisibility() && el.textContent.includes('Items with ambiguous names: 1')){
      requestAnimationFrame(()=>{window.historyPaint=performance.now()});
     }else requestAnimationFrame(verify);
    };requestAnimationFrame(verify);},{capture:true,once:true});
   });
   await history.getByRole('button').click();await page.waitForFunction(()=>window.historyPaint>window.historyStart);
   const historyMs=Math.round(await page.evaluate(()=>window.historyPaint-window.historyStart));
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   samples.push({width,zoom,cold,switched,historyMs});await ctx.close();
  }
  assert.ok(samples.every(s=>s.cold<=1000 && s.switched<=1000 && s.historyMs<=1000),JSON.stringify(samples));
  fs.writeFileSync(path.join(__dirname,'p0a-list-history-paint.json'),JSON.stringify({when:new Date().toISOString(),samples,anonymous:401,missingOrigin:403,staleCatalog:409},null,2)+'\n');
  console.log(samples);
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
