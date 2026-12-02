const {test} = require('node:test');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {resolve} = require('node:path');
const {pathToFileURL} = require('node:url');
const origin = process.env.BRAND_HUB_PREVIEW_URL;
const locationFor = route => origin ? origin + route : pathToFileURL(resolve(__dirname,'index.html')).href + '#' + route;
const route = '/brand/resources/quikr';
const groups = ['Find products','Find offers','Manage subscription','Track an order','Order support'];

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

test('five fixed capabilities keep overrides, address types and source isolation',async()=>{
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(2500);
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    await page.goto(locationFor(route));
    const row = name => page.getByRole('region',{name,exact:true});
    const edit = name => row(name).getByRole('button',{name:'Edit',exact:true}).click();
    const save = name => row(name).getByRole('button',{name:'Save',exact:true}).click();
    for(const name of groups) await row(name).waitFor();
    assert.equal(await page.getByText('Test intent',{exact:true}).count(),0);
    const products = row(groups[0]);
    await edit(groups[0]);
    await products.getByLabel('Product',{exact:true}).selectOption('PRD-002');
    await products.getByLabel('Keywords',{exact:true}).fill('coffee, light roast');
    await products.getByLabel('Destination link',{exact:true}).fill('https://example.com/light');
    await save(groups[0]);
    await page.reload();
    await edit(groups[0]);
    assert.match(await products.getByLabel('Destination link',{exact:true}).inputValue(),/daybreak/);
    await products.getByLabel('Product',{exact:true}).selectOption('PRD-002');
    assert.equal(await products.getByLabel('Destination link',{exact:true}).inputValue(),'https://example.com/light');
    await products.getByRole('button',{name:'Cancel'}).click();
    await edit(groups[1]);
    const offers=row(groups[1]);
    const earn=offers.getByRole('group',{name:'Available offers'});
    assert.equal(await earn.getByLabel('Destination link').inputValue(),'/me?tab=earn');
    await earn.getByLabel('Destination link').fill('/unsaved');
    await offers.getByRole('button',{name:'Cancel',exact:true}).click();
    await offers.getByText('/me?tab=earn',{exact:true}).waitFor();
    assert.equal(await offers.getByText('/unsaved',{exact:true}).count(),0);
    await edit(groups[1]);
    await earn.getByLabel('Destination link').fill('/earn-more');
    await save(groups[1]);
    assert.equal(await offers.getByText('/me',{exact:true}).count(),1);
    assert.match(await offers.getByRole('link',{name:'/earn-more',exact:true}).getAttribute('href'),/5173\/earn-more$/);
    await edit(groups[2]);
    const subscription=row(groups[2]);
    await subscription.getByLabel('Keywords').fill('pause my delivery');
    await subscription.getByLabel('Destination link').fill('https://example.com/portal');
    await save(groups[2]);
    await page.reload();
    await subscription.getByText('Brand override',{exact:true}).waitFor();
    await edit(groups[2]);
    await subscription.getByRole('button',{name:'Use Hommio default'}).click();
    await save(groups[2]);
    await subscription.getByText('pause my delivery',{exact:true}).waitFor();
    assert.equal(await subscription.getByText('Brand override',{exact:true}).count(),0);
    await edit(groups[4]);
    const support=row(groups[4]);
    await support.getByLabel('Destination link').fill('https://example.com/refund');
    await save(groups[4]);
    await support.getByRole('alert').waitFor();
    await support.getByLabel('Destination link').fill('help@example.com');
    await save(groups[4]);
    assert.equal(await support.getByRole('link',{name:'mailto:help@example.com'}).getAttribute('href'),'mailto:help@example.com');
    await page.getByLabel('Sales channel').selectOption('amazon');
    await page.waitForURL(/channel=amazon/);
    assert.equal(await support.getByText('mailto:help@example.com').count(),0);
    assert.match(await products.innerText(),/amazon\.com/);
    await page.getByLabel('Sales channel').selectOption('dtc');
    await page.waitForURL(/channel=dtc/);
    await support.getByText('mailto:help@example.com').waitFor();
    await page.evaluate(()=>{Hub.set('identity',{id:'different-brand',website:'https://empty.example'});Hub.render();});
    await support.getByText('Needs link',{exact:true}).waitFor();
    assert.equal(await support.getByText('mailto:help@example.com').count(),0);
    await edit(groups[4]);
    await support.getByLabel('Destination link').fill('support@empty.example');
    await save(groups[4]);
    await support.getByText('mailto:support@empty.example',{exact:true}).waitFor();
    assert.deepEqual(errors,[]);
  } finally {await browser.close();}
});

