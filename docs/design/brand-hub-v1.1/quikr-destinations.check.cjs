const {test} = require('node:test');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {pathToFileURL} = require('node:url');
const origin = process.env.BRAND_HUB_PREVIEW_URL;
const locationFor = route => origin ? origin + route : pathToFileURL(resolve(__dirname,'index.html')).href + '#' + route;
const route = '/brand/resources/quikr';
const groups = ['Find products','Find offers','Manage subscription','Track an order','Order support'];

const liveUrl = 'http://127.0.0.1:4180'+route+'?channel=dtc';
async function serveLiveFixture(page) {
  const html=readFileSync(resolve(__dirname,'index.html'),'utf8').replace('<head>','<head><base href="/brand-ui-assets/">');
  await page.route(url=>url.origin===new URL(liveUrl).origin&&url.pathname===route,
    request=>request.fulfill({contentType:'text/html',body:html}));
}
const modal = page => page.getByRole('dialog',{name:'Edit request configuration'});
const group = (page,name) => page.getByRole('rowgroup',{name,exact:true});
const destination = page => modal(page).getByRole('textbox',{name:'Destination URL',exact:true});
const save = page => modal(page).getByRole('button',{name:'Save changes',exact:true});
async function assertCapability(page,name) {
  const editor=modal(page);
  assert.equal(await editor.getByRole('textbox',{name:'Capability',exact:true}).count(),0);
  assert.equal(await editor.getByRole('term').innerText(),'Capability');
  assert.equal(await editor.getByRole('definition').innerText(),name);
}

const edit = (page,name) => group(page,name).getByRole('button',{name:'Edit',exact:true});

