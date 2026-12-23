const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {chromium} = require('playwright');
const origin = 'http://127.0.0.1:4180';
const shell = readFileSync('docs/design/brand-hub-v1.1/index.html','utf8');
const firstRead = readFileSync('docs/design/brand-hub-v1.1/first-resource-read.js','utf8');
const resources = '/brand/resources/';
const settings = '/brand/settings/integrations';
const setupPanel=page=>page.getByRole('region',{name:'Brand setup',exact:true});
function dashboard(state,canWrite){
  const tasks=[
    ['shopify','Shopify connection',state.shopify==='connected'],
    ['domain','Store domain',state.ready],['products','Product sync',state.ready],['brand','Brand identity',true],
    ['klaviyo','Klaviyo connection',state.klaviyo==='connected'],
    ['home','Consumer home',state.ready],['destinations','Purchase links',state.ready],
    ['services','Service links',true],['batch','Registered cards',state.ready],
  ].map(([id,label,done])=>({id,label,complete:!!done,
    status:id==='klaviyo'?({disconnected:'Not connected',connected:'Connected',refresh_required:'Refresh needed',unknown:'Could not verify'})[state.klaviyo]:
      done?'Ready':'Needs attention'}));
  const completed=tasks.filter(t=>t.complete).length;
  return {channel:'dtc',revision:'v1',canWrite,tasks,core:{completed,total:tasks.length},complete:completed===tasks.length,
    experienceReady:!!state.ready,shopifyState:state.shopify};
}

async function workspace(t) {
  const browser = await chromium.launch({channel:'chrome'});
  t.after(()=>browser.close());
  const page = await browser.newPage({viewport:{width:1280,height:840}});
  page.setDefaultTimeout(2500);
  const account = {authUser:{id:'test'},customer:{id:71,nickname:'Tea brand'},access:{canWriteConfig:true,canWriteBrandInfo:true}};
  const state = {shopify:'disconnected',toki:'disconnected',klaviyo:'disconnected',amazon:'disconnected',products:[],sync:false};
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  t.after(()=>assert.deepEqual(errors,[]));
  await page.route(origin+'/brand/**',r=>{
    const html=shell.replace('<head>','<head><base href="/brand-ui-assets/"><script type="application/json" id="brand-account">'+JSON.stringify(account)+'</script>');
    return r.fulfill({contentType:'text/html',body:r.request().url().includes('/brand/analytics?channel=dtc')
      ?html.replace('<!-- first business read -->',()=>'<script>'+firstRead+'</script>'):html});
  });
  await page.route('**/api/**',async r=>{
    const url=new URL(r.request().url()),p=url.pathname,q=url.searchParams;
    const channel=q.get('channel')||'dtc',canWrite=account.access.canWriteConfig;
    const providers=Object.fromEntries((channel==='dtc'?['shopify','toki','klaviyo']:['amazon']).map(id=>[id,{status:state[id]}]));
    const shop=state.shopify==='connected'?'tea.myshopify.com':null;
    const send=json=>r.fulfill({json});
    if(p==='/api/auth/me')return send(account);
    if(p==='/api/brand-config')return send({shopifyOAuthAppConfigured:true,shopifyStoreSelectionConfigured:!!state.selectStore});
    if(p==='/api/brand/identity')return send({brand:{brandName:'Tea brand'},canSave:true});
    if(p==='/api/admin/dashboard-metrics')return send({readings:[{key:'active_household',display:state.households??'0'},{key:'total_card_opens',display:state.opens??'0'}]});
    if(p==='/api/admin/integration-status')return state.fail?r.fulfill({status:503,json:{}}):send({providers,channel,membershipLevels:[]});
    if(p==='/api/admin/setup-status'&&q.get('scope')==='dashboard'){
      state.dashboardReads=(state.dashboardReads||0)+1;
      if(channel==='dtc'&&q.get('readiness')==='1')return send(dashboard(state,canWrite));
      return send({core:{completed:0,total:3},tasks:[{id:'shopify',status:'Not Connected'}]});
    }
    if(p==='/api/admin/setup-status'&&q.get('scope')==='product-guidance')return send({channel,store:state.shopify,products:state.sync});
    if(p==='/api/admin/products')return send({channel,products:state.products,shop});
    if(p==='/api/admin/quikr')return send({shortcuts:[],links:[]});
    if(p==='/api/toki/settings')return send({connected:false});
    if(p==='/api/reorder/products')return send({products:[],canWrite});
    if(p==='/api/admin/coupons')return send({channel,shop,source:'shopify',canWrite,coupons:[],tokiBound:state.toki==='connected'});
    if(p==='/api/admin/campaigns')return send({channel,klaviyoImport:true,campaigns:[]});
    if(p==='/api/admin/campaigns/klaviyo')return r.fulfill({status:409,json:{error:'Connect this store to Shopify and Klaviyo first.'}});
    return send({});
  });
  const go=(path,channel='dtc')=>page.goto(origin+'/brand/'+path+'?channel='+channel,{waitUntil:'domcontentloaded'});
  const guide=page.locator('main .hub-guidance:visible');
  const link=async (label,path,root=guide)=>{
    const target=root.getByRole('link',{name:label,exact:true});
    await target.waitFor();
    assert.match(await target.getAttribute('class'),/\bprimary\b/);
    await target.click();
    await page.waitForURL(u=>u.pathname===path);
  };
  return {page,account,state,go,guide,link};
}

