const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {readFileSync}=require('node:fs');
const {DatabaseSync}=require('node:sqlite');
const origin='http://127.0.0.1:4180';
const base=origin+'/brand/resources/community';
const ui='docs/design/brand-hub-v1.1/';
const account={customer:{id:7,status:1},authUser:{id:'community-test'},channels:['amazon'],access:{canWriteConfig:true,role:'Admin'}};
const env='amazon-env:7:community-test';
const html=readFileSync(ui+'index.html','utf8')
  .replace('<head>','<head><base href="/brand-ui-assets/"><script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script>')
  .replace('<!-- first business read -->',()=>'<script>'+readFileSync(ui+'first-resource-read.js','utf8')+'</script>')
  .replace('<script defer src="./amazon-resources.js"></script>','$&<link rel="stylesheet" href="./sandbox-catalog.css"><script defer src="./sandbox-catalog.js"></script>');
const btn=(scope,name)=>scope.getByRole('button',{name,exact:true});
const link=(scope,name)=>scope.getByRole('link',{name,exact:true});
const measure=async(t,what,action,locator)=>{
  const started=Date.now();
  await action();
  await locator.waitFor();
  const visible=await locator.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
    const box=el.getBoundingClientRect();
    resolve(box.bottom>0&&box.top<innerHeight&&box.width>0);
  }))));
  const ms=Date.now()-started;
  t.diagnostic(what+' '+ms+' ms');
  assert.ok(visible&&ms<1000,what+' visible within 1s');
};
test('Community uses the imported Amazon catalog, the consumer feed and isolated Analytics',async t=>{
  const {createBatch}=await import('../../'+ui+'sandbox-batch.mjs');
  const batch=createBatch(new DatabaseSync(':memory:'));
  await batch.run('qa','initial');
  const browser=await chromium.launch({channel:'chrome'});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:987,height:882}});
  page.setDefaultTimeout(3600);
  const writes=[],errors=[];
  page.on('request',req=>{
    if(!req.url().startsWith(origin+'/')&&req.url().startsWith('http'))writes.push(req.url());
  });
  page.on('pageerror',e=>{errors.push(e.message);t.diagnostic(e.message)});
  page.on('console',msg=>{if(msg.type()==='error')t.diagnostic(msg.text().slice(0,210))});
  await page.addInitScript(key=>{
    if(window!==window.top)return; // Only the Brand Hub owns the environment switch.
    if(!localStorage.getItem(key)){
      localStorage.setItem(key,'batch');
      localStorage.setItem(key+':setup:batch',JSON.stringify({brandName:'Tester',sellingAccounts:[{
        id:'sample',verified:true,label:'My test shop',marketplace_code:'US',marketplace_id:'ATVPDKIKX0DER',
        marketplace_domain:'amazon.com',storefront_url:'https://www.amazon.com/s?me=SBTEST01',seller_id:'SBTEST01',status:'active'
      }]}));
    }
  },env);
  await page.route('**/brand/**',r=>r.fulfill({contentType:'text/html',body:html}));
  await page.route('**/dev/amazon-sandbox/catalog',r=>r.fulfill({json:{batch:batch.status('qa')}}));
  await page.route('**/dev/amazon-sandbox/attribution',r=>r.fulfill({json:{reports:[],sources:[]}}));
  await page.route('**/api/**',r=>{
    const req=r.request(),url=new URL(req.url());
    if(req.method()!=='GET'||/community|amazon-setup/.test(url.pathname))writes.push(req.url());
    const now=Date.now(),offset=url.searchParams.get('range')==='yesterday'?86400000:0;
    const json=url.pathname.endsWith('/me')?account:url.pathname.endsWith('dashboard-metrics')?
      {channel:'amazon',from:new Date(now-offset-3600000),to:new Date(now-offset+3600000),readings:[],reports:[],community:{total:888,posts:[],products:[],enabled:true}}:
      {enabled:true,posts:[]};
    return r.fulfill({json});
  });
  const go=url=>page.goto(url,{waitUntil:'domcontentloaded'});
  const shop=page.getByText('My test shop · US',{exact:true});
  const main=page.locator('main');
  const card=main.locator('[data-community-card]').first();
  const nav=name=>link(main,name).click();
  const title=card.locator('h2');
  const frame=page.frameLocator('[data-consumer-home]');
  const feed=frame.locator('[data-community-post]');
  await measure(t,'Storefront direct',()=>go(base),shop);
  await main.locator('.amazon-storefront-heading .sandbox-badge').waitFor();
  const sync=main.getByLabel('Sync incoming posts');
  const original=batch.status('qa');
  await sync.uncheck();
  await page.getByText('Sync setting saved',{exact:true}).waitFor();
  await measure(t,'Library click',()=>nav('Content Library'),title);
  await page.getByText('Showing 6 of 45 reviews').waitFor();
  const first=await title.innerText();
  const firstId=await card.getAttribute('data-community-card');
  await btn(card,'Hide').click();
  await page.getByText('Showing 6 of 44 reviews').waitFor();
  await measure(t,'Library direct',()=>go(base+'/library'),title);
  await btn(main,'Hidden (1)').click();
  assert.equal(await title.innerText(),first);
  await btn(card,'Restore').click();
  await btn(main,'Visible (45)').click();
  assert.equal(await title.innerText(),first);
  await measure(t,'Storefront click',()=>nav('Discovery'),shop);
  assert.equal(await sync.isChecked(),false);
  await sync.check();
  await page.getByText('Sync setting saved',{exact:true}).waitFor();
  await measure(t,'Preview click',()=>nav('Consumer Preview'),feed.first().locator('h2'));
  assert.equal(await feed.count(),45);
  const story=frame.locator('[data-community-post="'+firstId+'"]');
  await story.locator('.story-cover img').evaluate(img=>img.decode());
  assert.equal(await story.locator('.story-cover img').evaluate(img=>img.naturalWidth>0),true);
  await story.locator('.save-dot').click();
  await story.locator('.save-dot[aria-pressed=true]').waitFor();
  await story.locator('.story-open').click();
  await frame.getByRole('dialog').getByText(first,{exact:true}).waitFor();
  await btn(frame,'Close').click();
  await story.locator('.product-strip').click();
  await frame.getByRole('dialog').getByText(/B0SB/).waitFor();
  await btn(frame,'Close').click();
  await page.waitForTimeout(1300); // consumer's continuous 1s impression threshold
  await frame.getByRole('button',{name:'Amazon',exact:true}).click();
  await page.waitForTimeout(1100);
  const preview=page.url();
  await measure(t,'Preview direct',()=>go(preview),feed.first().locator('h2'));
  await story.locator('.save-dot[aria-pressed=true]').waitFor();
  const region=page.getByRole('region',{name:'Community',exact:true});
  const metric=name=>region.locator('[data-community-metric]').filter({hasText:name}).locator('strong');
  const reportField=metric('Published');
  const analytics=origin+'/brand/analytics?section=belonging';
  const focusReport=async()=>{await reportField.waitFor();await reportField.scrollIntoViewIfNeeded();};
  await measure(t,'Analytics click',async()=>{await link(page,'Analytics').click();await focusReport();},reportField);
  assert.equal(await metric('Published').innerText(),'45');
  const row=region.getByRole('row').filter({hasText:first}).first();
  assert.deepEqual((await row.getByRole('cell').allTextContents()).slice(-4),['1','1','100.0%','1']);
  assert.equal(await metric('Content Clicks').innerText(),'1');
  assert.equal(await metric('Product Clicks').innerText(),'1');
  assert.ok(Number(await metric('Impressions').innerText())>0);
  await measure(t,'Analytics direct',async()=>{await go(analytics);await focusReport();},reportField);
  assert.equal(await metric('Product Clicks').innerText(),'1');
  await page.getByRole('combobox',{name:'Date range'}).selectOption('yesterday');
  await page.waitForURL(/range=yesterday/);
  await metric('Impressions').filter({hasText:/^0$/}).waitFor();
  assert.equal(await metric('Content Clicks').innerText(),'0');
  assert.equal(await metric('Product Clicks').innerText(),'0');
  assert.equal(await reportField.innerText(),'45');
  await go(base+'/library');
  for(const [width,zoom] of [[820,1],[987,1],[1366,1.25],[1920,1]]){
    await page.setViewportSize({width,height:900});
    await page.evaluate(zoom=>document.body.style.zoom=zoom,zoom);
    await btn(card,'Hide').waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await btn(main,'Load more reviews').click();
  await page.getByText('Showing 12 of 45 reviews').waitFor();
  await main.getByRole('combobox',{name:'Product'}).selectOption({index:2});
  await page.getByText('Showing 1 of 1 reviews').waitFor();
  await btn(card,'Read review').click();
  await page.getByRole('heading',{name:'Original Review'}).waitFor();
  await go(base);
  await btn(page,'Turn off Community').click();
  await btn(page.getByRole('dialog'),'Turn off Community').click();
  await page.getByRole('heading',{name:'Community is off'}).waitFor();
  await btn(page,'Turn on Community').click();
  await btn(page.getByRole('dialog'),'Turn on Community').click();
  await shop.waitFor();
  await batch.run('qa','update');
  await go(base+'/library');
  await btn(main,'Visible (44)').waitFor();
  await syncPausedAndRestored();
  async function syncPausedAndRestored(){
    await nav('Discovery');
    await sync.uncheck();
    await page.getByText('Sync setting saved',{exact:true}).waitFor();
    await batch.run('qa','initial');
    await go(base);
    await page.getByText(/44 visible reviews/).waitFor();
    await sync.check();
    await page.getByText(/45 visible reviews/).waitFor();
    await nav('Content Library');
    await btn(main,'Visible (45)').waitFor();
    assert.equal(batch.status('qa').rows.length,original.rows.length);
  }
  batch.reset('qa');
  await go(base+'/library');
  await page.getByText('No reviews to display.').waitFor();
  await nav('Consumer Preview');
  await frame.getByRole('heading',{name:'Community is hidden'}).waitFor();
  assert.deepEqual(writes,[]);
  assert.deepEqual(errors,[]);
});