test('Hosted Quikr reads existing values and only saves supported fields through the shortcut API', async () => {
  const browser=await chromium.launch();
  try {
    const page=await browser.newPage({viewport:{width:809,height:749}});
    page.setDefaultTimeout(3500);
    let canWriteConfig=true, attempts=0, reads=0;
    await serveLiveFixture(page);
    let shortcuts=[{id:'tracking',label:'Track my order',url:'https://shop.example/track',cardUrl:null},
      {id:'subscription',label:'My subscription',url:null},{id:'support',label:'Order help',url:null}];
    await page.route('**/api/auth/me?*',route=>route.fulfill({json:{customer:{id:824,nickname:'Test brand'},access:{canWriteConfig}}}));
    await page.route('**/api/admin/products?*',route=>route.fulfill({json:{products:[]}}));
    await page.route('**/api/admin/quikr?*', async route=>{
      if(route.request().method()==='GET'){
        if(++reads===1){
          await new Promise(resolve=>setTimeout(resolve,600));
          return route.fulfill({status:503,json:{error:'Quikr is temporarily unavailable.'}});
        }
        return route.fulfill({json:{shortcuts}});
      }
      const body=route.request().postDataJSON();
      assert.deepEqual(Object.keys(body).sort(),['action','channel','id','label','url']);
      assert.equal(body.action,'save-shortcut');
      assert.equal(body.channel,'dtc');
      if(++attempts===1)return route.fulfill({status:503,json:{error:'Could not save this shortcut.'}});
      shortcuts=shortcuts.map(row=>row.id===body.id?{...row,url:body.url||null,cardUrl:body.url||null}:row);
      return route.fulfill({json:{shortcuts}});
    });
    const tracking=group(page,'Track an order');
    await page.goto(liveUrl,{waitUntil:'domcontentloaded'});
    await page.locator('.qk-skeleton').first().waitFor();
    assert.equal(await tracking.getByRole('button',{name:'Edit',exact:true}).count(),0);
    await page.getByRole('alert').getByText('Quikr is temporarily unavailable.').waitFor();
    await page.getByRole('button',{name:'Retry',exact:true}).click();
    await tracking.getByText('https://shop.example/track',{exact:true}).waitFor();
    await tracking.getByText('Brand override',{exact:true}).waitFor();
    await tracking.getByText('Unavailable on the card',{exact:true}).waitFor();
    await group(page,'Find products').getByText('No products in this channel.').waitFor();
    assert.equal(await group(page,'Find products').getByRole('button').count(),0);
    assert.equal(await group(page,'Find offers').getByRole('button',{name:'Edit',exact:true}).count(),2);
    assert.equal(await page.getByRole('button',{name:'Edit',exact:true}).count(),5);
    await edit(page,'Track an order').press('Enter');
    assert.equal(await page.getByRole('dialog').getByRole('heading').innerText(),'Edit request configuration');
    assert.equal(await page.getByRole('dialog').getByRole('button',{name:/save changes/i}).innerText(),'Save changes');
    const url=destination(page);
    await url.waitFor();
    await assertCapability(page,'Track an order');
    const keyword=modal(page).getByRole('textbox',{name:'Keywords',exact:true});
    assert.equal(await keyword.evaluate(el=>el===document.activeElement),true);
    assert.equal(await save(page).isDisabled(),true);
    for(const value of ['http://shop.example/track','//external.example','javascript:alert(1)']){
      await url.fill(value);
      await save(page).click();
      assert.equal(await url.getAttribute('aria-invalid'),'true');
    }
    assert.equal(attempts,0);
    await url.fill('https://shop.example/orders');
    await save(page).click();
    await modal(page).getByRole('alert').getByText('Could not save this shortcut.').waitFor();
    assert.equal(await url.inputValue(),'https://shop.example/orders');
    await save(page).click();
    await tracking.getByRole('link',{name:'https://shop.example/orders',exact:true}).waitFor();
    await page.getByRole('status').filter({hasText:'Quikr settings saved'}).waitFor();
    assert.equal(await edit(page,'Track an order').evaluate(el=>el===document.activeElement),true);
    await page.reload();
    await tracking.getByText('https://shop.example/orders',{exact:true}).waitFor();
    await edit(page,'Track an order').click();
    await modal(page).getByRole('button',{name:'Remove brand link'}).click();
    const clear=page.getByRole('dialog',{name:'Remove brand link?'});
    await clear.getByRole('button',{name:'Remove',exact:true}).click();
    await tracking.getByText('Needs link',{exact:true}).waitFor();
    canWriteConfig=false;
    await page.goto(liveUrl+'&edit=tracking');
    await tracking.getByText('Needs link',{exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Edit',exact:true}).count(),0);
    assert.equal(await page.getByRole('dialog').count(),0);
    assert.equal(attempts,3);
  } finally {
    await browser.close();
  }
});

test('official discovery follows distinct public service links and leaves ambiguous destinations empty', async () => {
  const {discoverDestinations} = await import('./quikr-discovery.mjs');
  const site = 'https://brand.example';
  const pages = {
    '/':'<a href="/portal">Manage subscription</a><a href="/status">Track my order</a><a href="/returns">Returns &amp; refunds</a>',
    '/returns':'<p>Contact support at help@brand.example for returns.</p>'
  };
  const read = async url => ({url, html:pages[url.pathname]});
  assert.deepEqual(await discoverDestinations(site,read),{
    subscription:site+'/portal', tracking:site+'/status', support:'mailto:help@brand.example'
  });
  pages['/'] += '<a href="https://elsewhere.example/track">Track order</a><a href="/other">Track order</a>';
  assert.equal((await discoverDestinations(site,read)).tracking,'');
});

test('request configurations preserve per-route keywords, validate overrides and restore the default',async()=>{
  const browser=await chromium.launch();
  try {
    const page=await browser.newPage({viewport:{width:809,height:900}});
    page.setDefaultTimeout(3500);
    await page.goto(locationFor(route));
    for(const name of groups) await group(page,name).waitFor();
    assert.deepEqual(await page.getByRole('columnheader').allTextContents(),['Capability','Keywords','Destination Link','Action']);
    const offers=group(page,'Find offers');
    const earn=offers.getByRole('row').filter({hasText:'Available offers'});
    const wallet=offers.getByRole('row').filter({hasText:'My coupons'});
    const openEarn=()=>earn.getByRole('button',{name:'Edit'}).click();
    await openEarn();
    const keyword=modal(page).getByRole('textbox',{name:'Keywords',exact:true});
    const add=async value=>{await keyword.fill(value);await keyword.press('Enter');};
    await assertCapability(page,'Find offers');
    assert.equal(await destination(page).inputValue(),'/me?tab=earn');
    assert.deepEqual(await Promise.all([
      destination(page).isEditable(),
      modal(page).getByRole('button',{name:/^(Override|Use Hommio Default|Reset to default)$/}).count(),
    ]),[true,0]);
    await add('   ');
    await modal(page).getByText('Enter a keyword.',{exact:true}).waitFor();
    await add(' WALLET ');
    await modal(page).getByText('This keyword is already configured.',{exact:true}).waitFor();
    await add('   优惠 券   ');
    await add('LOYALTY bonus');
    await add(' loyalty BONUS ');
    await modal(page).getByText('This keyword is already configured.',{exact:true}).waitFor();
    await save(page).click();
    await modal(page).getByText('This keyword is already configured.',{exact:true}).waitFor();
    await keyword.fill('');
    assert.equal(await modal(page).getByRole('textbox',{name:'Destination name',exact:true}).count(),0);
    for(const value of ['http://example.com','//example.com','/\\example.com','https://name:secret@example.com','javascript:alert(1)']){
      await destination(page).fill(value);
      await save(page).click();
      assert.equal(await destination(page).getAttribute('aria-invalid'),'true');
    }
    await destination(page).fill('/earn-more?program=members');
    await save(page).click();
    await offers.getByRole('link',{name:'/earn-more?program=members',exact:true}).waitFor();
    await page.reload();
    const edited=earn;
    await edited.getByText('优惠 券',{exact:true}).waitFor();
    await edited.getByText('LOYALTY bonus',{exact:true}).waitFor();
    await edited.getByText('Brand override',{exact:true}).waitFor();
    await wallet.getByRole('link',{name:'/me',exact:true}).waitFor();
    await edited.getByRole('button',{name:'Edit'}).click();
    await add('not saved');
    await page.keyboard.press('Escape');
    const discard=page.getByRole('dialog',{name:'You have unsaved changes. Discard them?'});
    await discard.getByRole('button',{name:'Keep editing'}).click();
    await modal(page).getByRole('button',{name:'Remove not saved',exact:true}).waitFor();
    await modal(page).getByRole('button',{name:'Cancel',exact:true}).click();
    await discard.getByRole('button',{name:'Discard changes'}).click();
    assert.equal(await offers.getByText('not saved',{exact:true}).count(),0);
    await edited.getByRole('button',{name:'Edit'}).click();
    assert.equal(await destination(page).inputValue(),'/earn-more?program=members');
    assert.equal(await modal(page).getByRole('button',{name:/^(Override|Use Hommio Default|Reset to default)$/}).count(),0);
    await destination(page).fill('');
    const chips=modal(page).getByRole('button',{name:/^Remove /});
    while(await chips.count()) await chips.first().click();
    await save(page).click();
    await earn.getByRole('link',{name:'/me?tab=earn',exact:true}).waitFor();
    await earn.getByText('No keywords configured',{exact:true}).waitFor();
    await earn.getByText('Hommio default',{exact:true}).waitFor();
    await page.reload();
    await earn.getByText('No keywords configured',{exact:true}).waitFor();
    await page.getByLabel('Sales channel').selectOption('amazon');
    await offers.getByText('Offers are unavailable in this channel.').waitFor();
  } finally {await browser.close();}
});

test('a missing destination can gain an HTTPS link and preview changes stay in their brand and channel',async()=>{
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage();
    await page.goto(locationFor(route));
    const support=group(page,'Order support');
    await support.getByText('Needs link',{exact:true}).waitFor();
    await edit(page,'Order support').click();
    await destination(page).fill('https://fieldwork.example/service');
    await save(page).click();
    await support.getByRole('link',{name:'https://fieldwork.example/service',exact:true}).waitFor();
    await page.getByLabel('Sales channel').selectOption('amazon');
    await support.getByText('Needs link',{exact:true}).waitFor();
    await page.getByLabel('Sales channel').selectOption('dtc');
    await support.getByText('https://fieldwork.example/service',{exact:true}).waitFor();
    await page.evaluate(()=>{Hub.set('identity',{id:'different-brand',website:'https://empty.example'});Hub.render();});
    await group(page,'Find products').getByText('No products in this channel.',{exact:true}).waitFor();
    await support.getByText('Needs link',{exact:true}).waitFor();
  }finally{await browser.close();}
});

test('desktop widths show product name and effective URL within one second on direct and sidebar entry',async()=>{
  const browser=await chromium.launch();
  try {
    for(const [width,mosh] of [[809,false],[1440,false],[1920,true],[768,true]]){
      const page=await browser.newPage({viewport:{width,height:900}});
      if(mosh) await page.addInitScript(()=>localStorage.setItem('hommio.brand.v11.identity',JSON.stringify({name:'Mosh',website:'https://moshlife.com/'})));
      const name=mosh?'Peanut Butter Cup':'Daybreak blend';
      const target=mosh?/moshlife\.com\/products\/peanut-butter-cup/:/fieldwork\.example\/products\/daybreak-blend/;
      const product=group(page,'Find products');
      const visible=async()=>{
        await product.getByRole('strong').filter({hasText:new RegExp('^'+name+'$')}).waitFor({timeout:1800});
        await product.getByRole('link',{name:target}).waitFor({timeout:1800});
        return page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));
      };
      await page.goto(locationFor(route),{waitUntil:'commit'});
      const direct=await visible();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.goto(locationFor('/brand/resources/products'));
      await page.evaluate(()=>document.addEventListener('click',()=>{window.startQuikr=performance.now();},{once:true,capture:true}));
      await page.locator('#nav-resources').getByRole('link',{name:'Quikr',exact:true}).click();
      const switched=await visible()-await page.evaluate(()=>window.startQuikr);
      console.log(width+'px · '+(origin||'offline')+' · '+name+' and URL · direct '+Math.round(direct)+' ms · sidebar '+Math.round(switched)+' ms');
      assert.ok(direct<1000 && switched<1000);
      if(width===768){
        await page.evaluate(()=>{document.querySelector('main').style.zoom='1.5';});
        const table=page.getByRole('region',{name:'Quikr request routing'});
        assert.equal(await table.evaluate(el=>el.scrollWidth>el.clientWidth),true);
        await edit(page,'Track an order').scrollIntoViewIfNeeded();
        await edit(page,'Track an order').click();
        await modal(page).getByRole('button',{name:'Cancel',exact:true}).click();
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      }
      await page.close();
    }
  } finally {await browser.close();}
});