test('DTC Analytics starts with the real setup progress and direct links even without any accounts',async t=>{
  const {page,state,go,guide,link}=await workspace(t);
  const panel=setupPanel(page);
  await go('analytics');
  await panel.getByText('Brand Hub Setup',{exact:true}).waitFor();
  await page.waitForLoadState('networkidle');
  assert.equal(state.dashboardReads,1);
  assert.equal(await guide.count(),0);
  assert.match(await panel.innerText(),/2 \/ 9 checks complete/);
  assert.deepEqual(await panel.getByRole('progressbar').evaluate(el=>[el.value,el.max]),[2,9]);
  assert.match(await panel.innerText(),/sync.*products.*reorder/is);
  assert.match(await panel.innerText(),/customer profiles/i);
  assert.match(await panel.innerText(),/segments/i);
  assert.match(await panel.innerText(),/customer activity/i);
  assert.doesNotMatch(await panel.innerText(),/Toki|Coupons|Community|Store domain|Service links/i);
  assert.equal(await panel.getByRole('link',{name:'Open Checklist'}).count(),1);
  await link('Connect Shopify',settings+'/shopify',panel);
  state.shopify='connected';
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Analytics',exact:true}).click();
  await panel.getByText(/3 \/ 9 checks complete/).waitFor();
  assert.equal(await panel.getByRole('link',{name:'Connect Shopify'}).count(),0);
  await link('Connect Klaviyo',settings+'/klaviyo',panel);
  state.shopify='disconnected';
  state.klaviyo='connected';
  await go('analytics');
  await panel.getByRole('link',{name:'Connect Shopify'}).waitFor();
  assert.equal(await panel.getByRole('link',{name:'Connect Klaviyo'}).count(),0);
  state.shopify='connected';
  await go('analytics');
  await panel.getByText(/Store domain/).waitFor();
  assert.equal(await panel.getByRole('listitem').count(),3);
  assert.equal(await guide.count(),0);
  state.ready=true;
  await go('analytics');
  await guide.getByRole('link',{name:'Preview'}).waitFor();
  assert.equal(await panel.count(),0);
});

const topSetup=page=>page.locator('#topbar').getByRole('link',{name:'Setup',exact:true});

