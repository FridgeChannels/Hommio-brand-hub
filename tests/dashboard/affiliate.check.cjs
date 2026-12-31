const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const origin='http://127.0.0.1:4180';
test('seller settings and sales handoff, isolated sandbox, desktop sizes', async t=>{
 const browser=await chromium.launch({channel:'chrome'});
 t.after(()=>browser.close());
 const account={customer:{id:836,status:1},authUser:{id:'test'},channels:['amazon','dtc'],access:{canWriteConfig:true,role:'Admin'}};
 const html=require('node:fs').readFileSync('docs/design/brand-hub-v1.1/index.html','utf8')
   .replace('<head>','<head><base href="/brand-ui-assets/"><script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script>')
   .replace('<script defer src="./amazon-resources.js"></script>','<link rel="stylesheet" href="./sandbox-catalog.css"><script defer src="./amazon-resources.js"></script><script defer src="./sandbox-catalog.js"></script>');
 for(const width of [1280,820,1440,1920,1100]){
 const sandbox=width===1280;
 const page=await browser.newPage({viewport:{width,height:850},deviceScaleFactor:width===1100?1.25:1});
 const errors=[],calls=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.setDefaultTimeout(3500);
 if(sandbox)await page.addInitScript(()=>localStorage.setItem('amazon-env:836:test','batch'));
 await page.route('**/brand/**',r=>r.fulfill({contentType:'text/html',body:html}));
 await page.route('**/dev/amazon-sandbox/**',r=>{calls.push(r.request().url());return r.fulfill({json:{batch:{rows:[]}}})});
 await page.route('**/api/**',r=>{
 const url=new URL(r.request().url());calls.push(url.pathname);
 return r.fulfill({json:url.pathname.endsWith('/me')?account:url.pathname.endsWith('/integration-status')?{channel:'amazon',providers:{amazon:{status:'disconnected',configured:true}}}:url.pathname.endsWith('amazon-setup')?{sellingAccounts:[{id:'demo',seller_id:'QA-Seller',marketplace_code:'US',status:'active'}]}:url.pathname.endsWith('/affiliate')?
 {partners:[{market:'US',platform:'Levanta',status:'active',dashboard_url:'https://app.levanta.io/',partner_id:'HOMMIO'}]}:
 url.pathname.endsWith('dashboard-metrics')?{channel:'amazon',from:'2026-12-01T00:00:00Z',to:'2026-12-30T23:59:00Z',readings:[],reports:[{orders:99,revenue:999,currency:'USD'}]}:{}});
 });
 const settings=origin+'/brand/settings/integrations/amazon?channel=amazon',analytics=origin+'/brand/analytics?channel=amazon';
 async function measure(action,part){
 const before=Date.now();await action();
 const region=page.getByRole('region',{name:part,exact:true});
 if(part==='Seller ID'){
 const seller=page.getByLabel('Seller ID',{exact:true}).first();
 await seller.waitFor();
 assert.equal(await seller.inputValue(),sandbox?'SBTEST01':'QA-Seller');
 assert.equal(await page.locator('[data-affiliate],[data-affiliate-practice]').count(),0);
 assert.doesNotMatch(await page.locator('body').innerText(),/affiliate partnership/i);
 }else {
   await region.getByText('Levanta',{exact:true}).first().waitFor();
   assert.equal(await page.locator('.affiliate-panel').count(),1);
   assert.equal(await page.locator('[data-affiliate-practice],[data-do=affiliate-preview],[data-do=affiliate-toggle]').count(),0);
   assert.doesNotMatch(await page.locator('body').innerText(),/Affiliate simulation|Simulate purchase link|Pause simulation|Resume simulation/i);
 }
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const ms=Date.now()-before;console.log(width,part,ms);
 assert.ok(ms<1000);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 assert.equal(await page.locator('[data-analyse-metric=amazon_orders],[data-analyse-metric=cumulative_revenue],.in-ads,[name=brbReady]').count(),0);
 return region;
 }
 await measure(()=>page.goto(settings,{waitUntil:'domcontentloaded'}),'Seller ID');
 assert.equal(calls.includes('/api/admin/affiliate'),false);
 const sales=await measure(()=>page.getByRole('link',{name:'Analytics',exact:true}).first().click(),'Sales & commissions');
 if(!sandbox)assert.equal(await sales.getByRole('link',{name:'View report',exact:true}).getAttribute('href'),'https://app.levanta.io/');
 else {await sales.getByRole('button',{name:'View report',exact:true}).click();await sales.getByText(/Sample report/).waitFor()}
 await measure(()=>page.goto(analytics,{waitUntil:'domcontentloaded'}),'Sales & commissions');
 assert.equal(await page.getByRole('link',{name:'Affiliate settings'}).count(),0);
 await page.getByRole('link',{name:'Integrations',exact:true}).first().click();
 const before=calls.filter(x=>x.endsWith('/affiliate')).length;
 await measure(()=>page.locator('a[href*="/settings/integrations/amazon"]').first().click(),'Seller ID');
 assert.equal(calls.filter(x=>x.endsWith('/affiliate')).length,before);
 assert.equal(calls.some(x=>x.includes('attribution')||sandbox&&x.endsWith('/affiliate')),false);
 await page.goto(origin+'/brand/analytics?channel=dtc');
 assert.equal(await page.locator('[data-affiliate]').count(),0);
 assert.deepEqual(errors,[]);await page.close();
 }
});

