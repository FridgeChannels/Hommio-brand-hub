const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const origin=process.env.HUB_PREVIEW_ORIGIN||'http://127.0.0.1:4180';
test('Retired Dashboard reads Analytics fields and never starts its old fulfillment queries',async()=>{
 const browser=await chromium.launch();
 try{for(const width of [1161,390]){
  const context=await browser.newContext({viewport:{width,height:960}}),page=await context.newPage();page.setDefaultTimeout(3500);
  const requests=[];
  page.on('request',request=>{if(/\/api\/admin\/(orders|batches)(\?|$)/.test(request.url()))requests.push(request.url());});
  // Exercise the hosted renderer with controlled, nonempty Analytics responses.
  await page.route('**/brand/**',async route=>{
   const response=await route.fetch();
   await route.fulfill({response,body:(await response.text()).replace('<base href="/">','<base href="/brand-ui-assets/">')});
  });
  await page.route('**/api/admin/dashboard-metrics?*',route=>{
   const channel=new URL(route.request().url()).searchParams.get('channel');
   return route.fulfill({json:{readings:[{key:'active_household',display:channel==='amazon'?'12':'37',series:[]}]}});
  });
  const field=page.locator('[data-analyse-metric="active_household"] strong');
  const paint=async()=>{await field.scrollIntoViewIfNeeded();return field.evaluate(el=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(performance.now())))));};
  await page.goto(origin+'/brand/dashboard?channel=dtc',{waitUntil:'domcontentloaded'});
  await field.getByText('37',{exact:true}).waitFor();const direct=await paint();
  assert.equal(new URL(page.url()).pathname,'/brand/analytics');
  assert.equal(await page.locator('.setup-panel,[data-metric]').count(),0);
  await page.goto(origin+'/brand/setup-status?channel=dtc');
  if(width===390)await page.getByRole('button',{name:'Open navigation',exact:true}).click();
  await page.evaluate(()=>document.addEventListener('click',e=>window.analyticsLogoStart=e.timeStamp,{once:true,capture:true}));
  await page.getByRole('link',{name:'Hommio Brand Hub Analytics',exact:true}).click();
  await field.getByText('37',{exact:true}).waitFor();
  const clicked=await paint()-await page.evaluate(()=>window.analyticsLogoStart);
  assert.ok(direct<1000&&clicked>=0&&clicked<1000,`${direct}/${clicked}ms`);
  await page.getByLabel('Sales channel',{exact:true}).selectOption('amazon');
  await field.getByText('12',{exact:true}).waitFor();await page.reload();await field.getByText('12',{exact:true}).waitFor();
  assert.deepEqual(requests,[]);
  console.log(`${width}px controlled live Active Household=37 direct ${Math.round(direct)}ms / Logo ${Math.round(clicked)}ms`);
  await context.close();
 }}finally{await browser.close();}
});