test('Topbar Setup stays available after Analytics hides completed setup',async t=>{
  const {page,account,state,go}=await workspace(t);
  account.access.role='Admin';
  Object.assign(state,{shopify:'connected',klaviyo:'connected',ready:true,households:'146',opens:'194'});
  const setup=topSetup(page);
  const progress=page.getByText('9 / 9 checks complete',{exact:true});
  const metric=page.locator('[data-analyse-metric="active_household"]').getByText('146',{exact:true});
  await page.route('**/api/admin/setup-status?*',route=>{
    const query=new URL(route.request().url()).searchParams;
    if(query.has('scope'))return route.fallback();
    return route.fulfill({json:{...dashboard(state,true),channel:query.get('channel')}});
  });
  async function measure(label,field,trigger){
    if(trigger){
      await page.evaluate(()=>document.addEventListener('click',e=>window.navStart=e.timeStamp,{once:true,capture:true}));
      await trigger.click();
    }
    await field.waitFor();
    const ms=await field.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
      const box=el.getBoundingClientRect();
      resolve(box.top>=0&&box.bottom<=innerHeight?Math.round(performance.now()-(window.navStart||0)):Infinity);
    }))));
    console.log(label,ms,'ms');
    assert.ok(ms<1000);
  }
  await go('analytics');
  await measure('Analytics direct',metric);
  await page.waitForLoadState('networkidle');
  assert.equal(state.dashboardReads,1);
  assert.equal(await setupPanel(page).count(),0);
  assert.equal(await setup.getAttribute('href'),'/brand/setup-status');
  for(const [width,zoom] of [[689,1],[1280,1],[1440,1],[1920,1],[1150,1.5]]){
    await page.setViewportSize({width,height:900});
    await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
    const box=await setup.boundingBox(),channel=await page.locator('#topbar .channel-select').boundingBox();
    assert.ok(box.x>=channel.x+channel.width&&box.x+box.width<=width&&box.x>width/2);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await setup.click({trial:true});
  }
  await measure('Setup from topbar',progress,setup);
  assert.equal(await setup.getAttribute('aria-current'),'page');
  await measure('Analytics from sidebar',metric,page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Analytics',exact:true}));
  await go('setup-status');
  await measure('Setup direct',progress);
  await go('analytics','amazon');
  const request=page.waitForRequest(r=>r.url().includes('/api/admin/setup-status?')&&!r.url().includes('scope='));
  await setup.click();
  assert.equal(new URL((await request).url()).searchParams.get('channel'),'amazon');
  await progress.waitFor();
});

