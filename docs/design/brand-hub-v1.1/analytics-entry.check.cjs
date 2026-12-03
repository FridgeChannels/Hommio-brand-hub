const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const {join}=require('node:path');
const origin=process.env.HUB_PREVIEW_ORIGIN||'http://127.0.0.1:4180';
test('Logo and retired Dashboard open Analytics with the current channel',async()=>{
 const browser=await chromium.launch();
 try{for(const width of [1161,390])for(const channel of ['dtc','amazon']){
  const context=await browser.newContext({viewport:{width,height:960}}),page=await context.newPage();page.setDefaultTimeout(3500);
  await page.route('**/api/admin/dashboard-metrics?*',route=>{
   const selectedChannel=new URL(route.request().url()).searchParams.get('channel');
   return route.fulfill({json:{readings:[{key:'active_household',display:selectedChannel==='amazon'?'12':'37',series:[]}]}});
  });
  const response=await page.request.get(origin+'/brand/dashboard?channel='+channel+'&days=7',{maxRedirects:0});
  assert.equal(response.status(),302,'Retired Dashboard redirects instead of serving its old page');
  assert.equal(response.headers().location,'/brand/analytics?channel='+channel+'&days=7');
  await page.goto(origin+'/brand/dashboard?channel='+channel+'&days=7',{waitUntil:'domcontentloaded'});
  await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();
  assert.equal(new URL(page.url()).pathname,'/brand/analytics');assert.equal(new URL(page.url()).searchParams.get('days'),'7');
  assert.equal(await page.getByRole('heading',{name:'Brand overview',exact:true}).count(),0);
  assert.equal(await page.locator('script[src="./dashboard.js"]').count(),0);
  const metric=page.locator('[data-analyse-metric="active_household"] strong').first();
  const paint=async()=>{await metric.getByText(/\d/).waitFor();await metric.scrollIntoViewIfNeeded();return metric.evaluate(el=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(performance.now())))));};
  const direct=await paint();
  await page.goto(origin+'/brand/settings/integrations?channel='+channel);
  if(width===390)await page.getByRole('button',{name:'Open navigation',exact:true}).click();
  const logo=page.locator('.wordmark a');assert.equal(new URL(await logo.getAttribute('href'),origin).pathname,'/brand/analytics');
  await page.evaluate(()=>document.addEventListener('click',e=>window.logoClicked=e.timeStamp,{once:true,capture:true}));
  await logo.click();await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();
  const clicked=await paint()-await page.evaluate(()=>window.logoClicked);
  assert.equal(await page.getByLabel('Sales channel',{exact:true}).inputValue(),channel);
  assert.ok(direct<1000&&clicked>=0&&clicked<1000,`${direct}/${clicked}ms`);
  await page.reload();await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  console.log(`${width}px ${channel} Active Household direct ${Math.round(direct)}ms / Logo ${Math.round(clicked)}ms`);
  await context.close();
 }}finally{await browser.close();}
});

test('First visit and file bookmarks use Analytics, while browser history still works',async()=>{
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage();page.setDefaultTimeout(3500);
  await page.goto(origin+'/');await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();
  const file=pathToFileURL(join(__dirname,'index.html')).href;
  await page.goto(file+'#/brand/dashboard?channel=amazon&days=7');
  await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();
  assert.match(page.url(),/#\/brand\/analytics\?channel=amazon&days=7/);
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Products',exact:true}).click();
  await page.locator('.wordmark a').click();await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();
  await page.goBack();await page.getByRole('heading',{name:'Products',exact:true}).waitFor();
 }finally{await browser.close();}
});

test('Login defaults and rejected external return addresses lead to Analytics',async()=>{
 const browser=await chromium.launch();
 try{for(const query of ['','?next='+encodeURIComponent('https://foreign.example/')]){
  const context=await browser.newContext(),page=await context.newPage();page.setDefaultTimeout(3500);
  await page.route('**/api/auth/login',route=>route.fulfill({json:{ok:true}}));
  await page.goto(origin+'/login'+query);
  await page.getByLabel('Email',{exact:true}).fill('navigation-test@example.test');
  await page.getByLabel('Password',{exact:true}).fill('test-navigation-only');
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await page.waitForURL('**/brand/analytics');await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();
  await context.close();
 }}finally{await browser.close();}
});
