const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {chromium} = require('playwright');
const origin = 'http://127.0.0.1:4180';
const shell = readFileSync('docs/design/brand-hub-v1.1/index.html','utf8');
const resources = '/brand/resources/';
const settings = '/brand/settings/integrations';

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
  await page.route(origin+'/brand/**',r=>r.fulfill({contentType:'text/html',body:shell.replace('<head>',
    '<head><base href="/brand-ui-assets/"><script type="application/json" id="brand-account">'+JSON.stringify(account)+'</script>')}));
  await page.route('**/api/**',async r=>{
    const url=new URL(r.request().url()),p=url.pathname,q=url.searchParams;
    const channel=q.get('channel')||'dtc',canWrite=account.access.canWriteConfig;
    const providers=Object.fromEntries((channel==='dtc'?['shopify','toki','klaviyo']:['amazon']).map(id=>[id,{status:state[id]}]));
    const shop=state.shopify==='connected'?'tea.myshopify.com':null;
    const send=json=>r.fulfill({json});
    if(p==='/api/auth/me')return send(account);
    if(p==='/api/brand-config')return send({shopifyOAuthAppConfigured:true,shopifyStoreSelectionConfigured:!!state.selectStore});
    if(p==='/api/brand/identity')return send({brand:{brandName:'Tea brand'},canSave:true});
    if(p==='/api/admin/dashboard-metrics')return send({readings:[{key:'active_household',display:'0'}]});
    if(p==='/api/admin/integration-status')return state.fail?r.fulfill({status:503,json:{}}):send({providers,channel,membershipLevels:[]});
    if(p==='/api/admin/setup-status'&&q.get('scope')==='dashboard'){
      state.dashboardReads=(state.dashboardReads||0)+1;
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

test('Only confirmed empty connections get one non-blocking channel-specific next step',async t=>{
  const {page,state,go,guide,link,account}=await workspace(t);
  await go('analytics');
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
    await go('analytics');
    await page.waitForLoadState('networkidle');
    assert.equal(await page.getByText('No accounts connected yet').count(),0);
    await guide.getByRole('link',{name:'Preview'}).waitFor();
    await page.getByRole('link',{name:'Open Checklist'}).waitFor();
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
  const {page,go,guide}=await workspace(t);
  let release;
  const hold=new Promise(resolve=>{release=resolve;});
  await page.route('**/api/admin/dashboard-metrics?*',async r=>{
    if(new URL(r.request().url()).searchParams.get('scope')==='active-households'){
      return r.fulfill({json:{channel:'dtc',activeHouseholds:146}});
    }
    await hold;
    return r.fulfill({json:{readings:[{key:'active_household',display:'147'}]}});
  });
  await go('analytics');
  const first=page.locator('[data-analyse-metric="active_household"]');
  try{
    await first.getByText('146',{exact:true}).waitFor();
    await guide.getByText('No accounts connected yet').waitFor();
    assert.ok(await page.locator('.in-value-skeleton').count()>0);
  }finally{release();}
  await first.getByText('147',{exact:true}).waitFor();
  await guide.getByText('No accounts connected yet').waitFor();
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

test('The first Shopify step makes clear that coupons are optional',async t=>{
  const {go,guide}=await workspace(t);
  await go('analytics');
  await guide.getByText('No accounts connected yet',{exact:true}).waitFor();
  assert.match(await guide.innerText(),/coupons are optional/i);
});
