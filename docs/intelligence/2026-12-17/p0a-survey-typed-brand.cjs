const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const complete=process.argv.includes('--complete'),origin='http://127.0.0.1:4180',sn='DEMO-P0A-TYPED';
const file=path.join(require('./local-drill-result.json').runtime,'stack-runtime/manual-card/demo-p0a-login.json');
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});try{
  const auth=await browser.newContext();await auth.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  const login=await auth.newPage();await login.goto(origin+'/login');
  const creds=JSON.parse(fs.readFileSync(file));await login.locator('[type=email]').fill(creds.email);await login.locator('[type=password]').fill(creds.password);
  await login.locator('button[type=submit]').click();await login.waitForURL(origin+'/brand/**');
  const measured=[];const route=origin+'/brand/analytics/card-evidence';
  for(const [width,zoom] of (complete?[[1280,1],[1440,1],[1920,1],[1000,1],[1280,1.25]]:[[1440,1]])){
   const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});await ctx.addCookies(await auth.cookies());
   await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
   const p=await ctx.newPage();await p.addInitScript(({complete,zoom})=>{
    document.addEventListener('DOMContentLoaded',()=>{document.documentElement.style.zoom=String(zoom)});
    document.addEventListener('submit',e=>{if(e.target.id==='card-evidence-form'){window.typedStarted=performance.now();window.typedPainted=null}},true);
    function frame(){
     const dd=Array.from(document.querySelectorAll('#card-evidence-result dd')).filter(x=>x.checkVisibility());
     if(!window.typedPainted&&dd.length===2&&dd.some(x=>x.textContent.startsWith('4 / 5'))&&
      dd.some(x=>x.textContent.startsWith(complete?'vanilla, cocoa · Answered':'cocoa · Partially reviewed'))){
      const first=dd[0];requestAnimationFrame(()=>{if(first.isConnected&&!window.typedPainted)window.typedPainted=performance.now()});
     }requestAnimationFrame(frame);
    }requestAnimationFrame(frame);
   },{complete,zoom});
   await p.goto(route+'?sn='+sn+'&view=survey',{waitUntil:'commit'});await p.waitForFunction(()=>!!window.typedPainted,null,{timeout:5000});
   const cold=Math.round(await p.evaluate(()=>window.typedPainted));await p.goto(origin+'/brand/analytics');
   await p.getByRole('link',{name:'Card evidence',exact:true}).click();await p.getByLabel('Card number').fill(sn);await p.getByLabel('Evidence',{exact:true}).selectOption('survey');
   await p.getByRole('button',{name:'View card'}).click();await p.waitForFunction(()=>window.typedPainted>window.typedStarted,null,{timeout:5000});
   const switched=Math.round(await p.evaluate(()=>window.typedPainted-window.typedStarted));
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);measured.push({width,zoom,cold,switched});
   await ctx.close();
  }
  fs.writeFileSync(path.join(__dirname,'p0a-survey-typed-'+(complete?'full':'partial')+'-paint.json'),JSON.stringify({at:new Date().toISOString(),measured},null,2)+'\n');
  console.log(measured);assert.ok(measured.every(m=>m.cold<=1000&&m.switched<=1000));
 }finally{await browser.close();}
})().catch(err=>{console.error(err.message);process.exitCode=1});
