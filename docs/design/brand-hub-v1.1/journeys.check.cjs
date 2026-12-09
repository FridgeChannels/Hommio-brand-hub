const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const path=require('node:path');
const start=pathToFileURL(path.resolve(__dirname,'index.html')).href;
test('Analytics home preserves browser history and the original menu destinations',async()=>{
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(3500);
  await page.goto(start);await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();
  const nav=page.getByRole('navigation',{name:'Main navigation'});
  const campaigns=nav.getByRole('button',{name:'Campaigns',exact:true});
  assert.equal(await campaigns.count(),1,'The shared sidebar uses the Campaigns label');
  const orders=nav.getByRole('button',{name:'Orders & Batches',exact:true});
  const batches=nav.getByRole('link',{name:'Batches',exact:true});
  await campaigns.click();
  assert.equal(await campaigns.getAttribute('aria-expanded'),'false');
  assert.equal(await batches.isVisible(),true);
  await orders.click();
  assert.equal(await orders.getAttribute('aria-expanded'),'false');
  assert.equal(await batches.isVisible(),false);
  await orders.click();
  await campaigns.click();
  assert.equal(await campaigns.getAttribute('aria-expanded'),'true');
  await nav.getByRole('link',{name:'Products',exact:true}).click();await page.goBack();
  await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();
  await nav.getByRole('link',{name:'Orders',exact:true}).click();
  await page.getByRole('link',{name:'Hommio Brand Hub Analytics',exact:true}).click();
  await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();
  await page.setViewportSize({width:390,height:844});
  for(const label of ['Batches','Banner','Survey']){
   await page.getByRole('button',{name:'Open navigation',exact:true}).click();
   await nav.getByRole('link',{name:label,exact:true}).click();
   assert.equal(await nav.getByRole('link',{name:label,exact:true}).getAttribute('aria-current'),'page');
   assert.equal(await page.getByRole('navigation',{name:'Breadcrumb'}).count(),0);
  }
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 }finally{await browser.close();}
});
test('Setup imports and brand identity return to Analytics with saved completion state',async()=>{
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(4500);
  for(const [resource,action] of [['products','Sync products'],['rewards','Import coupons']]){
   await page.goto(start+'#/brand/resources/'+resource+'?setup=1');
   await page.getByRole('button',{name:action,exact:true}).click();
   if(resource==='rewards'){
    await page.getByRole('link',{name:'Shopify',exact:true}).click();
    await page.getByRole('checkbox',{name:'Select Coffee club welcome',exact:true}).check();
   }else await page.getByRole('button',{name:'Review import',exact:true}).click();
   await page.getByRole('button',{name:'Confirm import',exact:true}).click();
   await page.getByRole('link',{name:'Back to Analytics',exact:true}).click();
   await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();
   assert.equal(await page.evaluate(key=>Hub.get('setup-'+key,false),resource),true);
  }
  await page.goto(start+'#/brand/settings/identity?setup=1');
  await page.getByRole('button',{name:'Save brand identity',exact:true}).click();
  await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();
  await page.reload();await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>Hub.get('setup-identity',false)),true);
 }finally{await browser.close();}
});
