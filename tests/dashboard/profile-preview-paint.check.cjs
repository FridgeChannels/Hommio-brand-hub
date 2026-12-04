const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {readFileSync}=require('node:fs');
const origin='http://127.0.0.1:4180',url=origin+'/brand/settings/preview';
const [,,email,password]=readFileSync(process.env.HOMMIO_QA_LOGIN_FILE,'utf8').split('\n');
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const auth=await browser.newContext();
  assert.equal((await auth.request.post(origin+'/api/auth/login',{headers:{Origin:origin},data:{email:email.trim(),password:password.trim()}})).status(),200);
  const storageState=await auth.storageState();
  const results=[];
  for(const [width,height,zoom] of [[1024,768,1],[1440,900,1],[1920,1080,1],[1024,900,1.25]]){
   const ctx=await browser.newContext({viewport:{width,height},storageState});
   const page=await ctx.newPage();
   await page.addInitScript(({zoom})=>{
    if(window!==window.top)return;
    let start=0;
    addEventListener('DOMContentLoaded',()=>document.documentElement.style.zoom=zoom);
    addEventListener('click',e=>{if(e.target.closest('a')?.pathname==='/brand/settings/preview'){start=performance.now();delete window.previewMs;}},true);
    addEventListener('message',e=>{if(e.source===document.querySelector('iframe[title="Consumer For You"]')?.contentWindow&&e.data?.type==='hommio-for-you-painted')
      requestAnimationFrame(()=>{if(document.querySelector('[data-preview-status]')?.hidden)window.previewMs=Math.round(performance.now()-start);});});
   },{zoom});
   async function metric(){
    await page.waitForFunction(()=>Number.isFinite(window.previewMs));
    const frame=page.frameLocator('iframe[title="Consumer For You"]');
    const field=frame.locator('.rec-buy b,.card-hero-title').first();await field.waitFor();
    return {...await page.evaluate(()=>({ms:window.previewMs,overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,
      ...(window.previewMs>=1000&&{timing:[performance.getEntriesByType('navigation')[0],...performance.getEntriesByType('resource').filter(r=>r.name.includes('/api/admin/profile-preview?')||r.name.includes('/for-you-preview.html'))].map(r=>[new URL(r.name).pathname,Math.round(r.startTime),Math.round(r.responseEnd)])})})),field:await field.innerText()};
   }
   await page.goto(url,{waitUntil:'commit'});const direct=await metric();
   await page.goto(origin+'/brand/settings/identity',{waitUntil:'commit'});
   await page.getByRole('link',{name:'Preview',exact:true}).click();
   const click=await metric();
   const result={width,height,zoom,direct,click};results.push(result);console.log(JSON.stringify(result));
   await ctx.close();
  }
  for(const r of results){assert.ok(r.direct.field&&r.click.field);assert.ok(r.direct.overflow<=2&&r.click.overflow<=2);assert.ok(r.direct.ms<1000&&r.click.ms<1000,'One-second target missed at '+r.width);}
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