test('Invited members can browse Analytics and batches without entering Brand Hub Setup',async t=>{
  const {page,account,state,go}=await workspace(t);
  const batchId='1327c521-82d4-4bda-8d1c-c2deb722bf72';
  const orderId='TEST-ORDER';
  state.households='146';
  state.amazon='connected';
  account.access={role:'Member',sharedOnly:true,canWriteConfig:true,canWriteBrandInfo:false};
  await page.route('**/api/admin/orders?*',route=>route.fulfill({json:{
    orders:[{id:orderId,template:'Sample magnet',quantity:1,stage:'design_in_progress',createdAt:'2026-12-01'}],
  }}));
  await page.route('**/api/admin/batches?*',route=>route.fulfill({json:{
    defaultCapacity:1000,orders:[{id:orderId,boxes:[{id:batchId,quantity:1,capacity:1000,sns:['CARD-TEST']}]}],
  }}));
  await page.route('**/api/admin/setup-status?*scope=experience*',route=>route.fulfill({json:{experienceReady:true}}));
  const metric=page.locator('[data-analyse-metric="active_household"]').getByText('146',{exact:true});
  const checklist=page.locator('a[href="/brand/setup-status"]');
  const sidebar=page.getByRole('navigation',{name:'Main navigation'});
  async function checkAnalytics(){
    await metric.waitFor();
    const paint=await page.evaluate(()=>performance.now());
    await page.waitForLoadState('networkidle');
    assert.equal(await setupPanel(page).count(),0);
    assert.equal(await page.locator('[data-setup-dashboard]').count(),0);
    assert.equal(await checklist.count(),0);
    assert.equal(state.dashboardReads||0,0);
    return paint;
  }
  await go('analytics');
  const direct=await checkAnalytics();
  const directoryStart=await page.evaluate(()=>performance.now());
  await sidebar.getByRole('link',{name:'Batches',exact:true}).click();
  const batch=page.getByRole('link',{name:batchId,exact:true});
  await batch.waitFor();
  const directorySwitch=await page.evaluate(()=>performance.now())-directoryStart;
  await page.getByRole('row').filter({has:batch}).getByText('Ready',{exact:true}).waitFor();
  assert.equal(await checklist.count(),0);
  const detailStart=await page.evaluate(()=>performance.now());
  await batch.click();
  const batchTitle=page.getByRole('heading',{name:batchId,exact:true});
  await batchTitle.waitFor();
  const detailSwitch=await page.evaluate(()=>performance.now())-detailStart;
  assert.equal(await checklist.count(),0);
  const started=await page.evaluate(()=>performance.now());
  await sidebar.getByRole('link',{name:'Analytics',exact:true}).click();
  const switched=await checkAnalytics()-started;
  console.log('Member active households painted in ms',{direct,switched});
  assert.ok(direct<1000&&switched<1000);
  for(const [width,zoom] of [[689,1],[1150,1.5],[1280,1],[1920,1]]){
    await page.setViewportSize({width,height:900});
    await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
    assert.ok(await metric.isVisible());
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  await go('magnets/batches');
  await batch.waitFor();
  const directoryDirect=await page.evaluate(()=>performance.now());
  assert.equal(await checklist.count(),0);
  await go('magnets/batches/'+batchId);
  await batchTitle.waitFor();
  const detailDirect=await page.evaluate(()=>performance.now());
  assert.equal(await checklist.count(),0);
  console.log('Member batch field painted in ms',{directoryDirect,directorySwitch,detailDirect,detailSwitch});
  assert.ok([directoryDirect,directorySwitch,detailDirect,detailSwitch].every(ms=>ms<1000));
  await go('setup-status');
  await page.waitForURL(url=>url.pathname==='/brand/analytics');
  await checkAnalytics();
  delete account.access.sharedOnly;
  await go('analytics','amazon');
  await checkAnalytics();
  account.access={role:'Admin',canWriteConfig:true,canWriteBrandInfo:true};
  await go('analytics');
  await setupPanel(page).getByText('Brand Hub Setup',{exact:true}).waitFor();
  await topSetup(page).waitFor();
  assert.equal(await checklist.count(),2);
  await sidebar.getByRole('link',{name:'Batches',exact:true}).click();
  await batch.waitFor();
  await topSetup(page).waitFor();
  await checklist.waitFor();
  await page.getByRole('row').filter({has:batch}).getByText('Ready',{exact:true}).waitFor();
  await batch.click();
  await batchTitle.waitFor();
  await topSetup(page).waitFor();
  await checklist.waitFor();
  await topSetup(page).click();
  await page.getByRole('heading',{name:'Brand Hub Setup',exact:true}).waitFor();
});

test('Analytics distinguishes reconnect, unverified, read-only, and only Klaviyo left',async t=>{
  const {page,state,go,guide,account}=await workspace(t);
  const panel=setupPanel(page);
  Object.assign(state,{shopify:'attention',klaviyo:'refresh_required'});
  await go('analytics');
  await panel.getByText('Needs Attention',{exact:true}).waitFor();
  for(const provider of ['Shopify','Klaviyo']){
    const target=panel.getByRole('link',{name:'Reconnect '+provider,exact:true});
    assert.equal(new URL(await target.getAttribute('href'),origin).pathname,settings+'/'+provider.toLowerCase());
  }
  Object.assign(state,{shopify:'unknown',klaviyo:'unknown'});
  await go('analytics');
  const retry=panel.getByRole('button',{name:'Retry',exact:true});
  await retry.waitFor();
  assert.equal(await panel.getByRole('link',{name:/connect/i}).count(),0);
  assert.equal(await guide.count(),0);
  Object.assign(state,{shopify:'connected',klaviyo:'disconnected',ready:true});
  await retry.click();
  await panel.getByText(/8 \/ 9 checks complete/).waitFor();
  assert.match(await panel.innerText(),/customers can reorder now/i);
  assert.match(await panel.innerText(),/publish campaigns/i);
  await panel.getByRole('link',{name:'Connect Klaviyo'}).waitFor();
  account.access.canWriteConfig=false;
  await go('analytics');
  await panel.getByText(/brand administrator/i).waitFor();
  assert.deepEqual(await panel.getByRole('link').allTextContents(),['Open Checklist']);
  await page.route('**/api/admin/setup-status?*',r=>r.fulfill({status:503,json:{}}),{times:1});
  await go('analytics');
  await panel.getByRole('alert').waitFor();
  assert.equal(await guide.count(),0);
  assert.equal(await panel.getByRole('progressbar').count(),0);
  await retry.click();
  await panel.getByText(/8 \/ 9 checks complete/).waitFor();
});

test('Analytics paints setup progress and active households on desktop entry and sidebar return',async t=>{
  const {page,go,state}=await workspace(t);
  state.households='146';
  state.opens='194';
  const panel=setupPanel(page);
  const metric=page.locator('[data-analyse-metric="active_household"]').getByText('146',{exact:true});
  const opens=page.locator('[data-analyse-metric="total_card_opens"]').getByText('194',{exact:true});
  const sidebar=page.getByRole('navigation',{name:'Main navigation'});
  async function check(via){
    const times=await Promise.all([metric,opens,panel.getByRole('progressbar')].map(locator=>locator.evaluate((el,via)=>
      new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
        const box=el.getBoundingClientRect();
        resolve(box.top>=0&&box.bottom<=innerHeight ? Math.round(performance.now()-(via?window.analyticsClick:0)) : Infinity);
      }))),via)));
    console.log(via?'sidebar':'direct','active households, total opens, setup (ms)',times);
    assert.ok(times.every(ms=>ms<1000));
  }
  await go('analytics');
  await check(false);
  assert.ok(await panel.getByRole('heading',{name:'Brand Hub Setup'}).evaluate(el=>
    parseFloat(getComputedStyle(el).fontSize)>parseFloat(getComputedStyle(el.closest('section')).fontSize)));
  assert.equal(state.dashboardReads,1);
  await sidebar.getByRole('link',{name:'Products',exact:true}).click();
  await page.getByRole('heading',{name:'Products',exact:true}).waitFor();
  await page.evaluate(()=>document.addEventListener('click',e=>window.analyticsClick=e.timeStamp,{once:true,capture:true}));
  await sidebar.getByRole('link',{name:'Analytics',exact:true}).click();
  await check(true);
  assert.equal(state.dashboardReads,2);
  for(const [width,zoom] of [[689,1],[809,1.25],[1152,1.5],[1280,1],[1920,1]]){
    await page.setViewportSize({width,height:900});
    await page.evaluate(z=>{document.documentElement.style.zoom=z;},zoom);
    assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1));
    for(const name of ['Connect Shopify','Connect Klaviyo','Open Checklist']){
      const link=panel.getByRole('link',{name,exact:true});
      assert.ok(await link.evaluate(el=>el.getBoundingClientRect().right<=innerWidth+1));
      await link.click({trial:true});
    }
  }
});

