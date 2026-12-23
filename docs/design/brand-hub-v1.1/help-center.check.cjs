const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { chromium } = require('playwright');

const origin = 'http://127.0.0.1:4180';
const home = origin + '/brand/help-center';

test('Notion import preserves the published handbook and rejects unsupported content', async () => {
  const { parseGuide, serialize } = await import('../../../scripts/import-help-center.mjs');
  const source = readFileSync(join(__dirname,'../../../docs/help-center/source.md'),'utf8');
  const guide = parseGuide(source);
  assert.equal(guide.topics.length,9);
  assert.equal(guide.articles.length,24);
  assert.equal(guide.articles.flatMap(a=>a.blocks).filter(b=>!b.heading).length + guide.intro.length,134);
  assert.equal(guide.articles.flatMap(a=>a.blocks).filter(b=>b.heading).length,5);
  assert.equal(readFileSync(join(__dirname,'help-guide.js'),'utf8'),serialize(guide));
  for(const bad of [source.slice(0,300),source+'\n![lost](file)',source.replace('## Analytics','## Unknown')]){
    assert.throws(()=>parseGuide(bad));
  }
});

test('DTC help, reading, search, deep links, permissions and workspace navigation',async t=>{
  const browser = await chromium.launch({channel:'chrome'});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1440,height:960},permissions:['clipboard-read','clipboard-write']});
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.setDefaultTimeout(4500);
  const shell=readFileSync(join(__dirname,'index.html'),'utf8').replace('<head>','<head><base href="/brand-ui-assets/">');
  let role='Admin',toki='disconnected';
  await page.route(origin+'/brand/**',route=>{
    const account={authUser:{id:'test',email:'admin@example.test'},customer:{id:7,nickname:'My store'},channels:['dtc','amazon'],access:{role,canWriteConfig:true,canWriteBrandInfo:role==='Admin'}};
    return route.fulfill({contentType:'text/html',body:shell.replace('<script src="./workspace-context.js">','<script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script><script src="./workspace-context.js">')});
  });
  // The browser uses a controlled session. The real guide endpoint is checked in help-center.test.ts.
  await page.route(origin+'/brand-ui-assets/help-guide.js',route=>route.fulfill({
    contentType:'text/javascript',path:join(__dirname,'help-guide.js')
  }));
  await page.route(origin+'/api/**',route=>route.fulfill({json:{providers:{toki:{status:toki}}}}));
  const nav=page.locator('#sidebar').getByText('Help Center',{exact:true});
  const main=page.locator('main');
  const search=main.getByRole('searchbox');
  const topic=main.locator('.hc-topic').filter({hasText:'Orders & Batches'}).getByText('2 articles');
  const snap=async name=>{if(process.env.HC_SHOTS)await page.screenshot({path:process.env.HC_SHOTS+'/'+name+'.png'});};
  const fits=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.goto(home,{waitUntil:'commit'});
  await nav.waitFor();
  await topic.waitFor();
  const direct=await page.evaluate(()=>performance.now());
  await page.locator('#nav-settings a[href$="/account"]').click();
  const start=await page.evaluate(()=>performance.now());
  await nav.click();
  await topic.waitFor();
  const switched=await page.evaluate(()=>performance.now())-start;
  console.log('Time to Orders & Batches count (ms)',{direct,switched});
  assert.ok(direct<1000&&switched<1000);
  assert.equal(await main.locator('.hc-topic').count(),9);
  await snap('home');
  await main.locator('.hc-intro summary').click();
  const guide=await page.evaluate(()=>window.Hub.helpGuide);
  const checkText=async (parent,blocks)=>{
    const content=await parent.textContent();
    for(const b of blocks){
      if(b.heading){
        for(const part of b.heading.split(' ｜ '))assert.ok(content.includes(part),part);
      }else{
        assert.ok(content.includes(b.label),b.label);
        assert.ok(content.includes(b.text),b.label);
      }
    }
  };
  await checkText(main.locator('.hc-intro'),guide.intro);
  for(const [index,article] of guide.articles.entries()){
    if(!index)await main.locator('.hc-quick a').first().click();
    else await main.locator('.hc-pager a').last().click();
    assert.equal(page.url(),home+'/'+article.id);
    await checkText(main.locator('article'),article.blocks);
    await fits();
  }
  await nav.click();
  for(const [width,zoom] of [[689,1],[809,1],[1150,1.5],[1920,1],[1440,1]]){
    await page.setViewportSize({width,height:960});
    await page.evaluate(z=>document.body.style.zoom=z,zoom);
    await fits();
    await main.locator('.hc-topic').filter({hasText:'Banners & Campaigns'}).click();
    await main.getByText('Schedule a campaign and choose who sees it',{exact:true}).first().click();
    await main.locator('article').getByText('3. Set Priority and click Next.',{exact:true}).waitFor();
    await fits();
    if(width===1440){
      await main.getByText(/Display time zone/).waitFor();
      await snap('article');
      await main.locator('.hc-toc a').filter({hasText:'Audience'}).click();
      await main.locator('.hc-target').filter({hasText:'Target all cards'}).waitFor();
      await main.locator('.hc-toc a[aria-current]').filter({hasText:'Audience'}).waitFor();
    }
    if(width===809)await snap('narrow');
    await main.getByRole('link',{name:'Help Center',exact:true}).click();
  }
  await search.fill('SN');
  const results=main.locator('.hc-result');
  assert.ok(await results.count()>=3);
  await snap('search');
  await results.filter({hasText:'Received a card but cannot find the SN?'}).first().click();
  await page.locator('details[open] summary').filter({hasText:'Received a card'}).waitFor();
  await page.locator('details[open]').getByText(/leading zeros/).waitFor();
  await main.getByRole('button',{name:'Copy link'}).click();
  assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),page.url());
  await page.reload();
  await page.locator('details[open]').getByText(/leading zeros/).waitFor();
  await main.locator('.hc-pager a').last().click();
  assert.match(page.url(),/rewards-and-syncing/);
  await main.locator('.hc-pager a').first().click();
  await search.fill('Campaigns → Banner');
  await results.first().waitFor();
  await search.fill('not-a-real-topic');
  await main.getByText(/No results/).waitFor();
  await search.fill('leading zeros');
  await results.filter({hasText:'Batches'}).first().click();
  await page.locator('.hc-target').getByText(/leading zeros/).waitFor();
  await page.goBack();
  await results.filter({hasText:'Received a card'}).click();
  await page.locator('details[open]').getByText(/leading zeros/).waitFor();
  await search.fill('leading zeros');
  await results.filter({hasText:'Received a card'}).click();
  await page.locator('details[open]').getByText(/leading zeros/).waitFor();
  await page.route(origin+'/brand-ui-assets/help-guide.js',route=>route.fulfill({status:503}),{times:1});
  await page.goto(home+'/coupons');
  await main.getByRole('button',{name:'Try again'}).click();
  await main.getByRole('link',{name:'Open Coupons'}).click();
  assert.equal(page.url(),origin+'/brand/resources/rewards');
  await page.goto(home+'/shopify');
  await main.getByRole('link',{name:'Open Integrations'}).waitFor();
  role='Member';toki='connected';
  await page.reload();
  await main.locator('article').waitFor();
  assert.equal(await main.getByRole('link',{name:'Open Integrations'}).count(),0);
  await page.goto(home+'/coupons');
  await page.locator('#sidebar a[href$="/membership"]').waitFor();
  await main.locator('article').waitFor();
  assert.equal(await main.getByRole('link',{name:'Open Coupons'}).count(),0);
  await page.getByLabel('Sales channel').selectOption('amazon');
  await page.waitForURL(origin+'/brand/analytics');
  await page.goto(home+'/shopify');
  await page.waitForURL(origin+'/brand/analytics');
  assert.equal(await nav.count(),0);
  await page.getByLabel('Sales channel').selectOption('dtc');
  await nav.waitFor();
  await nav.click();
  await topic.waitFor();
  assert.deepEqual(errors,[]);
});
