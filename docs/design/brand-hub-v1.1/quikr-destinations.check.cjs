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
async function mountHostedFixture(page) {
  const context=readFileSync(resolve(__dirname,'workspace-context.js'),'utf8');
  const firstRead=readFileSync(resolve(__dirname,'first-resource-read.js'),'utf8');
  const html=readFileSync(resolve(__dirname,'index.html'),'utf8')
    .replace('<head>','<head><base href="/brand-ui-assets/">')
    .replace('<script src="./workspace-context.js"></script>',()=>`<script>${context}</script>`)
    .replace('<!-- first business read -->',()=>`<script>${firstRead}</script>`);
  await page.route('http://127.0.0.1:4180/brand/**',r=>r.request().resourceType()==='document'
    ? r.fulfill({contentType:'text/html; charset=utf-8',body:html})
    : r.fallback());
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
    assert.equal(await group(page,'Find products').count(),0);
    assert.equal(await group(page,'Find offers').count(),0);
    assert.equal(await page.getByRole('button',{name:'Edit',exact:true}).count(),3);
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
  const browser=await chromium.launch(process.env.BRAND_HUB_TEST_CHROME ? {channel:'chrome'} : {});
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
  const browser=await chromium.launch(process.env.BRAND_HUB_TEST_CHROME ? {channel:'chrome'} : {});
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
    const lastLink=group(page,'Brand links').getByRole('row').filter({hasText:'Brand action 5'});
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
    const brandLinks=group(page,'Brand links');
    const dtc=brandLinks.getByText('DTC brand link',{exact:true});
    await dtc.waitFor();
    assert.equal(await edit(page,'Brand links').count(),0);
    assert.equal(await page.getByRole('button',{name:'Add link'}).count(),0);
    await page.getByLabel('Sales channel').selectOption('amazon');
    const amazon=brandLinks.getByText('Amazon brand link',{exact:true});
    await amazon.waitFor();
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
    let requests=0;
    let shortcut={id:'tracking',label:'Track my order',url:'https://shop.example/track'};
    await mountHostedFixture(page);
    await page.route('**/api/auth/me?*',r=>r.fulfill({json:{customer:{id:824},access:{canWriteConfig:true}}}));
    await page.route('**/api/admin/products?*',r=>r.fulfill({json:{products:[]}}));
    await page.route('**/api/admin/quikr?*',r=>{
      if(r.request().method()==='POST'){
        const form=r.request().postDataJSON();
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
    const keyword=modal(page).getByRole('textbox',{name:'Keywords',exact:true});
    await keyword.fill('包裹到哪儿了');
    await keyword.press('Enter');
    await modal(page).getByRole('textbox',{name:'Destination name'}).fill('Order status');
    await destination(page).fill('https://shop.example/updated-track');
    await save(page).click();
    await modal(page).getByRole('alert').getByText('Could not publish changes.').waitFor();
    await modal(page).getByRole('button',{name:'Remove 包裹到哪儿了',exact:true}).waitFor();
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
    await page.getByRole('button',{name:'Add link',exact:true}).click();
    let dialog=page.getByRole('dialog',{name:'Add link',exact:true});
    await dialog.getByRole('combobox',{name:'Subscription template'}).selectOption('skip');
    assert.equal(await dialog.getByRole('textbox',{name:'Destination name'}).inputValue(),'Skip the next delivery');
    assert.equal(await dialog.getByRole('textbox',{name:'Destination URL'}).inputValue(),'');
    await dialog.getByRole('button',{name:'Remove skip next delivery',exact:true}).waitFor();
    for(const name of ['skip next delivery','skip my next subscription order','skip a shipment']) {
      await dialog.getByRole('button',{name:'Remove '+name,exact:true}).click();
    }
    await dialog.getByRole('textbox',{name:'Destination name'}).fill('Wholesale enquiries');
    await dialog.getByRole('textbox',{name:'Description'}).fill('Wholesale orders and bulk enquiries.');
    const keywords=dialog.getByRole('textbox',{name:'Keywords',exact:true});
    await keywords.fill('buy in bulk');
    await keywords.press('Enter');
    await dialog.getByRole('textbox',{name:'Destination URL'}).fill('https://shop.example/wholesale');
    await dialog.getByRole('button',{name:'Save changes'}).click();
    await group(page,'Brand links').getByText('Wholesale enquiries',{exact:true}).waitFor();
    await group(page,'Brand links').getByText('buy in bulk',{exact:true}).waitFor();
    assert.deepEqual(links[0].keywords,['buy in bulk']);
    await page.reload();
    await edit(page,'Brand links').click();
    dialog=page.getByRole('dialog',{name:'Edit link',exact:true});
    assert.equal(await dialog.getByRole('textbox',{name:'Description'}).inputValue(),'Wholesale orders and bulk enquiries.');
    await dialog.getByRole('button',{name:'Remove buy in bulk',exact:true}).click();
    await dialog.getByRole('textbox',{name:'Destination URL'}).fill('https://shop.example/bulk-orders');
    await dialog.getByRole('button',{name:'Save changes'}).click();
    const updated=group(page,'Brand links').getByRole('link',{name:'https://shop.example/bulk-orders',exact:true});
    await updated.waitFor();
    await page.reload();
    await updated.waitFor();
    assert.deepEqual(links[0].keywords,[]);
    assert.equal(await group(page,'Brand links').getByText('buy in bulk',{exact:true}).count(),0);
  } finally {
    await browser.close();
  }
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
    await page.getByRole('button',{name:'Add link',exact:true}).waitFor();
    for(const name of ['Find products','Find offers']) assert.equal(await group(page,name).count(),0);
    assert.equal(catalogReads,0);
  }finally{await browser.close();}
});