test('Analytics can offer a verified connection before final progress without a premature count or preview',async t=>{
  const {page,go,guide}=await workspace(t);
  await page.addInitScript(()=>{
    const original=window.fetch;
    window.fetch=(input,...args)=>{
      const url=new URL(input,location.href);
      if(url.pathname!=='/api/admin/setup-status'||url.searchParams.get('scope')!=='dashboard'||
        url.searchParams.get('progressive')!=='1')return original(input,...args);
      const stream=new ReadableStream({start(controller){
        const write=value=>controller.enqueue(new TextEncoder().encode(JSON.stringify(value)+'\n'));
        write({canWrite:true,klaviyo:{status:'Not connected',complete:false}});
        window.finishShopify=()=>write({canWrite:true,shopifyState:'connected'});
        window.finishSetup=data=>{write(data);controller.close();};
      }});
      return Promise.resolve(new Response(stream,{headers:{'Content-Type':'application/x-ndjson'}}));
    };
  });
  await go('analytics');
  const panel=setupPanel(page);
  const connect=panel.getByRole('link',{name:'Connect Klaviyo',exact:true});
  await connect.waitFor();
  assert.equal(await panel.getByRole('progressbar').count(),0);
  assert.equal(await panel.getByRole('link',{name:'Connect Shopify'}).count(),0);
  assert.doesNotMatch(await panel.innerText(),/customers can reorder now/i);
  assert.equal(await guide.count(),0);
  await connect.focus();
  await page.evaluate(()=>window.finishShopify());
  await page.evaluate(data=>window.finishSetup(data),dashboard({shopify:'connected',klaviyo:'disconnected',ready:true},true));
  await panel.getByText(/8 \/ 9 checks complete/).waitFor();
  assert.ok(await connect.evaluate(el=>el===document.activeElement));
  assert.match(await panel.innerText(),/customers can reorder now/i);
});

