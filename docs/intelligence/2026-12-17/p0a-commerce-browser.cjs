// Run from Brand Hub. Uses the registered-card UI and real local APIs.
// --try opens a separate offline demo browser on the human trial card.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const manual = process.argv.includes('--try');
const follow = process.argv.includes('--verify-store');
const sn = manual ? 'DEMO-P0A-TRY' : process.argv.includes('--purpose') ? 'DEMO-P0A-COMMERCE' : 'DEMO-P0A-QA';
const origin = 'http://127.0.0.1:5173';
const card = origin + '/p/' + sn;
const uxMedia = path.join(__dirname,'../../../../HommioUserExperience/public/media');
const request = 'https://cdn.shopify.com/storefront/web-components.js';
// Only renders the remote provider's product fields. All click handlers, cart,
// purchase-intent requests, events, wallet and survey handling remain in HOMMIO.
const provider = function renderProviderFields() {

function renderDemoProduct() {
  const product = document.querySelector('shopify-context');
  if (!product || product.dataset.demoReady) return;
  product.dataset.demoReady = 'yes';
  product.append(product.querySelector('template').content.cloneNode(true));
  const cocoa = product.getAttribute('handle') === 'cocoa-oat-bites';
  product.querySelector('h1 shopify-data').textContent = cocoa ? 'Cocoa Oat Bites' : 'Vanilla Oat Bites';
  product.querySelector('[shopify-loading-placeholder]')?.remove();
  const buy = product.querySelector('.buy');
  Object.assign(buy.dataset, { variantId:'gid://shopify/ProductVariant/' + (cocoa?'901722':'901711'), variantTitle:'Single', amount:cocoa?'11.00':'12.50', currency:'USD' });
}
renderDemoProduct();
};
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:!manual});
 const ctx=await browser.newContext({viewport:{width:420,height:860},serviceWorkers:'block'});
 const out={sn,started:new Date().toISOString(),provider:'Local display-only fixture for external media and Shopify product fields',steps:[],writes:[]};
 await ctx.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.origin===origin)return route.continue();
   if(u.href===request)return route.fulfill({contentType:'text/javascript',body:''});
   if(u.origin==='https://media.demo-pantry.invalid' && ['/vanilla.webp','/vanilla-oat-bites.webp','/cocoa-oat-bites.webp'].includes(u.pathname))
     return route.fulfill({contentType:'image/webp',path:path.join(uxMedia,u.pathname.startsWith('/cocoa')?'chocolate.webp':'mosh/blueberry-bar.webp')});
   return route.abort();
 });
 const page=await ctx.newPage();
 async function hydrateDisplay(){
   const product=page.frameLocator('iframe[title="Shopify product"]').locator('shopify-context[handle]');
   await product.waitFor({state:'attached',timeout:4500});
   await new Promise(done=>setTimeout(done,200));
   await product.evaluate(provider);
 }
 page.on('frameattached',()=>{void hydrateDisplay().catch(()=>{});});
 if(manual){
   await page.setContent('<html lang="zh"><title>HOMMIO 本机试卡</title><main><h1>Demo Pantry 本机试卡</h1><p>图片与商品规格来自本机演示素材。点击后进入登记卡，你做的操作会交给本机 HOMMIO 服务。</p><a href="'+card+'">打开我的演示卡</a></main></html>');
   console.log('Offline demo window ready. The trial card has not been opened.');
   await new Promise(resolve=>browser.on('disconnected',resolve));return;
 }
 page.setDefaultTimeout(5500);
 const writes=[];
 page.on('response',res=>{
   const req=res.request();
   if(req.method()==='POST' && req.url().endsWith('/events'))writes.push({...req.postDataJSON(),http:res.status()});
 });
 const vanilla='90170000-0000-4000-8000-000000000001';
 let startIndex=0;
 async function receipt(name,where){
   const until=Date.now()+5000;
   while(Date.now()<until){
     const row=writes.slice(startIndex).find(r=>r.name===name && r.properties.product_id===vanilla && Object.entries(where).every(([k,v])=>String(r.properties[k])===v));
     if(row){assert.equal(row.http,200);return row;}
     await page.waitForTimeout(75);
   }
   console.log('received',writes.map(x=>[x.name,x.http,x.properties.placement]));
   console.log('geometry',await page.locator('.rec-photo,.card-rail-product').evaluateAll(nodes=>Promise.all(nodes.map(el=>new Promise(resolve=>{
     const ob=new IntersectionObserver(([e])=>{ob.disconnect();resolve([el.className,e.intersectionRatio,e.isVisible,el.querySelector('img')?.naturalWidth])},{trackVisibility:true,delay:100});ob.observe(el);
   })))));
   throw Error('Missing '+name+' '+JSON.stringify(where));
 }
 try {
   if(process.argv.includes('--checkout')){
     await page.goto(card);
     await page.locator('.card-rail-product').filter({hasText:'Vanilla Oat Bites'}).click();
     await hydrateDisplay();
     await page.frameLocator('iframe').getByRole('button',{name:'Add to cart'}).click();
     const cart=page.getByRole('dialog',{name:'Your cart'});
     await cart.getByRole('button',{name:/Increase quantity/}).click();
     const checkout=cart.getByRole('link',{name:'Checkout'});
     await checkout.waitFor();
     assert.equal(writes.filter(e=>e.name==='checkout_started').length,0);
     const received=page.waitForResponse(r=>r.url().endsWith('/events') && r.request().postDataJSON()?.name==='checkout_started');
     await checkout.click();
     const response=await received, event=response.request().postDataJSON();
     assert.equal(response.status(),200);
     assert.deepEqual(event.properties,{line_count:'1',unit_count:'2'});
     assert.equal(writes.filter(e=>e.name==='order_paid').length,0);
     console.log(JSON.stringify({sn,id:event.id,name:event.name,properties:event.properties,http:response.status()}));
     return;
   }
   for(const placement of ['banner','product_list']){
     startIndex=writes.length;
     await page.goto(card);
     const target=placement==='banner'?page.locator('.rec-photo-link'):page.locator('.card-rail-product').filter({hasText:'Vanilla Oat Bites'});
     await target.scrollIntoViewIfNeeded();
     if(placement==='banner'){
       await page.evaluate(()=>{const el=document.createElement('div');el.id='coverage-occluder';Object.assign(el.style,{position:'fixed',inset:'0',background:'white',zIndex:'2147483647'});document.body.append(el)});
       await page.waitForTimeout(1450);
       assert.ok(!writes.slice(startIndex).some(r=>r.name==='product_impression'),'occluded product recorded');
       await page.locator('.rec-photo').evaluate(el=>el.style.opacity='0');
       await page.locator('#coverage-occluder').evaluate(el=>el.remove());
       await page.waitForTimeout(1350);
       assert.ok(!writes.slice(startIndex).some(r=>r.name==='product_impression'&&r.properties.placement==='banner'),'transparent banner recorded');
       await page.locator('.rec-photo').evaluate(el=>el.style.removeProperty('opacity'));
     }
     const exposure=await receipt('product_impression',{placement});
     await page.waitForTimeout(1200);
     assert.equal(writes.filter(r=>r.name==='product_impression'&&r.properties.slot===exposure.properties.slot&&r.properties.view_id===exposure.properties.view_id).length,1);
     await target.click();
     const click=await receipt('recommendation_click',{placement});
     assert.equal(click.properties.view_id,exposure.properties.view_id);
   }
   await hydrateDisplay();
   await page.frameLocator('iframe').getByRole('button',{name:'Add to cart'}).click();
   const cart=page.getByRole('dialog',{name:'Your cart'});
   await cart.getByRole('button',{name:/Increase quantity/}).click();
   await cart.getByRole('button',{name:/Decrease quantity/}).click();
   await cart.getByRole('button',{name:/Remove/}).click();
   for(const [name,after] of [['cart_add','1'],['cart_quantity_change','2'],['cart_quantity_change','1'],['cart_remove','0']])
     await receipt(name,{quantity_after:after});
   const events=writes.filter(r=>r.properties.product_id===vanilla).map(r=>({...r,properties:{...r.properties}}));
   const repeat=events.find(r=>r.name==='cart_remove');
   const {http,...body}=repeat;
   const replay=await ctx.request.post(origin+'/api/consumer/cards/'+sn+'/events',{data:body});assert.equal(replay.status(),200);
   events.forEach(r=>delete r.properties.slot);
   fs.writeFileSync(path.join(__dirname,process.argv.includes('--purpose')?'p0a-commerce-purpose-browser.json':process.argv.includes('--scope')?'p0a-commerce-store-browser.json':'p0a-commerce-browser.json'),JSON.stringify({card:sn,started:out.started,events,replayed:repeat.id},null,2)+'\n');
   console.log('PASS',events.length,'actual browser events and same-ID replay');
 }finally{await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
