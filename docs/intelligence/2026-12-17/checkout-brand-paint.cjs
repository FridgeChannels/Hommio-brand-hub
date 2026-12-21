const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const quikr=process.argv.includes('--quikr');
const {chromium}=require(process.cwd()+'/node_modules/playwright');
(async()=>{
const doc='docs/intelligence/2026-12-17',run=JSON.parse(fs.readFileSync(doc+'/local-drill-result.json')).runtime;
const creds=JSON.parse(fs.readFileSync(path.join(run,'stack-runtime/manual-card/demo-p0a-login.json')));
const hub='http://127.0.0.1:4180',browser=await chromium.launch({channel:'chrome'});
try{
 const auth=await browser.newContext();
 const login=await auth.newPage();await login.goto(hub+'/login?redirectedFrom=/brand/analytics');
 await login.locator('input[type=email]').fill(creds.email);await login.locator('input[type=password]').fill(creds.password);await login.locator('button[type=submit]').click();await login.waitForURL(hub+'/brand/analytics');
 const cookies=await auth.cookies();assert.ok(cookies.length);
 const metrics=await auth.request.get(hub+'/api/admin/dashboard-metrics?view=live-overview&channel=dtc');
 const payload=await metrics.json(),readings=payload.readings;
 const jump=payload.search?.jumpRate;
 const checkout=quikr?{display:Math.round(100*jump.numerator/jump.denominator)+'%'}:readings.find(r=>r.key==='checkout_starts');console.log('monthly API',checkout?.display);
 assert.ok(checkout?.display && parseFloat(checkout.display)>0);
 const measurements=[];
 for(const [width,zoom] of [[1280,1],[1440,1],[1920,1],[1000,1],[1280,1.25]]){
 const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});await ctx.addCookies(cookies);
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===hub&&r.request().method()==='GET'?r.continue():r.abort());
 const p=await ctx.newPage();await p.addInitScript(zoom=>document.addEventListener('DOMContentLoaded',()=>{document.documentElement.style.zoom=String(zoom)}),zoom);await p.addInitScript(({expected,quikr,fraction})=>{
   document.addEventListener('click',e=>{if(e.target.closest('a[href="/brand/analytics"]'))sessionStorage.setItem('metric-click',String(performance.timeOrigin+performance.now()))},true);
   function frame(){
    if(location.pathname==='/brand/analytics'){
     const h=quikr?document.querySelector('[data-analyse-metric=search_jump_rate] h3'):[...document.querySelectorAll('article h3')].find(n=>n.textContent==='Checkout starts');
     const number=h?.closest('article').querySelector('.in-metric-value strong');
     if(!window.checkoutPaint && number?.checkVisibility()&&number.textContent===expected&&(!quikr||h.closest('article').innerText.includes(fraction))) requestAnimationFrame(()=>{if(!window.checkoutPaint&&number.isConnected&&number.checkVisibility())window.checkoutPaint=performance.timeOrigin+performance.now()});
    }else window.checkoutPaint=undefined;
    requestAnimationFrame(frame);
   }requestAnimationFrame(frame);
 },{expected:checkout.display,quikr,fraction:jump?jump.numerator+' / '+jump.denominator+' tracked searches':''});
 await p.goto(hub+'/brand/analytics',{waitUntil:'commit'});await p.waitForFunction(()=>!!window.checkoutPaint,null,{timeout:5000});
 const cold=await p.evaluate(()=>Math.round(window.checkoutPaint-performance.timeOrigin));
 await p.goto(hub+'/brand/resources/products',{waitUntil:'domcontentloaded'});
 const link=p.locator('a[href="/brand/analytics"]:visible').first();await link.click();
 await p.waitForFunction(()=>!!window.checkoutPaint,null,{timeout:5000});const switched=await p.evaluate(()=>Math.round(window.checkoutPaint-Number(sessionStorage.getItem('metric-click'))));
 measurements.push({width,layoutZoom:zoom,cold,switched});console.log(width,cold,switched);
 await ctx.close();
 }
 fs.writeFileSync(doc+(quikr?'/p0a-quikr-jump-paint.json':'/checkout-brand-paint.json'),JSON.stringify({time:new Date().toISOString(),brand:9017,channel:'dtc',month:checkout.display,verifiedSales:readings.find(r=>r.key==='verified_attributed_sales')?.state,measurements},null,2)+'\n');
 assert.ok(measurements.every(m=>m.cold<=1000&&m.switched<=1000&&m.switched>0));
}finally{await browser.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
