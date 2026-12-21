// Run from Brand Hub. Uses the registered-card UI and real local APIs.
// --try opens a separate offline demo browser on the human trial card.
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const manual = process.argv.includes('--try');
const follow = process.argv.includes('--verify-store');
const sn = manual ? 'DEMO-P0A-TRY' : 'DEMO-P0A-QA';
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
 page.on('response',res=>{
   const req=res.request(),u=new URL(req.url());
   if(req.method()==='POST'&&u.origin===origin&&u.pathname.includes('/api/consumer/'))
    out.writes.push({path:u.pathname.split(sn).pop(),http:res.status(),name:req.postDataJSON()?.name??undefined});
 });
 async function step(name,run){
   if(follow && !/^(Banner|Open vanilla|Cart|Buy now)/.test(name))return;
   try{out.steps.push({name,result:await run()??'ok'});}
   catch(e){out.steps.push({name,error:e.message.split('\n').slice(0,3).join(' '),visible:(await page.locator('body').innerText()).replace(/LOCAL-DEMO-\d+/g,'[demo code]').slice(0,550)});}
   fs.writeFileSync(path.join(__dirname,follow?'p0a-demo-store.json':'p0a-demo-actions.json'),JSON.stringify(out,null,2)+'\n');
 }
 const button=name=>page.getByRole('button',{name});
 const go=async tail=>{await page.goto(card+tail,{waitUntil:'domcontentloaded'});};
 try {
 await step('Banner and selected product rail rendered',async()=>{
   await go('');await page.getByRole('link',{name:/Explore vanilla/}).waitFor();
   await page.getByText('Cocoa Oat Bites',{exact:true}).waitFor();
   const media=page.locator('.rec-photo img').first();await media.waitFor();await media.evaluate(i=>i.decode());
   return {banner:'Vanilla launch',products:['Vanilla Oat Bites','Cocoa Oat Bites'],bannerImageDecoded:true};
 });
 await step('Open vanilla via Banner',async()=>{await page.getByRole('link',{name:/Explore vanilla/}).click();await page.waitForURL('**/store?banner=*');return page.url().split(sn)[1];});
 const panel=page.frameLocator('iframe[title="Shopify product"]');
 const cart=page.getByRole('dialog',{name:'Your cart'});
 await step('Cart add, increase, decrease, checkout target, remove',async()=>{
   await hydrateDisplay();await panel.getByRole('button',{name:'Add to cart'}).click();
   const line=async()=>JSON.parse(await page.evaluate(()=>sessionStorage.getItem(Object.keys(sessionStorage).find(k=>k.startsWith('hommio.cart.v1'))))||'[]').map(({quantity,variant})=>({quantity,variant}));
   const add=await line();await cart.getByRole('button',{name:/Increase quantity/}).click();const increase=await line();
   const checkout=await cart.getByRole('link',{name:'Checkout'}).getAttribute('href');assert.match(checkout,/901711:2/);
   const [checkoutPage]=await Promise.all([page.waitForEvent('popup'),cart.getByRole('link',{name:'Checkout'}).click()]);
   await checkoutPage.close();
   await cart.getByRole('button',{name:/Decrease quantity/}).click();const decrease=await line();
   await cart.getByRole('button',{name:/Remove/}).click();const remove=await line();assert.deepEqual(remove,[]);await cart.getByRole('button',{name:'Continue shopping'}).click();
   return {add,increase,decrease,remove,checkoutClicked:true,merchantNetwork:'blocked'};
 });
 await step('Buy now with merchant network blocked',async()=>{
   const panel=page.frameLocator('iframe[title="Shopify product"]');
   await hydrateDisplay();
   const receipt=page.waitForResponse(r=>r.request().method()==='POST' && r.url().endsWith('/events') && r.request().postDataJSON()?.name==='purchase_cta_click');
   await panel.locator('button.buy').click();
   assert.equal((await receipt).status(),200);
   return 'purchase CTA received by local HOMMIO; merchant traffic blocked';
 });
 await step('Open cocoa via For You product rail',async()=>{await go('');await page.getByRole('link',{name:/Cocoa Oat Bites/}).click();await page.waitForURL('**/store?product=*');return page.url().split(sn)[1];});
 await step('Community filter, save and linked product',async()=>{
   await go('/community');await button('Instagram').click();await button(/Save post: Pantry vanilla tips/).click();
   await page.getByText('Post saved',{exact:true}).waitFor();await page.getByRole('link',{name:'Shop Vanilla Oat Bites'}).click();
   return {notice:'Post saved',destination:page.url().split(sn)[1]};
 });
 await step('Recipe open, visible for six seconds, ingredients submitted',async()=>{
   await go('/shopping/recipes');await button(/Vanilla overnight oats/).click();
   await button('Add ingredients to list').waitFor();await page.waitForTimeout(6100);
   await button('Add ingredients to list').click();await button('Add 2 items to list').click();
   await page.getByRole('checkbox',{name:'Rolled oats purchased'}).waitFor();return ['Rolled oats','Vanilla'];
 });
 await step('Survey entry from locked offer, real answer and points',async()=>{
   await go('/coupons?tab=earn');await button(/Get coupon.*Pantry 10% voucher/).click();
   await button(/Pick a pantry flavor/).click();await page.getByLabel('Vanilla',{exact:true}).check();await button('Submit answers').click();
   await page.getByText(/Survey submitted/).first().waitFor();return 'Vanilla submitted';
 });
 await step('Claim unlocked offer and see wallet ticket',async()=>{
   await go('/coupons?tab=earn');await button(/Get coupon.*Pantry 10% voucher/).click();await button('Claim coupon').click();
   await page.getByText(/LOCAL-DEMO-\d+/).first().waitFor();
   return 'issued demo code visible';
 });
 await page.waitForTimeout(600);
 } finally {await browser.close();fs.writeFileSync(path.join(__dirname,follow?'p0a-demo-store.json':'p0a-demo-actions.json'),JSON.stringify(out,null,2)+'\n');}
 console.log(out.steps.map(x=>[x.name,x.error??x.result]));
 if(out.steps.some(s=>s.error))process.exitCode=1;
})().catch(e=>{console.error(e.message);process.exitCode=1;});
