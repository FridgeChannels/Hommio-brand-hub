const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const fs=require('node:fs');
const origin='http://127.0.0.1:4180';
const path='/brand/settings/for-you';
const options=['Berry','Citrus'].map((title,i)=>({title,id:'gid://shopify/Collection/'+(i+1)}));
const account={authUser:{id:'qa'},customer:{nickname:'Orchard',id:71},access:{role:'Admin',canWriteConfig:true}};
async function setup(t){
  const browser=await chromium.launch({channel:'chrome'});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1280,height:800}});
  await page.context().grantPermissions(["local-network-access"],{origin});
  page.setDefaultTimeout(3000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.stack));
  t.after(()=>assert.deepEqual(errors,[]));
  const html=fs.readFileSync('docs/design/brand-hub-v1.1/index.html','utf8')
    .replace('<!-- first business read -->',()=>'<script>'+fs.readFileSync('docs/design/brand-hub-v1.1/first-resource-read.js','utf8')+'</script>').replace('<head>','<head><base href="/brand-ui-assets/"><meta name="hommio-consumer-origin" content="http://127.0.0.1:5173"><script type="application/json" id="brand-account">'+JSON.stringify(account)+'</script>');
  await page.route(origin+'/brand/**',r=>r.fulfill({contentType:'text/html',body:html}));
  const state={writes:[],saved:options[0].id,tracking:false,coverage:"partial",impressions:null};
  await page.route(origin+'/api/**',r=>{
    const req=r.request(),url=new URL(req.url()),q=url.searchParams;
    const send=json=>r.fulfill({json});
    const products=id=>[{title:id===options[0].id?'Berry box':'Citrus box',id:'e87bbc7b-59bd-4664-aee1-649440efaffa',imageUrl:origin+'/brand-ui-assets/hommio.png',price:'$12.00'}];
    switch(url.pathname){
      case '/api/auth/me':return send(account);
      case '/api/brand/identity':return send({brand:{brandName:'Orchard'}});
      case '/api/admin/for-you':
        if(req.method()==='POST'){state.writes.push(req.postDataJSON());state.saved=req.postDataJSON().collectionId}
        if(q.has('previewCollection'))return send({products:products(q.get('previewCollection'))});
        return send({connected:true,selectedId:state.saved,revision:null,collections:options,options});
      case '/api/admin/profile-preview':return send({session:'PREVIEW-HUB-'+crypto.randomUUID().toUpperCase(),at:new Date().toISOString(),expiresAt:Date.now()+300000,published:{home:{brand:'Orchard',channel:'dtc',banners:[],products:products(state.saved)},placements:[]}});
      case '/api/admin/recipes':return send({recipes:[]});
      case '/api/admin/dashboard-metrics':return send({registeredEvents:{open_card:true,product_impression:true,recommendation_click:true},recipeEngagement:{tracking:state.tracking,rows:[]},productTracking:{coverage:state.coverage,quickClicks:1},readings:[{key:'active_household',display:'3'},{key:'product_impressions',state:'no_activity',display:state.impressions},{key:'recommendation_clicks',display:'1'}]});
      default:return send({});
    }
  });
  return {page,state,main:page.locator('main'),nav:page.locator('#sidebar')};
}
async function layout(page){
  for(const [width,zoom] of [[689,1],[1150,1.5],[1366,1],[1920,1]]){
    await page.setViewportSize({width,height:800});
    assert.ok(await page.evaluate(z=>{document.documentElement.style.zoom=z;return document.documentElement.scrollWidth<=innerWidth+1},zoom),String(width));
  }
}
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true});
const link=(scope,name)=>scope.getByRole('link',{name,exact:true});
test('More previews a draft without publishing, guards navigation and saves once',async t=>{
 const {page,main,state,nav}=await setup(t);
 await page.goto(origin+path);
 const select=main.getByRole('combobox',{name:'Product list'});
 await select.selectOption(options[1].id);
 assert.equal(state.writes.length,0);
 await main.getByText('Citrus box',{exact:true}).waitFor();
 await layout(page);
 await link(nav,'Analytics').click();
 await btn(page,'Stay').click();
 await btn(main,'Discard').click();
 assert.equal(await select.inputValue(),options[0].id);
 await select.selectOption(options[1].id);
 await main.getByText('Citrus box',{exact:true}).waitFor();
 await main.getByText('Preview',{exact:true}).click();
 await page.frameLocator('iframe[title="Consumer For You"]').getByText('Citrus box',{exact:true}).waitFor({timeout:10000});
 assert.equal(state.writes.length,0);
 await link(nav,'More Orchard').click();
 await btn(main,'Save changes').click();
 await main.getByText('Saved.').waitFor();
 assert.equal(state.writes.length,1);
 await page.reload(); await select.waitFor();assert.equal(await select.inputValue(),options[1].id);
});
test('Recipe retains over-limit text and blocks all save paths',async t=>{
 const {page,main,nav}=await setup(t);
 await page.goto(origin+'/brand/resources/recipes/new');
 const box=main.getByRole('textbox',{name:'Description',exact:true});
 await box.fill('x'.repeat(321));
 assert.equal((await box.inputValue()).length,321);
 await main.getByText('71 characters over the limit.').waitFor();
 await main.getByText('321 / 250',{exact:true}).waitFor();
 for(const id of ['save','publish'])assert.ok(await page.locator('#recipe-'+id).isDisabled());
 await layout(page);
 await link(nav,'Analytics').click();
 assert.ok(await btn(page.locator('#overlay'),'Save').isDisabled());
 await btn(page,'Stay').click();
 await box.fill('🥤'.repeat(250));await main.getByText('250 / 250',{exact:true}).waitFor();
 assert.ok(await page.locator('#recipe-save').isEnabled());
});
test('Analytics keeps detection internal and displays only supported business metrics',async t=>{
 const {page,main,state,nav}=await setup(t);
 await page.goto(origin+'/brand/analytics');
 const panel=main.getByRole('region',{name:'Recipe engagement'}).first();
 await panel.waitFor();
 const impressions=main.locator('[data-analyse-metric="product_impressions"] strong').first();
 const clicks=main.locator('[data-analyse-metric="recommendation_clicks"]').first();
 assert.equal(await link(nav,'Tracking').count(),0);
 assert.doesNotMatch(await main.innerText(),/tracking|partial data|quick click|Contact support|confirmed impression/i);
 assert.equal(await impressions.innerText(),'—');
 assert.match(await clicks.innerText(),/CTR —/);
 assert.equal(await clicks.locator('strong').innerText(),'1');
 assert.equal(await panel.locator('strong').first().innerText(),'—');
 await layout(page);
 for(const [coverage,display,expected] of [['unavailable',null,'—'],['active',null,'0'],['partial','2','2'],['active','2','2']]){
   state.coverage=coverage;
   state.impressions=display;
   state.tracking=true;
   await page.reload();
   await panel.waitFor();
   assert.equal(await impressions.innerText(),expected);
   assert.match(await clicks.innerText(),coverage==='active' && display ? /50% recommendation CTR/ : /CTR —/);
   assert.doesNotMatch(await main.innerText(),/tracking|partial data|quick click|confirmed impression/i);
   assert.equal(await panel.locator('strong').first().innerText(),'0');
 }
});
test('Tracking bookmarks return to Analytics without preloading a diagnostic report',async t=>{
  const {page,main,nav}=await setup(t);
  const checks=[];
  page.on('request',req=>{if(new URL(req.url()).searchParams.get('scope')==='tracking')checks.push(req.url())});
  await page.goto(origin+'/brand/settings/activity-tracking');
  assert.equal(new URL(page.url()).pathname,'/brand/analytics');
  await main.getByText('Recipe engagement',{exact:true}).first().waitFor();
  await link(nav,'More Orchard').click();
  await main.getByRole('combobox',{name:'Product list'}).waitFor();
  await link(nav,'Analytics').click();
  await main.getByText('Recipe engagement',{exact:true}).first().waitFor();
  assert.equal(await link(nav,'Tracking').count(),0);
  assert.deepEqual(checks,[]);
});