test('brand sees only confirmed partnerships, opens reviewed report, exports activity only',async t=>{
 const browser=await chromium.launch({channel:'chrome'});
 t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1024,height:680}});
 page.setDefaultTimeout(4500);
 const account={customer:{id:42,status:1},authUser:{id:'demo'},channels:['amazon'],access:{role:'Admin',canWriteConfig:true}};
 const html=require('node:fs').readFileSync('docs/design/brand-hub-v1.1/index.html','utf8')
 .replace('<head>','<head><base href="/brand-ui-assets/"><script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script>');
 await page.route('**/brand/**',r=>r.fulfill({contentType:'text/html',body:html}));
 let partners=[{platform:'Draft',market:'CA',status:'pending'}],posted;
 await page.route('**/api/**',r=>{
   const url=new URL(r.request().url());
   if(url.pathname.endsWith('/affiliate')){
     if(r.request().method()==='POST'){
       posted=r.request().postDataJSON();
       partners=[{...posted,status:'pending'}];
     }
     return r.fulfill({json:{partners}});
   }
   return r.fulfill({json:url.pathname.endsWith('/me')?account:url.pathname.endsWith('dashboard-metrics')?
     {channel:'amazon',from:'2026-12-01T00:00:00Z',to:'2026-12-30T23:59:00Z',readings:[],reports:[{orders:99,revenue:999,currency:'USD'}]}:{}});
 });
 await browser.contexts()[0].route('https://partner.example/**',r=>r.fulfill({body:'Local report'}));
 await page.goto(origin+'/brand/analytics?channel=amazon');
 await page.locator('section[aria-label="Sales & commissions"][hidden]').waitFor({state:'attached'});
 assert.equal(posted,undefined);
 partners=[{market:'US',platform:'Partner Demo',status:'active',dashboard_url:'https://partner.example/report',partner_id:'HOMMIO'}];
 await page.reload();
 const target=page.getByRole('link',{name:'View report',exact:true});
 const [popup]=await Promise.all([page.waitForEvent('popup'),target.click()]);
 await popup.getByText('Local report').waitFor({timeout:4000});
 assert.equal(popup.url(),'https://partner.example/report');
 await popup.close();
 const [download]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Export CSV'}).click()]);
 const csv=require('node:fs').readFileSync(await download.path(),'utf8');
 assert.ok(!/999|Attributed revenue|Attributed purchases/i.test(csv));
});