test('Brand identity keeps its single channel-specific connection step',async t=>{
  const {page,state,go,guide,link,account}=await workspace(t);
  await go('settings/identity');
  await guide.getByText('No accounts connected yet',{exact:true}).waitFor();
  await page.waitForLoadState('networkidle');
  assert.equal(await page.getByRole('link',{name:'Open Checklist'}).count(),0);
  assert.equal(state.dashboardReads||0,0);
  assert.equal(await guide.count(),1);
  await link('Go to Integrations',settings);
  await go('settings/identity');
  await page.getByLabel('Brand name',{exact:true}).fill('Keep this edit');
  await page.getByRole('button',{name:'Save brand identity'}).waitFor();
  await guide.getByText(/Settings.*Integrations/).waitFor();
  assert.equal(await page.getByLabel('Brand name',{exact:true}).inputValue(),'Keep this edit');
  for(const [width,zoom] of [[809,1],[1024,1],[1440,1],[1920,1],[1150,1.5]]){
    await page.setViewportSize({width,height:920});
    await page.evaluate(z=>{document.body.style.zoom=z;},zoom);
    assert.ok(await guide.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1));
  }
  for(const status of ['connected','refresh_required','unknown']){
    state.klaviyo=status;
    await go('settings/identity');
    await page.waitForLoadState('networkidle');
    assert.equal(await page.getByText('No accounts connected yet').count(),0);
  }
  state.klaviyo='disconnected';state.fail=true;
  await go('settings/identity');
  await page.waitForLoadState('networkidle');
  assert.equal(await guide.count(),0);
  state.fail=false;account.access.canWriteConfig=false;
  await go('settings/identity');
  await guide.getByText(/brand administrator/i).waitFor();
  assert.equal(await guide.locator('a,button').count(),0);
  await go('resources/surveys');
  assert.equal(await page.getByText('No accounts connected yet').count(),0);
});

test('The Shopify destination explains how to unblock disabled store selection',async t=>{
  const {page,go,state,link}=await workspace(t);
  await go('resources/rewards');
  await link('Connect Shopify',settings+'/shopify');
  const action=page.getByRole('button',{name:'Connect Shopify',exact:true});
  await action.waitFor();
  assert.equal(await action.isDisabled(),true);
  await page.getByText(/Hommio support.*store/i).waitFor();
  state.selectStore=true;
  await go('settings/integrations/shopify');
  await action.waitFor();
  assert.equal(await action.isEnabled(),true);
  assert.equal(await page.getByText(/Hommio support.*store/i).count(),0);
});