test('Hosted Quikr keeps saved service URLs in the first screen with a populated product catalog',async()=>{
  const browser=await chromium.launch();
  try {
    const page=await browser.newPage({viewport:{width:1280,height:850}});
    await serveLiveFixture(page);
    const products=Array.from({length:6},(_,index)=>({id:String(index),title:'Product '+index,url:'https://shop.example/products/'+index}));
    await page.route('**/api/auth/me?*',route=>route.fulfill({json:{customer:{id:824,nickname:'Test brand'},access:{canWriteConfig:true}}}));
    await page.route('**/api/admin/products?*',route=>route.fulfill({json:{products}}));
    await page.route('**/api/admin/quikr?*',route=>route.fulfill({json:{shortcuts:[
      {id:'tracking',label:'Track my order',url:'https://shop.example/track',cardUrl:'https://shop.example/track'},
      {id:'subscription',label:'My subscription',url:null},{id:'support',label:'Order help',url:null},
    ]}}));
    await page.goto(liveUrl);
    const tracking=group(page,'Track an order').getByRole('link',{name:'https://shop.example/track'});
    await tracking.waitFor();
    assert.ok(await tracking.evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
    const productGroup=group(page,'Find products');
    await productGroup.getByRole('link',{name:'https://shop.example/products/0',exact:true}).waitFor();
    assert.equal(await productGroup.getByRole('link',{name:'https://shop.example/products/5',exact:true}).count(),0);
    await productGroup.getByText('5 more products',{exact:true}).click();
    const lastProduct=productGroup.getByRole('row').filter({hasText:'Product 5'});
    await lastProduct.getByRole('link',{name:'https://shop.example/products/5',exact:true}).waitFor();
    await lastProduct.getByRole('button',{name:'Edit',exact:true}).click();
    await assertCapability(page,'Find products');
    assert.equal(await destination(page).inputValue(),'https://shop.example/products/5');
    await modal(page).getByRole('button',{name:'Cancel',exact:true}).click();
    assert.equal(await lastProduct.getByRole('button',{name:'Edit',exact:true}).evaluate(el=>el===document.activeElement),true);
  }finally{await browser.close();}
});

test('a newer default stays separate from the saved override until the brand resets it',async()=>{
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage();
    await page.goto(locationFor(route));
    await page.evaluate(()=>{
      Hub.set('identity',{name:'Mosh',website:'https://moshlife.com/'});
      Hub.set('quikr.discovered.moshlife.com',{updated:Date.now(),links:{tracking:'https://moshlife.com/old-track'}});
      Hub.set('quikr.settings.moshlife.com',{tracking:{keywords:'parcel status, delivery',url:'https://moshlife.com/custom-track'}});
      Hub.render();
    });
    const tracking=group(page,'Track an order');
    await tracking.getByRole('link',{name:'https://moshlife.com/custom-track',exact:true}).waitFor();
    await page.evaluate(()=>{
      Hub.set('quikr.discovered.moshlife.com',{updated:Date.now(),links:{tracking:'https://moshlife.com/new-track'}});
      Hub.render();
    });
    await tracking.getByRole('link',{name:'https://moshlife.com/custom-track',exact:true}).waitFor();
    await edit(page,'Track an order').click();
    await destination(page).fill('');
    await save(page).click();
    await tracking.getByRole('link',{name:'https://moshlife.com/new-track',exact:true}).waitFor();
    await tracking.getByText('parcel status',{exact:true}).waitFor();
    await tracking.getByText('delivery',{exact:true}).waitFor();
  }finally{await browser.close();}
});

