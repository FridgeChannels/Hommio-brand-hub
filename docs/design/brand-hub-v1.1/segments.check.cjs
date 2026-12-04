const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const vm = require('node:vm');
const route = '/brand/resources/segments';
const pages = new Map(), actions = new Map(), values = new Map();
const Hub = {
  ctx:{path:route,query:new URLSearchParams()}, channel:()=>'dtc',connected:()=>true,
  get:(key,fallback)=>values.has(key)?values.get(key):fallback,set:(key,value)=>values.set(key,value),
  page:(key,fn)=>pages.set(key,fn),action:(key,fn)=>actions.set(key,fn),afterRender:()=>{},
  head:({title,desc,actions})=>title+desc+actions,link:(label,path)=>label+path,classicLink:(label,path)=>label+path,
  mockTag:()=> 'mockdata',button:(label)=>label,listFooter:()=>'',h:String,badge:String,render:()=>{},toast:()=>{},
  rewardTools:{seed:()=>[{id:'RWD-001',name:'Morning ritual',source:'Shopify'},{id:'RWD-002',name:'Free standard shipping',source:'Shopify'},
    {id:'pending',name:'Pending promotion',source:'Shopify',status:'Draft'},{id:'wrong',name:'Amazon checkout',source:'Amazon'}]}
};
const file=path.join(__dirname,'segments.js');
if(fs.existsSync(file))vm.runInNewContext(fs.readFileSync(file,'utf8'),{window:{Hub},URL,URLSearchParams,document:{baseURI:'file:///index.html'}});
assert.ok(pages.has(route),'A native segment coupon allocation page must be registered.');
const view=()=>pages.get(route)(route,Hub.ctx.query);
assert.match(view(),/Repeat buyers/);
assert.match(view(),/Morning ritual/);
assert.doesNotMatch(view(),/\/segment-config/);
assert.doesNotMatch(view(),/Pending promotion|Amazon checkout/);
actions.get('seg-package')({value:'all'});
assert.match(view(),/All shoppers/);
assert.doesNotMatch(view(),/Repeat buyers/);
console.log('DTC package modes, eligible coupons and live segment configuration entry passed.');
if(process.argv.includes('--browser')) browser().catch(err=>{console.error(err);process.exitCode=1;});
async function browser(){
  const {chromium}=require('playwright'), browser=await chromium.launch();
  const entry=process.env.HUB_SEGMENT_ORIGIN||pathToFileURL(path.join(__dirname,'index.html')).href+'#';
  try{
    const context=await browser.newContext(),page=await context.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(entry+route);
    const row=name=>page.locator('[data-seg-row]').filter({has:page.getByText(name,{exact:true})});
    const repeat=row('Repeat buyers');
    const field=page.getByRole('combobox',{name:'Sample package'});
    await repeat.locator('summary').click();
    await repeat.getByRole('searchbox',{name:'Find coupons'}).fill('shipping');
    const shipping=repeat.getByRole('checkbox',{name:/Free standard shipping/});
    await shipping.check();
    assert.equal(await repeat.getByRole('checkbox',{name:/Morning ritual/}).isVisible(),false);
    await repeat.getByRole('radio').check();
    await page.getByRole('button',{name:'Save allocation'}).click();
    await page.reload();
    assert.ok(await repeat.getByRole('radio').isChecked());
    assert.match(await repeat.locator('summary').innerText(),/2 coupons/);
    await field.selectOption('all');
    const all=row('All shoppers');
    assert.equal(await page.getByRole('radio').count(),0);
    await all.locator('summary').click();
    await all.getByRole('button',{name:'Clear selection'}).click();
    await page.getByRole('button',{name:'Save allocation'}).click();
    await page.reload();
    assert.match(await all.locator('summary').innerText(),/Select coupons/);
    await field.selectOption('klaviyo');
    assert.match(await repeat.locator('summary').innerText(),/2 coupons/);
    await page.getByRole('searchbox',{name:'Find an audience'}).fill('new');
    assert.equal(await repeat.isVisible(),false);
    await page.goto(entry+route+'?access=view');
    await page.reload();
    assert.ok(await page.getByRole('button',{name:'Save allocation'}).isDisabled());
    assert.equal(await page.getByRole('link',{name:'Open segment configuration in Admin'}).count(),0);
    await page.goto(entry+route);await page.reload();
    await page.getByRole('button',{name:'Refresh'}).click();
    await page.setViewportSize({width:390,height:844});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const times=[];
    for(const direct of [true,false]){
      const fresh=await browser.newContext(), tab=await fresh.newPage();
      let start;
      if(direct){start=Date.now();await tab.goto(entry+route);}
      else{await tab.goto(entry+'/brand/resources/rewards');const link=tab.locator('a[href*="resources/segments"]').first();await link.waitFor();start=Date.now();await link.click();}
      await tab.locator('[data-seg-row]').filter({hasText:'Repeat buyers'}).locator('summary').waitFor({state:'visible'});
      await tab.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      times.push(Date.now()-start);await fresh.close();
    }
    console.log('Audience coupon binding first open / click: '+times.join(' / ')+' ms.');assert.ok(times.every(ms=>ms<1000));
    console.log('Browser passed filtering, multi-select, default, save/reload, clear, package isolation, view-only and mobile checks.');
  }finally{await browser.close();}
}