test('Analytics shows the real active household count before the rest of the report and keeps the final result',async t=>{
  const {page,go,state}=await workspace(t);
  let release;
  const hold=new Promise(resolve=>{release=resolve;});
  await page.route('**/api/admin/dashboard-metrics?*',async r=>{
    if(new URL(r.request().url()).searchParams.get('scope')==='active-households'){
      return r.fulfill({json:{channel:'dtc',activeHouseholds:146,totalCardOpens:194}});
    }
    await hold;
    return r.fulfill({json:{readings:[{key:'active_household',display:'147'},{key:'total_card_opens',display:'195'}]}});
  });
  await go('analytics');
  const first=page.locator('[data-analyse-metric="active_household"]');
  const opens=page.locator('[data-analyse-metric="total_card_opens"]');
  try{
    await first.getByText('146',{exact:true}).waitFor();
    await opens.getByText('194',{exact:true}).waitFor();
    await setupPanel(page).getByRole('link',{name:'Connect Klaviyo'}).waitFor();
    assert.ok(await page.locator('.in-value-skeleton').count()>0);
  }finally{release();}
  await first.getByText('147',{exact:true}).waitFor();
  await opens.getByText('195',{exact:true}).waitFor();
  await setupPanel(page).getByRole('link',{name:'Connect Klaviyo'}).waitFor();
  assert.equal(state.dashboardReads,1);
});

test('Analytics keeps the brand month after the operator selects a different time zone',async t=>{
  const {page,go}=await workspace(t);
  await page.route('**/api/admin/dashboard-metrics?*',r=>r.fulfill({json:{
    channel:'dtc',from:'2026-11-01T04:00:00Z',to:'2026-12-01T04:59:59.999Z',
    readings:[{key:'active_household',display:'17'},{key:'total_card_opens',display:'25'}]
  }}));
  await go('settings/account');
  await page.getByRole('combobox',{name:'Display time zone',exact:true}).selectOption('Pacific/Honolulu');
  const field=page.locator('[data-analyse-metric="active_household"]').getByText('17',{exact:true});
  let start=Date.now();
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Analytics',exact:true}).click();
  await field.waitFor();
  const sidebar=Date.now()-start;
  const period=page.locator('.in-attribution');
  assert.match(await period.textContent(),/Nov 1, 2026 – Nov 30, 2026/);
  assert.doesNotMatch(await period.textContent(),/Brand time|New_York|E[DS]T/);
  await page.getByText(/Last refreshed .*HST/).waitFor();
  start=Date.now();
  await go('analytics');
  await field.waitFor();
  const direct=Date.now()-start;
  assert.match(await period.textContent(),/Nov 1, 2026 – Nov 30, 2026/);
  assert.doesNotMatch(await period.textContent(),/Brand time|New_York|E[DS]T/);
  await page.getByText(/Last refreshed .*HST/).waitFor();
  assert.ok(direct<1000&&sidebar<1000);
  t.diagnostic(`Analytics brand month direct/sidebar ${direct}/${sidebar} ms`);
});

test('A late Shopify check preserves product search and does not confuse missing access with missing products',async t=>{
  const {page,state,go,guide}=await workspace(t);
  state.products=[{id:'1',title:'Saved tea',tags:[],status:'active'}];
  let release;
  const hold=new Promise(resolve=>{release=resolve;});
  await page.route('**/api/admin/integration-status?provider=shopify&*',async r=>{
    await hold;
    await r.fulfill({json:{channel:'dtc',providers:{shopify:{status:'refresh_required'}}}});
  });
  await go('resources/products');
  const search=page.getByPlaceholder('Search Product');
  await search.fill('tea');
  release();
  await guide.getByRole('link',{name:'Reconnect Shopify'}).waitFor();
  assert.equal(await search.inputValue(),'tea');
  assert.equal(await search.evaluate(el=>el===document.activeElement),true);
});