test('formal page edits each offers route with fixed capabilities, validates, saves and restores browser drafts',async()=>{
  const browser=await chromium.launch();
  try {
    const page=await browser.newPage({viewport:{width:1280,height:850}});
    page.setDefaultTimeout(3500);
    let customerId=824, canWriteConfig=true, posts=0;
    await serveLiveFixture(page);
    await page.route('**/api/auth/me?*',route=>route.fulfill({json:{customer:{id:customerId,nickname:'QA Brand'},access:{canWriteConfig}}}));
    await page.route('**/api/admin/products?*',route=>route.fulfill({json:{products:[]}}));
    await page.route('**/api/admin/quikr?*',route=>{
      if(route.request().method()==='POST') posts++;
      return route.fulfill({json:{shortcuts:[
        {id:'tracking',label:'Track my order',url:'https://shop.example/track',cardUrl:'https://shop.example/track'},
        {id:'subscription',label:'My subscription',url:null},{id:'support',label:'Order help',url:null},
      ]}});
    });
    await page.goto(liveUrl);
    const offers=group(page,'Find offers');
    const wallet=offers.getByRole('row').filter({hasText:'My coupons'});
    const earn=offers.getByRole('row').filter({hasText:'Available offers'});
    const walletEdit=wallet.getByRole('button',{name:'Edit',exact:true});
    await wallet.getByText('/me',{exact:true}).waitFor();
    await earn.getByText('/me?tab=earn',{exact:true}).waitFor();
    assert.equal(await offers.getByText('Opens on the registered DTC card',{exact:true}).count(),0);
    assert.equal(await wallet.getByRole('link',{name:'/me',exact:true}).count(),0);
    await walletEdit.click();
    const configuration=modal(page);
    await assertCapability(page,'Find offers');
    assert.equal(await destination(page).isEditable(),true);
    const keyword=configuration.getByRole('textbox',{name:'Keywords',exact:true});
    const add=async value=>{await keyword.fill(value);await keyword.press('Enter');};
    await add('  优惠券  ');
    await add(' Check my coupons ');
    await add('CHECK MY COUPONS');
    await configuration.getByText('This keyword is already configured.').waitFor();
    await keyword.fill('');
    await configuration.getByText('Save as a browser draft',{exact:false}).waitFor();
    await save(page).click();
    await wallet.getByText('Check my coupons',{exact:true}).waitFor();
    await wallet.getByText('Browser draft',{exact:true}).waitFor();
    await wallet.getByText('Hommio default',{exact:true}).waitFor();
    assert.equal(await earn.getByText('Check my coupons',{exact:true}).count(),0);

    await earn.getByRole('button',{name:'Edit',exact:true}).click();
    await add('check my coupons');
    await configuration.getByText('This keyword is already configured.').waitFor();
    await keyword.fill('');
    await add('earn points');
    assert.equal(await configuration.getByRole('button',{name:/^(Override|Use Hommio Default|Reset to default)$/}).count(),0);
    assert.equal(await configuration.getByRole('textbox',{name:'Destination name',exact:true}).count(),0);
    await destination(page).fill('javascript:alert(1)');
    await save(page).click();
    assert.equal(await destination(page).getAttribute('aria-invalid'),'true');
    await destination(page).fill('/me?tab=members');
    await save(page).click();
    const member=earn;
    await member.getByText('Brand override',{exact:true}).waitFor();
    await member.getByText('Browser draft',{exact:true}).waitFor();
    await page.reload();
    await member.getByText('/me?tab=members',{exact:true}).waitFor();
    assert.equal(await member.getByRole('link',{name:'/me?tab=members',exact:true}).count(),0);
    await member.getByRole('button',{name:'Edit',exact:true}).click();
    await destination(page).fill('/me?tab=earn');
    await configuration.getByRole('button',{name:'Remove earn points',exact:true}).click();
    await save(page).click();
    await earn.getByText('No keywords configured',{exact:true}).waitFor();
    await earn.getByText('/me?tab=earn',{exact:true}).waitFor();
    assert.equal(posts,0);

    await page.getByLabel('Sales channel').selectOption('amazon');
    await offers.waitFor({state:'detached'});
    await page.getByLabel('Sales channel').selectOption('dtc');
    await wallet.getByText('优惠券',{exact:true}).waitFor();
    customerId=825;
    await page.reload();
    await walletEdit.waitFor();
    await wallet.getByText('No keywords configured',{exact:true}).waitFor();
    canWriteConfig=false;
    await page.goto(liveUrl+'&edit=wallet');
    await wallet.getByText('No keywords configured',{exact:true}).waitFor();
    assert.equal(await walletEdit.count(),0);
    assert.equal(await configuration.count(),0);
  }finally{await browser.close();}
});