test('MOSH shows its documented product when only foreign samples exist and remote updates preserve a brand edit',async()=>{
  const browser=await chromium.launch();
  try {
    const page=await browser.newPage();
    page.setDefaultTimeout(2500);
    await page.goto(locationFor('/brand/resources/products'));
    await page.evaluate(()=>Hub.set('identity',{name:'Mosh',website:'https://moshlife.com/'}));
    if(origin) await page.route('**/api/preview/quikr-destinations?*',route=>route.fulfill({json:{
      subscription:'https://moshlife.com/account/login',tracking:'https://moshlife.com/pages/order-tracking',support:'mailto:hi@moshlife.com'
    }}));
    await page.goto(locationFor(route));
    const products=page.getByRole('region',{name:'Find products'});
    await products.getByText('Peanut Butter Cup',{exact:true}).waitFor();
    assert.doesNotMatch(await products.innerText(),/fieldwork\.example/);
    const tracking=page.getByRole('region',{name:'Track an order'});
    await tracking.getByRole('button',{name:'Edit'}).click();
    await tracking.getByLabel('Destination link').fill('https://moshlife.com/custom-track');
    await tracking.getByLabel('Keywords').fill('parcel status');
    await tracking.getByRole('button',{name:'Save',exact:true}).click();
    await page.evaluate(()=>Hub.set('quikr.discovered.moshlife.com',{updated:Date.now(),links:{tracking:'https://moshlife.com/updated-track'}}));
    await page.reload();
    await tracking.getByText('https://moshlife.com/custom-track',{exact:true}).waitFor();
    await tracking.getByRole('button',{name:'Edit'}).click();
    await tracking.getByRole('button',{name:'Use Hommio default'}).click();
    await tracking.getByRole('button',{name:'Save',exact:true}).click();
    await tracking.getByText('https://moshlife.com/updated-track',{exact:true}).waitFor();
    await tracking.getByText('parcel status',{exact:true}).waitFor();
  } finally {await browser.close();}
});

test('desktop and mobile show product name and effective URL within one second on direct and sidebar entry',async()=>{
  const browser=await chromium.launch();
  try {
    for(const [width,mosh] of [[1440,false],[390,false],[1440,true],[390,true]]){
      const page=await browser.newPage({viewport:{width,height:900}});
      if(mosh) await page.addInitScript(()=>localStorage.setItem('hommio.brand.v11.identity',JSON.stringify({name:'Mosh',website:'https://moshlife.com/'})));
      const name=mosh?'Peanut Butter Cup':'Daybreak blend';
      const target=mosh?/moshlife\.com\/products\/peanut-butter-cup/:/fieldwork\.example\/products\/daybreak-blend/;
      const product=page.getByRole('region',{name:'Find products',exact:true});
      const visible=async()=>{
        await product.getByText(name,{exact:true}).waitFor({timeout:1800});
        await product.getByRole('link',{name:target}).waitFor({timeout:1800});
        return page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));
      };
      await page.goto(locationFor(route),{waitUntil:'commit'});
      const direct=await visible();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.goto(locationFor('/brand/resources/products'));
      if(width<600) await page.getByRole('button',{name:'Open navigation'}).click();
      await page.evaluate(()=>document.addEventListener('click',()=>{window.startQuikr=performance.now();},{once:true,capture:true}));
      await page.locator('#nav-resources').getByRole('link',{name:'Quikr',exact:true}).click();
      const switched=await visible()-await page.evaluate(()=>window.startQuikr);
      console.log(width+'px · '+(origin||'offline')+' · '+name+' and URL · direct '+Math.round(direct)+' ms · sidebar '+Math.round(switched)+' ms');
      assert.ok(direct<1000 && switched<1000);
      await page.close();
    }
  } finally {await browser.close();}
});
