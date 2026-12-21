// Run after building the consumer app with VITE_HOMMIO_P0A_ENABLED=1.
// Every request is served from the release bundle or the isolated card fixture.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const fs=require('node:fs');
const path=require('node:path');
const dist=path.resolve(__dirname,'../../../HommioUserExperience/dist');
const origin='https://card.test', sn='PILOT-BROWSER-CHECK', base=origin+'/p/'+sn;
const scope=randomUUID()+'.1';
const offers=['A','B'].map(title=>({id:randomUUID(),title,available:true,threshold:100}));
const products=['A','B','C','D'].map(title=>({id:randomUUID(),title,url:'https://shop.example/products/'+title,imageUrl:'/media/mosh/lemon-poster.webp'}));
const identity={sn,brand:'QA',channel:'dtc',outboundPolicy:1,appearance:null};
async function setup(browser,enabled=true){
  const ctx=await browser.newContext({viewport:{width:390,height:844},hasTouch:true});
  const events=[];
  await ctx.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname.includes('/api/')){
      const part=url.pathname.split(sn)[1];
      if(part==='/observation' && req.method()==='POST')events.push(req.postDataJSON());
      const data=part==='/observation'?{enabled,...(enabled&&{browserScope:scope})}:part==='/records'?{...identity,coupons:[],points:0,offers}:
        {...identity,coupons:[],products,banners:[{title:'QA',imageUrl:'/media/mosh/lemon-poster.webp'}]};
      return route.fulfill({json:data});
    }
    const src=path.join(dist,url.pathname.startsWith('/p/')?'index.html':url.pathname.slice(1));
    if(!fs.existsSync(src))return route.fulfill({status:404,body:''});
    return route.fulfill({path:src});
  });
  return {ctx,events,page:await ctx.newPage()};
}
async function waitFor(predicate){
  for(let i=0;i<120;i++){if(predicate())return;await new Promise(r=>setTimeout(r,100))}
  assert.ok(predicate(),'expected browser observation was missing');
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});try{
   const a=await setup(browser),b=await setup(browser);
   for(const c of [a,b]){
     await c.page.goto(base);await waitFor(()=>c.events.some(e=>e.name==='surface_open'));
   }
   const first=a.events[0].properties.browser;
   assert.match(first,/^[0-9a-f-]{36}$/);assert.notEqual(first,b.events[0].properties.browser);
   const visit=a.events[0].properties.visit;
   await a.page.reload();await waitFor(()=>a.events.some(e=>e.properties.visit!==visit));
   assert.equal(a.events.at(-1).properties.browser,first);
   const rail=a.page.locator('.product-rail');await rail.scrollIntoViewIfNeeded();
   const box=await rail.boundingBox();assert.ok(box);
   const touch=await a.ctx.newCDPSession(a.page);
   const y=box.y+Math.min(40,box.height/2);
   await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:box.x+box.width*.8,y}]});
   for(let i=1;i<=8;i++)await touch.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:box.x+box.width*(.8-.06*i),y}]});
   await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   await waitFor(()=>a.events.some(e=>e.name==='product_rail_scroll'));
   assert.equal(a.page.url(),base);assert.equal(a.events.filter(e=>e.name==='recommendation_click'||e.name==='product_detail').length,0);
   await a.page.goto(base+'/coupons?tab=earn');
   await waitFor(()=>a.events.some(e=>e.name==='coupon_list_open'));
   for(const o of offers){
     await a.page.locator('[data-offer-id="'+o.id+'"]').scrollIntoViewIfNeeded();
     await waitFor(()=>a.events.some(e=>e.name==='coupon_visible'&&e.properties.ref===o.id));
   }
   assert.equal(a.events.filter(e=>e.name==='coupon_visible').length,2);
   assert.equal(a.events.filter(e=>e.name==='coupon_open'||e.name==='coupon_claim_acknowledged').length,0);
   await a.page.evaluate(()=>localStorage.clear());await a.page.goto(base);
   await waitFor(()=>a.events.some(e=>e.properties.browser!==first));
   const off=await setup(browser,false);await off.page.goto(base);await off.page.locator('.product-rail').waitFor();
   assert.equal(await off.page.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('hommio.observation.browser.'))),false);
   assert.equal(off.events.length,0);
   console.log('PASS two browser stores, reload, storage reset, disabled capture, touch rail without product open, two coupon impressions without detail or claim');
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
