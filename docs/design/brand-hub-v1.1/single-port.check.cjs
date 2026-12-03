const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const origin=process.env.HUB_PREVIEW_ORIGIN||'http://127.0.0.1:4180';
test('One local origin serves the existing preview and complete authenticated backend',async()=>{
 const health=await fetch(origin+'/health');
 assert.equal(health.status,200,'4180 must serve the backend health endpoint');
 assert.deepEqual(await health.json(),{status:'ok'});
 for(const endpoint of ['/api/auth/me','/api/admin/community?view=live&channel=dtc']){
  assert.equal((await fetch(origin+endpoint)).status,401,endpoint+' retains authentication');
 }
 const post=await fetch(origin+'/api/admin/community?view=live&channel=dtc',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'set-sync',sync:true})});
 assert.equal(post.status,401,'POST reaches the protected backend instead of preview-only 405');
 const foreign=await fetch(origin+'/api/auth/login',{method:'POST',headers:{Origin:'https://foreign.example','Content-Type':'application/json'},body:'{}'});
 assert.equal(foreign.status,403,'Preview login keeps its same-origin guard');
 for(const endpoint of ['/login','/brand-ui-assets/hub.js','/brand-ui-assets/community-amazon.js'])assert.equal((await fetch(origin+endpoint)).status,200,endpoint);
 const page=await fetch(origin+'/brand/resources/community?channel=amazon');
 assert.match(await page.text(),/<base href="\/">/,'Current preview is preserved');
 assert.equal(await (await fetch(origin+'/community-amazon.js')).text(),fs.readFileSync(path.join(__dirname,'community-amazon.js'),'utf8'));
});

test('Unified local origin preserves DTC and Amazon Community and Integrations',async()=>{
 const {chromium}=require('playwright'),browser=await chromium.launch();
 try{for(const width of [1161,390]){
  const context=await browser.newContext({viewport:{width,height:960}}),page=await context.newPage();page.setDefaultTimeout(4000);
  await page.goto(origin+'/brand/settings/integrations?channel=dtc');
  assert.deepEqual(await page.locator('[data-provider-card] h2').allTextContents(),['Shopify','Toki / Loyalty','Recharge','Klaviyo']);
  await page.goto(origin+'/brand/resources/community?channel=dtc');
  assert.equal(await page.locator('[data-platform]').count(),6);
  await page.getByRole('button',{name:'Instagram',exact:true}).click();
  await page.getByLabel('Keywords',{exact:true}).fill('coffee');
  await page.getByRole('button',{name:'Start Discovery',exact:true}).click();
  await page.getByRole('heading',{name:'Your content is ready.',exact:true}).waitFor();
  await page.getByRole('link',{name:'View Content Library',exact:true}).click();
  assert.ok(await page.locator('[data-community-card]').count()>0);
  await page.getByLabel('Sales channel',{exact:true}).selectOption('amazon');
  await page.waitForURL(/channel=amazon/);await page.locator('[data-review-rating]').first().waitFor();
  await page.getByRole('link',{name:'Discovery',exact:true}).click();
  await page.getByRole('heading',{name:'Sample reviews are ready.',exact:true}).waitFor();
  assert.equal(await page.locator('[data-platform]').count(),1);
  assert.equal(await page.locator('[data-amazon-total]').innerText(),'8');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await context.close();
 }}finally{await browser.close();}
});
