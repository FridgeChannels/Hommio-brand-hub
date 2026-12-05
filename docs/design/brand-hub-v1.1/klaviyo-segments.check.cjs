const assert=require('node:assert/strict');
const fs=require('node:fs');
const {join}=require('node:path');
const {chromium}=require('playwright');
const {revealAction}=require('./action-menu-test.cjs');
const origin=process.env.HUB_LIVE_ORIGIN||'http://127.0.0.1:4180';
const path='/brand/settings/integrations/klaviyo?channel=dtc';
const snapshot={status:'ready',count:11,syncedAt:'2026-12-05T06:00:00Z'};
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try {
    for(const [width,zoom] of [[809,1],[1440,1],[1920,1],[1150,1.5]]){
      const context=await browser.newContext({viewport:{width,height:900}});
      const page=await context.newPage();page.setDefaultTimeout(3500);
      page.on("pageerror",err=>console.error(err.message));
      const shell=fs.readFileSync(join(__dirname,'index.html'),'utf8').replace('<head>','<head><base href="/brand-ui-assets/">');
      await page.route('**/brand-ui-assets/**',async r=>{const file=join(__dirname,decodeURIComponent(new URL(r.request().url()).pathname.slice('/brand-ui-assets/'.length)));
        if(fs.existsSync(file)&&fs.statSync(file).isFile())await r.fulfill({path:file});else await r.continue();});
      await page.route('**/brand/**',r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:shell}):r.continue());
      await page.route('**/api/**',r=>{
        const url=new URL(r.request().url());
        if(url.pathname==='/api/auth/me')return r.fulfill({json:{customer:{nickname:'Tuft & Paw'},authUser:{email:'qa@example.test'},access:{canWriteConfig:true}}});
        if(url.pathname==='/api/brand-config')return r.fulfill({json:{klaviyo:{oauthAppConfigured:true,hasOAuthToken:true,accountName:'Hommio',segmentDirectory:{...snapshot}}}});
        if(['/api/admin/integration-status','/api/admin/setup-status'].includes(url.pathname))return r.fulfill({json:{channel:'dtc',providers:{klaviyo:{status:'connected',account:'Hommio'}}}});
        return r.fulfill({json:{}});
      });
      await page.addInitScript(factor=>document.addEventListener('DOMContentLoaded',()=>document.documentElement.style.zoom=factor),zoom);
      const ready=page.locator('[data-klaviyo-directory]').filter({hasText:'11 segments synced.'});
      let start=performance.now();
      await page.goto(origin+path,{waitUntil:'commit'});await ready.waitFor().catch(async err=>{console.error((await page.locator('body').innerText()).slice(-1200));throw err;});
      const direct=Math.round(performance.now()-start);
      await page.goto(origin+'/brand/settings/integrations?channel=dtc');
      const tile=page.locator('[data-provider-card="klaviyo"]');
      const link=await revealAction(tile,'link','Klaviyo settings');
      await link.waitFor();start=performance.now();await link.click();await ready.waitFor();
      const clicked=Math.round(performance.now()-start);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      console.log(width+'px '+zoom+'x: direct '+direct+' ms, card click '+clicked+' ms');
      assert.ok(direct<1000&&clicked<1000);
      snapshot.status='shop_mismatch';await page.reload();
      await page.getByText(/Verify that the Klaviyo account website/).waitFor();
      snapshot.status='ready';
      await context.close();
    }
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