test('Shopify guidance explains products, coupons and Quikr without hiding saved records',async t=>{
  const {page,state,go,guide,link,account}=await workspace(t);
  state.products=[{id:'1',title:'Saved tea',tags:[],status:'active'}];
  await go('resources/products');
  await page.getByText('Saved tea',{exact:true}).waitFor();
  await guide.getByText(/Connect your Shopify store to sync products/).waitFor();
  assert.equal(await page.getByRole('button',{name:'Sync products'}).count(),0);
  await link('Connect Shopify',settings+'/shopify');
  await go('resources/rewards');
  await guide.getByText(/Connect your Shopify store to import coupons/).waitFor();
  assert.equal(await page.getByRole('link',{name:'Connect Shopify'}).count(),1);
  await link('Connect Shopify',settings+'/shopify');
  await go('resources/quikr');
  await guide.getByText(/product recommendations/i).waitFor();
  await link('Connect Shopify',settings+'/shopify');
  state.shopify='connected';
  await go('resources/quikr');
  await link('Sync products',resources+'products');
  state.sync=true;
  await go('resources/quikr');
  await page.waitForLoadState('networkidle');
  assert.equal(await guide.getByText(/product recommendations/i).count(),0);
  await go('resources/rewards');
  await page.getByRole('link',{name:'Import from Shopify',exact:true}).waitFor();
  state.shopify='disconnected';account.access.canWriteConfig=false;
  for(const path of ['products','rewards','quikr','membership']){
    await go('resources/'+path);
    await guide.getByText(/brand administrator/i).waitFor();
    assert.equal(await page.getByRole('link',{name:'Connect Shopify'}).count(),0);
  }
});

test('Membership respects Shopify first and Amazon only directs to the selling account',async t=>{
  const {page,state,go,guide,link}=await workspace(t);
  await go('resources/membership');
  await link('Connect Shopify',settings+'/shopify');
  state.shopify='connected';
  await go('resources/membership');
  await link('Connect Toki',settings+'/toki');
  state.toki='refresh_required';
  await go('resources/membership');
  await link('Reconnect Toki',settings+'/toki');
  await go('analytics','amazon');
  await guide.getByText(/Amazon seller account/).waitFor();
  assert.doesNotMatch(await guide.innerText(),/Shopify/);
  await link('Go to Integrations',settings);
  await go('resources/products','amazon');
  await guide.getByText(/Amazon seller account/).waitFor();
  assert.doesNotMatch(await guide.innerText(),/Shopify/);
  await link('Connect Amazon',settings+'/amazon');
  state.amazon='connected';
  await go('resources/products','amazon');
  await guide.getByRole('button',{name:'Sync SP-API catalog'}).click();
  await page.getByRole('dialog',{name:'Sync Amazon catalog'}).waitFor();
});

test('A late Amazon connection notice leaves the catalog search and manual imports available',async t=>{
  const {page,go,guide}=await workspace(t);
  let release;
  const hold=new Promise(resolve=>{release=resolve;});
  await page.route('**/api/admin/integration-status?provider=amazon&*',async r=>{
    await hold;
    await r.fulfill({json:{channel:'amazon',providers:{amazon:{status:'disconnected'}}}});
  });
  await go('resources/products','amazon');
  const search=page.getByPlaceholder('Search by product or ASIN');
  await page.getByText('No items have been entered for your selling accounts.').waitFor();
  await search.fill('Tea');
  release();
  await guide.getByRole('link',{name:'Connect Amazon'}).waitFor();
  assert.equal(await search.inputValue(),'Tea');
  assert.ok(await search.evaluate(el=>el===document.activeElement));
  assert.equal(await page.locator('[data-do=amz-catalog-sync]').count(),0);
  assert.equal(await page.locator('[data-do=amz-product-import]').count(),1);
});

test('Banner import directs a missing account to the correct provider while leaving manual creation available',async t=>{
  const {page,state,go,link}=await workspace(t);
  const dialog=page.getByRole('dialog');
  for(const provider of ['Shopify','Klaviyo']){
    await go('magnets/campaigns');
    await page.getByRole('button',{name:'Create Banner',exact:true}).first().click();
    await page.getByRole('link',{name:'Create Banner',exact:true}).first().waitFor();
    await page.getByRole('button',{name:'Import from Klaviyo'}).click();
    await link('Connect '+provider,settings+'/'+provider.toLowerCase(),dialog.locator('.hub-guidance'));
    state.shopify='connected';
  }
});

test('Brand identity still makes clear that coupons are optional',async t=>{
  const {go,guide}=await workspace(t);
  await go('settings/identity');
  await guide.getByText('No accounts connected yet',{exact:true}).waitFor();
  assert.match(await guide.innerText(),/coupons are optional/i);
});