test('Production moderation uses the same controls with a scoped API and no sandbox data',async t=>{
  const browser=await chromium.launch({channel:'chrome'});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  page.setDefaultTimeout(3000);
  const id='00000000-0000-4000-8000-000000000023';
  const post={id,title:'Verified fixture',body:'A long day out',author:'Casey',rating:4,source:'amazon_review',
    product_id:'amazon-item',product_title:'Oat bar',posted_at:'2026-12-20T12:00:00Z',amazon_hidden:false};
  const calls=[],unexpected=[];
  let writable=true;
  await page.route('**/brand/**',r=>r.fulfill({contentType:'text/html',
    body:writable?html:html.replace('"canWriteConfig":true','"canWriteConfig":false')}));
  await page.route('**/dev/**',r=>{unexpected.push(r.request().url());return r.abort();});
  await page.route('**/api/**',r=>{
    const req=r.request(),url=new URL(req.url());
    if(url.pathname==='/api/admin/community'&&url.searchParams.get('channel')==='amazon'&&url.searchParams.get('view')==='live'){
      if(req.method()==='GET')return r.fulfill({json:{enabled:true,reviewVisibility:true,posts:[post]}});
      const body=req.postDataJSON();
      calls.push(body);
      post.amazon_hidden=body.hidden;
      return r.fulfill({json:{id,hidden:post.amazon_hidden}});
    }
    if(req.method()!=='GET')unexpected.push(req.url());
    return r.fulfill({json:url.pathname.endsWith('/me')?account:{}});
  });
  await page.goto(base+'/library');
  await btn(page,'Hide').click();
  await btn(page,'Hidden (1)').click();
  await page.reload();
  await btn(page,'Restore').click();
  await btn(page,'Visible (1)').click();
  await page.getByRole('heading',{name:post.title}).waitFor();
  assert.equal(await page.locator('.sandbox-badge').count(),0);
  assert.deepEqual(calls,[true,false].map(hidden=>({action:'set-review-hidden',id,hidden})));
  writable=false;
  await page.reload();
  await page.getByRole('heading',{name:post.title}).waitFor();
  assert.equal(await btn(page,'Hide').count(),0);
  assert.deepEqual(unexpected,[]);
});
