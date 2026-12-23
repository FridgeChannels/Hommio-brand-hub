const {test} = require('node:test');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {resolve} = require('node:path');
const {readFileSync} = require('node:fs');
const {pathToFileURL} = require('node:url');
const origin = process.env.BRAND_HUB_PREVIEW_URL;
const locationFor = route => origin ? origin + route : pathToFileURL(resolve(__dirname,'index.html')).href + '#' + route;
const route = '/brand/resources/quikr';
const groups = ['Find products','Find offers','Manage subscription','Track an order','Order support'];

const liveUrl = 'http://127.0.0.1:4180'+route+'?channel=dtc';
async function mountHostedFixture(page,account) {
  const context=readFileSync(resolve(__dirname,'workspace-context.js'),'utf8');
  const firstRead=readFileSync(resolve(__dirname,'first-resource-read.js'),'utf8');
  const snapshot=account ? `<script id="brand-account" type="application/json">${JSON.stringify(account)}</script>` : '';
  const html=readFileSync(resolve(__dirname,'index.html'),'utf8')
    .replace('<head>','<head><base href="/brand-ui-assets/">')
    .replace('<script src="./workspace-context.js"></script>',()=>snapshot+`<script>${context}</script>`)
    .replace('<!-- first business read -->',()=>`<script>${firstRead}</script>`);
  await page.route('**/api/toki/settings*',r=>r.fulfill({json:{connected:false}}));
  await page.route('http://127.0.0.1:4180/brand/**',r=>r.request().resourceType()==='document'
    ? r.fulfill({contentType:'text/html; charset=utf-8',body:html})
    : r.fallback());
}
const modal = page => page.getByRole('dialog',{name:'Edit request configuration'});
const group = (page,name) => page.getByRole('rowgroup',{name,exact:true});
const destination = page => modal(page).getByRole('textbox',{name:'Destination URL',exact:true});
const save = page => modal(page).getByRole('button',{name:'Save',exact:true});
const acceptedLink = (route,url) => route.fulfill({json:{cardUrl:url+'?utm_source=qa',linkIssue:null}});
async function assertUserIntent(page,name) {
  const editor=modal(page);
  assert.equal(await editor.getByRole('textbox',{name:'User Intent',exact:true}).count(),0);
  assert.equal(await editor.getByRole('term').innerText(),'User Intent');
  assert.equal(await editor.getByRole('definition').innerText(),name);
}

const edit = (page,name) => group(page,name).getByRole('button',{name:'Edit',exact:true});
const addLink = row => row.getByRole('button',{name:'Add link',exact:true});

test('Quikr keeps missing service links in the table alongside Shopify guidance and respects write access',async()=>{
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:865,height:745}});
    page.setDefaultTimeout(3500);
    await mountHostedFixture(page);
    let canWriteConfig=true;
    await page.route('**/api/auth/me?*',r=>r.fulfill({json:{customer:{id:824},access:{canWriteConfig}}}));
    await page.route('**/api/admin/setup-status?*',r=>r.fulfill({json:{channel:'dtc',store:'connected',products:false}}));
    await page.route('**/api/admin/quikr?*',r=>r.fulfill({json:{shortcuts:[
      {id:'support',label:'Order help',url:null},{id:'tracking',label:'Track my order',url:'https://shop.example/track'}
    ],links:[]}}));
    await page.goto(liveUrl);
    const support=group(page,'Order support');
    await page.locator('main .hub-guidance').getByRole('link',{name:'Sync products'}).waitFor();
    await support.getByText('Needs link',{exact:true}).waitFor();
    assert.equal(await addLink(support).count(),1);
    await support.getByRole('button',{name:'Needs link'}).hover();
    const tooltip=page.getByRole('tooltip');
    assert.match(await tooltip.innerText(),/Order support/);
    assert.ok(await tooltip.evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
    await addLink(support).click();
    await assertUserIntent(page,'Order support');
    await modal(page).getByRole('button',{name:'Cancel',exact:true}).click();
    assert.ok(await addLink(support).evaluate(el=>el===document.activeElement));
    canWriteConfig=false;
    await page.reload();
    await support.getByText('Needs link',{exact:true}).waitFor();
    await support.getByRole('note').focus();
    assert.match(await tooltip.innerText(),/No page is linked to “Order support”/);
    assert.equal(await addLink(page).count(),0);
    assert.equal(await page.getByRole('button',{name:'Edit',exact:true}).count(),0);
  }finally{await browser.close();}
});