test('a formal browser draft preserves input on storage failure and keeps a mixed edit unpublished',async()=>{
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:809,height:800}});
    let requests=0;
    await serveLiveFixture(page);
    await page.addInitScript(()=>{
      const set=Storage.prototype.setItem;
      Storage.prototype.setItem=function(name,value){
        if(window.blockQuikrDraft && name.includes('quikr.request-drafts.')) throw new Error('Storage blocked');
        return set.call(this,name,value);
      };
    });
    await page.route('**/api/auth/me?*',route=>route.fulfill({json:{customer:{id:824,nickname:'QA Brand'},access:{canWriteConfig:true}}}));
    await page.route('**/api/admin/products?*',route=>route.fulfill({json:{products:[]}}));
    await page.route('**/api/admin/quikr?*',route=>{
      if(route.request().method()==='POST') requests++;
      return route.fulfill({json:{shortcuts:[
        {id:'tracking',label:'Track my order',url:'https://shop.example/track',cardUrl:'https://shop.example/track'},
        {id:'subscription',label:'My subscription',url:null},{id:'support',label:'Order help',url:null},
      ]}});
    });
    await page.goto(liveUrl);
    const tracking=group(page,'Track an order');
    await edit(page,'Track an order').click();
    const keyword=modal(page).getByRole('textbox',{name:'Keywords',exact:true});
    await keyword.fill('包裹到哪儿了');
    await keyword.press('Enter');
    await destination(page).fill('https://shop.example/updated-track');
    await page.evaluate(()=>{window.blockQuikrDraft=true;});
    await save(page).click();
    await modal(page).getByRole('alert').getByText('Could not save these changes in this browser. Please try again.').waitFor();
    await modal(page).getByRole('button',{name:'Remove 包裹到哪儿了',exact:true}).waitFor();
    assert.equal(await destination(page).inputValue(),'https://shop.example/updated-track');
    await page.evaluate(()=>{window.blockQuikrDraft=false;});
    await save(page).click();
    await tracking.getByRole('link',{name:'https://shop.example/updated-track',exact:true}).waitFor();
    await tracking.getByText('Published link https://shop.example/track',{exact:true}).waitFor();
    assert.equal(requests,0);
    await edit(page,'Track an order').click();
    assert.deepEqual(await Promise.all([
      modal(page).getByRole('textbox',{name:'Destination name',exact:true}).count(),
      modal(page).getByRole('button',{name:'Discard link draft',exact:true}).count(),
      modal(page).getByRole('button',{name:'Remove brand link',exact:true}).count(),
    ]),[0,0,0]);
    await destination(page).fill('');
    await modal(page).getByText('Saving clears the draft URL.',{exact:true}).waitFor();
    await save(page).click();
    await tracking.getByRole('link',{name:'https://shop.example/track',exact:true}).waitFor();
    await tracking.getByText('包裹到哪儿了',{exact:true}).waitFor();
    assert.equal(requests,0);

    await page.evaluate(()=>{
      Hub.set('quikr.request-drafts.824.brand-admin',{
        subscription:{keywords:['订阅'],destination:{name:'Existing custom name',url:'https://shop.example/draft'}},
      });
      Hub.render();
    });
    const subscription=group(page,'Manage subscription');
    await edit(page,'Manage subscription').click();
    await destination(page).fill('https://shop.example/new-draft');
    await save(page).click();
    await subscription.getByText('Existing custom name',{exact:true}).waitFor();
    await subscription.getByRole('link',{name:'https://shop.example/new-draft',exact:true}).waitFor();
    await edit(page,'Manage subscription').click();
    await destination(page).fill('');
    await save(page).click();
    await subscription.getByText('Needs link',{exact:true}).waitFor();
    await subscription.getByText('订阅',{exact:true}).waitFor();
    assert.equal(requests,0);
  }finally{await browser.close();}
});
