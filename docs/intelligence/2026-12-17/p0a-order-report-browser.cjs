const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const origin='http://127.0.0.1:4180',pagePath='/brand/analytics/shop-orders',shop='hommio-p0a-demo.myshopify.com';
const order=process.argv.includes('--amounts')?'74001709':null;
const person=process.argv.includes('--person')?'90170000-0000-4000-8000-000000008801':null;
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try {
  const auth=await browser.newContext();const login=await auth.newPage();
  const runtime=JSON.parse(fs.readFileSync(path.join(__dirname,'local-drill-result.json'))).runtime;
  const creds=JSON.parse(fs.readFileSync(path.join(runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
  await auth.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
  await login.goto(origin+'/login');await login.locator('input[type=email]').fill(creds.email);
  await login.locator('input[type=password]').fill(creds.password);
  await login.locator('button[type=submit]').click();await login.waitForURL(origin+'/brand/**');
  const measures=[];
  for(const [width,zoom] of [[1280,1],[1440,1],[1920,1],[1000,1],[1280,1.25]]){
    const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});await ctx.addCookies(await auth.cookies());
    await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    const p=await ctx.newPage();await p.addInitScript(({zoom,shop,person,order})=>{
      document.addEventListener('DOMContentLoaded',()=>{document.documentElement.style.zoom=String(zoom)});
      document.addEventListener('submit',e=>{if(e.target.id==='shop-order-form'){window.clicked=performance.now();window.paint=null}},true);
      function frame(){
       const paid=document.querySelector('[data-state=paid]'),refund=document.querySelector('[data-state=refunded]');
       if(order) {
         const values=Array.from(document.querySelectorAll('#shop-order-result dd')).filter(el=>el.checkVisibility());
         if(!window.paint && values.some(el=>el.textContent==='USD 35.50') && values.some(el=>el.textContent==='USD 7.25') &&
          values.some(el=>el.textContent.includes('Line 5092 · Product 90172 · Quantity 1'))){
           const el=values[0];requestAnimationFrame(()=>{if(!window.paint && el.isConnected)window.paint=performance.now()});
         }
       } else if(!window.paint && paid?.checkVisibility() && paid.textContent==='1' && (person?(!refund && document.querySelector('#shop-order-result h2')?.textContent.includes('profile')):(refund?.checkVisibility() && refund.textContent==='1'))
        && document.querySelector('#shop-order-result p')?.textContent.includes(shop)) {
         requestAnimationFrame(()=>{if(!window.paint && paid.isConnected)window.paint=performance.now()});
       }
       requestAnimationFrame(frame);
      }requestAnimationFrame(frame);
    },{zoom,shop,person,order});
    await p.goto(origin+pagePath+'?shop='+shop+(person?'&subjectRef='+person:'')+(order?'&orderRef='+order:''),{waitUntil:'commit'});await p.waitForFunction(()=>!!window.paint,null,{timeout:5000});
    const cold=Math.round(await p.evaluate(()=>window.paint));
    await p.goto(origin+'/brand/analytics');await p.getByRole('link',{name:'Observed Shopify orders',exact:true}).click();
    await p.getByLabel('Shopify store domain').fill(shop);if(order) await p.getByLabel('Shopify order ID (optional)').fill(order);if(person) await p.getByLabel('HOMMIO profile ID (optional)').fill(person);await p.getByRole('button',{name:'View orders'}).click();
    await p.waitForFunction(()=>window.paint>window.clicked,null,{timeout:5000});
    const switched=Math.round(await p.evaluate(()=>window.paint-window.clicked));
    assert.ok(!(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth)));
    measures.push({width,zoom,cold,switched});
    if(width===1440){
      if(order){
        await p.getByLabel('Shopify order ID (optional)').fill('74001705');await p.getByRole('button',{name:'View orders'}).click();
        await p.locator('dt').filter({hasText:'Successful refunds'}).locator('xpath=following-sibling::dd[1]').filter({hasText:'Unknown'}).waitFor();
        await p.getByLabel('Shopify order ID (optional)').fill(order);
      }
      await p.getByLabel('Shopify store domain').fill('other-local.myshopify.com');await p.getByRole('button',{name:'View orders'}).click();
      await p.getByText(order?'No verified order available.':person?'No verified orders available for this profile.':'Order reporting coverage is unknown.').waitFor();assert.equal(await p.locator('[data-state=paid]').count(),0);
      const url=origin+'/api/admin/intelligence/evidence?view=orders&channel=dtc&shop='+shop;
      assert.equal((await ctx.request.get(url+'&customer=1')).status(),400);
      const signedOut=await browser.newContext();try{assert.equal((await signedOut.request.get(url)).status(),401);}finally{await signedOut.close();}
    }
    await ctx.close();
  }
  fs.writeFileSync(path.join(__dirname,order?'p0a-order-amount-paint.json':person?'p0a-person-order-paint.json':'p0a-order-report-paint.json'),JSON.stringify({at:new Date().toISOString(),shop,person,...(order?{order,total:'USD 35.50',successfulRefunds:'USD 7.25'}:{paid:1,refunded:person?null:1}),measures},null,2)+'\n');
  assert.ok(measures.every(x=>x.cold<=1000 && x.switched<=1000));console.log(measures);
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