test('Hosted Quikr reads existing values and only saves supported fields through the shortcut API', async () => {
  const browser=await chromium.launch(process.env.BRAND_HUB_TEST_CHROME ? {channel:'chrome'} : {});
  try {
    const page=await browser.newPage({viewport:{width:809,height:749}});
    page.setDefaultTimeout(3500);
    let canWriteConfig=true, attempts=0, reads=0;
    let shortcuts=[{id:'tracking',label:'Track my order',url:'https://shop.example/track',cardUrl:null},
      {id:'subscription',label:'My subscription',url:null},{id:'support',label:'Order help',url:null}];
    await mountHostedFixture(page);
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
      if(body.action==='validate-link')return acceptedLink(route,body.url);
      assert.deepEqual(Object.keys(body).sort(),['action','channel','id','label','url']);
      assert.equal(body.action,'save-shortcut');
      assert.equal(body.channel,'dtc');
      if(++attempts===1)return route.fulfill({status:503,json:{error:'Could not save this shortcut.'}});
      shortcuts=shortcuts.map(row=>row.id===body.id?{...row,label:body.label,url:body.url||null,cardUrl:body.url||null}:row);
      return route.fulfill({json:{shortcuts}});
    });
    const tracking=group(page,'Track an order');
    await page.goto(liveUrl,{waitUntil:'domcontentloaded'});
    await page.locator('.qk-skeleton').first().waitFor();
    assert.equal(await tracking.getByRole('cell').count(),4);
    assert.equal(await tracking.getByRole('button',{name:'Edit',exact:true}).count(),0);
    await page.getByRole('alert').getByText('Quikr is temporarily unavailable.').waitFor();
    assert.equal(await tracking.getByText('Configuration unavailable.',{exact:true}).getAttribute('colspan'),'4');
    await page.getByRole('button',{name:'Retry',exact:true}).click();
    await tracking.getByText('https://shop.example/track',{exact:true}).waitFor();
    assert.equal(await tracking.getByRole('cell').first().innerText(),'Track my order');
    assert.equal(await tracking.getByRole('cell').nth(2).getByText('Track my order',{exact:true}).count(),0);
    await tracking.getByText('Brand override',{exact:true}).waitFor();
    await tracking.getByText('Unavailable on the card',{exact:true}).waitFor();
    assert.equal(await group(page,'Find products').count(),0);
    assert.equal(await group(page,'Find offers').count(),0);
    assert.equal(await edit(page,'Track an order').count(),1);
    for(const name of ['Manage subscription','Order support']) {
      assert.equal(await addLink(group(page,name)).count(),1);
    }
    await edit(page,'Track an order').press('Enter');
    assert.equal(await page.getByRole('dialog').getByRole('heading').innerText(),'Edit request configuration');
    assert.equal(await save(page).count(),1);
    const url=destination(page);
    await url.waitFor();
    await assertUserIntent(page,'Track an order');
    const keyword=modal(page).getByRole('textbox',{name:'Keywords',exact:true});
    assert.equal(await keyword.evaluate(el=>el===document.activeElement),true);
    assert.equal(await save(page).isDisabled(),true);
    for(const value of ['http://shop.example/track','//external.example','javascript:alert(1)']){
      await url.fill(value);
      await url.press('Tab');
      assert.equal(await url.getAttribute('aria-invalid'),'true');
      assert.equal(await save(page).isDisabled(),true);
    }
    assert.equal(attempts,0);
    await modal(page).getByRole('textbox',{name:'Destination name',exact:true}).fill('Track my parcel');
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
    assert.equal(await tracking.getByRole('cell').first().innerText(),'Track my parcel');
    await edit(page,'Track an order').click();
    await modal(page).getByRole('button',{name:'Remove brand link'}).click();
    const clear=page.getByRole('dialog',{name:'Remove brand link?'});
    await clear.getByRole('button',{name:'Remove',exact:true}).click();
    await tracking.getByText('Needs link',{exact:true}).waitFor();
    await addLink(tracking).waitFor();
    canWriteConfig=false;
    await page.goto(liveUrl+'&edit=tracking');
    await tracking.getByText('Needs link',{exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Edit',exact:true}).count(),0);
    assert.equal(await addLink(page).count(),0);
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
  const browser=await chromium.launch(process.env.BRAND_HUB_TEST_CHROME ? {channel:'chrome'} : {});
  try {
    const page=await browser.newPage({viewport:{width:809,height:900}});
    page.setDefaultTimeout(3500);
    await page.goto(locationFor(route));
    for(const name of groups) await group(page,name).waitFor();
    assert.deepEqual(await page.getByRole('columnheader').allTextContents(),['User Intent','Destination Name','Keywords','Destination Link','Action']);
    const offers=group(page,'Find offers');
    const earn=offers.getByRole('row').filter({hasText:'Available offers'});
    const wallet=offers.getByRole('row').filter({hasText:'My coupons'});
    const openEarn=()=>earn.getByRole('button',{name:'Edit'}).click();
    await openEarn();
    const keyword=modal(page).getByRole('textbox',{name:'Keywords',exact:true});
    const add=async value=>{await keyword.fill(value);await keyword.press('Enter');};
    await assertUserIntent(page,'Find offers');
    assert.equal(await destination(page).inputValue(),'/me?tab=earn');
    assert.equal(await destination(page).getAttribute('readonly'),'');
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
    await modal(page).getByRole('button',{name:'Override',exact:true}).click();
    const name=modal(page).getByRole('textbox',{name:'Destination name',exact:true});
    await name.fill('Member deals');
    for(const value of ['http://example.com','//example.com','/\\example.com','https://name:secret@example.com','javascript:alert(1)']){
      await destination(page).fill(value);
      await save(page).click();
      assert.equal(await destination(page).getAttribute('aria-invalid'),'true');
    }
    await destination(page).fill('/earn-more?program=members');
    await save(page).click();
    await offers.getByRole('link',{name:'/earn-more?program=members',exact:true}).waitFor();
    await page.reload();
    const edited=offers.getByRole('row').filter({hasText:'Member deals'});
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
    await modal(page).getByRole('button',{name:'Reset to default'}).click();
    const reset=page.getByRole('dialog',{name:'Reset destination to Hommio default?'});
    await reset.getByRole('button',{name:'Cancel',exact:true}).click();
    assert.equal(await destination(page).inputValue(),'/earn-more?program=members');
    await modal(page).getByRole('button',{name:'Reset to default'}).click();
    await reset.getByRole('button',{name:'Reset',exact:true}).click();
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
  const browser=await chromium.launch(process.env.BRAND_HUB_TEST_CHROME ? {channel:'chrome'} : {});
  try{
    const page=await browser.newPage();
    await page.goto(locationFor(route));
    const support=group(page,'Order support');
    await support.getByText('Needs link',{exact:true}).waitFor();
    await addLink(support).click();
    await destination(page).fill('https://fieldwork.example/service');
    await save(page).click();
    await support.getByRole('link',{name:'https://fieldwork.example/service',exact:true}).waitFor();
    await page.getByLabel('Sales channel').selectOption('amazon');
    await support.getByText('Needs link',{exact:true}).waitFor();
    await page.getByLabel('Sales channel').selectOption('dtc');
    await support.getByText('https://fieldwork.example/service',{exact:true}).waitFor();
    await page.evaluate(()=>{Hub.set('identity',{id:'different-brand'});Hub.set('shopify-url','https://empty.example');Hub.render();});
    await group(page,'Find products').getByText('No products in this channel.',{exact:true}).waitFor();
    await support.getByText('Needs link',{exact:true}).waitFor();
  }finally{await browser.close();}
});

test('desktop widths show product name and effective URL within one second on direct and sidebar entry',async()=>{
  const browser=await chromium.launch(process.env.BRAND_HUB_TEST_CHROME ? {channel:'chrome'} : {});
  try {
    for(const [width,mosh] of [[809,false],[1440,false],[1920,true],[768,true]]){
      const page=await browser.newPage({viewport:{width,height:900}});
      if(mosh) await page.addInitScript(()=>{
        localStorage.setItem('hommio.brand.v11.identity',JSON.stringify({name:'Mosh'}));
        localStorage.setItem('hommio.brand.v11.shopify-url',JSON.stringify('https://moshlife.com/'));
      });
      const name=mosh?'Peanut Butter Cup':'Daybreak blend';
      const target=mosh?/moshlife\.com\/products\/peanut-butter-cup/:/fieldwork\.example\/products\/daybreak-blend/;
      const product=group(page,'Find products');
      const visible=async()=>{
        await product.getByRole('cell',{name,exact:true}).waitFor({timeout:1800});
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

test('Hosted Quikr keeps saved service URLs in the first screen with several brand links',async()=>{
  const browser=await chromium.launch(process.env.BRAND_HUB_TEST_CHROME ? {channel:'chrome'} : {});
  try {
    const page=await browser.newPage({viewport:{width:1280,height:850}});
    await page.addInitScript(()=>{
      let started=0;
      let recorded=false;
      new MutationObserver(()=>{
        const link=document.querySelector('[aria-label="Track an order"] a.qk-url');
        if(recorded || !link?.getClientRects().length) return;
        recorded=true;
        requestAnimationFrame(()=>requestAnimationFrame(()=>{window.quikrPaintMs=performance.now()-started;}));
      }).observe(document,{childList:true,subtree:true});
      document.addEventListener('click',event=>{
        if(!event.target.closest?.('#nav-resources a[href="/brand/resources/quikr"]')) return;
        started=performance.now();
        recorded=false;
        window.quikrPaintMs=null;
      },true);
    });
    const links=Array.from({length:6},(_,index)=>({id:String(index),title:'Brand action '+index,
      description:'Description for action '+index,url:'https://shop.example/actions/'+index}));
    await mountHostedFixture(page);
    await page.route('**/api/auth/me?*',route=>route.fulfill({json:{customer:{id:824,nickname:'Test brand'},access:{canWriteConfig:true}}}));
    await page.route('**/api/admin/products?*',route=>route.fulfill({json:{products:[]}}));
    await page.route('**/api/admin/quikr?*',route=>route.fulfill({json:{shortcuts:[
      {id:'tracking',label:'Track my order',url:'https://shop.example/track',cardUrl:'https://shop.example/track'},
      {id:'subscription',label:'My subscription',url:null},{id:'support',label:'Order help',url:null},
    ],links}}));
    const tracking=group(page,'Track an order').getByRole('link',{name:'https://shop.example/track'});
    async function visibleTime() {
      await tracking.waitFor();
      return (await page.waitForFunction(()=>typeof window.quikrPaintMs==='number' && window.quikrPaintMs)).jsonValue();
    }
    await page.goto('http://127.0.0.1:4180'+route,{waitUntil:'commit'});
    const direct=await visibleTime();
    assert.ok(await tracking.evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
    await page.locator('#nav-resources').getByRole('link',{name:'Products',exact:true}).click();
    await page.getByRole('heading',{name:'Products',exact:true}).waitFor();
    await page.locator('#nav-resources').getByRole('link',{name:'Quikr',exact:true}).click();
    const switched=await visibleTime();
    console.log('1280px · hosted fixture · saved tracking URL · direct '+Math.round(direct)+' ms · sidebar '+Math.round(switched)+' ms');
    assert.ok(direct<1000 && switched<1000);
    const lastLink=group(page,'Custom intents').getByRole('row').filter({
      has:page.getByRole('rowheader',{name:'Brand action 5',exact:true}),
    });
    await lastLink.getByRole('link',{name:'https://shop.example/actions/5',exact:true}).waitFor();
    const editLink=lastLink.getByRole('button',{name:'Edit',exact:true});
    await editLink.click();
    const editor=page.getByRole('dialog',{name:'Edit link',exact:true});
    assert.equal(await editor.getByRole('textbox',{name:'Description',exact:true}).inputValue(),'Description for action 5');
    await editor.getByRole('button',{name:'Cancel',exact:true}).click();
    assert.equal(await editLink.evaluate(el=>el===document.activeElement),true);
  }finally{await browser.close();}
});

test('a newer default stays separate from the saved override until the brand resets it',async()=>{
  const browser=await chromium.launch(process.env.BRAND_HUB_TEST_CHROME ? {channel:'chrome'} : {});
  try{
    const page=await browser.newPage();
    await page.goto(locationFor(route));
    await page.evaluate(()=>{
      Hub.set('identity',{name:'Mosh'});
      Hub.set('shopify-url','https://moshlife.com/');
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
    await modal(page).getByRole('button',{name:'Reset to default'}).click();
    await page.getByRole('dialog',{name:'Reset destination to Hommio default?'}).getByRole('button',{name:'Reset',exact:true}).click();
    await save(page).click();
    await tracking.getByRole('link',{name:'https://moshlife.com/new-track',exact:true}).waitFor();
    await tracking.getByText('parcel status',{exact:true}).waitFor();
    await tracking.getByText('delivery',{exact:true}).waitFor();
  }finally{await browser.close();}
});

test('formal brand links follow the current channel and respect read-only access',async()=>{
  const browser=await chromium.launch(process.env.BRAND_HUB_TEST_CHROME ? {channel:'chrome'} : {});
  try {
    const page=await browser.newPage();
    await mountHostedFixture(page);
    await page.route('**/api/auth/me?*',r=>r.fulfill({json:{customer:{id:824},access:{canWriteConfig:false}}}));
    await page.route('**/api/admin/quikr?*',r=>{
      const channel=new URL(r.request().url()).searchParams.get('channel');
      const title=channel==='amazon' ? 'Amazon brand link' : 'DTC brand link';
      return r.fulfill({json:{shortcuts:[],links:[{id:channel,title,description:'Find help',url:'https://brand.example/help'}]}});
    });
    await page.goto(liveUrl);
    const customIntents=group(page,'Custom intents');
    const dtc=customIntents.getByRole('rowheader',{name:'DTC brand link',exact:true});
    await dtc.waitFor();
    assert.equal(await edit(page,'Custom intents').count(),0);
    assert.equal(await page.getByRole('button',{name:'Add User Intent',exact:true}).count(),0);
    assert.equal(await group(page,'Subscription intents').getByRole('row').count(),9);
    assert.equal(await group(page,'Subscription intents').getByRole('button').count(),0);
    await page.getByLabel('Sales channel').selectOption('amazon');
    const amazon=customIntents.getByRole('rowheader',{name:'Amazon brand link',exact:true});
    await amazon.waitFor();
    assert.equal(await group(page,'Subscription intents').count(),0);
    assert.equal(await dtc.count(),0);
    for(const name of ['Find products','Find offers']) assert.equal(await group(page,name).count(),0);
    await page.getByLabel('Sales channel').selectOption('dtc');
    await dtc.waitFor();
    assert.equal(await amazon.count(),0);
  }finally{await browser.close();}
});

test('a formal service publishes its name address and keywords together and keeps failed edits',async()=>{
  const browser=await chromium.launch(process.env.BRAND_HUB_TEST_CHROME ? {channel:'chrome'} : {});
  try{
    const page=await browser.newPage({viewport:{width:809,height:800}});
    page.setDefaultTimeout(5500);
    let requests=0;
    let shortcut={id:'tracking',label:'Track my order',url:'https://shop.example/track',keywords:['where is my parcel']};
    await mountHostedFixture(page);
    await page.route('**/api/auth/me?*',r=>r.fulfill({json:{customer:{id:824},access:{canWriteConfig:true}}}));
    await page.route('**/api/admin/products?*',r=>r.fulfill({json:{products:[]}}));
    await page.route('**/api/admin/quikr?*',r=>{
      if(r.request().method()==='POST'){
        const form=r.request().postDataJSON();
        if(form.action==='validate-link')return acceptedLink(r,form.url);
        assert.deepEqual(form,{action:'save-shortcut',channel:'dtc',id:'tracking',
          label:'Order status',url:'https://shop.example/updated-track',keywords:['包裹到哪儿了']});
        if(++requests===1)return r.fulfill({status:503,json:{error:'Could not publish changes.'}});
        shortcut={...shortcut,label:form.label,url:form.url,keywords:form.keywords};
      }
      return r.fulfill({json:{shortcuts:[shortcut]}});
    });
    await page.goto(liveUrl);
    const tracking=group(page,'Track an order');
    await edit(page,'Track an order').click();
    const dialog=modal(page);
    const keyword=dialog.getByRole('textbox',{name:'Keywords',exact:true});
    const remove=dialog.getByRole('button',{name:'Remove where is my parcel',exact:true});
    const manage=dialog.getByText('Manage keywords',{exact:true});
    assert.equal(await remove.isVisible(),false);
    await manage.click();
    await remove.click();
    assert.equal(await manage.isVisible(),false);
    await keyword.fill('包裹到哪儿了');
    await keyword.press('Enter');
    await dialog.getByText('Keyword added.',{exact:true}).waitFor();
    await dialog.getByRole('textbox',{name:'Destination name'}).fill('Order status');
    await destination(page).fill('https://shop.example/updated-track');
    await save(page).click();
    await dialog.getByRole('alert').getByText('Could not publish changes.').waitFor();
    await manage.click();
    await dialog.getByRole('button',{name:'Remove 包裹到哪儿了',exact:true}).waitFor();
    assert.equal(await destination(page).inputValue(),'https://shop.example/updated-track');
    await save(page).click();
    await tracking.getByRole('link',{name:'https://shop.example/updated-track',exact:true}).waitFor();
    await page.reload();
    await tracking.getByText('包裹到哪儿了',{exact:true}).waitFor();
    await tracking.getByText('Order status',{exact:true}).waitFor();
    assert.equal(requests,2);
  }finally{await browser.close();}
});

test('Hosted Quikr creates and edits a custom link through the same table', async () => {
  const browser=await chromium.launch(process.env.BRAND_HUB_TEST_CHROME ? {channel:'chrome'} : {});
  try {
    const page=await browser.newPage({viewport:{width:1280,height:820}});
    page.setDefaultTimeout(5500);
    const shortcuts=[{id:'tracking',label:'Track my order',url:'https://shop.example/track'}];
    let links=[];
    await mountHostedFixture(page);
    await page.route('**/api/auth/me?*',r=>r.fulfill({json:{customer:{id:824},access:{canWriteConfig:true}}}));
    await page.route('**/api/admin/quikr?*',r=>{
      if(r.request().method()==='POST'){
        const p=r.request().postDataJSON();
        if(p.action==='validate-link')return acceptedLink(r,p.url);
        assert.equal(p.action,'save-link');
        assert.equal(p.channel,'dtc');
        assert.equal(p.create,links.length===0);
        if(links.length) assert.equal(p.id,links[0].id);
        links=[{id:p.id,title:p.title,description:p.description,url:p.url,cardUrl:p.url+'?utm_source=qa',
          keywords:p.keywords ?? links[0]?.keywords ?? []}];
      }
      return r.fulfill({json:{shortcuts,links}});
    });
    await page.goto(liveUrl);
    await page.getByRole('button',{name:'Add User Intent',exact:true}).click();
    let dialog=page.getByRole('dialog',{name:'Add Intent',exact:true});
    assert.equal(await dialog.getByRole('combobox').count(),0);
    assert.equal(await dialog.getByText('Capability',{exact:true}).count(),0);
    assert.equal(await dialog.getByText(/Prefills the name/).count(),0);
    assert.equal(await dialog.getByRole('textbox',{name:'Destination name'}).inputValue(),'');
    assert.equal(await dialog.getByRole('textbox',{name:'Destination URL'}).inputValue(),'');
    assert.equal(await dialog.getByRole('textbox',{name:'Description'}).getAttribute('aria-describedby'),'qk-description-help');
    await dialog.getByText(/helps Quikr’s AI match requests more accurately/).waitFor();
    await dialog.getByRole('textbox',{name:'Destination name'}).fill('Wholesale enquiries');
    await dialog.getByRole('textbox',{name:'Description'}).fill('Wholesale orders and bulk enquiries.');
    const keywords=dialog.getByRole('textbox',{name:'Keywords',exact:true});
    await keywords.fill('buy in bulk');
    await keywords.press('Enter');
    await dialog.getByRole('textbox',{name:'Destination URL'}).fill('https://shop.example/wholesale');
    await dialog.getByRole('button',{name:'Confirm',exact:true}).click();
    const customIntents=group(page,'Custom intents');
    const wholesale=customIntents.getByRole('row').filter({
      has:page.getByRole('rowheader',{name:'Wholesale enquiries',exact:true}),
    });
    await wholesale.getByText('buy in bulk',{exact:true}).waitFor();
    assert.equal(await wholesale.getByRole('cell').first().innerText(),'Wholesale enquiries');
    assert.deepEqual(links[0].keywords,['buy in bulk']);
    await page.reload();
    await wholesale.getByRole('button',{name:'Edit',exact:true}).click();
    dialog=page.getByRole('dialog',{name:'Edit link',exact:true});
    assert.equal(await dialog.getByRole('textbox',{name:'Description'}).inputValue(),'Wholesale orders and bulk enquiries.');
    await dialog.getByRole('button',{name:'Remove buy in bulk',exact:true}).click();
    await dialog.getByRole('textbox',{name:'Destination URL'}).fill('https://shop.example/bulk-orders');
    await dialog.getByRole('button',{name:'Confirm',exact:true}).click();
    const updated=wholesale.getByRole('link',{name:'https://shop.example/bulk-orders',exact:true});
    await updated.waitFor();
    await page.reload();
    await updated.waitFor();
    assert.deepEqual(links[0].keywords,[]);
    assert.equal(await wholesale.getByText('buy in bulk',{exact:true}).count(),0);
  } finally {
    await browser.close();
  }
});

test('Hosted Quikr lists all subscription intents and configures a missing link in place', async () => {
  const browser=await chromium.launch(process.env.BRAND_HUB_TEST_CHROME ? {channel:'chrome'} : {});
  try {
    const page=await browser.newPage({viewport:{width:1106,height:833}});
    page.setDefaultTimeout(5500);
    const shortcuts=['subscription','tracking','support'].map(id=>({id,url:`https://shop.example/${id}`}));
    const legacyId='1a67ec21-d3f8-4df4-8275-81b05db96b1d';
    const links=[
      {id:legacyId,title:'Cancel a subscription',description:'Manage cancellation.',url:'https://shop.example/cancel',keywords:['cancel my subscription']},
      {id:'1a67ec21-d3f8-4df4-8275-81b05db96b1e',title:'Pause a subscription',description:'Pause options.',url:'https://shop.example/pause',cardUrl:null,linkIssue:'tracking_not_configured'},
    ];
    const writes=[];
    await mountHostedFixture(page);
    await page.route('**/api/auth/me?*',r=>r.fulfill({json:{customer:{id:824},access:{canWriteConfig:true}}}));
    await page.route('**/api/admin/setup-status?*',r=>r.fulfill({json:{channel:'dtc',store:'connected',products:true}}));
    await page.route('**/api/admin/quikr?*',r=>{
      if(r.request().method()==='POST'){
        const body=r.request().postDataJSON();
        if(body.action==='validate-link')return acceptedLink(r,body.url);
        writes.push(body);
        if(writes.length===1)return r.fulfill({status:503,json:{error:'Try saving again.'}});
        const existing=links.find(link=>link.id===body.id);
        assert.equal(body.create,!existing);
        const saved={id:body.id,title:body.title,description:body.description,url:body.url,keywords:body.keywords ?? existing?.keywords};
        if(existing) Object.assign(existing,saved);
        else links.push(saved);
      }
      return r.fulfill({json:{shortcuts,links}});
    });
    await page.goto(liveUrl);
    const intents=group(page,'Subscription intents');
    await intents.waitFor({timeout:3000});
    assert.deepEqual(await intents.getByRole('rowheader').allTextContents(),[
      'Cancel a subscription','Pause a subscription','Skip the next delivery','Reschedule the next delivery',
      'Change subscription frequency','Swap a subscription product','Update subscription shipping address',
      'Update subscription payment method','Reactivate a subscription',
    ]);
    const skip=intents.getByRole('row').filter({hasText:'Skip the next delivery'});
    const cancel=intents.getByRole('row').filter({hasText:'Cancel a subscription'});
    const pause=intents.getByRole('row').filter({hasText:'Pause a subscription'});
    await skip.getByText('Needs link',{exact:true}).waitFor({timeout:1500});
    const background=button=>button.evaluate(el=>getComputedStyle(el).backgroundColor);
    const editColor=await background(cancel.getByRole('button',{name:'Edit',exact:true}));
    const addColor=await background(addLink(skip));
    assert.notEqual(addColor,editColor,'Add link and Edit should have distinct backgrounds');
    assert.equal(addColor,await background(page.getByRole('button',{name:'Add User Intent',exact:true})));
    assert.equal(await page.locator('main .hub-guidance').count(),0,'Missing links belong in their own rows');
    const help=skip.getByRole('button',{name:'Needs link',exact:true});
    const tooltip=page.getByRole('tooltip');
    await help.hover();
    await tooltip.waitFor();
    assert.match(await tooltip.innerText(),/Skip the next delivery/);
    await page.mouse.move(1,1);
    await tooltip.waitFor({state:'hidden'});
    await help.focus();
    await tooltip.waitFor();
    assert.match(await tooltip.innerText(),/Skip the next delivery/);
    await page.keyboard.press('Escape');
    await tooltip.waitFor({state:'hidden'});
    await page.keyboard.press('Tab');
    assert.equal(await addLink(skip).evaluate(el=>el===document.activeElement),true);
    assert.equal(await skip.getByRole('button',{name:'Edit',exact:true}).count(),0);
    assert.equal(await skip.getByRole('cell').first().innerText(),'Skip the next delivery');
    assert.equal(await skip.getByRole('link').count(),0);
    await pause.getByText('DTC tracking not configured',{exact:true}).waitFor();
    assert.equal(await pause.getByRole('button',{name:'Edit',exact:true}).count(),1);
    assert.equal(await addLink(pause).count(),0);
    await pause.getByText('https://shop.example/pause',{exact:true}).waitFor();
    assert.equal(await pause.getByRole('link').count(),0);
    await cancel.getByRole('link',{name:'https://shop.example/cancel',exact:true}).waitFor();
    assert.equal(await group(page,'Custom intents').count(),0);
    assert.equal(writes.length,0);
    const dialog=modal(page);
    for(const name of ['Cancel a subscription','Skip the next delivery','Manage subscription','Track an order','Order support']) {
      const row=page.getByRole('row').filter({has:page.getByRole('rowheader',{name,exact:true})});
      await row.getByRole('button',{name:name==='Skip the next delivery'?'Add link':'Edit',exact:true}).click();
      await assertUserIntent(page,name);
      assert.deepEqual(await dialog.getByRole('textbox').evaluateAll(fields=>fields.map(field=>field.labels[0].textContent)),
        ['Keywords','Destination name','Destination URL'],name);
      assert.equal(await dialog.locator('.qk-chips').count(),0,name);
      assert.equal(await dialog.getByRole('textbox',{name:'Keywords',exact:true}).evaluate(el=>el===document.activeElement),true,name);
      assert.deepEqual(await dialog.locator('footer button').allTextContents(),['Cancel','Save'],name);
      assert.equal(await save(page).isDisabled(),true);
      await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
    }
    assert.equal(await addLink(skip).count(),1);
    await addLink(skip).click();
    const saveIntent=save(page);
    await assertUserIntent(page,'Skip the next delivery');
    const url=dialog.getByRole('textbox',{name:'Destination URL',exact:true});
    const keywords=dialog.getByRole('textbox',{name:'Keywords',exact:true});
    assert.equal(await dialog.getByRole('textbox',{name:'Destination name'}).inputValue(),'Skip the next delivery');
    assert.equal(await url.inputValue(),'');
    assert.equal(await saveIntent.isDisabled(),true);
    await keywords.fill('miss my next box');
    await keywords.press('Enter');
    await dialog.getByRole('status').getByText('Keyword added.',{exact:true}).waitFor();
    await url.fill('https://shop.example/skip');
    await saveIntent.click();
    await dialog.getByRole('alert').getByText('Try saving again.',{exact:true}).waitFor();
    assert.equal(await url.inputValue(),'https://shop.example/skip');
    await saveIntent.click();
    const saved=skip.getByRole('link',{name:'https://shop.example/skip',exact:true});
    await saved.waitFor();
    const editSkip=skip.getByRole('button',{name:'Edit',exact:true});
    assert.equal(await editSkip.count(),1);
    assert.equal(await addLink(skip).count(),0);
    assert.deepEqual(writes[0],writes[1]);
    assert.equal(writes[1].action,'save-link');
    assert.equal(writes[1].channel,'dtc');
    assert.equal(writes[1].create,true);
    assert.equal(writes[1].description,'Open the subscription portal to skip an eligible upcoming delivery.');
    assert.match(writes[1].id,/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.deepEqual(writes[1].keywords,['skip next delivery','skip my next subscription order','skip a shipment','miss my next box']);
    await page.reload();
    await saved.waitFor();
    assert.equal(await background(editSkip),editColor);
    assert.equal(await skip.getByText('Needs link',{exact:true}).count(),0);
    await cancel.getByRole('button',{name:'Edit',exact:true}).click();
    await assertUserIntent(page,'Cancel a subscription');
    assert.equal(await dialog.getByText('cancel my subscription',{exact:true}).isVisible(),false);
    await url.fill('https://shop.example/cancel-new');
    await saveIntent.click();
    await cancel.getByRole('link',{name:'https://shop.example/cancel-new',exact:true}).waitFor();
    assert.equal(writes[2].id,legacyId);
    assert.equal(writes[2].create,false);
    assert.equal(writes[2].description,'Manage cancellation.');
    assert.deepEqual(links[0].keywords,['cancel my subscription']);
    for(const [width,zoom] of [[809,1],[1106,1],[1920,1],[890,1.5]]){
      await page.setViewportSize({width,height:833});
      await page.evaluate(zoom=>{document.documentElement.style.zoom=zoom;},zoom);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
      await editSkip.click();
      assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      assert.equal(await saveIntent.isVisible(),true);
      await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
    }
  } finally {await browser.close();}
});

test('Hosted Quikr lists only configurable action links and does not load Products', async () => {
  const browser=await chromium.launch(process.env.BRAND_HUB_TEST_CHROME ? {channel:'chrome'} : {});
  try {
    const page=await browser.newPage();
    let catalogReads=0;
    await mountHostedFixture(page);
    await page.route('**/api/auth/me?*',r=>r.fulfill({json:{customer:{id:824},access:{canWriteConfig:true}}}));
    await page.route('**/api/admin/products?*',r=>{
      catalogReads++;
      return r.fulfill({json:{products:[]}});
    });
    await page.route('**/api/admin/quikr?*',r=>r.fulfill({json:{shortcuts:[
      {id:'tracking',label:'Track my order',url:'https://shop.example/track'},
    ],links:[]}}));
    await page.goto(liveUrl);
    await group(page,'Track an order').getByRole('link',{name:'https://shop.example/track',exact:true}).waitFor();
    const roles=page.getByRole('table',{name:'Request configurations'});
    assert.equal(await roles.getByRole('rowheader',{name:'Brand links',exact:true}).count(),0);
    assert.equal(await roles.getByText('No brand links configured.',{exact:true}).count(),0);
    assert.equal(await group(page,'Custom intents').count(),0);
    assert.deepEqual(await roles.getByRole('columnheader').allTextContents(),
      ['User Intent','Destination Name','Keywords and description','Destination Link','Action']);
    await roles.getByRole('button',{name:'About User Intent',exact:true}).waitFor();
    await page.getByRole('button',{name:'Add User Intent',exact:true}).click({timeout:3500});
    const editor=page.getByRole('dialog',{name:'Add Intent',exact:true});
    await editor.getByRole('button',{name:'Cancel',exact:true}).click();
    for(const name of ['Find products','Find offers']) assert.equal(await group(page,name).count(),0);
    assert.equal(catalogReads,0);
  }finally{await browser.close();}
});

test('DTC link validation explains blocked saves and links to verified store domains', async t => {
  const browser=await chromium.launch(process.env.BRAND_HUB_TEST_CHROME ? {channel:'chrome'} : {});
  try {
    const page=await browser.newPage({viewport:{width:1106,height:833}});
    page.setDefaultTimeout(3500);
    const original={id:'tracking',label:'Track my order',url:'https://support.shop.example/order',
      cardUrl:null,linkIssue:'domain_not_verified'};
    const shortcuts=[original,{id:'subscription',label:'Manage subscription',url:null},{id:'support',label:'Order help',url:null}];
    let saves=0, verifications=0, readOnly=false;
    let trackingReady=false;
    await mountHostedFixture(page);
    await page.route('**/api/auth/me?*',r=>r.fulfill({json:{customer:{id:824,nickname:'Test brand'},access:{canWriteConfig:!readOnly}}}));
    await page.route('**/api/brand-config?*',r=>r.fulfill({json:{shopify:{shopDomain:'example.myshopify.com',hasAccessToken:true,status:'active'}}}));
    await page.route('**/api/admin/tracking?*',r=>r.fulfill({json:{channel:'dtc',value:'Configured'}}));
    await page.route('**/api/admin/quikr?*',r=>{
      if(r.request().method()==='GET')return r.fulfill({json:{shortcuts}});
      const payload=r.request().postDataJSON();
      const verified=payload.url==='https://shop.example/order';
      if(payload.action==='validate-link')return r.fulfill({json:verified
        ? {cardUrl:payload.url+'?utm_source=qa',linkIssue:null}
        : {cardUrl:null,linkIssue:'domain_not_verified'}});
      if(!trackingReady){
        trackingReady=true;
        return r.fulfill({status:400,json:{field:'url',linkIssue:'tracking_not_configured',error:'Missing tracking.'}});
      }
      ++saves;
      Object.assign(original,{url:payload.url,cardUrl:payload.url+'?utm_source=qa',linkIssue:null});
      return r.fulfill({json:{shortcuts}});
    });
    await page.route('**/api/admin/storefront?view=verified-domains',r=>{
      return r.fulfill({json:{domains:['shop.example','example.myshopify.com'],connected:true,canVerify:true}});
    });
    await page.route('**/api/admin/storefront',r=>{
      ++verifications;
      return r.fulfill({status:405,json:{error:'Domain tags should not trigger verification.'}});
    });
    const domains=page.getByRole('group',{name:'Verified domains for store links',exact:true});
    const savedDomain=domains.getByText('shop.example',{exact:true});
    const paintedAt=async()=>{
      await savedDomain.waitFor();
      return savedDomain.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
        const {top,bottom}=el.getBoundingClientRect();
        resolve(top>=0 && bottom<=innerHeight ? performance.now() : Infinity);
      }))));
    };
    await page.goto('http://127.0.0.1:4180/brand/settings/integrations/shopify',{waitUntil:'domcontentloaded'});
    const domainsDirect=await paintedAt();
    await page.goto(liveUrl);
    const tracking=group(page,'Track an order');
    const domainIssue=tracking.getByText('support.shop.example isn’t a verified store domain.',{exact:true});
    await domainIssue.waitFor();
    assert.equal(await tracking.getByText('Store domain not verified',{exact:true}).count(),0);
    const checkDomains=tracking.getByRole('link',{name:'Check store domains'});
    await checkDomains.evaluate(el=>el.addEventListener('click',()=>performance.mark('check-store-domains'),{once:true}));
    await checkDomains.click();
    const domainsSwitch=await paintedAt()-await page.evaluate(()=>performance.getEntriesByName('check-store-domains')[0].startTime);
    t.diagnostic('Verified Shopify domain paint, direct '+Math.round(domainsDirect)+' ms, from Quikr '+Math.round(domainsSwitch)+' ms');
    assert.ok(domainsDirect<1000 && domainsSwitch<1000);
    await domains.getByText('example.myshopify.com',{exact:true}).waitFor();
    assert.equal(await domains.evaluate(el=>el.parentElement.querySelector('dd[data-shop-domain]')?.textContent),'example.myshopify.com');
    assert.ok(await domains.evaluate(el=>el===document.activeElement));
    assert.equal(await page.getByRole('heading',{name:'Verified store domains',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Reverify store domain',exact:true}).count(),0);
    assert.equal(verifications,0);
    for(const [width,zoom] of [[809,1],[1440,1],[1920,1],[1150,1.5]]){
      await page.setViewportSize({width,height:833});
      await page.evaluate(zoom=>{document.documentElement.style.zoom=zoom;},zoom);
      await domains.getByText('shop.example',{exact:true}).waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
    }
    await page.evaluate(()=>{document.documentElement.style.zoom=1;});
    await page.getByRole('link',{name:'Back to Quikr',exact:true}).click();
    await tracking.getByText('https://support.shop.example/order',{exact:true}).waitFor();
    await edit(page,'Track an order').click();
    await destination(page).fill('https://11111.com/');
    await destination(page).press('Tab');
    await modal(page).getByText('11111.com isn’t a verified store domain.',{exact:true}).waitFor();
    assert.equal(await destination(page).getAttribute('aria-invalid'),'true');
    assert.equal(await save(page).isDisabled(),true);
    assert.equal(saves,0);
    await destination(page).fill('https://shop.example/order');
    await destination(page).press('Tab');
    await save(page).click();
    await modal(page).getByText('Contact Hommio to set up DTC tracking.',{exact:true}).waitFor();
    assert.equal(await save(page).isDisabled(),true);
    await modal(page).getByRole('button',{name:'Retry link check'}).click();
    await save(page).click();
    await tracking.getByRole('link',{name:'https://shop.example/order',exact:true}).waitFor();
    assert.equal(saves,1);
    assert.equal(await domainIssue.count(),0);
    readOnly=true;
    await page.goto('http://127.0.0.1:4180/brand/settings/integrations/shopify');
    await savedDomain.waitFor();
    assert.equal(await page.getByRole('button',{name:'Disconnect Shopify',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Refresh from Shopify',exact:true}).count(),0);
  } finally {
    await browser.close();
  }
});

const tokiUrl='http://127.0.0.1:4180/brand/settings/integrations/toki?channel=dtc';
const rewardsField=page=>page.getByLabel('Customer rewards page',{exact:true});
const saveRewards=page=>page.getByRole('button',{name:'Save rewards page',exact:true});
const rewardsRow=page=>page.getByRole('table',{name:'Request configurations'}).getByRole('row')
  .filter({has:page.getByRole('cell',{name:'Customer rewards page',exact:true})});
const rewardsLink=(page,url)=>rewardsRow(page).getByRole('link',{name:url,exact:true});
const editRewards=page=>rewardsRow(page).getByRole('button',{name:'Edit',exact:true});
async function mountRewards(context,{canWriteConfig=true}={}) {
  const account={customer:{id:824,nickname:'Tea'},authUser:{id:'qa'},access:{canWriteConfig}};
  const state={connected:true,shop:'tea.myshopify.com',redemptionUrl:'https://tea.example/rewards?lang=en#points'};
  const calls={reads:0,writes:[],quikrWrites:0};
  await mountHostedFixture(context,account);
  await context.route('**/api/auth/me?*',r=>r.fulfill({json:account}));
  await context.route('**/api/admin/quikr?*',r=>{
    if(r.request().method()!=='GET')calls.quikrWrites++;
    return r.fulfill({json:{shortcuts:[{id:'tracking',label:'Track my order',url:'https://tea.example/track'}]}});
  });
  await context.route('**/api/toki/settings*',r=>{
    if(r.request().method()==='GET'){
      calls.reads++;
      return state.readError ? r.fulfill({status:503,json:{}}) : r.fulfill({json:state});
    }
    const body=r.request().postDataJSON();
    calls.writes.push(body);
    if(state.saveError)return r.fulfill({status:503,json:{error:'Could not save. Try again.'}});
    if(body.redemptionUrl && !body.redemptionUrl.startsWith('https://'))
      return r.fulfill({status:400,json:{error:'Enter the full HTTPS rewards page.'}});
    state.redemptionUrl=body.redemptionUrl ? new URL(body.redemptionUrl).href : null;
    return r.fulfill({json:{redemptionUrl:state.redemptionUrl}});
  });
  return {state,calls};
}

test('Quikr shares the Toki rewards page with Integrations and protects edits across tabs',async()=>{
  const browser=await chromium.launch();
  try {
    const context=await browser.newContext();
    context.setDefaultTimeout(3000);
    const {state,calls}=await mountRewards(context);
    const page=await context.newPage(),settings=await context.newPage();
    const field=rewardsField(page);
    await page.goto(liveUrl);
    await rewardsLink(page,state.redemptionUrl).waitFor();
    assert.equal(await rewardsRow(page).count(),1);
    assert.equal(await rewardsRow(page).getByRole('rowheader').innerText(),'Redeem points');
    assert.equal(await page.getByText('Customer rewards page',{exact:true}).count(),1);
    assert.equal(await field.count(),0);
    assert.equal(await saveRewards(page).count(),0);
    await editRewards(page).click();
    await assertUserIntent(page,'Redeem points');
    assert.equal(await modal(page).getByRole('textbox').count(),1);
    assert.equal(await save(page).isDisabled(),true);
    assert.equal(await field.inputValue(),state.redemptionUrl);
    assert.equal(calls.reads,1);
    assert.equal(await page.locator('input[name=clientSecret],input[name=clientId]').count(),0);
    await settings.goto(tokiUrl);
    const changeInSettings=async url=>{
      await rewardsField(settings).fill(url);
      await saveRewards(settings).click();
      await settings.getByText('Rewards page saved.',{exact:true}).waitFor();
    };
    await changeInSettings('https://tea.example/new');
    await rewardsLink(page,'https://tea.example/new').waitFor({state:'attached'});
    assert.equal(await field.inputValue(),'https://tea.example/new');
    await field.fill('https://tea.example/draft');
    const refreshed=page.waitForResponse(r=>r.url().endsWith('/api/toki/settings?view=rewards'));
    await changeInSettings('https://tea.example/revised');
    await refreshed;
    await page.waitForFunction(()=>document.querySelector('dialog[open] input[name=url]')?.defaultValue==='https://tea.example/revised');
    assert.equal(await field.inputValue(),'https://tea.example/draft');
    await modal(page).getByRole('button',{name:'Cancel',exact:true}).click();
    await page.getByRole('button',{name:'Discard changes',exact:true}).click();
    await rewardsLink(page,'https://tea.example/revised').waitFor();
    assert.equal(await editRewards(page).evaluate(el=>el===document.activeElement),true);
    await page.reload({waitUntil:'commit'});
    await editRewards(page).click();
    assert.equal(await field.inputValue(),'https://tea.example/revised');
    await field.fill('http://tea.example/wallet');
    await save(page).click();
    await page.getByRole('alert').filter({hasText:'HTTPS'}).waitFor();
    assert.equal(await field.inputValue(),'http://tea.example/wallet');
    state.saveError=true;
    await field.fill('https://tea.example/club#points');
    await save(page).click();
    await page.getByRole('alert').filter({hasText:'Try again'}).waitFor();
    assert.equal(await field.inputValue(),'https://tea.example/club#points');
    state.saveError=false;
    await save(page).click();
    await rewardsLink(page,'https://tea.example/club#points').waitFor();
    await page.getByText('Rewards page saved.',{exact:true}).waitFor();
    assert.deepEqual(calls.writes.at(-1),{redemptionUrl:'https://tea.example/club#points'});
    await settings.waitForFunction(()=>document.querySelector('input[name=redemptionUrl]')?.value==='https://tea.example/club#points');
    await settings.reload();
    assert.equal(await rewardsField(settings).inputValue(),'https://tea.example/club#points');
    await editRewards(page).click();
    await field.fill('');
    await save(page).click();
    await rewardsRow(page).getByText('Needs link',{exact:true}).waitFor();
    await page.getByText('Rewards page saved.',{exact:true}).waitFor();
    await page.reload();
    await rewardsRow(page).getByText('Needs link',{exact:true}).waitFor();
    await addLink(rewardsRow(page)).click();
    assert.equal(await field.inputValue(),'');
    await field.fill('https://tea.example');
    await save(page).click();
    await page.getByText('Rewards page saved.',{exact:true}).waitFor();
    await rewardsLink(page,'https://tea.example/').waitFor();
    await editRewards(page).click();
    assert.equal(await field.inputValue(),'https://tea.example/');
    await modal(page).getByRole('button',{name:'Cancel',exact:true}).click();
    const next=page.locator('main .hub-guidance').filter({hasText:'Link saved.'});
    await next.waitFor();
    await settings.waitForFunction(()=>document.querySelector('input[name=redemptionUrl]')?.value==='https://tea.example/');
    await changeInSettings('');
    await rewardsRow(page).getByText('Needs link',{exact:true}).waitFor();
    assert.equal(await next.count(),0);
    assert.equal(calls.quikrWrites,0);
  }finally{await browser.close();}
});

test('Quikr rewards page is gated by store, connection, write access and DTC, with independent retry',async()=>{
  const browser=await chromium.launch();
  try {
    for(const [channel,canWriteConfig] of [['dtc',true],['dtc',false],['amazon',true]]){
      const context=await browser.newContext();
      context.setDefaultTimeout(3000);
      const {state,calls}=await mountRewards(context,{canWriteConfig});
      const page=await context.newPage();
      const open=async()=>{
        await page.goto(liveUrl.replace('dtc',channel));
        await group(page,'Track an order').getByText('Track my order').waitFor();
      };
      if(channel!=='dtc'||!canWriteConfig){
        await open();
        assert.equal(calls.reads,0);
        assert.equal(await rewardsRow(page).count(),0);
        assert.equal(await rewardsField(page).count(),0);
      }else{
        for(const status of [{},{needsReconnect:true},{storeChanged:true}]){
          Object.assign(state,{connected:false,needsReconnect:false},status);
          await open();
          assert.equal(await rewardsRow(page).count(),0);
          assert.equal(await rewardsField(page).count(),0);
          assert.equal(await page.getByText(state.redemptionUrl).count(),0);
        }
        Object.assign(state,{readError:true,storeChanged:false,connected:true});
        await open();
        await page.getByRole('alert').filter({hasText:'Toki'}).waitFor();
        state.readError=false;
        await page.getByRole('button',{name:'Retry',exact:true}).click();
        await rewardsLink(page,state.redemptionUrl).waitFor();
        await editRewards(page).click();
        assert.equal(await rewardsField(page).inputValue(),state.redemptionUrl);
      }
      await context.close();
    }
  }finally{await browser.close();}
});

test('Quikr rewards page shows the saved value on direct and sidebar entry across desktop sizes',async()=>{
  const browser=await chromium.launch();
  try{
    for(const [width,zoom] of [[809,1],[1280,1],[1440,1],[1920,1],[820,1.5]]){
      const context=await browser.newContext({viewport:{width,height:900}});
      context.setDefaultTimeout(3000);
      const {state}=await mountRewards(context);
      const page=await context.newPage();
      await page.addInitScript(zoom=>document.addEventListener('DOMContentLoaded',()=>document.documentElement.style.zoom=zoom),zoom);
      async function painted(){
        const field=rewardsLink(page,state.redemptionUrl);
        assert.equal(await field.getAttribute('href'),state.redemptionUrl);
        return field.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
          const rect=el.getBoundingClientRect();
          resolve(rect.top>=0&&rect.bottom<=innerHeight&&rect.left>=0&&rect.right<=innerWidth ? performance.now() : Infinity);
        }))));
      }
      await page.goto(liveUrl,{waitUntil:'commit'});
      const direct=await painted();
      await group(page,'Track an order').getByText('Track my order').waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await editRewards(page).click();
      assert.equal(await rewardsField(page).inputValue(),state.redemptionUrl);
      assert.ok(await save(page).evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
      await modal(page).getByRole('button',{name:'Cancel',exact:true}).click();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.goto(tokiUrl);
      await rewardsField(page).waitFor();
      await page.evaluate(()=>document.addEventListener('click',e=>{
        if(e.target.closest('a[href*="/brand/resources/quikr"]'))window.qkClick=e.timeStamp;
      },true));
      await page.locator('#nav-resources').getByRole('link',{name:'Quikr',exact:true}).click();
      await page.getByRole('heading',{name:'Quikr',exact:true}).waitFor();
      const via=await painted()-await page.evaluate(()=>window.qkClick);
      console.log('Quikr rewards '+width+'px '+zoom+'x · '+Math.round(direct)+' / '+Math.round(via)+' ms');
      assert.ok(direct>0&&direct<1000&&via>0&&via<1000);
      await context.close();
    }
  }finally{await browser.close();}
});

test('Quikr rewards page appears when Toki authorization completes in another tab',async()=>{
  const browser=await chromium.launch();
  try{
    const context=await browser.newContext();
    context.setDefaultTimeout(3000);
    const {state}=await mountRewards(context);
    state.connected=false;
    const page=await context.newPage();
    const loaded=page.waitForResponse(r=>r.url().endsWith('/api/toki/settings?view=rewards'));
    await page.goto(liveUrl);
    await loaded;
    await group(page,'Track an order').getByText('Track my order').waitFor();
    assert.equal(await rewardsRow(page).count(),0);
    assert.equal(await rewardsField(page).count(),0);
    const settings=await context.newPage();
    state.connected=true;
    await settings.goto(tokiUrl+'&toki_oauth=success');
    assert.equal(await rewardsField(settings).inputValue(),state.redemptionUrl);
    await rewardsLink(page,state.redemptionUrl).waitFor();
    await editRewards(page).click();
    assert.equal(await rewardsField(page).inputValue(),state.redemptionUrl);
  }finally{await browser.close();}
});

test('Toki return links to Quikr for a saved rewards page and offers manual entry after a miss',async()=>{
  const browser=await chromium.launch();
  try{
    const context=await browser.newContext();
    context.setDefaultTimeout(3000);
    const {state,calls}=await mountRewards(context);
    const page=await context.newPage();
    const guide=page.locator('[data-toki-guide]');
    await page.goto(tokiUrl+'&toki_oauth=success');
    assert.equal(await draft.inputValue(),'https://tea.example/pages/draft');
    await guide.getByRole('link',{name:'Open Quikr'}).click();
    await rewardsLink(page,state.redemptionUrl).waitFor();
    state.redemptionUrl=null;
    await page.goto(tokiUrl+'&toki_oauth=success');
    assert.match(await guide.innerText(),/couldn’t verify.*rewards page/i);
    await guide.getByRole('button',{name:'Set rewards page'}).click();
    assert.ok(await rewardsField(page).evaluate(el=>el===document.activeElement));
    await rewardsField(page).fill('https://tea.example/pages/my-rewards');
    await saveRewards(page).click();
    assert.equal(await draft.inputValue(),'https://tea.example/pages/draft');
    await guide.getByRole('link',{name:'Open Quikr'}).click();
    await rewardsLink(page,'https://tea.example/pages/my-rewards').waitFor();
    assert.equal(calls.writes.length,1);
    assert.equal(calls.quikrWrites,0);
  }finally{await browser.close();}
});

test('Toki shows the connected rewards destination or manual action above credential instructions',async()=>{
  const browser=await chromium.launch();
  try{
    for(const [width,zoom] of [[809,1],[1280,1],[1440,1],[1920,1],[820,1.5]]){
      const context=await browser.newContext({viewport:{width,height:900}});
      context.setDefaultTimeout(3000);
      const {state}=await mountRewards(context);
      const page=await context.newPage();
      await page.addInitScript(z=>document.addEventListener('DOMContentLoaded',()=>document.documentElement.style.zoom=z),zoom);
      const guide=page.locator('[data-toki-guide]');
      await page.goto(tokiUrl+'&toki_oauth=success',{waitUntil:'commit'});
      const painted=()=>guide.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
        const box=el.getBoundingClientRect();
        resolve(box.top>=0&&box.bottom<=innerHeight&&document.documentElement.scrollWidth<=innerWidth?performance.now():Infinity);
      }))));
      await guide.getByRole('link',{name:'Open Quikr'}).waitFor();
      assert.ok((await guide.innerText()).includes(state.redemptionUrl));
      const ms=await painted();
      console.log('Toki return',width,zoom,Math.round(ms),'ms');
      assert.ok(ms<1000);
      state.redemptionUrl=null;
      await page.goto(tokiUrl+'&toki_oauth=success',{waitUntil:'commit'});
      const action=guide.getByRole('button',{name:'Set rewards page'});
      await action.waitFor();
      assert.ok(await painted()<1000);
      await action.click();
      assert.ok(await rewardsField(page).evaluate(el=>el===document.activeElement));
      await context.close();
    }
  }finally{await browser.close();}
});

test('Toki merchant key activation offers manual rewards entry on a miss',async()=>{
  const browser=await chromium.launch();
  try{
    const context=await browser.newContext();
    context.setDefaultTimeout(3000);
    const {state}=await mountRewards(context);
    state.connected=false;
    state.redemptionUrl=null;
    await context.route('**/api/admin/connections',r=>{
      assert.equal(r.request().postDataJSON().action,'connect-toki');
      state.connected=true;
      return r.fulfill({json:{toki:{connected:true},walletPublished:true}});
    });
    const page=await context.newPage();
    await page.goto(tokiUrl);
    await page.getByText('Existing merchant key',{exact:true}).click();
    await page.getByLabel('Toki API key',{exact:true}).fill('demo');
    await page.getByRole('button',{name:'Activate Toki points'}).click();
    const manual=page.locator('[data-toki-guide]').getByRole('button',{name:'Set rewards page'});
    await manual.waitFor();
    assert.ok(await manual.evaluate(el=>el.getBoundingClientRect().top>=0 && el.getBoundingClientRect().bottom<=innerHeight));
    await manual.click();
    assert.ok(await rewardsField(page).evaluate(el=>el===document.activeElement));
  }finally{await browser.close();}
});

const shopifyUrl=tokiUrl.replace('/toki?', '/shopify?')+'&shopify_oauth=success';
async function mountShopifyServices(context){
  await mountRewards(context);
  await context.route('**/api/brand-config?*',r=>r.fulfill({json:{shopifyOAuthAppConfigured:true,
    shopify:{status:'active',shopDomain:'tea.myshopify.com',hasAccessToken:true}}}));
  await context.route('**/api/admin/storefront?*',r=>r.fulfill({json:{connected:true,primary:'https://tea.example',domains:['tea.example','tea.myshopify.com']}}));
  const shortcuts=['subscription','tracking','support'].map((id,i)=>({id,label:['My subscription','Track my order','Order help'][i],url:null,cardUrl:null}));
  await context.route('**/api/admin/quikr?*',r=>{
    if(r.request().method()==='POST'){
      const body=r.request().postDataJSON();
      if(body.action==='validate-link')return acceptedLink(r,body.url);
      assert.equal(body.action,'save-shortcut');
      assert.equal(body.id,'tracking');
      Object.assign(shortcuts[1],{url:body.url,cardUrl:body.url});
    }
    return r.fulfill({json:{shortcuts}});
  });
  return ()=>['club',null,'contact'].forEach((slug,i)=>{
    if(slug)shortcuts[i].url=shortcuts[i].cardUrl='https://tea.example/pages/'+slug;
  });
}

test('Shopify shows saved Quikr services, refreshes other tabs and lets the merchant fill just tracking',async()=>{
  const browser=await chromium.launch();
  try{
    const context=await browser.newContext();
    context.setDefaultTimeout(3500);
    const bind=await mountShopifyServices(context);
    const prior=await context.newPage();
    await prior.goto(liveUrl);
    await addLink(group(prior,'Order support')).waitFor();
    await addLink(group(prior,'Track an order')).click();
    const draft=modal(prior).locator('[name=url]');
    await draft.fill('https://tea.example/pages/draft');
    bind();
    const page=await context.newPage();
    await page.goto(shopifyUrl);
    const guide=page.locator('[data-shopify-quikr]');
    await guide.getByRole('link',{name:'Open Quikr'}).waitFor();
    assert.match(await guide.innerText(),/subscription.*order support/i);
    assert.match(await guide.innerText(),/add order tracking manually/i);
    await group(prior,'Order support').getByText('https://tea.example/pages/contact',{exact:false}).first().waitFor();
    assert.equal(await draft.inputValue(),'https://tea.example/pages/draft');
    await guide.getByRole('link',{name:'Open Quikr'}).click();
    await addLink(group(page,'Track an order')).click();
    const url='https://tea.example/pages/track';
    await modal(page).locator('[name=url]').fill(url);
    await save(page).click();
    await modal(page).waitFor({state:'hidden'});
    await page.reload();
    await group(page,'Track an order').getByText(url,{exact:false}).first().waitFor();
    await page.goto(shopifyUrl);
    await guide.getByRole('link',{name:'Open Quikr'}).waitFor();
    assert.doesNotMatch(await guide.innerText(),/manually/i);
  }finally{await browser.close();}
});

test('Shopify domain and saved Quikr service paint on direct and switched desktop views',async t=>{
  const browser=await chromium.launch();
  try{
    for(const [width,zoom] of [[809,1],[1280,1],[1440,1],[1920,1],[820,1.5]]){
      const context=await browser.newContext({viewport:{width,height:950}});
      context.setDefaultTimeout(3500);
      const bind=await mountShopifyServices(context);
      bind();
      await context.route('**/api/admin/setup-status?*',r=>r.fulfill({json:{channel:'dtc',canWrite:true,store:'connected',products:true,
        providers:{shopify:{status:'connected',shop:'tea.myshopify.com'}}}}));
      const page=await context.newPage();
      await page.addInitScript(zoom=>{
        document.addEventListener('DOMContentLoaded',()=>document.documentElement.style.zoom=zoom);
        document.addEventListener('click',event=>window.fieldStart=event.timeStamp,true);
      },zoom);
      const domain=page.locator('[data-shop-domain]').getByText('tea.myshopify.com',{exact:true});
      const url=group(page,'Manage subscription').locator('a[href="https://tea.example/pages/club"]');
      async function painted(field){
        await field.waitFor();
        return field.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
          const rect=el.getBoundingClientRect();
          resolve(rect.width>0 && rect.height>0 && document.documentElement.scrollWidth<=innerWidth ? Math.round(performance.now()-(window.fieldStart||0)) : Infinity);
        }))));
      }
      await page.goto(shopifyUrl,{waitUntil:'commit'});
      const direct=await painted(domain);
      const open=page.locator('[data-shopify-quikr]').getByRole('link',{name:'Open Quikr'});
      await open.click();
      const switchedQuikr=await painted(url);
      await page.goto(liveUrl,{waitUntil:'commit'});
      const directQuikr=await painted(url);
      await page.goto(shopifyUrl.replace('/shopify?','?').split('&')[0]);
      await page.getByRole('button',{name:'Actions for Shopify'}).click();
      await page.getByRole('link',{name:'Shopify settings',exact:true}).click();
      const switched=await painted(domain);
      t.diagnostic(width+'px zoom '+zoom+' Shopify '+direct+'/'+switched+' ms Quikr '+directQuikr+'/'+switchedQuikr+' ms');
      assert.ok([direct,switched,directQuikr,switchedQuikr].every(ms=>ms>=0&&ms<1000));
      await context.close();
    }
  }finally{await browser.close();}
});
