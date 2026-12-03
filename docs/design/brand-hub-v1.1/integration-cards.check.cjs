const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const origin=process.env.HUB_PREVIEW_ORIGIN||'http://127.0.0.1:4180';
test('Integrations omits four removed cards while preserving other providers and Community',async()=>{
 const browser=await chromium.launch();
 try{for(const width of [1161,390]){
  const context=await browser.newContext({viewport:{width,height:960}}),page=await context.newPage();page.setDefaultTimeout(3500);
  const cards=page.locator('[data-provider-card]');
  await page.goto(origin+'/brand/settings/integrations?channel=dtc');
  assert.deepEqual(await cards.locator('h2').allTextContents(),['Shopify','Toki / Loyalty','Recharge','Klaviyo']);
  const status=page.locator('[data-provider-card="shopify"] .badge');
  const paint=async()=>{
   await status.scrollIntoViewIfNeeded();
   return status.evaluate(el=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(performance.now())))));
  };
  assert.equal(await status.innerText(),'Connected');const direct=await paint();
  await page.getByRole('link',{name:'Shopify settings',exact:true}).click();
  await page.getByRole('heading',{name:'Shopify settings',exact:true}).waitFor();
  await page.reload();await page.getByRole('heading',{name:'Shopify settings',exact:true}).waitFor();
  if(width===390)await page.getByRole('button',{name:'Open navigation',exact:true}).click();
  await page.evaluate(()=>document.addEventListener('click',e=>window.cardEntryStart=e.timeStamp,{once:true,capture:true}));
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Integrations',exact:true}).click();
  const clicked=await paint()-await page.evaluate(()=>window.cardEntryStart);
  assert.ok(direct<1000&&clicked>=0&&clicked<1000);
  assert.deepEqual(await cards.locator('h2').allTextContents(),['Shopify','Toki / Loyalty','Recharge','Klaviyo']);
  await page.getByLabel('Sales channel',{exact:true}).selectOption('amazon');
  await page.waitForURL(/channel=amazon/);
  await page.getByRole('heading',{name:'Amazon',exact:true}).waitFor();
  assert.deepEqual(await cards.locator('h2').allTextContents(),['Amazon']);
  await page.getByRole('link',{name:'Amazon settings',exact:true}).click();
  await page.getByLabel('Community storefront URL',{exact:true}).waitFor();
  await page.goto(origin+'/brand/resources/community?channel=dtc');
  assert.equal(await page.locator('[data-platform]').count(),6);
  for(const platform of ['Instagram','X','TikTok'])assert.equal(await page.getByRole('button',{name:platform,exact:true}).count(),1);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  console.log(`${width}px Shopify saved connection direct ${Math.round(direct)}ms / sidebar ${Math.round(clicked)}ms`);
  await context.close();
 }}finally{await browser.close();}
});
