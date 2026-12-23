const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { chromium } = require('playwright');

const origin = 'http://127.0.0.1:4180';
const routeBase = '/brand/';
const records = (length, make) => Array.from({length}, (_,i)=>make(i+1));

async function openLists(run, viewport = {width:809,height:749}, withCoupons = false) {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const context = await browser.newContext({viewport});
    const page = await context.newPage();
    page.setDefaultTimeout(3500);
    const html = (await readFile(join(__dirname,'index.html'),'utf8')).replace('<head>','<head><base href="/brand-ui-assets/">');
    await page.route(url=>url.origin===origin && url.pathname.startsWith(routeBase), route=>
      route.request().resourceType()==='document' ? route.fulfill({contentType:'text/html',body:html}) : route.continue());
    const products = records(29, i=>({id:'product-'+i,title:'Catalog item '+String(i).padStart(2,'0'),sku:'SKU-'+i,
      asin:'B'+String(i).padStart(9,'0'),tags:[],price:'9.00'}));
    const surveys = records(10, i=>({id:'survey-'+i,title:'Survey '+i,questions:[],audience:[],lifecycleState:'draft'}));
    const orders = records(5, i=>({id:'ORDER-'+i,quantity:120+i,stage:'delivered',createdAt:'2026-12-04',template:'Magnet order'}));
    const boxes = records(26, i=>({id:'BATCH-'+i,capacity:1000,sns:records(14, n=>'SN-'+i+'-'+n)}));
    const recipes = records(27, i=>({id:'recipe-'+i,title:'Recipe '+String(i).padStart(2,'0'),enabled:true,updatedAt:'2026-12-04'}));
    const campaigns = records(26, i=>({id:'campaign-'+i,name:'Campaign '+i,blocks:[],status:'draft',updatedAt:'2026-12-04'}));
    const posts = records(8, i=>({id:'post-'+i,title:'Post '+i,body:'Community item '+i,rating:5,
      product_title:'Honey oat bars',product_url:'https://www.amazon.com/dp/B000000001'}));
    await page.route('**/api/**', route=>{
      const url = new URL(route.request().url());
      const channel = url.searchParams.get('channel')||'dtc';
      const data = {
        '/api/auth/me':{customer:{nickname:'List audit'},access:{canWriteConfig:false}},
        '/api/admin/integration-status':{providers:{toki:{status:'disconnected'}}},
        '/api/admin/products':{channel,products},
        '/api/reorder/products':{products:[],canWrite:false},
        '/api/admin/surveys':{surveys},
        '/api/admin/orders':{orders},
        '/api/admin/batches':{defaultCapacity:1000,orders:[{id:'ORDER-1',boxes}]},
        '/api/admin/recipes':{recipes},
        '/api/admin/campaigns':{campaigns},
        '/api/admin/community':{channel,enabled:true,sync:true,mode:'default',sources:[],tags:[],availableTags:[],
          posts:posts.map(post=>({...post,source:channel==='amazon'?'amazon_review':'instagram'}))},
        '/api/admin/coupons':{channel,source:'shopify',coupons:withCoupons?[{
          id:'coupon-1',title:'Welcome coupon',externalId:'WELCOME',channel,source:'shopify',asins:[],unlocks:[],enabled:true,
          shopifyDisplay:{codes:['WELCOME'],type:'Amount off order',classes:['Order discount'],details:['10% off'],hasMoreCodes:false},
        }]:[],canWrite:false},
        '/api/segment-coupon-config':{items:[{segmentId:'fc:all',config:{campaignIds:[],isDefault:true},segmentActive:true}],campaigns:[],segmentMode:'all_only'}
      }[url.pathname];
      return data ? route.fulfill({json:data}) : route.fulfill({status:404,json:{error:'No fixture'}});
    });
    const go = (path, channel='dtc')=>page.goto(origin+routeBase+path+(path.includes('?')?'&':'?')+'channel='+channel);
    await run(page,go);
  } finally { await browser.close(); }
}

async function checkList(page, root, {title, count, rows, first, second}){
  await root.getByText(first,{exact:true}).first().waitFor();
  assert.equal(await page.locator('main h1').count(),1);
  assert.equal(await page.locator('main h1').textContent(),title);
  assert.equal(await root.locator(':scope > .panel-head').count(),0,'the whole redundant heading row is removed');
  assert.equal(await root.locator('tbody tr:visible').count(),rows);
  const footer = root.locator('.list-footer');
  assert.match(await footer.innerText(),count);
  const placement = await root.locator('table').evaluate(table=>Boolean(table.compareDocumentPosition(
    table.closest('.panel').querySelector('.list-footer')) & Node.DOCUMENT_POSITION_FOLLOWING));
  assert.ok(placement,'footer follows the table');
  if(second){
    assert.ok(await footer.getByRole('button',{name:'Previous',exact:true}).isDisabled());
    await footer.getByRole('button',{name:'Next',exact:true}).click();
    await root.getByText(second,{exact:true}).first().waitFor();
    assert.ok(await footer.getByRole('button',{name:'Next',exact:true}).isDisabled());
    await footer.getByRole('button',{name:'Previous',exact:true}).click();
    await root.getByText(first,{exact:true}).first().waitFor();
  }
}

async function assertShadedTableHeaders(scope, label) {
  const cells = scope.locator('table > thead > tr > :is(th,td)');
  const colors = await cells.evaluateAll(headers => [...new Set(headers.map(cell => getComputedStyle(cell).backgroundColor))]);
  assert.deepEqual(colors, ['rgb(241, 241, 241)'], label);
}

test('business lists name the object that could not load and retry the read',()=>openLists(async (page,go)=>{
  const cases=[
    ['resources/surveys','surveys','surveys','Survey 1'],
    ['resources/products','products','products','Catalog item 01'],
    ['resources/recipes','recipes','recipes','Recipe 01'],
    ['orders','orders','orders','ORDER-1'],
  ];
  for(const [path,endpoint,object,saved] of cases){
    let fail=true;
    await page.route('**/api/admin/'+endpoint+'?*',route=>fail
      ?route.fulfill({status:503,json:{error:'Internal fixture details'}}):route.fallback());
    await go(path);
    const alert=page.getByRole('alert').filter({hasText:'Couldn’t load '+object+'. Try again.'});
    await alert.waitFor();
    assert.equal(await page.getByText('Internal fixture details',{exact:true}).count(),0);
    fail=false;
    await page.getByRole('button',{name:'Try again',exact:true}).click();
    await page.getByText(saved,{exact:true}).first().waitFor();
    await alert.waitFor({state:'hidden'});
  }
}));

test('Recipes keeps the rewards navigation slot visible until Toki is verified and Points retries an incomplete first response',()=>openLists(async(page,go)=>{
  let resolveStatus;
  const statusReady=new Promise(resolve=>{resolveStatus=resolve;});
  let resolveBrand;
  const brandReady=new Promise(resolve=>{resolveBrand=resolve;});
  await page.route('**/api/admin/integration-status?*provider=toki*',async route=>{await statusReady;return route.fulfill({json:{providers:{toki:{status:'disconnected'}}}});});
  await page.route('**/api/auth/me?*',route=>route.fulfill({json:{customer:{nickname:'VOLTERRA'},access:{canWriteConfig:true}}}));
  await page.route('**/api/brand/identity',async route=>{await brandReady;return route.fulfill({json:{brand:{brandName:'VOLTERRA Sparkling'}}});});
  const nav=page.getByRole('navigation',{name:'Main navigation'});
  try{
    await go('resources/recipes');
    await page.getByText('Recipe 01',{exact:true}).first().waitFor();
    await nav.getByText('Checking rewards…',{exact:true}).waitFor({timeout:1200});
    await page.evaluate(()=>window.Hub.readWorkspaceAccount());
    assert.equal(await nav.getByRole('link',{name:'More VOLTERRA',exact:true}).count(),0,'Wait for the verified brand name before showing a shorter workspace nickname.');
    resolveBrand();
    const more=nav.getByRole('link',{name:'More VOLTERRA Sparkling',exact:true});
    await more.waitFor();
    assert.equal(await more.getAttribute('title'),'More VOLTERRA Sparkling');
  }finally{resolveStatus();resolveBrand();}
  await nav.getByRole('link',{name:'Coupons',exact:true}).waitFor();
  let complete=false;
  await page.route('**/api/admin/points?*',route=>route.fulfill({json:complete?{
    balanceSource:'hommio',tokiConnected:false,actions:[{key:'complete_recipe',label:'Content Completion',enabled:true,writable:true,points:3}],coupons:[]}:{} }));
  await go('resources/points');
  await page.getByRole('alert').getByText('Couldn’t load points rules. Try again.',{exact:true}).waitFor({timeout:1500});
  complete=true;
  await page.getByRole('button',{name:'Try again',exact:true}).click();
  const row=page.getByRole('row').filter({hasText:'Content Completion'});
  await row.getByText('Once per recipe, per magnet',{exact:true}).waitFor();
  for (const [path, name, field] of [
    ['resources/points','Points',row.getByText('Once per recipe, per magnet',{exact:true})],
    ['resources/recipes','Recipes',page.getByText('Recipe 01',{exact:true}).first()]
  ]) {
    let start=Date.now();
    await go(path);
    await field.waitFor();
    const direct=Date.now()-start;
    await go('resources/products');
    await page.getByText('Catalog item 01',{exact:true}).first().waitFor();
    start=Date.now();
    await nav.getByRole('link',{name,exact:true}).click();
    await field.waitFor();
    const sidebar=Date.now()-start;
    console.log(`${name} saved business field direct/sidebar ${direct}/${sidebar} ms`);
    assert.ok(direct<1000&&sidebar<1000);
  }
}));

test('Single card details show the human-readable batch code',()=>openLists(async(page,go)=>{
  const batch='1327c521-82d4-4bda-8d1c-c2deb722bf72',code='QA-DTC-832-001-B01',sn='QA-CARD';
  await page.route('**/api/admin/batches?*',route=>route.fulfill({json:{defaultCapacity:1000,orders:[{id:'ORDER-1',boxes:[{id:batch,boxCode:code,sns:[sn],capacity:1000}]}]}}));
  let start=Date.now();
  await go('magnets/batches/'+batch+'?tab=Cards');
  await page.getByRole('button',{name:sn,exact:true}).waitFor();
  const direct=Date.now()-start;
  start=Date.now();
  await page.getByRole('button',{name:sn,exact:true}).click();
  await page.getByRole('dialog').getByRole('link',{name:code,exact:true}).waitFor();
  const detail=Date.now()-start;
  console.log(`Batch first card and its batch code direct/detail ${direct}/${detail} ms`);
  assert.ok(direct<1000&&detail<1000);
}));

test('Recipes can recover when the page script fails to load on its first visit',()=>openLists(async(page,go)=>{
  await page.route('**/brand-ui-assets/recipe-editor.js',route=>route.abort(),{times:1});
  await go('resources/recipes');
  await page.getByRole('button',{name:'Try again',exact:true}).click();
  await page.getByText('Recipe 01',{exact:true}).first().waitFor();
}));

const statusViewports = [[809,1],[1130,1],[1440,1],[1920,1],[1150,1.5]];

test('Shopify product preview shows progress, explains failures in the dialog and retries without importing',()=>openLists(async (page,go)=>{
  const requests=[];
  const reason='Shopify denied catalog access. Check the app\'s product permissions.';
  let release;
  const pending=new Promise(resolve=>{release=resolve;});
  let attempts=0;
  await page.route('**/api/admin/products?*',async route=>{
    if(route.request().method()!=='POST')return route.fallback();
    const {action}=route.request().postDataJSON();
    requests.push(action);
    if(action==='source')return route.fulfill({json:{shop:'My Store'}});
    assert.equal(action,'preview');
    attempts++;
    if(attempts===1){
      await pending;
      return route.fulfill({status:400,json:{error:reason}});
    }
    if(attempts===2)return route.abort('internetdisconnected');
    if(attempts===3)return route.fulfill({status:502,contentType:'text/html',body:'<h1>Bad gateway</h1>'});
    return route.fulfill({json:{revision:'current',products:[{id:'new',title:'Lemon tea',status:'active'}]}});
  });
  await go('resources/products');
  await page.getByRole('button',{name:'Sync products'}).click();
  const dialog=page.getByRole('dialog',{name:'Sync products'});
  const review=dialog.getByRole('button',{name:'Start sync'});
  const loading=dialog.getByRole('status').filter({hasText:/Loading products from Shopify/});
  const alert=dialog.getByRole('alert');
  const retry=dialog.getByRole('button',{name:'Try again'});
  const cancel=dialog.getByRole('button',{name:'Cancel'});
  const fits=async locator=>assert.ok(await locator.evaluate(el=>{
    const rect=el.getBoundingClientRect();
    return rect.left>=0&&rect.right<=innerWidth+1&&rect.top>=0&&rect.bottom<=innerHeight+1&&el.scrollWidth<=el.clientWidth+1;
  }));
  await review.click();
  try{
    assert.ok(await loading.isVisible(),'Show the Shopify read in the open dialog immediately');
    assert.ok(await review.isDisabled());
    assert.equal(await review.getAttribute('aria-busy'),'true');
    assert.ok(await cancel.isEnabled());
    assert.ok(await dialog.getByText('My Store',{exact:true}).isVisible());
    await fits(loading);
  }finally{release();}
  await alert.waitFor();
  assert.match(await alert.innerText(),/Shopify denied catalog access\. Check the app's product permissions\./);
  assert.ok(await loading.isHidden());
  assert.ok(await retry.isEnabled());
  assert.equal(await retry.getAttribute('aria-busy'),null);
  assert.ok(await page.locator('#feedback.visible').isHidden());
  for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
    await page.setViewportSize({width,height:720});
    await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
    for(const item of [alert,retry,cancel])await fits(item);
  }
  await retry.click();
  await alert.filter({hasText:/connection/i}).waitFor();
  await retry.click();
  await alert.filter({hasText:/invalid response/i}).waitFor();
  const started=performance.now();
  await retry.click();
  const preview=page.getByRole('dialog',{name:'Review import'});
  const candidate=preview.getByRole('checkbox',{name:'Lemon tea'});
  await candidate.waitFor();
  await candidate.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  const elapsed=Math.round(performance.now()-started);
  console.log('First Shopify preview candidate after retry: '+elapsed+' ms');
  assert.ok(elapsed<1000);
  assert.ok(await preview.getByRole('alert').isHidden());
  assert.ok(await candidate.isChecked());
  await candidate.uncheck();
  assert.equal(await candidate.isChecked(),false);
  assert.deepEqual(requests,['source','preview','preview','preview','preview']);
}));

test('Shopify product preview ignores a late error after cancel and reopen',()=>openLists(async (page,go)=>{
  let release;
  const pending=new Promise(resolve=>{release=resolve;});
  await page.route('**/api/admin/products?*',async route=>{
    if(route.request().method()!=='POST')return route.fallback();
    const {action}=route.request().postDataJSON();
    if(action==='source')return route.fulfill({json:{shop:'My Store'}});
    assert.equal(action,'preview');
    await pending;
    return route.fulfill({status:400,json:{error:'Old preview failure'}});
  });
  await go('resources/products');
  const sync=page.getByRole('button',{name:'Sync products'});
  const dialog=page.getByRole('dialog',{name:'Sync products'});
  const review=dialog.getByRole('button',{name:'Start sync'});
  await sync.click();
  const response=page.waitForResponse(r=>r.url().includes('/api/admin/products?')&&r.status()===400);
  await review.click();
  await dialog.getByRole('button',{name:'Cancel'}).click();
  await sync.click();
  await review.waitFor();
  release();
  await (await response).finished();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  assert.ok(await review.isEnabled());
  assert.ok(await dialog.getByRole('alert').isHidden());
  assert.ok(await page.getByText('Old preview failure').isHidden());
}));

test('Shopify product sync identifies the connected store and reviews before importing',()=>openLists(async (page,go)=>{
  const requests=[];
  let source={shop:'My Store',shopDomain:'example-catalog.myshopify.com',storefrontDomain:'shop.example.com'};
  let totalOnly=false;
  const longTitle='New catalog item '+('LongProductName'.repeat(6));
  const draftProduct={id:'shopify-draft',title:'Market Day Mini Magnets',status:'draft'};
  let candidates=[{id:'product-1',title:'Catalog item 01',status:'active'},{id:'shopify-new',title:longTitle,status:'active'},draftProduct];
  await page.route('**/api/admin/products?*',route=>{
    const request=route.request();
    if(request.method()!=='POST')return route.fallback();
    const payload=request.postDataJSON();
    requests.push(payload);
    if(payload.action==='source')return route.fulfill({json:source});
    if(payload.action==='preview')return route.fulfill({json:{revision:'catalog-rev',products:candidates}});
    if(payload.action==='import'){
      if(totalOnly)return route.fulfill({json:{count:payload.productIds.length}});
      const updated=payload.productIds.includes('product-1')?1:0;
      return route.fulfill({json:{count:payload.productIds.length,added:payload.productIds.length-updated,updated}});
    }
    return route.fallback();
  });
  await go('resources/products');
  await page.getByText('Catalog item 01',{exact:true}).waitFor();
  const sync=page.getByRole('button',{name:'Sync products',exact:true});
  const dialog=page.getByRole('dialog',{name:'Sync products',exact:true});
  const review=dialog.getByRole('button',{name:'Start sync',exact:true});
  const store=dialog.getByRole('group',{name:'Shopify store',exact:true});
  await sync.click();
  await review.waitFor();
  assert.equal(await store.count(),1,'The source and connection share one store card');
  assert.equal(await store.locator('[data-provider-logo="shopify"]').count(),1);
  const tile=await store.locator('[data-provider-logo="shopify"]').evaluate(img=>{
    const style=getComputedStyle(img.parentElement);
    return {background:style.backgroundColor,border:style.borderWidth};
  });
  assert.deepEqual(tile,{background:'rgba(0, 0, 0, 0)',border:'0px'},'The store logo has no separate tile');
  assert.equal(await store.getByText('My Store',{exact:true}).count(),1);
  assert.equal(await store.getByText('shop.example.com',{exact:true}).count(),1);
  assert.equal(await store.getByText('example-catalog.myshopify.com',{exact:true}).count(),0);
  assert.equal(await store.getByText('Connected',{exact:true}).count(),1);
  assert.deepEqual(requests,[{action:'source'}]);
  for(const [width,zoom] of [[809,1],[1259,1],[1920,1],[1150,1.5]]){
    await page.setViewportSize({width,height:886});
    await page.evaluate(zoom=>{document.documentElement.style.zoom=zoom;},zoom);
    assert.ok(await store.evaluate(card=>{
      const rect=card.getBoundingClientRect();
      return rect.left>=0 && rect.right<=innerWidth && card.scrollWidth<=card.clientWidth+1;
    }),width+' px / '+zoom*100+'%');
  }
  await review.click();
  const preview=page.getByRole('dialog',{name:'Review import',exact:true});
  const existing=preview.getByRole('checkbox',{name:/^Catalog item 01/});
  const newItem=preview.getByRole('checkbox',{name:/^New catalog item/});
  await existing.waitFor();
  const table=preview.getByRole('table',{name:'Products to import',exact:true});
  assert.equal(await table.count(),1,'The review uses a product table');
  await assertShadedTableHeaders(preview, 'Products import dialog');
  const headers=table.getByRole('columnheader');
  assert.deepEqual(await Promise.all((await headers.all()).map(header=>header.getAttribute('aria-label'))),['Select','Product','Import action']);
  for(const header of await headers.all())assert.equal(await header.getByRole('button',{name:/^About /}).count(),1);
  const update=table.locator('.badge').getByText('Update existing product details',{exact:true});
  const add=table.locator('.badge').getByText('Add to library',{exact:true});
  const draftRow=table.getByRole('row').filter({hasText:draftProduct.title});
  const draft=draftRow.getByRole('checkbox',{name:draftProduct.title,exact:true});
  assert.equal(await draftRow.locator('.badge').getByText('Draft',{exact:true}).count(),1);
  assert.ok(await draft.isDisabled());
  assert.equal(await draft.isChecked(),false);
  await draftRow.getByText(draftProduct.title,{exact:true}).click();
  assert.equal(await draft.isChecked(),false);
  assert.equal(await update.count(),1);
  assert.equal(await add.count(),1);
  const badgeBackground=badge=>badge.evaluate(label=>getComputedStyle(label.closest('.badge')).backgroundColor);
  assert.notEqual(await badgeBackground(update),await badgeBackground(add));
  for(const [width,zoom] of [[809,1],[987,1],[1259,1],[1920,1],[1150,1.5]]){
    await page.setViewportSize({width,height:720});
    await page.evaluate(zoom=>{document.documentElement.style.zoom=zoom;},zoom);
    const fits=await table.evaluate(element=>{
      const dialog=element.closest('dialog');
      const [first,second]=element.tBodies[0].rows;
      const firstCells=Array.from(first.cells,cell=>cell.getBoundingClientRect());
      const secondCells=Array.from(second.cells,cell=>cell.getBoundingClientRect());
      const label=first.cells[2].querySelector('.badge-label');
      return firstCells.length===3 && firstCells.every((cell,i)=>cell.left===secondCells[i].left && cell.height>=40) &&
        label.scrollWidth<=label.clientWidth+1 && first.cells[2].scrollWidth<=first.cells[2].clientWidth+1 &&
        firstCells[2].right<dialog.getBoundingClientRect().right &&
        second.cells[1].scrollWidth<=second.cells[1].clientWidth+1;
    });
    assert.ok(fits,width+' px / '+zoom*100+'% review columns stay aligned and inside the dialog');
  }
  await headers.last().getByRole('button',{name:'About Import action',exact:true}).hover();
  assert.match(await preview.getByRole('tooltip').innerText(),/update.*add/i);
  await page.keyboard.press('Escape');
  await preview.getByRole('tooltip').waitFor({state:'hidden'});
  assert.equal(await existing.isChecked(),true);
  assert.equal(await newItem.isChecked(),true);
  await newItem.press('Space');
  assert.equal(await newItem.isChecked(),false);
  assert.deepEqual(requests,[{action:'source'},{action:'preview'}]);
  await preview.getByRole('button',{name:'Confirm import',exact:true}).click();
  await preview.waitFor({state:'hidden'});
  assert.deepEqual(requests.at(-1),{action:'import',revision:'catalog-rev',productIds:['product-1']});
  const feedback=page.locator('#feedback.visible');
  const waitForFeedback=message=>page.getByText(message,{exact:true}).and(feedback).waitFor();
  await waitForFeedback('1 product updated');

  for(const [onlyNew,message] of [[true,'1 product added to library'],[false,'1 product added to library · 1 product updated']]){
    await sync.click();
    await review.click();
    if(onlyNew)await existing.uncheck();
    await preview.getByRole('button',{name:'Confirm import',exact:true}).click();
    await waitForFeedback(message);
  }
  totalOnly=true;
  await sync.click();
  await review.click();
  await preview.getByRole('button',{name:'Confirm import',exact:true}).click();
  await waitForFeedback('2 products imported');

  const originalCandidates=candidates;
  candidates=[draftProduct];
  await sync.click();
  await review.click();
  await draft.waitFor();
  assert.ok(await preview.getByRole('button',{name:'Confirm import',exact:true}).isDisabled());
  await preview.getByRole('button',{name:'Back',exact:true}).click();
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  candidates=originalCandidates;

  source={shop:'A long store name for the Brand Hub product catalog preview',shopDomain:'a-very-long-shopify-domain-for-the-product-catalog.myshopify.com'};
  await sync.click();
  await review.waitFor();
  assert.equal(await store.getByText(source.shopDomain,{exact:true}).count(),1);
  assert.ok(await store.evaluate(card=>card.scrollWidth<=card.clientWidth+1));
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  assert.ok(await sync.evaluate(el=>el===document.activeElement));

  source={shop:null,shopDomain:null};
  await sync.click();
  await dialog.getByRole('link',{name:'Connect Shopify',exact:true}).waitFor();
  assert.equal(await store.getByText('Not connected',{exact:true}).count(),1);
  assert.equal(await review.count(),0);

  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  source={shop:'My Store',shopDomain:'example-catalog.myshopify.com'};
  candidates=[];
  await sync.click();
  await review.click();
  await preview.getByText('No products available to import.',{exact:true}).waitFor();
  assert.equal(await preview.getByRole('button',{name:'Confirm import',exact:true}).isDisabled(),true);

  const setupToken='00000000-0000-4000-8000-000000000001';
  await page.route('**/api/admin/setup-status?*',route=>{
    if(route.request().method()!=='POST')return route.fallback();
    assert.deepEqual(route.request().postDataJSON(),{action:'return',token:setupToken});
    return route.fulfill({json:{}});
  });
  totalOnly=false;
  candidates=[{id:'product-1',title:'Catalog item 01'}];
  await go('resources/products?source=setup_checklist&task_id=products&setup_context='+setupToken);
  await sync.click();
  await review.click();
  await preview.getByRole('button',{name:'Confirm import',exact:true}).click();
  await page.waitForURL('**/brand/setup-status?setup_context='+setupToken);
  await waitForFeedback('1 product updated');
},{width:1259,height:886}));

test('every business table column exposes contextual help with hover and keyboard access',()=>openLists(async (page,go)=>{
  const main=page.locator('main');
  await page.route('**/api/brand/identity',route=>route.fulfill({json:{brand:{secondaryColor:'#FFFFFF'}}}));
  await page.route('**/api/admin/coupons/imports?*',route=>route.fulfill({json:{
    campaigns:[{id:'discount-1',title:'Shopify discount',status:'Active',shopifyDisplay:{codes:['TEST-HELP'],type:'Free shipping'}}],
    canWrite:true,shopifyBound:true
  }}));
  await page.route('**/api/admin/integration-status?*',route=>route.fulfill({json:{
    providers:{shopify:{status:'connected'},toki:{status:'connected'}},observedTiers:['Gold']
  }}));
  await page.route('**/api/admin/dashboard-metrics?*',route=>route.fulfill({json:{
    readings:[],products:[{label:'Cocoa', impressions:10, clicks:4, visits:2},{label:'Cinnamon', impressions:20, clicks:7, visits:3}]
  }}));
  const routes=[
    ['resources/surveys','Survey 1'],['orders','ORDER-1'],['magnets/batches','BATCH-1'],
    ['magnets/batches/BATCH-1?tab=Cards','SN-1-1'],['magnets/campaigns','Campaign 1'],
    ['resources/products','Catalog item 01'],['resources/rewards','WELCOME'],['resources/recipes','Recipe 01']
  ];
  const checkHeaders=async (path,record,channel)=>{
    await go(path,channel);
    const scope=path==='resources/rewards/import/shopify'?page.getByRole('dialog',{name:'Import from Shopify'}):main;
    await scope.getByText(record,{exact:true}).first().waitFor();
    await page.waitForFunction(() => document.documentElement.style.getPropertyValue('--surface-secondary') === '#FFFFFF');
    await assertShadedTableHeaders(scope, `${channel || 'dtc'} ${path} with a white brand theme`);
    const headers=scope.locator('table thead th');
    assert.ok(await headers.count()>0,path);
    for(const header of await headers.all()){
      const help=header.getByRole('button',{name:/^About /});
      assert.equal(await help.count(),1,path+' '+await header.innerText());
      assert.match(await help.getAttribute('aria-description'),/^[A-Z].{12,}\.$/);
    }
  };
  for(const channel of ['dtc','amazon']){
    for(const [path,record] of routes)
      if(path!=='resources/rewards'||channel==='dtc')await checkHeaders(path,record,channel);
  }
  await checkHeaders('resources/membership','Gold','dtc');
  await checkHeaders('resources/rewards/import/shopify','TEST-HELP','dtc');
  const importDialog=page.getByRole('dialog',{name:'Import from Shopify'});
  const selection=importDialog.getByRole('columnheader',{name:'Selection',exact:true});
  await selection.getByRole('button',{name:'About Selection',exact:true}).hover();
  assert.equal(await selection.getByRole('checkbox').isChecked(),false);
  await selection.getByRole('checkbox').check();
  assert.equal(await importDialog.getByRole('checkbox',{name:'Select Shopify discount',exact:true}).isChecked(),true);

  await checkHeaders('analytics?section=conversion','Cinnamon','dtc');
  const ranking=main.locator('[data-analyse-metric="product_ranking"] table');
  const column=ranking.getByRole('columnheader',{name:'Click',exact:true});
  assert.equal(await column.getAttribute('aria-sort'),'descending');
  await column.getByRole('button',{name:'About Click',exact:true}).hover();
  assert.equal(await column.getAttribute('aria-sort'),'descending');
  await column.getByRole('button',{name:'Click',exact:true}).click();
  assert.equal(await column.getAttribute('aria-sort'),'ascending');
  assert.equal(await ranking.locator('tbody tr th').first().textContent(),'Cocoa');
  await go('resources/surveys');
  const name=main.getByRole('columnheader',{name:'Survey name',exact:true});
  const trigger=name.getByRole('button',{name:'About Survey name',exact:true});
  const tip=page.getByRole('tooltip');
  await trigger.hover();
  await tip.waitFor();
  assert.match(await tip.innerText(),/name assigned to the survey/i);
  await tip.hover();
  assert.equal(await tip.isVisible(),true);
  await page.keyboard.press('Escape');
  await tip.waitFor({state:'hidden'});
  await main.getByRole('heading',{name:'Survey',exact:true}).hover();
  await trigger.focus();
  await tip.waitFor();
  await trigger.press('Escape');
  assert.equal(await tip.isVisible(),false);
  assert.ok(await trigger.evaluate(button=>button===document.activeElement));
  for(const [width,zoom] of [[650,1],[809,1],[1259,1],[1920,1],[1150,1.5]]){
    await page.setViewportSize({width,height:900});
    await page.evaluate(zoom=>{document.documentElement.style.zoom=zoom;},zoom);
    const actions=main.getByRole('button',{name:'About Actions',exact:true});
    await main.getByRole('heading',{name:'Survey',exact:true}).hover();
    await actions.hover();
    await tip.waitFor();
    assert.ok(await tip.evaluate(el=>{
      const rect=el.getBoundingClientRect();
      return rect.left>=0&&rect.top>=0&&rect.right<=innerWidth&&rect.bottom<=innerHeight&&
        document.elementFromPoint(rect.left+3,rect.top+3)===el&&document.documentElement.scrollWidth<=innerWidth+1;
    }),width+' px at '+zoom*100+'%');
    await page.keyboard.press('Escape');
  }
},{width:1259,height:886},true));

test('list search and filters share the title area across desktop widths',()=>openLists(async (page,go)=>{
  await page.route('**/api/admin/coupons/imports?*',route=>route.fulfill({json:{
    campaigns:[{id:'discount-1',title:'Available Shopify discount',status:'Active',shopifyDisplay:{codes:['SHIP-FIRST'],type:'Free shipping'}}],
    canWrite:true,shopifyBound:true
  }}));
  const cases=[
    ['orders','Orders','ORDER-1','Search orders','[data-change="mx-filter"]'],
    ['magnets/campaigns','Banner','Campaign 1','Search banners','[data-change="mx-filter"], .mx-dates summary'],
    ['resources/surveys','Survey','Survey 1','Search Surveys','[data-change="op-survey-filter"]'],
    ['resources/recipes','Recipes','Recipe 01','Search recipes','[data-change="recipe-filter"]'],
  ];
  const routes = ['dtc','amazon'].flatMap(channel=>cases.map(entry=>[channel,...entry]));
  routes.push(
    ['dtc','resources/rewards/import/shopify','Import from Shopify','SHIP-FIRST','Search coupons','#cp-formal-import-status'],
    ['amazon','resources/community/library','Amazon Review Library','Community item 1','Search products','[data-change="amazon-community-product"]']
  );
  const main=page.locator('main');
  const directTimes=new Map();
  const painted=record=>record.evaluate(()=>new Promise(resolve=>
    requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));
  for(const [channel,path,title,record,searchName,filterSelector] of routes){
    await page.setViewportSize({width:1158,height:900});
    await go(path,channel);
    const isImport=path==='resources/rewards/import/shopify';
    const scope=isImport?page.getByRole('dialog',{name:'Import from Shopify'}):main;
    const first=scope.getByText(record,{exact:true}).first();
    await first.waitFor();
    const direct=await painted(first);
    directTimes.set(path,Math.ceil(direct));
    assert.ok(direct<=1000,path+' first record painted in '+Math.ceil(direct)+' ms');
    const heading=scope.getByRole('heading',{level:isImport?2:1,name:title,exact:true});
    const search=scope.getByRole('searchbox',{name:searchName,exact:true});
    await search.waitFor();
    assert.equal(await scope.locator(filterSelector).count(),path==='magnets/campaigns'?2:1,path+' has each filter once');
    const header=isImport?scope.locator('.cp-shopify-import-controls'):heading.locator('xpath=ancestor::header[1]');
    assert.equal(await header.locator(filterSelector).count(),await scope.locator(filterSelector).count(),path+' filters are in the title area');
    assert.equal(await header.getByRole('searchbox',{name:searchName,exact:true}).count(),1,path+' search is in the title area');
    for(const [width,zoom] of [[809,1],[1158,1],[1280,1],[1920,1],[1150,1.5]]){
      await page.setViewportSize({width,height:900});
      await page.evaluate(zoom=>{document.documentElement.style.zoom=zoom;},zoom);
      const searchRect=await search.boundingBox();
      const centerY=rect=>rect.y+rect.height/2;
      const headingRect=await heading.boundingBox();
      const label=channel+' '+path+' at '+width+' px / '+zoom*100+'%';
      for(const filter of await header.locator(filterSelector).all()){
        const rect=await filter.boundingBox();
        assert.ok(rect && Math.abs(centerY(searchRect)-centerY(rect))<=2,
          label+' search and filter share a row '+JSON.stringify({searchRect,filterRect:rect}));
      }
      if(width>=1158&&!isImport)assert.ok(Math.abs(centerY(searchRect)-centerY(headingRect))<=2,label+' title and controls share a row');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),label+' page fits');
    }
  }
  await page.setViewportSize({width:1280,height:900});
  await go('resources/community/discovery','amazon');
  const library=main.getByRole('link',{name:'Content Library',exact:true}).first();
  await library.evaluate(link=>link.addEventListener('click',()=>{window.queryClick=performance.now();},{once:true}));
  await library.click();
  const review=main.getByText('Community item 1',{exact:true});
  await review.waitFor();
  const reviewElapsed=await painted(review)-await page.evaluate(()=>window.queryClick);
  assert.ok(reviewElapsed<=1000,'first Amazon review painted in '+Math.ceil(reviewElapsed)+' ms after clicking');
  const productSearch=main.getByRole('searchbox',{name:'Search products',exact:true});
  const productFilter=main.getByRole('combobox',{name:'Product',exact:true});
  await productSearch.fill('missing ASIN');
  assert.equal(await productFilter.locator('option[data-product-search][hidden]').count(),1);
  await productSearch.fill('B000000001');
  await productFilter.selectOption({label:'Honey oat bars'});
  await review.waitFor();

  await go('resources/rewards');
  const shopify=main.getByRole('link',{name:'Import from Shopify',exact:true});
  await shopify.evaluate(link=>link.addEventListener('click',()=>{window.queryClick=performance.now();},{once:true}));
  await shopify.click();
  const firstCode=page.getByRole('dialog',{name:'Import from Shopify'}).getByText('SHIP-FIRST',{exact:true});
  await firstCode.waitFor();
  const importElapsed=await painted(firstCode)-await page.evaluate(()=>window.queryClick);
  assert.ok(importElapsed<=1000,'first Shopify discount painted in '+Math.ceil(importElapsed)+' ms after clicking');
  console.log('Amazon Review Library first record (direct / click, ms):',directTimes.get('resources/community/library'),Math.ceil(reviewElapsed));
  console.log('Shopify import first record (direct / click, ms):',directTimes.get('resources/rewards/import/shopify'),Math.ceil(importElapsed));

  await go('magnets/batches');
  const batches=main.locator('.page-head');
  await batches.getByRole('searchbox',{name:'Search batches or serial numbers'}).fill('BATCH-1');
  await batches.getByRole('button',{name:'Clear filters',exact:true}).click();
  assert.equal(await batches.getByRole('searchbox').inputValue(),'');
},{width:1158,height:900},true));

async function statusLayout(table) {
  return table.evaluate(element=>{
    const region=element.closest('.table-scroll');
    const pageOverflow=document.documentElement.scrollWidth>document.documentElement.clientWidth+1;
    const clipped=[];
    const badges=[...element.querySelectorAll('tbody .badge')].filter(badge=>badge.getClientRects().length);
    for(const badge of badges){
      const label=badge.querySelector('.badge-label');
      const cell=badge.closest('td,th').getBoundingClientRect();
      const frame=badge.getBoundingClientRect();
      const range=document.createRange();
      range.selectNodeContents(label);
      const text=range.getBoundingClientRect();
      const firstLine=Number.parseFloat(getComputedStyle(label).lineHeight)*badge.currentCSSZoom;
      if(text.height>firstLine+1 || text.right>frame.right+1 || frame.right>cell.right+1){
        clipped.push(label.textContent.trim());
      }
    }
    if(region.scrollWidth<=region.clientWidth+1)return {clipped,pageOverflow,scrollable:true};
    region.scrollLeft=region.scrollWidth;
    const scrollable=region.scrollLeft>0 && element.getBoundingClientRect().right<=region.getBoundingClientRect().right+1;
    region.scrollLeft=0;
    return {clipped,pageOverflow,scrollable};
  });
}

test('Banner list distinguishes Draft and Ended badge colors',()=>openLists(async (page,go)=>{
  await page.route('**/api/admin/campaigns?*',route=>route.fulfill({json:{campaigns:[
    {id:'live-draft',name:'Draft Banner',status:'draft',blocks:[]},
    {id:'live-ended',name:'Ended Banner',status:'ended',blocks:[]},
  ]}}));
  const table=page.locator('main .data-table');
  const status=page.getByRole('combobox',{name:'Filter by status',exact:true});
  for(const channel of ['dtc','amazon']){
    await go('magnets/campaigns',channel);
    const draft=table.locator('.badge').filter({hasText:/^Draft$/});
    const ended=table.locator('.badge').filter({hasText:/^Ended$/});
    await draft.waitFor();
    await ended.waitFor();
    const background=badge=>badge.evaluate(el=>getComputedStyle(el).backgroundColor);
    assert.notEqual(await background(draft),await background(ended));
    assert.equal(await draft.getAttribute('data-status-tone'),'neutral');
    assert.equal(await ended.getAttribute('data-status-tone'),'info');
    for(const [width,zoom] of statusViewports){
      await page.setViewportSize({width,height:900});
      await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
      assert.deepEqual(await statusLayout(table),{clipped:[],pageOverflow:false,scrollable:true});
    }
    for(const [label,visible,hidden] of [['Draft',draft,ended],['Ended',ended,draft]]){
      await status.selectOption(label);
      await visible.waitFor();
      assert.equal(await hidden.count(),0);
    }
    await status.selectOption('');
    await draft.waitFor();
    await ended.waitFor();
    await page.evaluate(()=>{document.documentElement.style.zoom=1;});
  }
}));

test('list status columns fit complete labels and share the available table width',()=>openLists(async (page,go)=>{
  const failures=[];
  await page.route('**/api/admin/orders?*',route=>route.fulfill({json:{orders:[
    {id:'ORDER-1',quantity:120,stage:'awaiting_design_approval',createdAt:'2026-12-04',template:'Reusable magnet kit',
      amount:'$120.00',shipping:'350 Market Street, Suite 200, San Francisco, CA 94105, United States'},
  ]}}));
  await page.route('**/api/admin/campaigns?*',route=>route.fulfill({json:{campaigns:[
    {id:'banner-status',name:'Campaign with an active offer',status:'active',startsAt:'2026-01-01T00:00:00Z',endsAt:'2099-01-01T00:00:00Z',
      audienceMode:'all',blocks:[]},
  ]}}));
  await page.route('**/api/admin/quikr?*',route=>route.fulfill({json:{shortcuts:[
    {id:'tracking',label:'Track my order',url:'https://shop.example/track',cardUrl:'https://shop.example/track'},
  ]}}));
  await page.route('**/api/admin/coupons?*',route=>route.fulfill({json:{channel:'amazon',source:'amazon',coupons:[{
    id:'amazon-coupon-status',title:'Amazon promotion',externalId:'PROMO-STATUS',source:'amazon',enabled:true,
    status:'Pending Amazon approval',schedule:'Dec 1 to Dec 31',asins:['B000000001'],
  }],canWrite:false}}));
  const lists=[
    ['orders','ORDER-1','Awaiting Design Approval',1],
    ['magnets/batches','BATCH-1','Awaiting Design Approval'],
    ['magnets/campaigns','Campaign with an active offer','Active'],
    ['resources/surveys','Survey 1','Draft'],
    ['resources/recipes','Recipe 01','Published'],
    ['resources/products','Catalog item 01','Saved'],
    ['resources/quikr','https://shop.example/track','Brand override'],
    ['resources/rewards','Amazon promotion','Pending Amazon approval',null,'amazon'],
  ];
  for(const [path,first,state,statusCount,channel] of lists){
    await page.setViewportSize({width:1440,height:900});
    await go(path,channel);
    const table=page.locator('main .data-table');
    const subject=table.getByText(first,{exact:true});
    await subject.waitFor();
    const direct=await subject.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
      const rect=el.getBoundingClientRect();
      resolve(rect.width>0&&rect.left>=0&&rect.right<=innerWidth&&rect.bottom<=innerHeight?performance.now():Infinity);
    }))));
    assert.ok(direct<1000,`${path} first record directly visible in ${direct} ms`);
    console.log(`${path} first record directly visible in ${Math.round(direct)} ms`);
    assert.ok(await table.getByText(state,{exact:true}).count(),`${path} contains ${state}`);
    if(statusCount)assert.equal(await table.getByText(state,{exact:true}).count(),statusCount);
    for(const [width,zoom] of statusViewports){
      await page.setViewportSize({width,height:900});
      await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
      const actual=await statusLayout(table);
      if(actual.clipped.length||actual.pageOverflow||!actual.scrollable){
        failures.push({path,width,zoom,...actual,clipped:[...new Set(actual.clipped)]});
      }
    }
    if(path==='resources/quikr'&&await table.evaluate(el=>getComputedStyle(el).tableLayout)!=='auto'){
      failures.push({path,layout:'fixed'});
    }
  }
  assert.deepEqual(failures,[]);
}));

for (const channel of ['dtc','amazon']) {
  test(channel+' catalog uses only the page title, searches all rows and pages from the footer',()=>openLists(async (page,go)=>{
    await go('resources/products',channel);
    const root = page.locator(channel==='dtc'?'#res-list-products':'#op-amazon-catalog');
    await checkList(page,root,{title:'Products',count:/1–25 of 29 products/,rows:25,first:'Catalog item 01',second:'Catalog item 29'});
    assert.equal(await page.locator('main .page-head').getByRole('link',{name:'For You settings',exact:true}).count(),0);
    const search = page.getByRole('searchbox',{name:channel==='dtc'?'Search Product catalog':'Search Amazon products'});
    if(channel==='dtc')assert.equal(await search.getAttribute('placeholder'),'Search Product');
    await search.fill(channel==='dtc'?'SKU-29':'B000000029');
    assert.equal(await root.locator('tbody tr:visible').count(),1);
    assert.match(await root.locator('.list-footer').innerText(),/1 product/);
    assert.equal(await root.getByRole('button',{name:'Next',exact:true}).isVisible(),false);
    await search.fill('no matches');
    assert.match(await root.locator('.list-footer').innerText(),/0 products/);
    await search.clear();
    assert.equal(await root.locator('tbody tr:visible').count(),25);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.setViewportSize({width:1150,height:900});
    await page.evaluate(()=>{document.documentElement.style.zoom=1.5;});
    assert.ok(await search.evaluate(input=>{
      const controls=input.closest('.heading-actions').getBoundingClientRect();
      return controls.left>=0&&controls.right<=innerWidth&&document.documentElement.scrollWidth<=innerWidth;
    }),'catalog controls fit at 150% zoom');
  }));
}

test('Orders shows saved total prices and batch counts while keeping order navigation',()=>openLists(async (page,go)=>{
  const ordersFor = channel => {
    const price = channel === 'dtc' ? '57.25' : '19.30';
    return [
      {id:'ORDER-1',quantity:6,amount:'41',totalAmount:price,currency:channel==='dtc'?'USD':'CAD',stage:'ready_to_ship',
        template:'QA magnet',createdAt:'2026-12-04',shipping:'QA destination'},
      {id:'ORDER-2',quantity:3,amount:'10',totalAmount:'0',currency:'USD',stage:'design_in_progress'},
      {id:'ORDER-3',quantity:1,amount:'25',totalAmount:null,currency:'USD',stage:'design_in_progress',
        channelRegistrationPending:channel==='dtc'},
    ];
  };
  await page.route('**/api/admin/orders?*',route=>{
    const channel=new URL(route.request().url()).searchParams.get('channel');
    return route.fulfill({json:{orders:ordersFor(channel)}});
  });
  await page.route('**/api/admin/batches?*',route=>route.fulfill({json:{defaultCapacity:1000,orders:[
    {id:'ORDER-1',boxes:[{id:'QA-BOX-1',sns:['QA-SN-1']},{id:'QA-BOX-2',sns:['QA-SN-2']}]},
  ]}}));
  const main=page.getByRole('main');
  const table=main.getByRole('table');
  const row=id=>table.getByRole('row').filter({has:page.getByRole('link',{name:id,exact:true})});
  const nav=page.getByRole('navigation',{name:'Main navigation'});
  const paint=async total=>{
    const first=row('ORDER-1');
    await first.getByRole('cell',{name:total,exact:true}).waitFor();
    return first.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
      const cells=[el.cells[1],el.cells[5]];
      const visible=cells.every(cell=>{
        const rect=cell.getBoundingClientRect();
        return rect.width>0&&rect.left>=0&&rect.top>=0&&rect.right<=innerWidth&&rect.bottom<=innerHeight;
      });
      resolve(visible?performance.now():Infinity);
    }))));
  };

  for(const [channel,total] of [['dtc','$57.25'],['amazon','CA$19.30']]){
    await go('orders',channel);
    await row('ORDER-1').waitFor();
    assert.deepEqual(await table.getByRole('columnheader').allTextContents(),[
      'Order ID','Batch count','Quantity','Order date','Status','Total price',
    ]);
    const direct=await paint(total);
    assert.deepEqual(await row('ORDER-1').getByRole('cell').allTextContents(),[
      'ORDER-1','2','6','Dec 4, 2026','Ready To Ship',total,
    ]);
    assert.equal(await row('ORDER-2').getByRole('cell',{name:'$0.00',exact:true}).count(),1);
    assert.equal(await row('ORDER-2').getByRole('cell',{name:'0',exact:true}).count(),1);
    assert.equal(await row('ORDER-3').getByRole('cell',{name:'Not recorded',exact:true}).count(),1);
    assert.equal(await row('ORDER-3').getByRole('cell',{name:channel==='dtc'?'Channel not registered':'0',exact:true}).count(),1);

    for(const [width,zoom] of statusViewports){
      await page.setViewportSize({width,height:900});
      await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
      const layout=await statusLayout(table);
      assert.deepEqual(layout,{clipped:[],pageOverflow:false,scrollable:true},`${channel} ${width}px at ${zoom}`);
    }
    await page.setViewportSize({width:1280,height:900});
    await page.evaluate(()=>{document.documentElement.style.zoom=1;});
    const search=main.getByRole('searchbox');
    await search.fill('QA-BOX-2');
    assert.equal(await table.locator('tbody tr').count(),1);
    await search.clear();
    await main.getByLabel('Filter by status').selectOption({label:'Ready To Ship'});
    assert.equal(await table.locator('tbody tr').count(),1);
    await main.getByLabel('Filter by status').selectOption('');
    await row('ORDER-1').getByRole('link',{name:'ORDER-1',exact:true}).click();
    await main.getByRole('heading',{name:'Delivery and batches',exact:true}).waitFor();
    const items = main.getByRole('table',{name:'Order items',exact:true});
    await items.getByRole('cell',{name:'6',exact:true}).waitFor();
    await assertShadedTableHeaders(items.locator('..'), `${channel} order items`);
    await main.locator('.order-batches summary').getByText('2 batches',{exact:true}).click();
    assert.deepEqual(await main.locator('.order-batches ol a').allTextContents(),['QA-BOX-1','QA-BOX-2']);

    await go('settings/account',channel);
    const ordersLink=nav.getByRole('link',{name:'Orders',exact:true});
    await ordersLink.evaluate(link=>link.addEventListener('click',()=>performance.mark('orders-list-click'),{once:true}));
    await ordersLink.click();
    const switched=await paint(total)-await page.evaluate(()=>performance.getEntriesByName('orders-list-click')[0].startTime);
    assert.ok(direct<1000&&switched>=0&&switched<1000);
    console.log(`${channel} first order total and batch count ${Math.round(direct)}/${Math.round(switched)} ms (direct/sidebar)`);
  }
},{width:1280,height:900}));

test('Survey, Orders, Batches and Recipes use bottom controls',()=>openLists(async (page,go)=>{
  await go('resources/surveys');
  await checkList(page,page.locator('#survey-list'),{title:'Survey',count:/1–8 of 10 surveys/,rows:8,first:'Survey 1',second:'Survey 10'});
  await go('orders');
  await checkList(page,page.locator('main section:has(table)'),{title:'Orders',count:/1–3 of 5 orders/,rows:3,first:'ORDER-1',second:'ORDER-5'});
  await go('magnets/batches');
  await checkList(page,page.locator('.mx-batch-directory'),{title:'Batches',count:/1–25 of 26 batches/,rows:25,first:'BATCH-1',second:'BATCH-26'});
  await go('resources/recipes');
  await checkList(page,page.locator('.recipe-list-panel'),{title:'Recipes',count:/1–25 of 27 recipes/,rows:25,first:'Recipe 01',second:'Recipe 27'});
}));

test('grouped list row actions show three dots and preserve their keyboard commands',()=>openLists(async (page,go)=>{
  const painted = name => page.getByRole('main').getByText(name,{exact:true}).first().evaluate(el=>
    new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
      const rect=el.getBoundingClientRect();
      resolve(rect.width>0&&rect.top>=0&&rect.bottom<=innerHeight?performance.now():Infinity);
    }))));
  await page.route('**/api/admin/campaigns?*',route=>route.fulfill({json:{campaigns:[{
    id:'campaign-active',name:'Active Banner fixture',status:'active',startsAt:'2026-01-01T00:00:00Z',endsAt:'2099-01-01T00:00:00Z',
    audienceMode:'all',priority:4,audience:[],blocks:[],
  }]}}));
  for(const [path,subject,firstRole,firstCommand] of [
    ['resources/surveys','Survey 1','button','View results'],
    ['magnets/campaigns','Active Banner fixture','button','Pause'],
    ['resources/recipes','Recipe 01','link','Edit Recipe 01'],
    ['magnets/batches?order=ORDER-1','BATCH-1','link','Configure'],
  ]){
    await go(path);
    const direct=await painted(subject);
    assert.ok(direct<1000,`${subject} visible on direct entry in ${direct} ms`);
    console.log(`${subject} visible in ${Math.round(direct)} ms direct`);
    const label='Actions for '+subject;
    const trigger=page.getByRole('button',{name:label,exact:true});
    await trigger.waitFor();
    assert.equal((await trigger.innerText()).trim(),'');
    assert.equal(await trigger.locator('svg circle').count(),3);
    const box=await trigger.boundingBox();
    assert.equal(box.width,box.height);
    await trigger.press('Enter');
    const menu=page.getByRole('group',{name:label,exact:true});
    await menu.waitFor();
    assert.equal(await trigger.getAttribute('aria-expanded'),'true');
    assert.ok(await menu.getByRole(firstRole,{name:firstCommand,exact:true}).evaluate(el=>document.activeElement===el));
    await page.keyboard.press('Escape');
    await menu.waitFor({state:'hidden'});
    assert.equal(await trigger.getAttribute('aria-expanded'),'false');
    assert.ok(await trigger.evaluate(el=>document.activeElement===el));
  }
  const box=page.locator('[data-box-id="BATCH-1"]');
  await box.getByRole('button',{name:'Actions for BATCH-1',exact:true}).click();
  await box.getByRole('button',{name:'Show SN',exact:true}).click();
  await box.getByText('SN-1-1',{exact:true}).waitFor();
  const recipeLink=page.locator('#sidebar').getByRole('link',{name:'Recipes',exact:true});
  await recipeLink.evaluate(el=>el.addEventListener('click',()=>performance.mark('recipe-sidebar'),{once:true}));
  await recipeLink.click();
  const switched=await painted('Recipe 01')-await page.evaluate(()=>performance.getEntriesByName('recipe-sidebar').at(-1).startTime);
  assert.ok(switched<1000,`first recipe visible from sidebar in ${switched} ms`);
  console.log(`Recipe 01 visible in ${Math.round(switched)} ms from sidebar`);
}));

test('Survey lists readable status before the date range and identifies responding Magnets',()=>openLists(async (page,go)=>{
  await page.clock.setFixedTime(new Date('2026-12-07T00:00:00Z'));
  const baseSurvey={questions:[{id:'q1',prompt:'Which drink?',options:['Coffee','Tea'],required:true}],audience:[],
    lifecycleState:'scheduled',summary:{filled:2,questions:[]},updatedAt:'2026-12-07T00:00:00Z'};
  await page.route('**/api/admin/surveys?*',route=>route.fulfill({json:{surveys:[
    {...baseSurvey,id:'active',title:'Coffee preferences',startsAt:'2026-12-06T12:31:00Z',endsAt:'2026-12-08T15:00:00Z'},
    {...baseSurvey,id:'ended',title:'Same-day survey',startsAt:'2026-12-05T12:31:00Z',endsAt:'2026-12-05T15:00:00Z'},
    {...baseSurvey,id:'unscheduled',title:'Old survey',startsAt:null,endsAt:null},
    {...baseSurvey,id:'incomplete',title:'Draft schedule',lifecycleState:'draft',startsAt:'2026-12-05T12:31:00Z',endsAt:null},
    {...baseSurvey,id:'end-only',title:'Draft with an end only',lifecycleState:'draft',startsAt:null,endsAt:'2026-12-08T15:00:00Z'},
    {...baseSurvey,id:'upcoming',title:'Upcoming survey',startsAt:'2026-12-08T12:00:00Z',endsAt:'2026-12-09T15:00:00Z'},
  ]}}));
  await go('resources/surveys');
  const table=page.getByRole('table');
  await table.getByRole('columnheader',{name:'Magnets with survey submissions',exact:true}).waitFor({timeout:1200});
  const headers=await table.getByRole('columnheader').allTextContents();
  assert.deepEqual(headers,['Survey name','Question count','Audience','Status','Schedule','Magnets with survey submissions','Last updated','Actions']);
  const cell=(name,column)=>table.getByRole('row').filter({has:page.getByRole('button',{name,exact:true})})
    .getByRole('cell').nth(headers.indexOf(column));
  assert.equal(await cell('Coffee preferences','Magnets with survey submissions').innerText(),'2');
  assert.equal(await cell('Coffee preferences','Question count').innerText(),'1');
  const schedule=async name=>(await cell(name,'Schedule').innerText()).replace(/\s+/g,' ');
  assert.equal(await schedule('Coffee preferences'),'2026-12-06 · 12:31 – 2026-12-08 · 15:00 UTC');
  assert.equal(await schedule('Same-day survey'),'2026-12-05 · 12:31 – 15:00 UTC');
  assert.equal(await schedule('Old survey'),'No schedule');
  assert.equal(await schedule('Draft schedule'),'2026-12-05 · 12:31 UTC – End not set');
  assert.equal(await schedule('Draft with an end only'),'Start not set – 2026-12-08 · 15:00 UTC');
  for(const [width,zoom] of [[809,1],[1130,1],[1280,1],[1920,1],[890,1.5]]){
    await page.setViewportSize({width,height:749});
    await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
    assert.ok(await table.locator('.badge-label').evaluateAll(labels=>labels.every(label=>{
      const range=document.createRange();
      range.selectNodeContents(label);
      return range.getClientRects().length===1;
    })),`status fits on one line at ${width} px and ${zoom*100}%`);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
  }
}, {width:1130,height:749}));

test('Survey disables Manage in Points when a published survey has ended',()=>openLists(async (page,go)=>{
  await page.clock.install({time:new Date('2026-12-04T12:00:00Z')});
  const survey={id:'survey-ending',title:'Closing survey',startsAt:'2026-12-04T11:00:00Z',endsAt:'2026-12-04T12:02:00Z',
    points:12,questions:[{id:'question-1',prompt:'Which drink?',options:['Coffee','Tea'],required:true}],
    audience:[],lifecycleState:'scheduled',summary:{filled:0,questions:[]}};
  await page.route('**/api/admin/surveys?*',route=>route.fulfill({json:{surveys:[survey,
    {...survey,id:'survey-ended',title:'Ended survey',endsAt:'2026-12-04T11:59:00Z'},
  ]}}));
  await go('resources/surveys');
  const ended=page.getByRole('row',{name:/Ended survey/});
  await ended.getByText('Ended',{exact:true}).waitFor();
  await ended.getByRole('button',{name:'Ended survey',exact:true}).click();
  const details=page.locator('.survey-review-details');
  await details.waitFor();
  assert.equal(await details.getAttribute('open'),'');
  const summary=details.locator('summary');
  const pointsLink=page.getByRole('link',{name:'Manage in Points',exact:true});
  const disabled=page.getByRole('button',{name:'Manage in Points',exact:true});
  assert.equal(await pointsLink.count(),0);
  assert.ok(await disabled.isDisabled());
  assert.ok(await page.getByText('12 points per submission',{exact:true}).isVisible());
  await disabled.evaluate(button=>button.click());
  assert.match(page.url(),/\/surveys\/survey-ended$/);
  for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
    await page.setViewportSize({width,height:900});
    await page.evaluate(zoom=>{document.documentElement.style.zoom=zoom;},zoom);
    assert.ok(await disabled.evaluate(el=>el.getBoundingClientRect().right<=innerWidth && document.documentElement.scrollWidth<=innerWidth));
  }
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Survey',exact:true}).click();
  await page.getByRole('button',{name:'Closing survey',exact:true}).click();
  await pointsLink.waitFor();
  assert.equal(await pointsLink.getAttribute('href'),'/brand/resources/points?survey=survey-ending');
  await summary.click();
  await page.clock.fastForward(121_000);
  await page.getByText('Ended · Read only',{exact:true}).waitFor();
  assert.equal(await details.getAttribute('open'),null);
  await summary.click();
  await disabled.waitFor();
  assert.ok(await disabled.isDisabled());
}));

test('Quikr table uses the same rounded frame as Products',()=>openLists(async (page,go)=>{
  await page.route('**/api/admin/quikr?*',route=>route.fulfill({json:{shortcuts:[
    {id:'tracking',label:'Track my order',url:'https://shop.example/track',cardUrl:'https://shop.example/track'},
  ]}}));
  const frame=region=>region.evaluate(node=>{
    const corners=element=>{
      const style=getComputedStyle(element);
      return [style.borderTopLeftRadius,style.borderTopRightRadius,style.borderBottomLeftRadius,style.borderBottomRightRadius];
    };
    return {panel:corners(node.closest('.panel')),scroll:corners(node),overflowX:getComputedStyle(node).overflowX};
  });
  await go('resources/products');
  const products=page.locator('#res-list-products .table-scroll');
  await products.waitFor();
  const expected=await frame(products);
  assert.ok(expected.panel.every(radius=>parseFloat(radius)>0));

  await page.locator('#nav-resources').getByRole('link',{name:'Quikr',exact:true}).click();
  const quikr=page.getByRole('region',{name:'Quikr request routing',exact:true});
  await quikr.getByRole('link',{name:'https://shop.example/track',exact:true}).waitFor();
  for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
    await page.setViewportSize({width,height:900});
    await page.evaluate(zoom=>{document.documentElement.style.zoom=zoom;},zoom);
    assert.deepEqual(await frame(quikr),expected,width+' px at '+zoom*100+'%');
    await assertShadedTableHeaders(quikr, `Quikr at ${width}px and ${zoom * 100}%`);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
  }
  await quikr.focus();
  assert.ok(await quikr.evaluate(node=>node===document.activeElement));
}));

test('Resources navigation and catalog use spacing without dividers in both channels',()=>openLists(async (page,go)=>{
  let tokiStatus='disconnected';
  await page.route('**/api/admin/integration-status?*',route=>route.fulfill({json:{providers:{toki:{status:tokiStatus}}}}));
  const nav=page.locator('#nav-resources');
  const links=nav.getByRole('link');
  const coupons=nav.getByRole('link',{name:'Coupons',exact:true});
  const checkSpacing=async()=>{
    for(const [width,zoom] of statusViewports){
      await page.setViewportSize({width,height:900});
      await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
      const gaps=await links.evaluateAll(items=>{
        const bounds=items.map(item=>item.getBoundingClientRect());
        return bounds.slice(1).map((item,index)=>item.top-bounds[index].bottom);
      });
      assert.ok(Math.max(...gaps)-Math.min(...gaps)<0.5,`Resources gaps at ${width}px and ${zoom*100}%: ${gaps}`);
    }
  };
  for(const channel of ['dtc','amazon']){
    await go('resources/products',channel);
    await coupons.waitFor();
    assert.deepEqual((await links.allTextContents()).slice(0,3),['Products','Coupons','Quikr']);
    assert.equal(await nav.getByRole('separator').count(),0);
    await checkSpacing();
    const product=page.locator('main .data-table').getByText('Catalog item 01',{exact:true});
    await product.waitFor();
    const widths=await product.evaluate(element=>[
      getComputedStyle(document.querySelector('#sidebar')).borderRightWidth,
      getComputedStyle(document.querySelector('#topbar')).borderBottomWidth,
      getComputedStyle(element.closest('td')).borderBottomWidth,
      getComputedStyle(element.closest('.panel').querySelector('.list-footer')).borderTopWidth,
    ]);
    assert.deepEqual(widths,['0px','0px','0px','0px']);
    await coupons.click();
    await page.getByRole('heading',{name:'Coupons',exact:true}).waitFor();
    assert.equal(await coupons.getAttribute('aria-current'),'page');
    assert.equal(await page.getByLabel('Sales channel').inputValue(),channel);
  }
  await go('resources/rewards/import/shopify');
  await coupons.waitFor();
  assert.deepEqual((await links.allTextContents()).slice(0,2),['Products','Coupons']);
  assert.equal(await coupons.getAttribute('aria-current'),'page');
  tokiStatus='connected';
  await go('resources/products');
  await nav.getByRole('link',{name:'Membership',exact:true}).waitFor();
  assert.equal(await coupons.count(),0);
  await checkSpacing();
}));

test('Campaigns navigation puts Survey under Banner and opens both original lists',()=>openLists(async (page,go)=>{
  const nav = page.getByRole('navigation',{name:'Main navigation'});
  const group = nav.getByRole('button',{name:'Campaigns',exact:true});
  const links = nav.locator('#nav-magnets').getByRole('link');
  const crumbs = page.getByRole('navigation',{name:'Breadcrumb'});
  const destinations = [
    ['Banner','magnets/campaigns','Campaign 1'],
    ['Survey','resources/surveys','Survey 1'],
  ];
  const painted = name => page.getByRole('main').getByText(name,{exact:true}).evaluate(el=>
    new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
      const rect = el.getBoundingClientRect();
      resolve(rect.width>0 && rect.top>=0 && rect.bottom<=innerHeight ? performance.now() : Infinity);
    }))));

  await go('settings/integrations/toki');
  await nav.waitFor();
  assert.equal(await group.count(),1,'the sidebar has a Campaigns group');
  assert.deepEqual(await links.allTextContents(),['Banner','Survey']);
  assert.equal(await nav.locator('#nav-resources').getByRole('link',{name:'Survey',exact:true}).count(),0);
  await group.press('Enter');
  assert.equal(await group.getAttribute('aria-expanded'),'false');
  assert.equal(await links.count(),0);
  await group.press('Enter');
  assert.equal(await group.getAttribute('aria-expanded'),'true');

  for (const channel of ['dtc','amazon']) {
    for (const [label,path,name] of destinations) {
      await go(path,channel);
      const direct = await painted(name);
      await go(channel==='dtc'?'settings/integrations/toki':'settings/account',channel);
      const link = nav.locator('#nav-magnets').getByRole('link',{name:label,exact:true});
      assert.equal(await link.getAttribute('href'),routeBase+path);
      await link.evaluate(el=>el.addEventListener('click',()=>performance.mark('campaign-nav-click'),{once:true}));
      await link.click();
      const switched = await painted(name)-await page.evaluate(()=>performance.getEntriesByName('campaign-nav-click')[0].startTime);
      assert.ok(direct<1000 && switched<1000);
      assert.equal(await link.getAttribute('aria-current'),'page');
      assert.equal(await crumbs.count(),0);
      console.log(channel+' '+label+' first record '+Math.round(direct)+' / '+Math.round(switched)+' ms (direct/sidebar)');
    }
  }

  for (const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]) {
    await page.setViewportSize({width,height:900});
    await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
    assert.ok(await group.isVisible());
    assert.deepEqual(await links.allTextContents(),['Banner','Survey']);
    assert.ok(await links.last().evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
  }
}, {width:1280,height:900}));

test('Coupons and Segment coupons remove the duplicate heading even on a single page',()=>openLists(async (page,go)=>{
  await go('resources/rewards');
  const coupons = page.locator('#res-list-rewards');
  await coupons.waitFor();
  assert.equal(await coupons.locator(':scope > .panel-head').count(),0);
  assert.match(await coupons.locator('.list-footer').innerText(),/0 coupons/);
  await go('resources/segments');
  const segments = page.locator('section:has(.seg-rows)');
  await segments.waitFor();
  assert.equal(await segments.getByRole('heading',{name:'Audience allocation'}).count(),0);
  assert.match(await segments.locator('.list-footer').innerText(),/1 audience/);
}));

test('Import from Shopify runs one sync automatically and lets merchants select the fresh candidates',()=>openLists(async(page,go)=>{
  const requests=[];
  const cached={id:'cached',title:'Cached discount',status:'active',shopifyDisplay:{codes:['CACHED-SHIP'],type:'Free shipping'}};
  const fresh={id:'fresh',title:'Fresh discount',status:'active',shopifyDisplay:{codes:['LIVE-SHIP'],type:'Free shipping'}};
  let latest=[cached],canWrite=true,shopifyBound=true,fail=false,release;
  const pending=new Promise(resolve=>{release=resolve;});
  await page.route('**/api/admin/coupons?*',route=>route.fulfill({json:{source:'shopify',canWrite:true,
    shop:'shop.myshopify.com',coupons:[]}}));
  await page.route('**/api/admin/coupons/imports?*',async route=>{
    const payload=route.request().postDataJSON();
    if(payload){
      requests.push(payload);
      if(payload.action==='refresh'){
        await pending;
        if(fail)return route.fulfill({status:503,json:{error:'Shopify is temporarily unavailable.'}});
        latest=[fresh];
      }else return route.fulfill({json:{imported:payload.ids.length}});
    }
    return route.fulfill({json:{campaigns:latest,canWrite,shopifyBound}});
  });
  await go('resources/rewards');
  const entry=page.getByRole('link',{name:'Import from Shopify',exact:true});
  const originalUrl=page.url();
  const modal=page.getByRole('dialog',{name:'Import from Shopify',exact:true});
  await entry.click();
  await modal.waitFor();
  assert.equal(page.url(),originalUrl);
  assert.ok(await page.locator('main #res-list-rewards').isVisible());
  await page.getByText('Syncing Shopify discounts…',{exact:true}).waitFor();
  const saved=page.getByRole('checkbox',{name:'Select Cached discount'});
  await saved.waitFor();
  assert.equal(await saved.isDisabled(),true);
  assert.deepEqual(requests,[{action:'refresh'}]);
  release();
  const select=page.getByRole('checkbox',{name:'Select Fresh discount'});
  await select.check();
  assert.equal(await page.getByRole('button',{name:'Confirm import'}).isEnabled(),true);
  assert.equal(await saved.count(),0);
  assert.deepEqual(requests,[{action:'refresh'}]);
  await page.reload();
  await entry.waitFor();
  assert.equal(await modal.count(),0);
  assert.deepEqual(requests,[{action:'refresh'}]);
  fail=true;
  await entry.click();
  await page.getByRole('alert').getByText('Shopify is temporarily unavailable.',{exact:true}).waitFor();
  assert.equal(await select.isVisible(),true);
  assert.equal(await select.isDisabled(),true);
  fail=false;
  await page.getByRole('button',{name:'Sync coupons',exact:true}).click();
  await select.check();
  assert.deepEqual(requests,[{action:'refresh'},{action:'refresh'},{action:'refresh'}]);
  await page.getByRole('button',{name:'Confirm import'}).click();
  await modal.waitFor({state:'hidden'});
  await entry.waitFor();
  assert.equal(page.url(),originalUrl);
  assert.deepEqual(requests.at(-1),{action:'import',ids:['fresh'],publish:true});
  for(const connection of [{canWrite:false,shopifyBound:true},{canWrite:true,shopifyBound:false}]){
    ({canWrite,shopifyBound}=connection);
    const count=requests.length;
    await entry.click();
    await select.waitFor();
    assert.equal(requests.length,count);
    await modal.getByRole('button',{name:'Cancel'}).click();
    await entry.waitFor();
  }
},{width:987,height:960},true));

test('Closing a Shopify import dialog during sync does not reopen it or retain the selection',()=>openLists(async(page,go)=>{
  let release;
  const pending=new Promise(resolve=>{release=resolve;});
  let syncs=0;
  const candidate={id:'fresh',title:'Fresh discount',status:'active',shopifyDisplay:{codes:['FRESH-SHIP'],type:'Free shipping'}};
  await page.route('**/api/admin/coupons/imports?*',async route=>{
    if(route.request().method()==='POST'){
      syncs++;
      if(syncs===1)await pending;
    }
    await route.fulfill({json:{campaigns:[candidate],canWrite:true,shopifyBound:true}});
  });
  await go('resources/rewards');
  const entry=page.getByRole('link',{name:'Import from Shopify',exact:true});
  await entry.waitFor();
  const url=page.url();
  await entry.click();
  const modal=page.getByRole('dialog',{name:'Import from Shopify'});
  const select=modal.getByRole('checkbox',{name:'Select Fresh discount'});
  await select.waitFor();
  assert.equal(await select.isDisabled(),true);
  const completed=page.waitForResponse(response=>response.url().includes('/coupons/imports?')&&response.request().method()==='POST');
  await modal.getByRole('button',{name:'Cancel'}).click();
  await modal.waitFor({state:'hidden'});
  release();
  await completed;
  await entry.waitFor();
  assert.equal(page.url(),url);
  assert.equal(await modal.count(),0);
  await entry.click();
  await select.check();
  assert.equal(syncs,2);
  await page.keyboard.press('Escape');
  await modal.waitFor({state:'hidden'});
  await entry.waitFor();
  assert.equal(page.url(),url);
},{width:987,height:960},true));

test('unbound DTC Coupons opens the existing Shopify import flow',()=>openLists(async (page,go)=>{
  await page.route('**/api/admin/coupons/imports?*',route=>route.fulfill({json:{
    campaigns:[{id:'discount-1',title:'Saved Shopify discount',status:'Active',shopifyDisplay:{codes:['SAVED-SHIP'],type:'Free shipping'}}],canWrite:true,shopifyBound:true
  }}));
  await go('resources/rewards');
  await page.getByText('WELCOME',{exact:true}).waitFor();
  await page.getByRole('link',{name:'Import from Shopify',exact:true}).click();
  await page.getByText('SAVED-SHIP',{exact:true}).waitFor();
  await page.getByRole('dialog',{name:'Import from Shopify'}).getByRole('button',{name:'Cancel',exact:true}).click();
  await page.getByText('WELCOME',{exact:true}).waitFor();
  await go('resources/rewards/import');
  assert.deepEqual(await page.locator('main').getByRole('link').allTextContents(),['Cancel','Import from Shopify']);
  await go('resources/rewards/import/excel');
  await page.getByLabel('Excel workbook',{exact:true}).waitFor();
},{width:809,height:749},true));

test('Order Batches keeps the page title and can locate a box from a subsequent page',()=>openLists(async (page,go)=>{
  await go('magnets/batches?order=ORDER-1');
  const list=page.locator('.mx-packing');
  await list.getByText('BATCH-1',{exact:true}).first().waitFor();
  assert.equal(await list.getByRole('heading',{name:'Batches',exact:true}).count(),0);
  assert.equal(await list.locator('[data-box-id]:visible').count(),25);
  await list.getByRole('button',{name:'Next',exact:true}).click();
  await list.getByText('BATCH-26',{exact:true}).waitFor();
  assert.match(await list.locator('.list-footer').innerText(),/26 of 26 batches/);
  await list.getByRole('button',{name:'Previous',exact:true}).click();
  await list.getByRole('searchbox',{name:'Search serial number'}).fill('SN-26-14');
  await list.getByRole('button',{name:'Search',exact:true}).click();
  await list.locator('[data-box-id="BATCH-26"]').getByText('SN-26-14',{exact:true}).waitFor();
}));

test('Banner keeps a direct manual creation link when AI creation is unavailable',()=>openLists(async (page,go)=>{
  await page.route('**/api/admin/campaigns?*',route=>route.fulfill({json:{campaigns:[]}}));
  await go('magnets/campaigns');
  const main=page.getByRole('main');
  await main.getByRole('heading',{name:'No banners yet',exact:true}).waitFor();
  const create=main.locator('.heading-actions').getByRole('link',{name:'Create Banner',exact:true});
  assert.ok(await create.isVisible());
  assert.equal(await main.getByRole('button',{name:'Create Banner',exact:true}).count(),0);
  assert.equal(await main.getByText('Create with AI',{exact:true}).count(),0);
  await create.click();
  await page.waitForURL('**/brand/magnets/campaigns/new');
  await main.getByRole('textbox',{name:'Banner name',exact:true}).waitFor();
}));

test('the Banner name follows a saved record from list to review, actions and creation',()=>openLists(async (page,go)=>{
  const id='c3a5ae6f-d78f-4dc9-8a78-6e187fff02e8';
  const name='Winter welcome';
  let unavailable=false;
  await page.route('**/api/admin/campaigns?*',route=>route.fulfill(unavailable?{
    status:409,json:{error:'This campaign changed. Reload to see your campaigns.'},
  }:{json:{campaigns:[{id,name,status:'active',startsAt:'2026-01-01T00:00:00Z',endsAt:'2099-01-01T00:00:00Z',
    audienceMode:'all',blocks:[]}]}}));
  const main=page.getByRole('main');
  const entry=main.getByRole('link',{name,exact:true});
  const paint=locator=>locator.evaluate(node=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
    const rect=node.getBoundingClientRect();
    resolve(rect.width>0&&rect.top>=0&&rect.bottom<=innerHeight?performance.now():Infinity);
  }))));
  for(const channel of ['dtc','amazon']){
    await go('magnets/campaigns',channel);
    await entry.waitFor();
    const listTime=await paint(entry);
    const search=main.getByRole('searchbox');
    const create=main.locator('.heading-actions a.primary');
    assert.deepEqual([
      await create.innerText(),await main.getByRole('columnheader').first().innerText(),
      await search.getAttribute('aria-label'),await main.locator('.list-footer').innerText(),
    ],['Create Banner','Banner','Search banners','1 banner']);
    await entry.evaluate(el=>el.addEventListener('click',()=>performance.mark('banner-entry'),{once:true}));
    await entry.click();
    await page.waitForURL('**/brand/magnets/campaigns/'+id);
    const title=main.getByRole('heading',{name,exact:true});
    await title.waitFor();
    const review=main.getByRole('region',{name:'Banner review',exact:true});
    await review.getByText('Banner name',{exact:true}).waitFor();
    assert.match(await review.getByText('Starts',{exact:true}).locator('..').locator('dd').innerText(),/Jan 1, 2026/);
    assert.match(await review.getByText('Ends',{exact:true}).locator('..').locator('dd').innerText(),/Jan 1, 2099/);
    const clicked=await paint(title)-await page.evaluate(()=>performance.getEntriesByName('banner-entry').at(-1).startTime);
    await go('magnets/campaigns/'+id,channel);
    await title.waitFor();
    const direct=await paint(title);
    assert.ok([listTime,clicked,direct].every(ms=>ms>=0&&ms<1000));
    console.log(channel+' saved Banner list / detail via row / direct detail '+[listTime,clicked,direct].map(Math.round).join(' / ')+' ms');
    await main.getByRole('button',{name:'Actions for '+name,exact:true}).click();
    await main.getByRole('button',{name:'Edit',exact:true}).waitFor();
    await main.getByRole('button',{name:'End',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'End Banner?',exact:true});
    await dialog.getByRole('button',{name:'End Banner',exact:true}).waitFor();
    await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
    await go('magnets/campaigns',channel);
    await create.click();
    await page.waitForURL('**/brand/magnets/campaigns/new');
    await main.getByRole('textbox',{name:'Banner name',exact:true}).waitFor();
    await main.getByRole('navigation',{name:'Banner steps',exact:true}).waitFor();
    await main.getByRole('link',{name:'Back to banners',exact:true}).click();
    await entry.waitFor();
    assert.doesNotMatch(await main.innerText(),/\bcampaigns?\b/i);
  }
  unavailable=true;
  await go('magnets/campaigns/'+id);
  await main.getByRole('alert').getByText('This banner changed. Reload to see your banners.').waitFor();
},{width:1280,height:900}));

test('Banner offers creation for an empty channel and clearing for no matching banners',()=>openLists(async (page,go)=>{
  const existing = {id:'9ee8a493-b53c-4168-bf61-19c0f6811830',name:'First Banner campaign',blocks:[],status:'draft'};
  await page.route('**/api/admin/campaigns?*',route=>{
    const channel = new URL(route.request().url()).searchParams.get('channel');
    return route.fulfill({json:{campaigns:channel==='amazon'?[existing]:[]}});
  });
  const empty = page.locator('main .empty');
  const create = empty.getByRole('link',{name:'Create Banner',exact:true});
  const createVisibleAt = async ()=>{
    await create.waitFor({state:'visible'});
    return create.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));
  };
  await go('magnets/campaigns');
  await empty.getByRole('heading',{name:'No banners yet',exact:true}).waitFor();
  const direct = await createVisibleAt();
  await go('resources/products');
  const nav = page.locator('#nav-magnets').getByRole('link',{name:'Banner',exact:true});
  await nav.evaluate(element=>element.addEventListener('click',()=>{window.bannerOpenTime=performance.now();},{once:true}));
  await nav.click();
  const sidebar = await createVisibleAt()-await page.evaluate(()=>window.bannerOpenTime);
  assert.ok(direct<=1000&&sidebar<=1000,`Banner empty state ${Math.ceil(direct)}/${Math.ceil(sidebar)} ms`);
  console.log(`Banner empty state ${Math.ceil(direct)}/${Math.ceil(sidebar)} ms (direct/sidebar)`);
  assert.equal(await empty.getByRole('button',{name:'Clear filters',exact:true}).count(),0);
  assert.equal(await page.locator('main .list-footer').innerText(),'0 banners');
  for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
    await page.setViewportSize({width,height:900});
    await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
    assert.ok(await create.isVisible());
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await create.press('Enter');
  await page.waitForURL('**/brand/magnets/campaigns/new');
  await page.getByRole('textbox',{name:'Banner name',exact:true}).waitFor();

  await go('magnets/campaigns','amazon');
  const campaign=page.getByRole('link',{name:existing.name,exact:true});
  await campaign.waitFor();
  const campaignCell=page.getByRole('cell').filter({has:campaign});
  assert.equal(await campaignCell.innerText(),existing.name,'The Banner cell displays its name without the internal ID');
  const search=page.getByRole('searchbox',{name:'Search banners',exact:true});
  await search.fill(existing.id);
  await campaign.waitFor();
  await search.fill('no matching record');
  await empty.getByRole('heading',{name:'No matching banners',exact:true}).waitFor();
  assert.equal(await empty.getByRole('link',{name:'Create Banner',exact:true}).count(),0);
  await empty.getByRole('button',{name:'Clear filters',exact:true}).click();
  await campaign.waitFor();
  await campaign.click();
  await page.waitForURL('**/brand/magnets/campaigns/'+existing.id);
  await page.getByRole('textbox',{name:'Banner name',exact:true}).waitFor();
}));

test('Banner, publications and Community show counts at their designated locations',()=>openLists(async (page,go)=>{
  await go('magnets/campaigns');
  await checkList(page,page.locator('main section:has(table)'),{title:'Banner',count:/1–25 of 26 banners/,rows:25,
    first:'Campaign 1',second:'Campaign 26'});
  const breadcrumb=page.getByRole('navigation',{name:'Breadcrumb',exact:true});
  assert.equal(await breadcrumb.count(),0);
  const bannerLink=page.locator('#nav-magnets').getByRole('link',{name:'Banner',exact:true});
  assert.equal(await bannerLink.getAttribute('href'),'/brand/magnets/campaigns');
  assert.equal(await bannerLink.getAttribute('aria-current'),'page');
  await go('magnets/publications');
  const publications=page.getByRole('tabpanel',{name:'Banners'});
  await publications.getByText('Campaign 1',{exact:true}).waitFor();
  await publications.getByRole('button',{name:'Next',exact:true}).click();
  await publications.getByText('Campaign 26',{exact:true}).waitFor();
  await page.getByRole('tab',{name:'Batch experiences'}).click();
  await page.getByRole('tabpanel',{name:'Batch experiences'}).getByText('1–25 of 26 batches').waitFor();
  await go('resources/community/library');
  await page.locator('.community-library-toolbar').getByText('8 posts',{exact:true}).waitFor();
  await go('resources/community/library','amazon');
  const reviews=page.locator('.list-footer').filter({hasText:'reviews'});
  await reviews.getByText('Showing 6 of 8 reviews',{exact:true}).waitFor();
  await reviews.getByRole('button',{name:'Load more reviews'}).click();
  await reviews.getByText('Showing 8 of 8 reviews',{exact:true}).waitFor();
}));

for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
  test('Products fits desktop viewport '+width+' at '+zoom*100+'% and shows its first row',()=>openLists(async (page,go)=>{
    if(zoom!==1)await page.addInitScript(zoom=>document.addEventListener('DOMContentLoaded',()=>{document.documentElement.style.zoom=zoom}),zoom);
    const product=page.getByText('Catalog item 01',{exact:true}).first();
    const visibleAt = async ()=>{
      await product.waitFor({state:'visible'});
      return product.evaluate(element=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
        const rect=element.getBoundingClientRect();
        resolve({ms:performance.now(),inViewport:rect.top>=0&&rect.bottom<=innerHeight});
      }))));
    };
    await go('resources/products');
    const direct=await visibleAt();
    assert.ok(direct.inViewport);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
    await go('resources/surveys');
    const menu=page.locator('#nav-resources').getByRole('link',{name:'Products',exact:true});
    await menu.evaluate(element=>element.addEventListener('click',()=>{window.catalogClickTime=performance.now();},{once:true}));
    await menu.click();
    const switched=await visibleAt();
    assert.ok(switched.inViewport);
    const clicked=switched.ms-await page.evaluate(()=>window.catalogClickTime);
    assert.ok(direct.ms<=1000&&clicked<=1000,'catalog fields paint within one second');
    console.log(width+' px '+zoom*100+'% catalog direct/side '+Math.ceil(direct.ms)+'/'+Math.ceil(clicked)+' ms');
  },{width,height:900}));
}

test('other primary lists paint their business fields on direct and sidebar entry',()=>openLists(async (page,go)=>{
  const cases=[
    ['orders','Orders','121'],
    ['magnets/batches','Batches','BATCH-1'],
    ['magnets/campaigns','Banner','Campaign 1'],
    ['resources/surveys','Survey','Survey 1'],
    ['resources/recipes','Recipes','Recipe 01'],
    ['resources/rewards','Coupons','WELCOME'],
    ['resources/segments',null,'All shoppers']
  ];
  for(const [path,link,first] of cases){
    const field=page.locator('main').getByText(first,{exact:true}).first();
    const visibleAt=async()=>{
      await field.waitFor({state:'visible'});
      return field.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));
    };
    await go(path);
    const direct=await visibleAt();
    assert.ok(direct<=1000,path+' direct field took '+Math.ceil(direct)+' ms');
    let switched=null;
    if(link){
      await go('resources/products');
      const menu=page.locator('#sidebar').getByRole('link',{name:link,exact:true});
      await menu.evaluate(element=>element.addEventListener('click',()=>{window.listClickTime=performance.now();},{once:true}));
      await menu.click();
      switched=await visibleAt()-await page.evaluate(()=>window.listClickTime);
      assert.ok(switched<=1000,path+' sidebar field took '+Math.ceil(switched)+' ms');
    }
    console.log(path+' first field '+first+' direct/side '+Math.ceil(direct)+'/'+(switched===null?'—':Math.ceil(switched))+' ms');
  }
},{width:1280,height:900},true));

test('Shopify coupon import uses standard action placement and submits only the selected discount',()=>openLists(async (page,go)=>{
  const submitted=[];
  let confirmed=false;
  let releaseImport;
  const pendingImport=new Promise(resolve=>{releaseImport=resolve;});
  const shopifyDisplay={codes:['SHIP-SECOND'],type:'Free shipping',classes:['Shipping discount'],
    details:['All customers','Minimum purchase of $50.00'],hasMoreCodes:true};
  const campaigns=[
    {id:'discount-1',title:'Available Shopify discount',status:'Active',shopifyDisplay:{codes:['SHIP-FIRST'],type:'Free shipping'}},
    {id:'discount-2',title:'Second Shopify discount',status:'Active',shopifyDisplay},
    {id:'existing',title:'Previously imported discount',status:'Active',imported:true}
  ];
  await page.route('**/api/admin/coupons/imports?*',async route=>{
    const payload=route.request().postDataJSON();
    if(payload)submitted.push(payload);
    if(payload?.action==='import'){
      await pendingImport;
      confirmed=true;
    }
    const response=payload?.action==='import'?{imported:payload.ids.length}:{campaigns,canWrite:true,shopifyBound:true};
    await route.fulfill({json:response});
  });
  await page.route('**/api/admin/coupons?*',route=>{
    if(!confirmed)return route.fallback();
    return route.fulfill({json:{source:'shopify',canWrite:true,shop:'test.myshopify.com',coupons:[{
      id:'new-coupon',title:campaigns[1].title,source:'shopify',externalId:'discount-2',shopifyLinked:true,asins:[],
      enabled:true,status:'active',claimMode:'direct',unlocks:[{conditionKey:'points',audience:'everyone',points:0,writable:true}],shopifyDisplay,
    }]}});
  });

  await go('resources/rewards/import/shopify');
  const main=page.getByRole('dialog',{name:'Import from Shopify'});
  await main.getByText('SHIP-FIRST',{exact:true}).waitFor();
  const header=main.locator('.cp-shopify-import-controls');
  const heading=main.getByRole('heading',{name:'Import from Shopify',exact:true});
  const close=main.getByRole('button',{name:'Close',exact:true});
  const refresh=header.getByRole('button',{name:'Sync coupons',exact:true});
  const integration=header.getByRole('link',{name:'Connect Shopify',exact:true});
  const footer=main.locator('.overlay-foot');
  const confirm=footer.getByRole('button',{name:'Confirm import',exact:true});
  assert.ok(await main.getByRole('checkbox',{name:'Publish without points',exact:true}).isChecked());
  const cancel=footer.getByRole('button',{name:'Cancel',exact:true});
  assert.equal(await close.count(),1,'dialog has its own close control');
  assert.equal(await integration.count(),0,'a bound shop has no integration shortcut');
  assert.ok(await confirm.isDisabled());
  assert.ok(await main.getByRole('checkbox',{name:/Previously imported discount/}).isDisabled());
  const styles=await main.evaluate(root=>{
    const rect=selector=>root.querySelector(selector).getBoundingClientRect();
    const body=rect('.overlay-body'),buttons=rect('.overlay-foot'), title=rect('h2');
    const close=rect('.overlay-head .icon-btn');
    return {ordered:close.left>=title.right && Math.abs(close.y+close.height/2-title.y-title.height/2)<2,
      footerBelow:buttons.top>=body.bottom-1,footerRight:rect('.overlay-foot .primary').right<=buttons.right};
  });
  assert.deepEqual(styles,{ordered:true,footerBelow:true,footerRight:true});
  assert.match(await refresh.getAttribute('class'),/\bsecondary\b/);
  assert.match(await cancel.getAttribute('class'),/\bsecondary\b/);
  assert.match(await confirm.getAttribute('class'),/\bprimary\b/);
  assert.equal(await heading.count(),1);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));

  await refresh.click();
  await refresh.and(header.locator('button:enabled')).waitFor();
  await main.getByText('SHIP-FIRST',{exact:true}).waitFor();
  assert.equal(await integration.count(),0);
  const search=main.getByRole('searchbox',{name:'Search coupons',exact:true});
  await search.fill('SHIP-SECOND');
  assert.equal(await main.getByText('SHIP-FIRST',{exact:true}).isVisible(),false);
  const second=main.getByRole('checkbox',{name:/Second Shopify discount/});
  await second.focus();
  await page.keyboard.press('Space');
  assert.ok(await second.isChecked());
  assert.ok(await confirm.isEnabled());
  assert.ok(await confirm.evaluate(btn=>getComputedStyle(btn).backgroundColor!==
    getComputedStyle(btn.parentElement).backgroundColor));
  await confirm.click();
  assert.equal(await confirm.getAttribute('aria-busy'),'true');
  assert.ok(await confirm.isDisabled());
  assert.equal(await cancel.isDisabled(),true);
  await page.keyboard.press('Escape');
  assert.ok(await main.isVisible());
  releaseImport();
  const list=page.locator('#res-list-rewards');
  await list.getByText('SHIP-SECOND',{exact:true}).waitFor();
  await list.getByText('Minimum purchase of $50.00',{exact:true}).waitFor();
  await list.getByText('SHIP-SECOND',{exact:true}).click();
  assert.equal(await list.getByRole('button',{name:/Open Second Shopify/}).count(),0);
  assert.equal(await page.getByRole('dialog').count(),0);
  assert.deepEqual(submitted,[{action:'refresh'},{action:'import',ids:['discount-2'],publish:true}]);
},{width:809,height:749},true));

test('Coupons edits claim modes in place and preserves the saved rule on failed save',()=>openLists(async(page,go)=>{
  const coupon={id:'claim-coupon',title:'Happy offer',externalId:'gid://shopify/DiscountCodeNode/91',source:'shopify',channel:'dtc',status:'active',enabled:true,asins:[],claimMode:'direct',unlocks:[{conditionKey:'points',audience:'everyone',points:0,writable:true}],shopifyDisplay:{codes:['HAPPY'],type:'Amount off order',details:['10% off']}};
  let fail=true;
  await page.route('**/api/admin/coupons?*',route=>route.fulfill({json:{source:'shopify',shop:'test.myshopify.com',canWrite:true,coupons:[coupon]}}));
  await page.route('**/api/admin/coupons/claim-rule?*',route=>{
    const change=route.request().postDataJSON();
    if(fail){fail=false;return route.fulfill({status:503,json:{error:'Could not save claim rule.'}});}
    coupon.claimMode=change.mode;coupon.enabled=change.enabled;
    coupon.unlocks=change.mode==='campaign'?[]:[{conditionKey:'points',audience:'everyone',points:change.points??0,writable:true}];
    return route.fulfill({json:{saved:true}});
  });
  let started=Date.now();
  await go('resources/rewards');
  const row=page.getByRole('row').filter({hasText:'HAPPY'});
  await row.getByText('No points required',{exact:true}).waitFor();
  const direct=Date.now()-started;
  await row.getByRole('button',{name:'Edit claim rule',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Claim rule'});
  await dialog.getByRole('radio',{name:'Points required',exact:true}).check();
  await dialog.getByRole('spinbutton',{name:'Required points'}).fill('100');
  await dialog.getByRole('button',{name:'Save',exact:true}).click();
  await dialog.getByRole('alert').waitFor();
  await dialog.getByRole('button',{name:'Save',exact:true}).click();
  await row.getByText('100 pts',{exact:true}).waitFor();
  await row.getByRole('button',{name:'Edit claim rule',exact:true}).click();
  assert.equal(await dialog.getByRole('radio').count(),2);
  assert.equal(await dialog.getByRole('radio',{name:'Campaign only',exact:true}).count(),0);
  assert.ok(await dialog.getByRole('radio',{name:'Points required',exact:true}).isChecked());
  await dialog.getByRole('radio',{name:'No points required',exact:true}).check();
  await dialog.getByRole('checkbox',{name:'Accept new claims',exact:true}).uncheck();
  await dialog.getByRole('button',{name:'Save',exact:true}).click();
  await row.getByText('Not published',{exact:true}).waitFor();
  await row.getByRole('button',{name:'Edit claim rule',exact:true}).click();
  await dialog.getByRole('checkbox',{name:'Accept new claims',exact:true}).check();
  await dialog.getByRole('button',{name:'Save',exact:true}).click();
  await dialog.waitFor({state:'hidden'});
  await row.getByText('No points required',{exact:true}).waitFor();
  await row.locator('[data-claim-status]').getByText('Active',{exact:true}).waitFor();
  for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
    await page.setViewportSize({width,height:850});
    await page.evaluate(scale=>{document.documentElement.style.zoom=scale;},zoom);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
    await row.getByRole('button',{name:'Edit claim rule',exact:true}).click();
    await dialog.getByRole('radio',{name:'No points required',exact:true}).waitFor();
    await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  }
  await page.evaluate(()=>{document.documentElement.style.zoom=1;});
  await go('resources/products');
  await page.getByRole('heading',{name:'Products',exact:true}).waitFor();
  started=Date.now();
  await page.locator('a[href*="/brand/resources/rewards"]').first().click();
  await row.getByText('No points required',{exact:true}).waitFor();
  console.log(`Claim rule direct/sidebar ${direct}/${Date.now()-started} ms`);
},{width:1280,height:900}));

test('Shopify import preserves cached selection and distinguishes temporary failure from reconnect',()=>openLists(async (page,go)=>{
  let shopifyBound=false;
  let response='temporary';
  const campaigns=[{id:'discount-1',title:'Saved discount',status:'active',shopifyDisplay:{codes:['CACHED-SHIP'],type:'Free shipping'}}];
  await page.route('**/api/admin/coupons/imports?*',route=>{
    if(route.request().method()==='GET')return route.fulfill({json:{campaigns,canWrite:true,shopifyBound}});
    if(response==='temporary')return route.fulfill({status:503,json:{error:'Could not reach Shopify.'}});
    if(response==='blocked')return route.fulfill({status:409,json:{code:'shopify_reauthorization_required',canReconnect:false,error:'Shopify authorization must be renewed. This workspace is not configured for reconnection.'}});
    if(response==='success'){
      assert.deepEqual(route.request().postDataJSON(),{action:'refresh',afterReconnect:true});
      return route.fulfill({json:{campaigns:[{...campaigns[0],shopifyDisplay:{codes:['LIVE-SHIP'],type:'Free shipping'}}],canWrite:true,shopifyBound}});
    }
    return route.fulfill({status:409,json:{code:'shopify_reauthorization_required',canReconnect:true,error:'Reconnect Shopify to sync coupons.'}});
  });
  await page.route('**/api/shopify/oauth/start',route=>{
    assert.deepEqual(route.request().postDataJSON(),{returnTo:'/brand/resources/rewards/import/shopify'});
    return route.fulfill({json:{authorizeUrl:'https://qa-shop.myshopify.com/admin/oauth/authorize?fixture=1'}});
  });
  await page.route('https://qa-shop.myshopify.com/admin/oauth/authorize?*',route=>{
    response='success';
    const destination=origin+'/brand/resources/rewards/import/shopify?shopify_oauth=success';
    return route.fulfill({contentType:'text/html',body:'<script>location.replace('+JSON.stringify(destination)+')</script>'});
  });

  await go('resources/rewards/import/shopify');
  const integration=page.getByRole('dialog',{name:'Import from Shopify'}).getByRole('link',{name:'Connect Shopify',exact:true});
  const sync=page.getByRole('button',{name:'Sync coupons',exact:true});
  assert.match(await integration.getAttribute('href'),/\/brand\/settings\/integrations\/shopify/);
  assert.equal(await sync.count(),0);
  await integration.click();
  await page.getByRole('heading',{name:/Shopify.*settings/}).waitFor();

  shopifyBound=true;
  await go('resources/rewards/import/shopify');
  const saved=page.getByText('CACHED-SHIP',{exact:true});
  const select=page.getByRole('checkbox',{name:'Select Saved discount',exact:true});
  await select.check();
  await sync.click();
  await page.getByRole('alert').getByText('Could not reach Shopify.',{exact:true}).waitFor();
  assert.ok(await saved.isVisible());
  assert.ok(await select.isChecked());
  assert.equal(await integration.count(),0);
  response='reconnect';
  await sync.click();
  await page.getByRole('alert').getByText('Reconnect Shopify to sync coupons.',{exact:true}).waitFor();
  assert.ok(await saved.isVisible());
  assert.ok(await select.isChecked());
  assert.equal(await page.getByRole('button',{name:'Try again',exact:true}).count(),0);
  await page.getByRole('button',{name:'Reconnect Shopify',exact:true}).click();
  await page.getByText('LIVE-SHIP',{exact:true}).waitFor();
  await sync.waitFor();

  response='blocked';
  await sync.click();
  await page.getByRole('alert').getByText(/workspace is not configured for reconnection/).waitFor();
  assert.ok(await page.getByText('LIVE-SHIP',{exact:true}).isVisible());
  assert.equal(await page.getByRole('button',{name:'Reconnect Shopify',exact:true}).count(),0);
},{width:809,height:749}));

test('Shopify import buttons have visible fills before interaction and stay disabled on an expired grant',()=>openLists(async (page,go)=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.route('**/api/admin/coupons/imports?*',route=>route.request().method()==='GET'
    ?route.fulfill({json:{canWrite:true,shopifyBound:true,campaigns:[
      {id:'discount-1',title:'Saved discount',status:'active',shopifyDisplay:{codes:['SHIP-FIRST'],type:'Free shipping'}}
    ]}})
    :route.fulfill({status:409,json:{code:'shopify_reauthorization_required',canReconnect:false,
      error:'Shopify authorization must be renewed. This workspace is not configured for reconnection.'}}));
  await go('resources/rewards/import/shopify');
  const main=page.getByRole('dialog',{name:'Import from Shopify'});
  await main.getByText('SHIP-FIRST',{exact:true}).waitFor();
  const sync=main.getByRole('button',{name:'Sync coupons',exact:true});
  const fill=locator=>locator.evaluate(el=>getComputedStyle(el).backgroundColor);
  const secondary='rgb(235, 235, 235)';
  await main.getByRole('heading',{name:'Import from Shopify'}).click();
  assert.ok(await sync.isEnabled());
  assert.equal(await fill(sync),secondary);
  assert.equal(await fill(main.getByRole('button',{name:'Close'})),secondary);
  assert.equal(await fill(main.getByRole('button',{name:'Cancel'})),secondary);
  const clear=await page.locator('button:enabled:visible, a.btn:visible, a.icon-btn:visible').evaluateAll(controls=>
    controls.filter(el=>['rgba(0, 0, 0, 0)','rgb(255, 255, 255)'].includes(getComputedStyle(el).backgroundColor))
      .map(el=>el.getAttribute('aria-label')||el.textContent.trim()));
  assert.deepEqual(clear,[]);
  await sync.hover();
  assert.equal(await fill(sync),'rgb(221, 221, 221)');
  await page.mouse.down();
  assert.equal(await fill(sync),'rgb(208, 208, 208)');
  await page.mouse.up();
  await main.getByRole('alert').getByText(/authorization must be renewed/).waitFor();
  assert.ok(await sync.isDisabled());
  assert.equal(await fill(sync),'rgb(242, 242, 242)');
  assert.ok(await main.getByRole('button',{name:'Confirm import'}).isDisabled());
  await main.getByRole('button',{name:'Cancel'}).click();
  await page.getByRole('heading',{name:'Coupons',exact:true}).waitFor();
},{width:1761,height:900},true));

test('Shopify import actions fit desktop and zoom and the first candidate paints within one second',()=>openLists(async (page,go)=>{
  await page.route('**/api/admin/coupons/imports?*',route=>route.fulfill({json:{
    campaigns:[{id:'discount-1',title:'Available Shopify discount',status:'Active',shopifyDisplay:{codes:['SHIP-FIRST'],type:'Free shipping'}}],canWrite:true,shopifyBound:true
  }}));
  await go('resources/rewards/import/shopify');
  const field=page.getByText('SHIP-FIRST',{exact:true});
  await field.waitFor();
  const painted=await field.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));
  assert.ok(painted<=1000,'first Shopify discount painted in '+Math.round(painted)+' ms');
  for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
    await page.setViewportSize({width,height:900});
    await page.evaluate(zoom=>{document.documentElement.style.zoom=zoom;},zoom);
    const measurements=await page.getByRole('dialog',{name:'Import from Shopify'}).evaluate(root=>{
      const panel=root.getBoundingClientRect();
      const actions=[...root.querySelectorAll('.overlay-head button,.cp-shopify-import-controls a,.cp-shopify-import-controls button,.cp-shopify-import-controls select,.cp-shopify-import-controls label,.overlay-foot button')];
      const fits=actions.every(action=>{
        const rect=action.getBoundingClientRect();
        return rect.left>=panel.left-1 && rect.right<=panel.right+1;
      });
      const footer=root.querySelector('.overlay-foot').getBoundingClientRect();
      const body=root.querySelector('.overlay-body').getBoundingClientRect();
      const table=root.querySelector('.table-scroll');
      return {fits,footerBelow:footer.top>=body.bottom-1&&footer.bottom<=innerHeight+1,
        tableContained:table.getBoundingClientRect().right<=panel.right+1,
        wholePageOverflow:document.documentElement.scrollWidth>document.documentElement.clientWidth};
    });
    assert.deepEqual(measurements,{fits:true,footerBelow:true,tableContained:true,wholePageOverflow:false},width+' px at '+zoom*100+'%');
  }
},{width:1280,height:900},true));

test('Shopify import table shows import status and selects matching discounts across pages',()=>openLists(async (page,go)=>{
  const submitted=[];
  const campaigns=records(28,i=>({
    id:'gid://shopify/DiscountCodeNode/'+(9000+i),title:'Shopify coupon '+i,status:'active',
    discountType:'percentage',value:15,startsAt:'2020-01-01T12:00:00Z',endsAt:'2099-01-31T12:00:00Z',
  }));
  Object.assign(campaigns[1],{imported:true,discountType:'fixed_amount',value:12.5,currencyCode:'CAD',endsAt:null});
  Object.assign(campaigns[2],{status:'paused',discountType:'free_shipping',value:null,endsAt:'2020-02-01T12:00:00Z'});
  let canWrite=true;
  let failRead=false;
  await page.route('**/api/admin/coupons/imports?*',async route=>{
    const payload=route.request().postDataJSON();
    if(payload?.action==='import')submitted.push(payload);
    if(failRead)return route.fulfill({status:503,json:{error:'Could not load Shopify discounts.'}});
    await route.fulfill({json:payload?.action==='import'?{imported:payload.ids.length}:{campaigns,canWrite}});
  });

  await go('resources/rewards/import/shopify');
  const table=page.getByRole('table',{name:'Shopify discounts'});
  await table.waitFor();
  assert.deepEqual(await table.getByRole('columnheader').allTextContents(),[
    '', 'Code','Type','Details','Shopify status','Import status',
  ]);
  const all=table.getByRole('checkbox',{name:'Select all matching coupons'});
  const choose=i=>table.getByRole('checkbox',{name:new RegExp('Select Shopify coupon '+i+'\\b')});
  assert.match(await choose(1).locator('xpath=../..').innerText(),/15% off/);
  assert.match(await choose(2).locator('xpath=../..').innerText(),/CAD\s*12\.50/);
  assert.ok(await choose(1).locator('xpath=../..').getByText('Not imported',{exact:true}).isVisible());
  assert.ok(await choose(2).locator('xpath=../..').getByText('Already imported',{exact:true}).isVisible());
  assert.ok(await choose(2).isDisabled());
  const shopify=page.getByRole('combobox',{name:'Shopify status',exact:true});
  assert.equal(await shopify.inputValue(),'active');
  assert.ok(await choose(1).locator('xpath=../..').getByText('Active',{exact:true}).isVisible());
  assert.equal(await choose(3).count(),0);
  await shopify.selectOption('expired');
  assert.ok(await choose(3).isDisabled());
  assert.ok(await choose(3).locator('xpath=../..').getByText('Expired',{exact:true}).isVisible());
  assert.ok(await choose(3).locator('xpath=../..').getByText('Unavailable',{exact:true}).isVisible());
  assert.ok(await all.isDisabled());
  assert.ok(await choose(3).locator('xpath=../..').getByText('Free shipping',{exact:true}).isVisible());
  await shopify.selectOption('active');
  for(const [width,zoom] of statusViewports){
    await page.setViewportSize({width,height:900});
    await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
    assert.deepEqual(await statusLayout(table),{clipped:[],pageOverflow:false,scrollable:true},`${width}px at ${zoom*100}%`);
  }
  await page.setViewportSize({width:809,height:749});
  await page.evaluate(()=>document.documentElement.style.removeProperty('zoom'));

  const footer=page.locator('#cp-formal-import .list-footer');
  const status=page.getByRole('combobox',{name:'Import status',exact:true});
  const search=page.getByRole('searchbox',{name:'Search coupons'});
  assert.match(await footer.innerText(),/1–25 of 27 coupons/);
  assert.equal(await status.inputValue(),'');
  await choose(1).check();
  assert.ok(await all.evaluate(el=>el.indeterminate));
  await status.selectOption('imported');
  assert.equal(await table.locator('tbody tr:visible').count(),1);
  assert.ok(await choose(2).isVisible());
  assert.ok(await choose(2).isDisabled());
  assert.ok(await all.isDisabled());
  await search.fill('9001');
  assert.ok(await page.getByText('No matching Shopify discounts.',{exact:true}).isVisible());
  assert.match(await footer.innerText(),/0 coupons/);
  await status.selectOption('not-imported');
  assert.equal(await search.inputValue(),'9001');
  assert.equal(await table.locator('tbody tr:visible').count(),1);
  assert.ok(await choose(1).isChecked());
  await search.fill('');
  assert.match(await footer.innerText(),/1–25 of 26 coupons/);
  await all.click();
  assert.ok(await all.isChecked());
  await footer.getByRole('button',{name:'Next',exact:true}).click();
  assert.match(await footer.innerText(),/26 of 26 coupons/);
  assert.ok(await choose(28).isChecked());
  await status.selectOption('');
  assert.match(await footer.innerText(),/1–25 of 27 coupons/);
  assert.ok(!(await choose(2).isChecked()));
  await search.fill('9001');
  assert.equal(await table.locator('tbody tr:visible').count(),1);
  assert.ok(await all.isChecked());
  await all.uncheck();
  assert.ok(!(await choose(1).isChecked()));
  await search.fill('no matching discount');
  assert.ok(await page.getByText('No matching Shopify discounts.',{exact:true}).isVisible());
  assert.ok(await all.isDisabled());
  await page.getByRole('button',{name:'Confirm import',exact:true}).click();
  await page.getByText('WELCOME',{exact:true}).waitFor();
  assert.deepEqual(submitted,[{action:'import',ids:campaigns.slice(3).map(row=>row.id),publish:true}]);

  canWrite=false;
  failRead=true;
  await go('resources/rewards/import/shopify');
  await page.getByRole('alert').getByText('Couldn’t load Shopify discounts. Try again.',{exact:true}).waitFor();
  failRead=false;
  await page.getByRole('button',{name:'Try again',exact:true}).click();
  await table.waitFor();
  assert.ok(await choose(1).isDisabled());
  assert.ok(await all.isDisabled());
  assert.equal(await page.getByRole('button',{name:'Confirm import',exact:true}).count(),0);
},{width:809,height:749},true));

test('Shopify select all splits imports by the API limit and preserves pending selections on failure',()=>openLists(async (page,go)=>{
  const campaigns=records(102,i=>({id:'gid://shopify/DiscountCodeNode/'+i,title:'Coupon '+i,status:'active',discountType:'free_shipping'}));
  const requests=[];
  await page.route('**/api/admin/coupons/imports?*',route=>{
    const payload=route.request().postDataJSON();
    if(!payload)return route.fulfill({json:{campaigns,canWrite:true}});
    requests.push(payload.ids);
    return requests.length===2?route.fulfill({status:503,json:{error:'Try the remaining coupons again.'}}):
      route.fulfill({json:{imported:payload.ids.length}});
  });
  await go('resources/rewards/import/shopify');
  await page.getByRole('checkbox',{name:'Select all matching coupons'}).check();
  const confirm=page.getByRole('button',{name:'Confirm import',exact:true});
  await confirm.click();
  await page.getByRole('alert').getByText('100 coupons imported. Try the remaining coupons again.',{exact:true}).waitFor();
  const status=page.getByRole('combobox',{name:'Import status',exact:true});
  await status.selectOption('imported');
  const completed=page.getByRole('checkbox',{name:/Select Coupon 1\b/});
  assert.ok(await completed.isDisabled());
  assert.ok(await completed.locator('xpath=../..').getByText('Already imported',{exact:true}).isVisible());
  await status.selectOption('not-imported');
  assert.equal(await page.locator('#cp-formal-import-discounts tbody tr:visible').count(),2);
  await confirm.click();
  await page.getByText('WELCOME',{exact:true}).waitFor();
  const pending=campaigns.slice(100).map(row=>row.id);
  assert.deepEqual(requests,[campaigns.slice(0,100).map(row=>row.id),pending,pending]);
},{width:809,height:749},true));

test('status badges use one readable palette for business states across screens',()=>openLists(async (page,go)=>{
  const states=[['active','success'],['Already imported','success'],['Connected','success'],['Paid','success'],
    ['Ready to import','info'],['In transit','info'],['Checking…','info'],['Scheduled','info'],
    ['Token expired','warning'],['Out of stock','warning'],['on_hold','warning'],
    ['Failed','error'],['Rejected','error'],['Draft','neutral'],['Expired','neutral'],['Not connected','neutral'],['New server state','neutral']];
  await page.route('**/api/admin/products?*',route=>route.fulfill({json:{products:states.map(([status],i)=>({
    id:'product-'+i,title:'Catalog status '+i,tags:[],status,
  }))}}));
  await go('resources/products');
  await page.getByText('Catalog status 0',{exact:true}).waitFor();
  const badgeStyles=await page.locator('#res-list-products tbody .badge').evaluateAll(badges=>badges.map(el=>{
    const {color}=getComputedStyle(el.lastElementChild);
    const {backgroundColor}=getComputedStyle(el);
    const luminance=rgb=>rgb.match(/\d+(\.\d+)?/g).slice(0,3).map(Number).map(c=>{
      const s=c/255;
      return s<=0.04045?s/12.92:((s+0.055)/1.055)**2.4;
    }).reduce((sum,v,i)=>sum+v*[0.2126,0.7152,0.0722][i],0);
    const values=[luminance(color),luminance(backgroundColor)].sort((a,b)=>b-a);
    return {label:el.textContent,tone:el.dataset.statusTone,ratio:(values[0]+0.05)/(values[1]+0.05),
      background:backgroundColor,decorative:el.firstElementChild.getAttribute('aria-hidden'),tabIndex:el.tabIndex};
  }));
  assert.deepEqual(badgeStyles.map(badge=>[badge.label,badge.tone]),states);
  for(const badge of badgeStyles){
    assert.ok(badge.ratio>=4.5,badge.label+' text contrast');
    assert.equal(badge.decorative,'true');
    assert.equal(badge.tabIndex,-1);
  }
  assert.equal(new Set(badgeStyles.map(badge=>badge.background)).size,5);
  await go('orders');
  const stage=page.getByRole('row',{name:/ORDER-1/}).getByRole('cell',{name:'Delivered',exact:true}).last();
  await stage.waitFor();
  assert.equal(await stage.locator('.badge[data-status-tone="success"]').count(),1);
  await go('resources/recipes');
  const published=page.getByRole('row',{name:/Recipe 01\b/}).getByRole('cell',{name:'Published',exact:true});
  await published.waitFor();
  assert.equal(await published.locator('.badge[data-status-tone="success"]').count(),1);
}));

test('Shopify import uses the Integrations logo and a keyboard accessible link',()=>openLists(async (page,go)=>{
  const artwork=icon=>icon.evaluate(node=>node.getAttribute('src')||getComputedStyle(node).backgroundImage);
  await go('settings/integrations');
  const providerMark=page.locator('[data-provider-card="shopify"] .in-provider-top [data-provider-logo="shopify"]').first();
  await providerMark.waitFor();
  const expected=await artwork(providerMark);
  await go('resources/rewards');
  const action=page.getByRole('link',{name:'Import from Shopify',exact:true});
  const mark=action.locator('[data-provider-logo="shopify"]');
  assert.equal(await artwork(mark),expected);
  assert.equal(await mark.getAttribute('aria-hidden'),'true');
  await action.focus();
  await action.press('Enter');
  await page.getByRole('heading',{name:'Import from Shopify',exact:true}).waitFor();
},{width:809,height:749},true));

test('Coupons show history and the existing source artwork for bound and unbound brands',()=>openLists(async (page,go)=>{
  let tokiBound=false;
  const shopifyDisplay={codes:['SHOPCODE'],type:'Free shipping',classes:['Shipping discount'],details:['All customers']};
  const coupon={id:'coupon-1',title:'Shopify store coupon',externalId:'SHOP',source:'shopify',asins:[],unlocks:[],shopifyDisplay};
  await page.route('**/api/admin/coupons?*',route=>route.fulfill({json:{
    source:'shopify',tokiBound,shop:'demo.myshopify.com',
    coupons:[coupon,{...coupon,id:'excel-1',title:'Workbook coupon',importSource:'excel',
      shopifyDisplay:{...shopifyDisplay,codes:['WORKBOOK-CODE']}}],
  }}));
  for (const bound of [true,false]) {
    tokiBound=bound;
    await page.setViewportSize({width:1280,height:900});
    await go('resources/rewards');
    const row=page.getByRole('row',{name:/SHOPCODE/});
    await row.waitFor();
    const paint=()=>row.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));
    const direct=await paint();
    await go('resources/products');
    const entry=page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Coupons',exact:true});
    await entry.evaluate(el=>el.addEventListener('click',()=>performance.mark('coupon-nav-click'),{once:true}));
    await entry.click();
    await row.waitFor();
    const sidebar=await paint()-await page.evaluate(()=>performance.getEntriesByName('coupon-nav-click')[0].startTime);
    assert.ok(direct<1000 && sidebar<1000,'first coupon '+direct+' / '+sidebar+' ms');
    console.log((bound?'Toki bound':'Shopify only')+' first coupon '+Math.round(direct)+' / '+Math.round(sidebar)+' ms (direct/sidebar)');
    assert.equal(await page.getByRole('link',{name:'Test Toki coupons',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Sync from Toki',exact:true}).count(),0);
    assert.equal(await page.getByRole('link',{name:'Import from Shopify',exact:true}).count(),bound?0:1);
    const cell=row.getByRole('cell',{name:'Shopify',exact:true});
    assert.equal(await cell.locator('[data-provider-logo="shopify"]').getAttribute('aria-hidden'),'true');
    const workbook=page.getByRole('row',{name:/WORKBOOK-CODE/}).getByRole('cell',{name:'Excel',exact:true});
    assert.equal(await workbook.locator('[data-provider-logo]').count(),0);
    for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
      await page.setViewportSize({width,height:900});
      await page.evaluate(zoom=>{document.documentElement.style.zoom=zoom;},zoom);
      assert.ok(await cell.evaluate(node=>{
        const icon=node.querySelector('[data-provider-logo]').getBoundingClientRect();
        const text=document.createRange();
        text.selectNodeContents(node.querySelector('.provider-label').lastElementChild);
        const label=text.getBoundingClientRect();
        const scroll=node.closest('.table-scroll');
        return icon.width>0&&icon.right<=label.left&&icon.top<label.bottom&&label.top<icon.bottom&&
          scroll.getBoundingClientRect().right<=document.documentElement.clientWidth+1;
      }));
    }
  }
  await page.route('**/api/consumer/toki-coupon-test',route=>route.fulfill({json:{
    entries:[{id:'sample-1',title:'Sample reward',points:100}],
  }}));
  await go('resources/rewards?mode=toki-test');
  await page.getByRole('heading',{name:'Toki coupon test',exact:true}).waitFor();
  await page.getByRole('cell',{name:'Sample reward',exact:true}).waitFor();
},{width:809,height:749}));

test('Coupons prompts a disconnected Shopify brand and keeps the legacy Toki shortcut in Membership',()=>openLists(async (page,go)=>{
  await page.route('**/api/admin/coupons?*',route=>route.fulfill({json:{
    source:'shopify',tokiBound:false,shop:null,coupons:[],
  }}));
  await go('resources/rewards');
  await page.getByText('No coupons imported yet.',{exact:true}).waitFor();
  const connect=page.getByRole('link',{name:'Connect Shopify',exact:true});
  assert.equal(await connect.getAttribute('href'),'/brand/settings/integrations/shopify?from=coupon-import');
  await connect.click();
  await page.waitForURL('**/brand/settings/integrations/shopify?from=coupon-import');
  await go('resources/rewards/import/toki');
  assert.equal(await page.getByRole('link',{name:'View membership',exact:true}).getAttribute('href'),'/brand/resources/membership');
}));

test('Brand Hub service labels show one shared mark and a visible name across screens',()=>openLists(async (page,go)=>{
  const marks={};
  const artwork=icon=>icon.evaluate(node=>node.getAttribute('src')||getComputedStyle(node).backgroundImage);
  const assertMark=async (owner,provider)=>{
    const icon=owner.locator('[data-provider-logo="'+provider+'"]');
    assert.equal(await icon.count(),1,provider+' has one logo in the visible label');
    assert.equal(await icon.getAttribute('aria-hidden'),'true');
    assert.equal(await artwork(icon),marks[provider]);
  };
  await go('settings/integrations');
  assert.equal(await page.locator('[data-provider-card]').count(),3);
  for(const provider of ['shopify','toki','klaviyo']){
    const card=page.locator('[data-provider-card="'+provider+'"]');
    const mark=card.locator('.in-provider-top [data-provider-logo="'+provider+'"]');
    await mark.waitFor();
    marks[provider]=await artwork(mark);
    assert.notEqual(marks[provider],'none');
    assert.match(await card.locator('.in-provider-top').innerText(),new RegExp(provider,'i'));
    assert.equal(await card.locator('[data-provider-logo="'+provider+'"]').count(),1);
  }
  for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
    await page.setViewportSize({width,height:900});
    await page.evaluate(zoom=>{document.documentElement.style.zoom=zoom;},zoom);
    assert.ok(await page.locator('.in-providers').evaluate(parent=>{
      const labels=[...parent.querySelectorAll('.in-provider-identity')];
      return document.documentElement.scrollWidth<=document.documentElement.clientWidth&&labels.every(label=>{
        const [mark,name]=label.children;
        const markRect=mark.getBoundingClientRect(),nameRect=name.getBoundingClientRect();
        return markRect.width>0&&markRect.right<=nameRect.left&&markRect.top<nameRect.bottom&&nameRect.top<markRect.bottom;
      });
    }),width+' px at '+zoom*100+'%');
  }
  for(const provider of ['shopify','toki','klaviyo']){
    await go('settings/integrations/'+provider);
    const heading=page.locator('main h1');
    await heading.waitFor();
    await assertMark(heading,provider);
  }
  await go('resources/rewards/import/shopify');
  await assertMark(page.getByRole('heading',{name:'Import from Shopify',exact:true}),'shopify');
  await go('resources/rewards/import/toki');
  await assertMark(page.getByRole('heading',{name:'Import from Toki',exact:true}),'toki');
  await go('resources/rewards');
  const label=page.locator('#res-list-rewards tbody tr').first().getByRole('cell',{name:'Shopify',exact:true});
  await label.waitFor();
  await assertMark(label,'shopify');
},{width:809,height:749},true));

test('Membership, Points and Segment coupons identify their service destinations with the shared marks',()=>openLists(async (page,go)=>{
  let tokiStatus='connected';
  await page.route('**/api/admin/integration-status?*',route=>route.fulfill({json:{
    providers:{shopify:{status:'connected'},toki:{status:tokiStatus}},observedTiers:['Gold']
  }}));
  await page.route('**/api/admin/points?*',route=>route.fulfill({json:{
    balanceSource:'toki',shopifyConnected:false,tokiConnected:false,actions:[],coupons:[]
  }}));
  await page.route('**/api/segment-coupon-config?*',route=>route.fulfill({json:{
    items:[],campaigns:[],segmentMode:'klaviyo'
  }}));
  const verify = async(name,provider,href)=>{
    const link=page.locator('main').getByRole('link',{name,exact:true});
    await link.waitFor();
    assert.equal(await link.locator('[data-provider-logo="'+provider+'"]').count(),1);
    assert.match(await link.getAttribute('href'),href);
  };
  await go('resources/membership');
  await page.getByText('Gold',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Connections',exact:true}).count(),0);
  assert.equal(await page.getByRole('link',{name:'Shopify settings',exact:true}).count(),0);
  tokiStatus='disconnected';
  await go('resources/membership');
  await verify('Connect Toki','toki',/\/integrations\/toki$/);
  await go('resources/points');
  await verify('Connect Shopify','shopify',/provider=shopify/);
  await verify('Connect Toki','toki',/provider=toki/);
  assert.equal(await page.locator('.points-provider strong [data-provider-logo="toki"]').count(),1);
  await page.getByRole('tab',{name:'Coupon Redemption Rules',exact:true}).click();
  const openCoupons=page.locator('main').getByRole('link',{name:'Open Coupons',exact:true});
  assert.equal(await openCoupons.getAttribute('href'),'/brand/resources/rewards');
  await go('resources/segments');
  await verify('Connect Klaviyo','klaviyo',/provider=klaviyo/);
  assert.equal(await page.locator('.callout [data-provider-logo="klaviyo"]').count(),1);
}));

test('legacy Toki import URL sends merchants to Membership without changing the Toki connection',()=>openLists(async (page,go)=>{
  let connectionRequests=0;
  await page.route('**/api/admin/connections',route=>{
    connectionRequests++;
    return route.fulfill({json:{toki:{connected:false}}});
  });
  await go('resources/rewards/import/toki');
  await page.getByRole('link',{name:'View membership',exact:true}).waitFor();
  assert.equal(await page.getByLabel('Toki API key',{exact:true}).count(),0);
  assert.equal(connectionRequests,0);
  await page.getByRole('link',{name:'View membership',exact:true}).click();
  await page.waitForURL('**/brand/resources/membership');
},{width:809,height:749},true));

test('Shopify coupon dates and status agree after sync even when new claims are closed',()=>openLists(async (page,go)=>{
  await page.clock.setFixedTime(new Date('2026-12-18T15:00:00Z'));
  let synced=false,closed=true,syncs=0;
  const discounts=()=>[
    ['EXTENDED',synced?'active':'paused','2026-12-04T01:30:32Z',synced?'2026-12-31T08:29:00Z':'2026-12-08T08:29:35Z'],
    ['NO-END','active','2026-12-01T00:00:00Z',null],
    ['FUTURE','scheduled','2027-01-01T00:00:00Z',null],
    ['ENDED','expired','2026-12-01T00:00:00Z',null],
    ['MIDNIGHT','active','2026-12-01T00:00:00Z','2026-12-31T00:00:00Z'],
  ].map(([title,status,startsAt,endsAt],i)=>({
    id:'coupon-'+i,externalId:'gid://shopify/DiscountCodeNode/'+(i+1),source:'shopify',title,
    shopifyLinked:true,status,startsAt,endsAt,campaignStatus:status==='active'?'active':'paused',
    campaignStartsAt:startsAt,campaignEndsAt:endsAt,enabled:false,asins:[],unlocks:[],
    shopifyDisplay:{codes:[title],details:['Active from '+startsAt.slice(0,10)+(endsAt?' to '+endsAt.slice(0,10):'')]},
  }));
  await page.route('**/api/admin/coupons?*',route=>route.fulfill({json:{source:'shopify',shop:'example.myshopify.com',
    canWrite:true,tokiBound:false,shopifyClaimsClosed:closed,coupons:discounts()}}));
  await page.route('**/api/admin/coupons/imports?*',route=>{
    if(route.request().method()==='POST'){
      assert.deepEqual(route.request().postDataJSON(),{action:'refresh'});
      synced=true;
      syncs++;
    }
    return route.fulfill({json:{shopifyBound:true,canWrite:true,campaigns:discounts().map(item=>({...item,imported:true}))}});
  });
  const row=code=>page.getByRole('row').filter({has:page.getByText(code,{exact:true})});
  const state=code=>row(code).getByRole('cell').nth(5);
  await go('resources/rewards');
  assert.match(await state('EXTENDED').innerText(),/Expired/);
  await page.getByRole('link',{name:'Import from Shopify'}).click();
  const dialog=page.getByRole('dialog',{name:'Import from Shopify'});
  await dialog.getByRole('row').filter({has:page.getByText('EXTENDED',{exact:true})}).getByText(/to 2026-12-31/).waitFor();
  assert.equal(syncs,1);
  await dialog.getByRole('button',{name:'Cancel'}).click();
  await row('EXTENDED').getByText(/to 2026-12-31/).waitFor();
  assert.match(await state('EXTENDED').innerText(),/Closed to new claims\s+Active · Ends 2026-12-31/);
  assert.match(await state('FUTURE').innerText(),/Scheduled/);
  assert.match(await state('ENDED').innerText(),/Expired/);
  assert.match(await state('NO-END').innerText(),/Active$/);
  assert.match(await state('MIDNIGHT').innerText(),/Ends 2026-12-31/);
  for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
    await page.setViewportSize({width,height:860});
    await page.evaluate(z=>{document.documentElement.style.zoom=z;},zoom);
    assert.ok(await state('EXTENDED').evaluate(cell=>cell.scrollWidth<=cell.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1));
  }
  closed=false;
  await page.reload();
  assert.match(await state('EXTENDED').innerText(),/Unavailable\s+Active/);
},{width:1761,height:900},true));

test('bound Toki Coupons retains Shopify history, status and verified usage',()=>openLists(async (page,go)=>{
  await page.route('**/api/admin/integration-status?*',route=>route.fulfill({json:{providers:{toki:{status:'connected'}}}}));
  const coupon={id:'legacy',title:'Welcome',externalId:'WELCOME',source:'shopify',asins:[],unlocks:[],
    enabled:false,shopifyLinked:true,campaignStatus:'active',shopifyDisplay:{codes:['WELCOME'],details:['10% off']}};
  await page.route('**/api/admin/coupons?*',route=>route.fulfill({json:{
    source:'shopify',tokiBound:true,canWrite:false,shop:'demo.myshopify.com',
    coupons:[coupon,{...coupon,id:'unknown',shopifyLinked:false,shopifyDisplay:{codes:['UNKNOWN']}}],
  }}));
  await page.route('**/api/admin/coupons/usage?*',route=>route.fulfill({json:{usage:{legacy:{issued:3,used:1}}}}));
  await go('resources/rewards');
  const headers=page.getByRole('columnheader');
  await page.getByRole('cell',{name:'WELCOME',exact:true}).waitFor();
  assert.deepEqual(await headers.allTextContents(),['Code','Type','Details','Source','Claim rule','Status','Issued / Used']);
  await page.getByRole('row',{name:/WELCOME/}).getByText('Closed to new claims').waitFor();
  await page.getByRole('row',{name:/WELCOME/}).getByText('3 / 1',{exact:true}).waitFor();
  assert.equal(await page.getByRole('row',{name:/UNKNOWN/}).getByRole('cell').last().textContent(),'—');
  assert.equal(await page.getByRole('link',{name:'Import from Shopify'}).count(),0);
  const nav=page.getByRole('navigation',{name:'Main navigation'});
  await nav.getByRole('link',{name:'Membership',exact:true}).waitFor();
  assert.equal(await nav.getByRole('link',{name:'Coupons',exact:true}).count(),0);
}));

test('Points earning shows the Toki connection in its header and keeps recovery actions available',()=>openLists(async (page,go)=>{
  let connection={tokiConnected:true,shopifyConnected:true};
  await page.route('**/api/admin/points?*',route=>route.fulfill({json:{
    balanceSource:'toki',...connection,actions:[],coupons:[],
  }}));
  const head=page.locator('main .page-head');
  const connectionStatus=head.getByRole('link',{name:'Toki Connected',exact:true});
  const table=page.getByRole('table',{name:'Points Earning Rules',exact:true});
  const providerCard=page.locator('main .points-provider');

  await go('resources/points');
  await table.waitFor();
  assert.deepEqual({headerLinks:await connectionStatus.count(),providerCards:await providerCard.count()},
    {headerLinks:1,providerCards:0});
  assert.equal(await head.getByText('No rules configured',{exact:true}).count(),0);
  assert.equal(await connectionStatus.locator('[data-provider-logo="toki"]').count(),1);
  assert.equal(await connectionStatus.locator('.badge.success').innerText(),'Connected');
  for(const [width,zoom] of statusViewports){
    await page.setViewportSize({width,height:749});
    await page.evaluate(zoom=>{document.documentElement.style.zoom=zoom;},zoom);
    assert.ok(await connectionStatus.evaluate(link=>{
      const bounds=link.getBoundingClientRect();
      const title=link.closest('header').querySelector('h1').getBoundingClientRect();
      return bounds.left>=title.right&&bounds.right<=innerWidth&&document.documentElement.scrollWidth<=document.documentElement.clientWidth;
    }),`${width}px at ${zoom*100}%`);
  }
  await connectionStatus.press('Enter');
  await page.waitForURL(url=>url.pathname==='/brand/settings/integrations'&&url.searchParams.get('provider')==='toki');
  assert.equal(new URL(page.url()).searchParams.get('returnTo'),'/brand/resources/points');

  for(const [missing,action] of [['tokiConnected','Connect Toki'],['shopifyConnected','Connect Shopify']]){
    connection={tokiConnected:true,shopifyConnected:true,[missing]:false};
    await go('resources/points');
    await providerCard.getByRole('link',{name:action,exact:true}).waitFor();
    assert.equal(await connectionStatus.count(),missing==='shopifyConnected'?1:0);
  }
}));

test('Toki binding switches the Resources entries and Points layout',()=>openLists(async (page,go)=>{
  let bound=true, balanceSource='toki', status='connected', statusReads=0;
  await page.route('**/api/auth/me?*',route=>route.fulfill({json:{customer:{nickname:'Points QA'},access:{canWriteConfig:true}}}));
  await page.route('**/api/admin/integration-status?*',route=>{
    const query=new URL(route.request().url()).searchParams;
    if(query.get('provider')==='toki')statusReads++;
    return route.fulfill({json:{providers:{shopify:{status:'connected'},toki:{status}},
      membershipLevels:[{tier_id:'gold',name:'Gold',benefits:['Double points']}]}});
  });
  await page.route('**/api/admin/points?*',route=>route.fulfill({json:{
    balanceSource,shopifyConnected:true,tokiConnected:bound,
    actions:[{key:'open_card',label:'Open card',writable:true,points:9,enabled:true}],coupons:[],
  }}));
  const nav=page.getByRole('navigation',{name:'Main navigation'});
  const membership=nav.getByRole('link',{name:'Membership',exact:true});
  const coupons=nav.getByRole('link',{name:'Coupons',exact:true});
  const points=nav.getByRole('link',{name:'Points',exact:true});
  const savedRate=page.getByText('+9',{exact:true});
  const redemption=page.getByRole('tab',{name:'Coupon Redemption Rules',exact:true});
  const earning=page.getByRole('tab',{name:'Points Earning Rules',exact:true});
  const paint=async locator=>{
    await locator.waitFor();
    return locator.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(Date.now())))));
  };
  let start=Date.now();
  await go('resources/points?tab=redemption');
  assert.equal(await redemption.count(),0,'bound Points no longer renders the redemption tab');
  const direct=await paint(savedRate)-start;
  assert.equal(await page.getByRole('tablist',{name:'Points rules'}).count(),0);
  await page.getByRole('heading',{name:'Points Earning Rules',exact:true}).waitFor();
  await page.getByText('Manage how members earn points.',{exact:true}).waitFor();
  await page.getByRole('link',{name:'Toki Connected',exact:true}).waitFor();
  assert.equal(await page.getByRole('link',{name:'View previous Shopify coupons',exact:true}).count(),0);
  await membership.waitFor();
  assert.equal(await coupons.count(),0);
  assert.equal(statusReads,0,'Points already reads the binding along with the saved rate');
  for(const [width,zoom] of statusViewports){
    await page.setViewportSize({width,height:749});
    await page.evaluate(zoom=>{document.documentElement.style.zoom=zoom;},zoom);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
  }
  await page.getByRole('button',{name:'Edit rules',exact:true}).click();
  const rate=page.getByRole('spinbutton',{name:'Points for Open card',exact:true});
  await rate.fill('8');
  await membership.click();
  const warning=page.getByRole('dialog',{name:'Unsaved changes',exact:true});
  await warning.getByRole('button',{name:'Keep editing',exact:true}).click();
  assert.equal(await rate.inputValue(),'8');
  await membership.click();
  await warning.getByRole('button',{name:'Discard changes',exact:true}).click();
  await page.getByRole('row',{name:/Gold/}).waitFor();
  start=Date.now();
  await points.click();
  const fromSidebar=await paint(savedRate)-start;
  assert.ok(direct<1000&&fromSidebar<1000);
  console.log(`Toki Points saved rate direct/sidebar ${direct}/${fromSidebar} ms`);

  status='refresh_required';
  await go('resources/products');
  await membership.waitFor();
  assert.equal(await coupons.count(),0,'reauthorization keeps the bound program navigation');

  bound=false;
  status='disconnected';
  await go('resources/points');
  await earning.waitFor();
  assert.equal(await earning.getAttribute('aria-selected'),'true');
  await coupons.waitFor();
  assert.equal(await membership.count(),0);
  await redemption.click();
  await page.getByText('No imported coupons.',{exact:false}).waitFor();
  assert.equal(await page.getByRole('link',{name:'View previous Shopify coupons',exact:true}).count(),0);

  balanceSource='hommio';
  await go('resources/products');
  await coupons.waitFor();
  assert.equal(await membership.count(),0);
  await points.click();
  await savedRate.waitFor();
  await redemption.waitFor();

  await page.route('**/api/toki/settings',route=>route.fulfill({json:{connected:bound,usesOAuth:false,
    shop:'qa.myshopify.com',callbackUrl:origin+'/api/toki/oauth/callback'}}));
  await page.route('**/api/admin/connections',route=>{
    assert.equal(route.request().postDataJSON().action,'connect-toki');
    bound=true;
    status='connected';
    balanceSource='toki';
    return route.fulfill({json:{toki:{connected:true}}});
  });
  await go('settings/integrations/toki');
  await coupons.waitFor();
  assert.equal(await membership.count(),0);
  await page.getByText('Existing merchant key',{exact:true}).click();
  await page.getByLabel('Toki API key',{exact:true}).fill('fixture-merchant-key');
  await page.getByRole('button',{name:'Activate Toki points',exact:true}).click();
  await membership.waitFor();
  assert.equal(await coupons.count(),0);
  await points.click();
  await savedRate.waitFor();
  assert.equal(await redemption.count(),0);

  await go('resources/products','amazon');
  await coupons.waitFor();
  assert.equal(await membership.count(),0);
  assert.equal(await points.count(),0);
}));

test('Points redemption lists only currently valid points-based coupons and links to Coupons',()=>openLists(async (page,go)=>{
  const now='2026-12-18T12:00:00Z';
  await page.clock.setFixedTime(new Date(now));
  const imported={status:'active',enabled:false,unlocks:[]};
  const configured={status:'active',enabled:true,unlocks:[{conditionKey:'points',audience:'everyone',writable:true,points:50}]};
  const hidden=[
    ...['expired','scheduled','inactive','paused','disabled','archived','draft','unknown'].map(status=>({...imported,status})),
    {...configured,endsAt:now},{...imported,startsAt:'2026-12-18T12:00:01Z'},
    {...imported,claimLimit:0},{...configured,enabled:false},
  ].map((coupon,i)=>({...coupon,id:'hidden-'+i,title:'Hidden coupon '+i}));
  let coupons=[...hidden,{...imported,id:'new',title:'Fresh offer',startsAt:now},
    {...configured,id:'saved',title:'Saved offer',status:'ACTIVE',endsAt:null},
    {...configured,id:'free',title:'Free offer',claimMode:'direct',unlocks:[{conditionKey:'points',audience:'everyone',points:0,writable:true}]},
    {...configured,id:'targeted',title:'Targeted offer',claimMode:'campaign',unlocks:[]}];
  const writes=[];
  await page.route('**/api/auth/me?*',route=>route.fulfill({json:{customer:{nickname:'Points QA'},access:{canWriteConfig:true}}}));
  await page.route('**/api/admin/points?*',route=>{
    if(route.request().method()==='POST'){
      writes.push(route.request().postDataJSON());
      return route.fulfill({json:{updated:1}});
    }
    const scope=new URL(route.request().url()).searchParams.get('scope');
    return route.fulfill({json:{balanceSource:'hommio',tokiConnected:false,actions:[],...(scope==='earning'?{}:{coupons})}});
  });
  const panel=page.getByRole('tabpanel',{name:'Coupon Redemption Rules'});
  const edit=panel.getByRole('button',{name:'Edit rules'});
  await go('resources/points');
  await page.getByRole('tab',{name:'Coupon Redemption Rules'}).click();
  await panel.getByText('Saved offer',{exact:true}).waitFor();
  assert.deepEqual(await panel.getByRole('rowheader').allTextContents(),['Saved offer']);
  await panel.getByText('50 pts',{exact:true}).waitFor();
  assert.equal(await edit.count(),0);
  assert.equal(await panel.getByRole('spinbutton').count(),0);
  assert.match(await panel.getByRole('link',{name:'Manage in Coupons'}).getAttribute('href'),/resources\/rewards/);
  assert.deepEqual(writes,[]);
  coupons=hidden;
  await go('resources/points?tab=redemption');
  await panel.getByRole('link',{name:'Open Coupons'}).waitFor();
  assert.match(await panel.innerText(),/No active points-based coupons/);
  assert.equal(await panel.getByRole('table').count(),0);
  assert.equal(await panel.getByText(/points value/).count(),0);
  assert.equal(await edit.count(),0);
}));

test('Points redemption direct entry defers earning and respects locked Toki programs',()=>openLists(async (page,go)=>{
  const scopes=[];
  let balanceSource='hommio';
  await page.route('**/api/auth/me?*',route=>route.fulfill({json:{customer:{nickname:'Points QA'},access:{canWriteConfig:true}}}));
  await page.route('**/api/admin/points?*',route=>{
    if(route.request().method()==='POST'){
      assert.deepEqual(route.request().postDataJSON().thresholds,[{id:'direct',expected:null,points:25}]);
      return route.fulfill({json:{updated:1}});
    }
    const scope=new URL(route.request().url()).searchParams.get('scope');
    scopes.push(scope);
    const coupons=balanceSource==='toki'?[]:[{id:'direct',title:'Direct reward',status:'active',enabled:true,claimMode:'points',unlocks:[{conditionKey:'points',audience:'everyone',points:25,writable:true}]}];
    return route.fulfill({json:{balanceSource,tokiConnected:false,...(scope==='earning'?{}:{coupons}),
      ...(scope==='redemption'?{}:{actions:[{key:'open_card',label:'Open card',enabled:true,points:5,writable:true}]})}});
  });
  const earning=page.getByRole('tab',{name:'Points Earning Rules'});
  await go('resources/points?tab=redemption');
  await page.getByText('Direct reward',{exact:true}).waitFor();
  assert.deepEqual(scopes,['redemption']);
  await page.getByText('25 pts',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Edit rules'}).count(),0);
  await page.getByRole('link',{name:'Manage in Coupons'}).waitFor();
  await earning.click();
  await page.getByText('+5',{exact:true}).waitFor();
  assert.deepEqual(scopes,['redemption','earning']);
  balanceSource='toki';
  await go('resources/points?tab=redemption');
  await page.getByText('+5',{exact:true}).waitFor();
  assert.equal(await page.getByRole('tab',{name:'Coupon Redemption Rules'}).count(),0);
  assert.deepEqual(scopes.slice(2),['redemption','earning']);
}));

test('Unconnected Points earning rules edit independently from read-only coupon redemption',()=>openLists(async (page,go)=>{
  let rate=5,threshold=null,fail=true,canWrite=true,pendingSave,extraCoupons=[];
  let couponReads=0;
  const writes=[];
  await page.route('**/api/auth/me?*',route=>route.fulfill({json:{customer:{nickname:'Points QA'},access:{canWriteConfig:canWrite}}}));
  await page.route('**/api/admin/points?*',async route=>{
    if(route.request().method()==='POST'){
      const body=route.request().postDataJSON();
      writes.push(body);
      if(fail)return route.fulfill({status:503,json:{error:'Try again.'}});
      await pendingSave;
      if(body.actions?.length)rate=body.actions[0].points;
      if(body.thresholds.length)threshold=body.thresholds[0].points;
      return route.fulfill({json:{updated:1}});
    }
    const scope=new URL(route.request().url()).searchParams.get('scope');
    const coupons=[{id:'existing',title:'Existing reward',enabled:true,shopifyDisplay:{type:'Free shipping',codes:['FREESHIP']},
      unlocks:[{conditionKey:'points',audience:'everyone',writable:true,points:75}]},
    {id:'new',title:'Summer reward',enabled:threshold!==null,shopifyDisplay:{details:['20% off']},
      unlocks:threshold===null?[]:[{conditionKey:'points',audience:'everyone',writable:true,points:threshold}]}, ...extraCoupons];
    if(scope!=='earning')couponReads++;
    if(scope==='redemption')return route.fulfill({json:{tokiConnected:false,coupons}});
    return route.fulfill({json:{balanceSource:'hommio',tokiConnected:false,actions:[
      {key:'add_shopping_item',label:'Add shopping list item',points:rate,enabled:true,maxCompletionsPerDay:2,writable:true},
    ],...(scope==='earning'?{}:{coupons})}});
  });
  const edit=page.getByRole('button',{name:'Edit rules',exact:true});
  const save=page.getByRole('button',{name:'Save changes',exact:true});
  const cancel=page.getByRole('button',{name:'Cancel',exact:true});
  const redemption=page.getByRole('tab',{name:'Coupon Redemption Rules',exact:true});
  const earning=page.getByRole('tab',{name:'Points Earning Rules',exact:true});
  const actionPoints=page.getByRole('spinbutton',{name:'Points for Add shopping list item',exact:true});
  const toggle=page.getByRole('switch',{name:'Enable Add shopping list item',exact:true});
  const couponPoints=page.getByRole('spinbutton',{name:'Required points for Summer reward',exact:true});
  const couponHeading=page.getByRole('heading',{name:'Coupon Redemption Rules',exact:true});
  const table=page.getByRole('table',{name:'Coupon Redemption Rules',exact:true});
  const requiredColumn=table.getByRole('columnheader',{name:'Required points',exact:true});
  const existing=table.getByRole('row',{name:/Existing reward/});
  const imported=table.getByRole('row',{name:/Summer reward/});
  const needsPoints=page.locator('p').filter({hasText:'1 coupon needs a points value.'});
  const review=page.getByRole('button',{name:'Review changes',exact:true});

  const original=page.getByText('+5',{exact:true});
  const painted=async locator=>{
    await locator.waitFor();
    await locator.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    return Date.now();
  };
  let started=Date.now();
  await go('resources/points');
  const direct=await painted(original)-started;
  await assertShadedTableHeaders(page.locator('.points-earning-table'), 'Points earning rules');
  const nav=page.getByRole('navigation',{name:'Main navigation'});
  const productsLink=nav.getByRole('link',{name:'Products',exact:true});
  await productsLink.click();
  await page.getByRole('heading',{name:'Products',exact:true}).waitFor();
  started=Date.now();
  await nav.getByRole('link',{name:'Points',exact:true}).click();
  const sidebar=await painted(original)-started;
  assert.ok(direct<1000&&sidebar<1000);
  console.log(`Unconnected Points saved rate direct/sidebar ${direct}/${sidebar} ms`);
  await edit.waitFor();
  await page.getByText('+5',{exact:true}).waitFor();
  assert.equal(await actionPoints.count(),0);
  assert.equal(await save.count(),0);
  await edit.click();
  assert.ok(await save.isDisabled());
  await toggle.uncheck();
  assert.ok(await actionPoints.isDisabled());
  assert.equal(await actionPoints.inputValue(),'5');
  await toggle.check();
  await actionPoints.fill('1.5');
  assert.ok(await save.isDisabled());
  await actionPoints.fill('7');
  await redemption.click();
  const warning=page.getByRole('dialog',{name:'Unsaved changes',exact:true});
  await warning.getByRole('button',{name:'Keep editing',exact:true}).click();
  assert.equal(await actionPoints.inputValue(),'7');
  await save.click();
  await page.getByText('Try again.',{exact:true}).waitFor();
  assert.equal(await actionPoints.inputValue(),'7');
  fail=false;
  const gate=Promise.withResolvers();
  pendingSave=gate.promise;
  try{
    await save.click();
    const saving=page.getByRole('button',{name:'Saving…',exact:true});
    await saving.waitFor();
    assert.ok(await saving.isDisabled()&&await cancel.isDisabled());
    await redemption.click();
    assert.equal(await earning.getAttribute('aria-selected'),'true');
    assert.equal(await page.getByRole('dialog').count(),0);
  }finally{gate.resolve();}
  await page.getByText('+7',{exact:true}).waitFor();
  assert.equal(couponReads,0,'earning loads and saves before requesting coupons');
  assert.equal(await actionPoints.count(),0);
  assert.equal(await page.getByRole('dialog').count(),0);
  assert.deepEqual(writes.map(body=>[body.action,body.actions?.[0]?.points,body.thresholds.length]),[['publish',7,0],['publish',7,0]]);

  await earning.press('ArrowRight');
  await page.getByText('75 pts',{exact:true}).waitFor();
  assert.equal(couponReads,1,'redemption loads only after entering the tab');
  assert.equal(await redemption.getAttribute('aria-selected'),'true');
  assert.deepEqual(await table.getByRole('columnheader').allTextContents(),['Coupon','Reward value','Required points']);
  await assertShadedTableHeaders(table.locator('..'),'Coupon redemption rules');
  assert.equal(await imported.count(),0,'an unpublished coupon is managed only in Coupons');
  assert.equal(await edit.count(),0);
  assert.equal(await couponPoints.count(),0);
  await page.getByRole('link',{name:'Manage in Coupons'}).waitFor();
  threshold=100; // A rule has been saved through Coupons.
  started=Date.now();
  await go('resources/points?tab=redemption');
  const redemptionDirect=await painted(page.getByText('100 pts',{exact:true}))-started;
  await earning.click();
  started=Date.now();
  await redemption.click();
  const redemptionSwitch=await painted(page.getByText('100 pts',{exact:true}))-started;
  console.log(`Unconnected Points coupon threshold direct/tab ${redemptionDirect}/${redemptionSwitch} ms`);
  assert.ok(redemptionDirect<1000&&redemptionSwitch<1000);
  assert.equal(await existing.getByRole('rowheader').locator('svg').count(),1);
  for(const [width,zoom] of statusViewports){
    await page.setViewportSize({width,height:749});
    await go('resources/points?tab=redemption');
    await page.evaluate(scale=>{document.documentElement.style.zoom=scale;},zoom);
    await page.getByText('100 pts',{exact:true}).waitFor();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
  }
  extraCoupons=records(18,n=>({id:`extra-${n}`,title:`Coupon ${n}`,enabled:true,status:'active',
    unlocks:[{conditionKey:'points',audience:'everyone',writable:true,points:n}]}));
  await go('resources/points?tab=redemption');
  await table.getByRole('row',{name:/Coupon 18/}).waitFor();
  assert.equal(await save.count(),0);
  assert.equal(writes.length,2,'only earning rules were saved from Points');
}));

test('Merchant guidance imports direct coupons and keeps a claim rule open while checking stock',()=>openLists(async(page,go)=>{
  const offer={id:'tea',campaignId:'tea-issuer',title:'Tea reward',enabled:false,status:'active',asins:[],
    shopifyDisplay:{codes:['TEA'],type:'Free shipping'},unlocks:[]};
  let imported=false,release;
  const inventory=new Promise(resolve=>{release=resolve;});
  await page.route('**/api/admin/coupons?*',route=>route.fulfill({json:{source:'shopify',canWrite:true,
    shop:'tea.myshopify.com',coupons:imported?[offer]:[]}}));
  await page.route('**/api/admin/coupons/imports?*',route=>{
    if(route.request().method()==='POST'){
      if(route.request().postDataJSON().action==='refresh')
        return route.fulfill({json:{shopifyBound:true,canWrite:true,campaigns:[offer]}});
      assert.deepEqual(route.request().postDataJSON(),{action:'import',ids:['tea'],publish:true});
      imported=true;offer.enabled=true;offer.claimMode='direct';offer.unlocks=[{conditionKey:'points',audience:'everyone',points:0,writable:true}];
      return route.fulfill({json:{imported:1}});
    }
    return route.fulfill({json:{shopifyBound:true,canWrite:true,campaigns:[offer]}});
  });
  await page.route('**/api/admin/coupons/inventory?*',async route=>{
    await inventory;
    await route.fulfill({json:{counts:{'tea-issuer':0}}});
  });
  await go('resources/rewards');
  const guide=page.locator('main .hub-guidance');
  await guide.getByText(/Import a discount/).waitFor();
  await page.getByRole('link',{name:/Import from Shopify/}).click();
  await page.getByRole('checkbox',{name:'Select Tea reward'}).check();
  await page.getByRole('button',{name:'Confirm import'}).click();
  await page.getByText('No points required',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Edit claim rule',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Claim rule'});
  await dialog.getByRole('radio',{name:'Points required',exact:true}).check();
  const input=dialog.getByRole('spinbutton',{name:'Required points'});
  await input.fill('50');
  release();
  await guide.getByRole('button',{name:'Check inventory'}).waitFor();
  assert.equal(await input.inputValue(),'50');
  assert.ok(await dialog.isVisible());
  await dialog.getByRole('button',{name:'Cancel'}).click();
}));

test('Merchant guidance configures claim rules in Coupons and checks stock independently',()=>openLists(async(page,go)=>{
  const offer={id:'fresh',campaignId:'issuer',title:'Tea reward',status:'active',enabled:false,claimLimit:null,asins:[],
    shopifyDisplay:{codes:['TEA'],type:'Free shipping'},unlocks:[]};
  let writable=true,closed=false,stock=0,points=0;
  const writes=[];
  const coupons=()=>[offer,{...offer,id:'expired',status:'expired',title:'Old reward',campaignId:'old'}];
  await page.route('**/api/auth/me?*',route=>route.fulfill({json:{customer:{nickname:'QA'},access:{canWriteConfig:writable}}}));
  await page.route('**/api/admin/coupons?*',route=>route.fulfill({json:{source:'shopify',canWrite:writable,
    shop:'test.myshopify.com',shopifyClaimsClosed:closed,coupons:coupons()}}));
  await page.route('**/api/admin/coupons/claim-rule?*',route=>{
    const data=route.request().postDataJSON();writes.push('claim-rule');
    offer.enabled=data.enabled;offer.claimMode=data.mode;offer.unlocks=[{conditionKey:'points',audience:'everyone',writable:true,points:data.points}];
    return route.fulfill({json:{saved:true}});
  });
  await page.route('**/api/admin/coupons/inventory?*',route=>route.fulfill({json:{counts:{issuer:stock,old:0}}}));
  await page.route('**/api/admin/points?*',route=>{
    if(route.request().method()==='POST'){
      const data=route.request().postDataJSON();
      writes.push(data.action);
      if(data.thresholds?.length){
        offer.enabled=true;
        offer.unlocks=[{conditionKey:'points',audience:'everyone',writable:true,points:data.thresholds[0].points}];
      }else points=data.actions[0].points;
      return route.fulfill({json:{updated:1}});
    }
    const scope=new URL(route.request().url()).searchParams.get('scope');
    return route.fulfill({json:{balanceSource:'hommio',tokiConnected:false,...(scope==='earning'?{actions:[
      {key:'open_card',label:'Open card',writable:true,enabled:points>0,points}
    ]}:{coupons:coupons()})}});
  });
  const guide=page.locator('main .hub-guidance');
  const button=name=>page.getByRole('button',{name,exact:true});
  await go('resources/rewards');
  await page.getByText('TEA',{exact:true}).first().waitFor();
  const configure=page.getByRole('link',{name:'Configure points'});
  assert.equal(await configure.count(),0);
  assert.match(await guide.innerText(),/Choose a claim rule/);
  for(const [width,zoom] of statusViewports){
    await page.setViewportSize({width,height:850});
    await page.evaluate(scale=>document.documentElement.style.zoom=scale,zoom);
    assert.ok(await guide.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth+1));
  }
  await page.getByRole('row').filter({hasText:'TEA'}).getByRole('button',{name:'Edit claim rule'}).first().click();
  const claim=page.getByRole('dialog',{name:'Claim rule'});
  await claim.getByRole('radio',{name:'Points required',exact:true}).check();
  await claim.getByRole('spinbutton',{name:'Required points'}).fill('10');
  await claim.getByRole('button',{name:'Save',exact:true}).click();
  await claim.waitFor({state:'hidden'});
  await guide.getByRole('button',{name:'Check inventory'}).click();
  await page.getByRole('dialog').getByText('Tea reward',{exact:true}).waitFor();
  await page.keyboard.press('Escape');
  assert.deepEqual(writes,['claim-rule']);
  assert.equal(await configure.count(),0);
  stock=3;
  const checked=page.waitForResponse(r=>r.url().includes('/coupons/inventory'));
  await go('resources/rewards');
  await checked;
  await page.getByText('TEA',{exact:true}).first().waitFor();
  assert.equal(await guide.count(),0);
  for(const locked of [false,true]){
    writable=locked;closed=locked;offer.enabled=false;offer.unlocks=[];
    await go('resources/rewards');
    await page.getByText('TEA',{exact:true}).first().waitFor();
    assert.equal(await configure.count(),0);
  }
}));

test('Merchant guidance routes connected products to rewards and supports missing Quikr links',()=>openLists(async(page,go)=>{
  let shop=null,products=[];
  await page.route('**/api/auth/me?*',route=>route.fulfill({json:{customer:{id:17,nickname:'QA'},access:{canWriteConfig:true}}}));
  await page.route('**/api/admin/products?*',route=>{
    const op=route.request().postDataJSON()?.action;
    if(op==='source')return route.fulfill({json:{shop}});
    if(op==='preview')return route.fulfill({json:{revision:'new',products:[{id:'tea',title:'Green tea',status:'active'}]}});
    if(op==='import'){
      products=[{id:'tea',title:'Green tea',tags:[],status:'active'}];
      return route.fulfill({json:{count:1,added:1,updated:0}});
    }
    return route.fulfill({json:{channel:'dtc',products}});
  });
  const guide=page.locator('main .hub-guidance');
  await go('resources/products');
  await guide.getByText(/Connect Shopify/).waitFor();
  await page.getByRole('link',{name:'Connect Shopify',exact:true}).click();
  await page.waitForURL('**/settings/integrations/shopify*');
  shop='Tea Shop';
  await go('resources/products');
  await guide.getByText(/Choose the products/).waitFor();
  await page.getByRole('button',{name:'Sync products'}).click();
  await page.getByRole('button',{name:'Start sync'}).click();
  await page.locator('[data-shopify-product]').first().check();
  await page.getByRole('button',{name:'Confirm import'}).click();
  await guide.getByRole('link',{name:'Open Coupons'}).click();
  await page.waitForURL('**/resources/rewards');
  await page.route('**/api/admin/quikr?*',route=>route.fulfill({json:{shortcuts:[],links:[]}}));
  await page.route('**/api/toki/settings?*',route=>route.fulfill({json:{connected:true,shop:'test.myshopify.com',redemptionUrl:''}}));
  await go('resources/quikr');
  const rewards=page.getByRole('rowgroup',{name:'Redeem points',exact:true});
  await rewards.getByText('Needs link',{exact:true}).waitFor();
  assert.equal(await guide.getByRole('button',{name:'Set rewards page'}).count(),0);
  await rewards.getByRole('button',{name:'Add link',exact:true}).click();
  await page.getByRole('dialog').getByText('Customer rewards page',{exact:true}).waitFor();
}));

test('Merchant guidance uses Banner for merchant-facing instructions and previews inactive analytics',()=>openLists(async(page,go)=>{
  await page.route('**/api/admin/campaigns?*',route=>route.fulfill({json:{campaigns:[]}}));
  await go('magnets/campaigns');
  const main=page.getByRole('main');
  await main.getByRole('heading',{name:'No banners yet'}).waitFor();
  assert.doesNotMatch(await main.innerText(),/\bcampaigns?\b/i);
  assert.match(await main.innerText(),/create banner/i);
  await page.route('**/api/admin/setup-status?*',route=>route.fulfill({json:{
    channel:'dtc',revision:'ready',core:{completed:9,total:9},tasks:[],complete:true,
  }}));
  await page.route('**/api/admin/dashboard-metrics?*',route=>route.fulfill({json:{readings:[{key:'active_household',display:'0'}]}}));
  await go('analytics');
  await main.locator('.hub-guidance').getByRole('link',{name:'Preview'}).click();
  await page.waitForURL('**/settings/preview*');
}));

test('Merchant guidance explains first Discovery setup and offers the library after saving',()=>openLists(async(page,go)=>{
  let criteria={platforms:[],keywords:[],hashtags:[],accounts:[]};
  await page.route('**/api/admin/community?*',route=>{
    if(route.request().method()==='POST')criteria=route.request().postDataJSON().criteria;
    return route.fulfill({json:{channel:'dtc',enabled:true,discovery:{criteria,revision:1},posts:[]}});
  });
  await go('resources/community');
  const guide=page.locator('main .hub-guidance');
  await guide.getByRole('button',{name:'Choose platforms'}).click();
  await page.locator('#community-platform-options input').first().check();
  await page.keyboard.press('Escape');
  await page.locator('#community-keywords').fill('Tea');
  await page.getByRole('button',{name:'Save settings'}).click();
  await guide.getByRole('link',{name:'Open Content Library'}).click();
  await page.waitForURL('**/community/library*');
}));

test('Merchant guidance offers real setup destinations after Shopify authorization and Toki saves',()=>openLists(async(page,go)=>{
  await page.route('**/api/auth/me?*',route=>route.fulfill({json:{customer:{id:18,nickname:'QA'},access:{canWriteConfig:true}}}));
  await page.route('**/api/brand-config?*',route=>route.fulfill({json:{shopifyOAuthAppConfigured:true,
    shopify:{status:'active',shopDomain:'shop.myshopify.com',hasAccessToken:true}}}));
  const guide=page.locator('main .hub-guidance');
  await go('settings/integrations/shopify?shopify_oauth=denied');
  await page.getByText(/Authorization was declined/).waitFor();
  assert.equal(await guide.count(),0);
  await go('settings/integrations/shopify?shopify_oauth=success');
  await guide.getByRole('link',{name:'Open Products'}).click();
  await page.waitForURL('**/resources/products');
  let redemptionUrl='';
  await page.route('**/api/toki/settings*',route=>{
    const data=route.request().postDataJSON();
    if(data?.action==='sync-memberships')return route.fulfill({json:{count:2}});
    if(data?.redemptionUrl)redemptionUrl=data.redemptionUrl;
    return route.fulfill({json:{connected:true,shop:'shop.myshopify.com',usesOAuth:true,redemptionUrl}});
  });
  await go('settings/integrations/toki');
  const rewards=page.getByLabel('Customer rewards page');
  await guide.getByRole('button',{name:'Set rewards page'}).click();
  assert.ok(await rewards.evaluate(el=>document.activeElement===el));
  await rewards.fill('https://shop.myshopify.com/rewards');
  await page.getByRole('button',{name:'Save rewards page'}).click();
  assert.equal(await guide.getByRole('link',{name:'Open Quikr'}).getAttribute('href'),'/brand/resources/quikr');
  await page.getByRole('button',{name:'Sync membership levels'}).click();
  assert.equal(await guide.getByRole('link',{name:'Review levels'}).getAttribute('href'),'/brand/resources/membership');
}));

test('Coupon warnings explain individual blockers and recover from missing or failed checks without changing data',()=>openLists(async(page,go)=>{
  const ids=['tea','mint','pear','lemon','lime','berry','mango','peach','apple','orange'];
  const coupons=ids.map((id,i)=>({id,campaignId:id,title:id+' reward',enabled:true,status:'active',asins:[],source:'shopify',
    shopifyDisplay:{codes:[id.toUpperCase()],type:'Free shipping'},unlocks:[{conditionKey:'points',audience:'everyone',points:(i+1)*100}]}));
  let state='issues',reads=0,canWrite=true;
  const counts=Object.fromEntries(ids.map(id=>[id,1]));
  await page.route('**/api/admin/coupons?*',route=>route.fulfill({json:{source:'shopify',canWrite,shop:'tea.myshopify.com',coupons}}));
  await page.route('**/api/admin/coupons/inventory?*',route=>{
    reads++;
    assert.equal(route.request().method(),'GET');
    if(state==='failed')return route.fulfill({status:503,json:{error:'SQL backend exception'}});
    if(state==='ok')return route.fulfill({json:{counts}});
    return route.fulfill({json:{counts:{...counts,tea:0,mint:0,pear:0,lemon:0,lime:0,apple:undefined},
      issues:{tea:'expired',mint:'missing',pear:'spent',lemon:'disabled',lime:'mode',berry:'unlinked',mango:'limit',peach:'inactive'}}});
  });
  const row=id=>page.getByRole('row').filter({has:page.getByText(id.toUpperCase(),{exact:true})});
  const check=page.getByRole('button',{name:'Check inventory',exact:true});
  const recheck=page.getByRole('button',{name:'Recheck codes',exact:true});
  await go('resources/rewards');
  await check.waitFor();
  const warning=page.locator('#cp-guidance');
  const unavailable=page.getByRole('button',{name:/Unavailable coupons/});
  await unavailable.click();
  assert.match(await warning.innerText(),/customers can.t claim/i);
  assert.match(await warning.innerText(),/couldn.t verify/i);
  for(const [id,reason] of Object.entries({tea:'Codes expired',mint:'No codes',pear:'Codes used up',lemon:'Codes disabled',
    lime:'Code type mismatch',berry:'Not linked',mango:'Claim limit reached',peach:'Claims paused',apple:'Stock unknown'})){
    assert.match(await row(id).innerText(),new RegExp(reason));
  }
  assert.doesNotMatch(await row('orange').innerText(),/No codes|Stock unknown/);
  for(const [width,zoom] of statusViewports){
    await page.setViewportSize({width,height:840});
    await page.evaluate(scale=>document.documentElement.style.zoom=scale,zoom);
    assert.ok(await warning.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.getBoundingClientRect().right<=innerWidth+1));
  }
  await check.click();
  const dialog=page.getByRole('dialog',{name:'Coupon inventory'});
  const text=await dialog.innerText();
  assert.match(text,/tea reward/);
  assert.match(text,/100 points/);
  assert.match(text,/Hommio support/);
  assert.doesNotMatch(text,/orange reward|SQL backend/);
  await dialog.getByRole('button',{name:'Close',exact:true}).click();
  state='failed';
  await recheck.click();
  await row('tea').getByText('Stock unknown',{exact:true}).waitFor();
  assert.doesNotMatch(await warning.innerText(),/SQL backend|customers can.t claim/i);
  assert.equal(await check.count(),0);
  state='ok';
  await recheck.click();
  await warning.getByText(/codes available/i).waitFor();
  assert.equal(reads,3);
  assert.equal(await page.getByText('Stock unknown',{exact:true}).count(),0);
  canWrite=false;state='issues';
  await go('resources/rewards');
  await unavailable.click();
  await row('tea').getByText('Codes expired',{exact:true}).waitFor();
  assert.equal(await page.getByRole('link',{name:'Configure points'}).count(),0);
}));

test('Coupon warnings stay beside saved claim rules and preserve the editor during stock checks',()=>openLists(async(page,go)=>{
  let finish;
  const stock=new Promise(resolve=>{finish=resolve;});
  const coupon={id:'id1',campaignId:'ship',title:'Delivery',enabled:true,status:'active',source:'shopify',asins:[],shopifyDisplay:{codes:['DELIVERY']},
    unlocks:[{conditionKey:'points',audience:'everyone',writable:true,points:100}]};
  await page.route('**/api/auth/me?*',r=>r.fulfill({json:{customer:{id:55},access:{canWriteConfig:true}}}));
  await page.route('**/api/admin/coupons?*',r=>r.fulfill({json:{source:'shopify',canWrite:true,shop:'test.myshopify.com',coupons:[coupon]}}));
  await page.route('**/api/admin/coupons/claim-rule?*',r=>{const body=r.request().postDataJSON();coupon.claimMode=body.mode;coupon.unlocks[0].points=body.points;return r.fulfill({json:{saved:true}});});
  await page.route('**/api/admin/coupons/inventory?*',async r=>{
    await stock;
    await r.fulfill({json:{counts:{ship:0},issues:{id1:'missing'}}});
  });
  await go('resources/rewards');
  await page.getByText('100 pts',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Edit claim rule'}).click();
  const input=page.getByRole('spinbutton',{name:'Required points'});
  await input.fill('300');finish();
  const row=page.getByRole('row').filter({hasText:'DELIVERY'});
  await page.getByRole('button',{name:'Check inventory'}).waitFor();
  assert.equal(await input.inputValue(),'300');
  assert.equal(await input.evaluate(el=>el===document.activeElement),true);
  await page.getByRole('dialog',{name:'Claim rule'}).getByRole('button',{name:'Save',exact:true}).click();
  await page.getByRole('dialog',{name:'Claim rule'}).waitFor({state:'hidden'});
  await page.getByRole('button',{name:'Check inventory'}).waitFor();
  await page.getByRole('button',{name:/Unavailable coupons/}).click();
  assert.match(await row.innerText(),/300 pts/);
  assert.match(await page.locator('#cp-guidance').innerText(),/customers can.t claim/i);
  await page.getByRole('button',{name:'Check inventory'}).click();
  const dialog=page.getByRole('dialog',{name:'Coupon inventory'});
  assert.match(await dialog.innerText(),/300 points/);
  assert.doesNotMatch(await dialog.innerText(),/100 points/);
}));

test('Coupon notices separate closed claims, zero limits, unpublished rules and zero codes',()=>openLists(async(page,go)=>{
  const offer={title:'Shipping',enabled:true,source:'shopify',status:'active',asins:[],unlocks:[{conditionKey:'points',audience:'everyone',points:30}]};
  const coupons=[{id:'limit',claimLimit:0},{id:'off',enabled:false},{id:'no-points',unlocks:[],enabled:false},
    {id:'no-stock'},{id:'also-empty'}].map(item=>({...offer,...item,campaignId:item.id,shopifyDisplay:{codes:[item.id.toUpperCase()]}}));
  await page.route('**/api/admin/coupons?*',r=>r.fulfill({json:{source:'shopify',canWrite:true,shop:'store.myshopify.com',coupons}}));
  await page.route('**/api/admin/coupons/inventory?*',r=>r.fulfill({json:{counts:{'no-stock':0,'also-empty':0,'no-points':2},
    issues:{'no-stock':'missing','also-empty':'missing'}}}));
  await go('resources/rewards');
  const row=code=>page.getByRole('row').filter({has:page.getByText(code,{exact:true})});
  const inventory=page.getByRole('button',{name:'Check inventory'});
  await inventory.waitFor();
  await page.getByRole('button',{name:/Unavailable coupons/}).click();
  assert.match(await row('LIMIT').innerText(),/Claim limit is 0/);
  assert.match(await row('OFF').innerText(),/New claims are off/);
  assert.match(await row('NO-POINTS').innerText(),/Not configured/);
  assert.doesNotMatch(await row('NO-POINTS').innerText(),/No codes/);
  await inventory.click();
  const dialog=page.getByRole('dialog');
  assert.equal(await dialog.getByText('Shipping',{exact:true}).count(),2);
  assert.equal(await dialog.getByText(/Hommio has no codes on file for/).count(),1);
  assert.match(await dialog.innerText(),/0 codes available/);
  assert.match(await dialog.innerText(),/NO-STOCK/);
}));

test('Coupon warnings do not promise availability when a retry returns no inventory',()=>openLists(async(page,go)=>{
  const coupon={id:'id',campaignId:'ship',title:'Free shipping',enabled:true,status:'active',asins:[],source:'shopify',
    shopifyDisplay:{codes:['SHIP']},unlocks:[{conditionKey:'points',audience:'everyone',points:100}]};
  await page.route('**/api/admin/coupons?*',route=>route.fulfill({json:{source:'shopify',canWrite:true,shop:'store.myshopify.com',coupons:[coupon]}}));
  let reads=0;
  await page.route('**/api/admin/coupons/inventory?*',route=>++reads===1?route.fulfill({json:{counts:{ship:0}}}):
    route.fulfill({contentType:'application/json',body:'null'}));
  await go('resources/rewards');
  await page.getByRole('button',{name:'Recheck codes'}).click();
  const warning=page.locator('#cp-guidance');
  await warning.getByText(/couldn.t verify|codes available/i).waitFor();
  assert.doesNotMatch(await warning.innerText(),/codes available/i);
  assert.match(await warning.innerText(),/Hommio support/);
  assert.equal(await page.getByText('Stock unknown',{exact:true}).count(),1);
}));

test('Coupon code recovery offers a single Shopify sync and rechecks availability after closing',()=>openLists(async(page,go)=>{
  const coupons=['shipping','gift'].map(id=>({id,campaignId:id,title:id,enabled:true,source:'shopify',status:'active',asins:[],
    shopifyDisplay:{codes:[id.toUpperCase()]},unlocks:[{conditionKey:'points',audience:'everyone',points:100}]}));
  let syncs=0;
  await page.route('**/api/admin/coupons?*',r=>r.fulfill({json:{source:'shopify',canWrite:true,shop:'store.myshopify.com',coupons}}));
  await page.route('**/api/admin/coupons/inventory?*',r=>r.fulfill({json:syncs?{counts:{shipping:1,gift:1}}:
    {counts:{shipping:0,gift:1},issues:{shipping:'missing',gift:'shopify_limit'}}}));
  await page.route('**/api/admin/coupons/imports?*',r=>{
    if (r.request().method()==='POST'){assert.deepEqual(r.request().postDataJSON(),{action:'refresh'});syncs++;}
    return r.fulfill({json:{canWrite:true,shopifyBound:true,campaigns:[]}});
  });
  await go('resources/rewards');
  const guide=page.locator('#cp-guidance');
  await guide.getByRole('button',{name:'Check inventory'}).waitFor();
  await page.getByRole('row').filter({hasText:'GIFT'}).getByText('Shopify limit reached',{exact:true}).waitFor();
  await guide.getByRole('button',{name:'Sync coupons'}).click();
  await page.getByRole('dialog').getByText(/Discounts and coupon codes synced/).waitFor();
  assert.equal(syncs,1);
  await page.getByRole('dialog').getByRole('button',{name:'Cancel'}).click();
  await guide.getByRole('button',{name:'Check inventory'}).waitFor({state:'detached'});
  await page.getByRole('row').filter({hasText:'SHIPPING'}).getByText('Active',{exact:true}).waitFor();
  assert.equal(syncs,1);
}));

test('Shopify history is searchable but bulk selection, refresh and confirmation enforce eligibility',()=>openLists(async(page,go)=>{
  const time=Date.parse('2027-03-14T05:00:00Z');
  await page.clock.setFixedTime(time);
  const offers=[
    {startsAt:new Date(time).toISOString()}, {endsAt:new Date(time+1000).toISOString()},
    {status:'expired'}, {endsAt:new Date(time).toISOString()}, {startsAt:'2099-01-01T00:00:00Z'},
    {status:'paused'}, {status:'draft'}, {status:null}, {status:'scheduled'}, {endsAt:'oops'},
    {status:'expired',imported:true}, {noAvailableCodes:true},
  ].map((fields,i)=>({id:'discount-'+i,title:'Offer '+i,status:'active',shopifyDisplay:{codes:['CODE-'+i]},...fields}));
  const submitted=[];
  await page.route('**/api/admin/coupons/imports?*',route=>{
    const body=route.request().postDataJSON();
    if(body?.action==='import'){
      submitted.push(body.ids);
      return route.fulfill({json:{imported:body.ids.length}});
    }
    return route.fulfill({json:{campaigns:offers,canWrite:true,shopifyBound:true}});
  });
  await go('resources/rewards/import/shopify');
  const dialog=page.getByRole('dialog',{name:'Import from Shopify'});
  const cells=dialog.locator('tbody tr:visible');
  await dialog.getByText('CODE-0',{exact:true}).waitFor();
  assert.equal(await cells.count(),2);
  const shopify=dialog.getByRole('combobox',{name:'Shopify status'});
  const status=dialog.getByRole('combobox',{name:'Import status'});
  const confirm=dialog.getByRole('button',{name:'Confirm import'});
  const all=dialog.getByRole('checkbox',{name:'Select all matching coupons'});
  await shopify.selectOption('');
  assert.equal(await cells.count(),offers.length);
  await status.selectOption('unavailable');
  assert.equal(await cells.count(),9);
  assert.ok(await all.isDisabled());
  await status.selectOption('');
  await all.check();
  assert.equal(await dialog.locator('tbody input:checked').count(),2);
  assert.equal(await dialog.locator('tbody input:disabled').count(),10);
  const search=dialog.getByRole('searchbox');
  await search.fill('code-10');
  assert.equal(await cells.count(),1);
  assert.match(await cells.innerText(),/Expired.*Already imported/s);
  offers[0].status='expired';
  await dialog.getByRole('button',{name:'Sync coupons'}).click();
  await dialog.getByText(/Discounts and coupon codes synced/).waitFor();
  await search.fill('');
  assert.equal(await dialog.locator('tbody input:checked').count(),1);
  await page.clock.setFixedTime(time+1000);
  await confirm.click();
  await dialog.getByRole('alert').filter({hasText:/no longer available/i}).waitFor();
  assert.ok(await confirm.isDisabled());
  assert.deepEqual(submitted,[]);
  offers[0].status='active';
  await dialog.getByRole('button',{name:'Sync coupons'}).click();
  await all.check();
  await confirm.click();
  await dialog.waitFor({state:'hidden'});
  assert.deepEqual(submitted,[['discount-0']]);
},{width:1280,height:900},true));

test('Shopping list earning limit matches the stored default, custom limits and member scope',()=>openLists(async(page,go)=>{
  let limit=null,source='hommio';
  const writes=[];
  await page.route('**/api/auth/me?*',route=>route.fulfill({json:{customer:{nickname:'Points QA'},access:{canWriteConfig:true}}}));
  await page.route('**/api/admin/points?*',route=>{
    const body=route.request().postDataJSON();
    if(body){
      writes.push(body.actions[0]);
      limit=body.actions[0].maxCompletionsPerDay;
      return route.fulfill({json:{updated:1}});
    }
    return route.fulfill({json:{balanceSource:source,tokiConnected:source==='toki',shopifyConnected:true,
      actions:[{key:'add_shopping_item',label:'Add shopping list item',enabled:true,points:5,writable:true,maxCompletionsPerDay:limit},
        {key:'complete_recipe',label:'Complete recipe',enabled:true,points:3,writable:true,maxCompletionsPerDay:null}]}});
  });
  const row=page.getByRole('row').filter({hasText:'Add shopping list item'});
  const daily=row.getByText('Once per day, per magnet',{exact:true});
  const edit=page.getByRole('button',{name:'Edit rules',exact:true});
  const save=page.getByRole('button',{name:'Save changes',exact:true});
  const field=row.getByRole('spinbutton',{name:/Earning limit/});
  const measure=async(action)=>{
    const start=Date.now();
    await action();
    await daily.waitFor();
    await daily.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    return Date.now()-start;
  };
  const direct=await measure(()=>go('resources/points'));
  const nav=page.getByRole('navigation',{name:'Main navigation'});
  await nav.getByRole('link',{name:'Products',exact:true}).click();
  await page.getByRole('heading',{name:'Products',exact:true}).waitFor();
  const click=await measure(()=>nav.getByRole('link',{name:'Points',exact:true}).click());
  console.log('Shopping list earning limit direct / click, ms',direct,click);
  assert.ok(direct<=1000&&click<=1000);
  const recipeRow=page.getByRole('row').filter({hasText:'Complete recipe'});
  await recipeRow.getByText('Once per recipe, per magnet',{exact:true}).waitFor();
  const hint=await row.getByRole('button',{name:/About/}).getAttribute('aria-description');
  assert.match(hint,/Next reset in your time/);
  assert.doesNotMatch(hint,/Eastern Time|brand time/);
  for(const [width,zoom] of statusViewports){
    await page.setViewportSize({width,height:900});
    await page.evaluate(z=>document.documentElement.style.zoom=z,zoom);
    assert.ok(await daily.isVisible());
    assert.ok(await daily.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1));
    await edit.click();
    assert.equal(await field.inputValue(),'');
    assert.equal(await field.getAttribute('placeholder'),'1');
    assert.match(await row.innerText(),/Default.*once per day, per magnet/i);
    await field.fill('3');
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
    await daily.waitFor();
  }
  await edit.click();
  await field.fill('3');
  await save.click();
  await row.getByText('3 times per day, per magnet',{exact:true}).waitFor();
  await edit.click();
  await field.fill('');
  await save.click();
  await daily.waitFor();
  assert.deepEqual(writes.map(item=>[item.expected.maxCompletionsPerDay,item.maxCompletionsPerDay]),[[null,3],[3,null]]);
  limit=1;
  await go('resources/points');
  await daily.waitFor();
  source='toki';limit=null;
  await go('resources/points');
  await row.getByText('Once per day, per member',{exact:true}).waitFor();
  await recipeRow.getByText('Once per recipe, per member',{exact:true}).waitFor();
},{width:1280,height:900},true));

test('Shopify import direct read takes priority and active bulk imports exclude historical offers across pages',()=>openLists(async(page,go)=>{
  const gate=Promise.withResolvers(),submitted=[];
  let reads=0;
  const inventory={id:'saved',title:'Saved offer',externalId:'saved-offer',status:'active',campaignStatus:'active',
    source:'shopify',channel:'dtc',enabled:true,asins:[],unlocks:[],shopifyDisplay:{codes:['READY']}};
  const campaigns=records(105,i=>({id:'discount-'+i,title:'Offer '+i,status:i===7?'scheduled':i===17?'expired':'active',
    imported:i===20,shopifyDisplay:{codes:['SYNC-'+i]}}));
  await page.route('**/api/admin/coupons?*',route=>{
    reads++;
    return route.fulfill({json:{source:'shopify',shop:'qa.myshopify.com',canWrite:true,coupons:[inventory]}});
  });
  await page.route('**/api/admin/coupons/imports?*',async route=>{
    const payload=route.request().postDataJSON();
    if(payload?.action==='import'){
      submitted.push(payload.ids);
      return route.fulfill({json:{imported:payload.ids.length}});
    }
    await gate.promise;
    return route.fulfill({json:{shopifyBound:true,canWrite:true,campaigns}});
  });
  const dialog=page.getByRole('dialog',{name:'Import from Shopify'});
  const field=dialog.getByText('SYNC-1',{exact:true});
  const painted=()=>field.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));
  try{
    await go('resources/rewards/import/shopify');
    await dialog.waitFor();
    assert.equal(reads,0,'the underlying inventory must not compete with the initial candidates');
  } finally {gate.resolve();}
  const direct=await painted();
  await dialog.getByRole('button',{name:'Cancel'}).click();
  await page.getByText('READY',{exact:true}).waitFor();
  const open=page.getByRole('link',{name:'Import from Shopify',exact:true});
  await open.evaluate(el=>el.addEventListener('click',()=>window.opened=performance.now(),{once:true}));
  await open.click();
  const clicked=await painted()-await page.evaluate(()=>window.opened);
  console.log('Shopify import candidate direct / click, ms',Math.round(direct),Math.round(clicked));
  assert.ok(direct<1000&&clicked<1000);
  await dialog.getByRole('combobox',{name:'Shopify status'}).selectOption('');
  await dialog.getByRole('checkbox',{name:'Select all matching coupons'}).check();
  await dialog.getByRole('button',{name:'Confirm import'}).click();
  await dialog.waitFor({state:'hidden'});
  await page.getByText('READY',{exact:true}).waitFor();
  const valid=campaigns.filter(row=>row.status==='active'&&!row.imported).map(row=>row.id);
  assert.deepEqual(submitted,[valid.slice(0,100),valid.slice(100)]);
},{width:1280,height:900},true));

test('Shopify import refuses a discount that expires before the first click and offers its history',()=>openLists(async(page,go)=>{
  const end=Date.parse('2027-07-01T18:00:00Z');
  await page.clock.setFixedTime(end-1);
  await page.route('**/api/admin/coupons/imports?*',route=>route.fulfill({json:{canWrite:true,shopifyBound:true,
    campaigns:[{id:'time',title:'Cutoff',status:'active',endsAt:new Date(end).toISOString(),shopifyDisplay:{codes:['LAST']}}]}}));
  await go('resources/rewards/import/shopify');
  const dialog=page.getByRole('dialog',{name:'Import from Shopify'});
  const choose=dialog.getByRole('checkbox',{name:'Select Cutoff'});
  await choose.waitFor();
  await page.clock.setFixedTime(end);
  await choose.click();
  assert.ok(await dialog.getByRole('button',{name:'Confirm import'}).isDisabled());
  await dialog.getByText(/No active discounts available/).waitFor();
  await dialog.getByRole('combobox',{name:'Shopify status'}).selectOption('expired');
  assert.ok(await choose.isDisabled());
  assert.equal(await choose.isChecked(),false);
},{width:809,height:749},true));

test('Products automatically shows the first catalog item after OAuth sync finishes',()=>openLists(async(page,go)=>{
  let reads=0;
  await page.route('**/api/admin/products?*',route=>{
    if(new URL(route.request().url()).searchParams.get('view')!=='catalog')return route.fulfill({json:{}});
    reads++;
    if(reads===1)return route.fulfill({status:503,json:{error:'Temporary read failure'}});
    return route.fulfill({json:reads===2?{channel:'dtc',products:[],initialSyncPending:true}:
      {channel:'dtc',products:[{id:'tea',title:'Freshly synced tea',tags:[],status:'active'}]}});
  });
  await go('resources/products');
  await page.getByText('Syncing products from Shopify…',{exact:true}).waitFor();
  const first=page.getByText('Freshly synced tea',{exact:true});
  await first.waitFor();
  const elapsed=await first.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));
  console.log('First Products field after transient read and pending sync (ms):',Math.round(elapsed));
  assert.ok(elapsed<1000);
  assert.equal(reads,3);
},{width:1280,height:840}));

test('Shopify coupon import recovers a transient initial GET timeout and syncs once',()=>openLists(async(page,go)=>{
  const candidate={id:'fresh',title:'Fresh discount',status:'active',shopifyDisplay:{codes:['NEW-SHIP'],type:'Free shipping'}};
  let reads=0,syncs=0;
  await page.route('**/api/admin/coupons?*',route=>route.fulfill({json:{source:'shopify',canWrite:true,shop:'shop.myshopify.com',coupons:[]}}));
  await page.route('**/api/admin/coupons/imports?*',route=>{
    if(route.request().method()==='GET'){
      reads++;
      if(reads===1)return route.fulfill({status:504,json:{error:'Gateway timeout'}});
      return route.fulfill({json:{campaigns:[],canWrite:true,shopifyBound:true}});
    }
    syncs++;
    return route.fulfill({json:{campaigns:[candidate],canWrite:true,shopifyBound:true}});
  });
  await go('resources/rewards');
  const before=Date.now();
  await page.getByRole('link',{name:'Import from Shopify',exact:true}).click();
  const select=page.getByRole('checkbox',{name:'Select Fresh discount'});
  await select.check();
  assert.equal(await page.getByRole('button',{name:'Confirm import'}).isEnabled(),true);
  assert.equal(reads,2);
  assert.equal(syncs,1);
  console.log('Recovered coupon candidate (click to selectable, ms):',Date.now()-before);
},{width:1280,height:840},true));

test('Closing a Shopify import during the automatic GET retry cannot start a late sync',{timeout:10000},()=>openLists(async(page,go)=>{
  const gate=Promise.withResolvers();
  const retryStarted=Promise.withResolvers();
  const candidate={id:'fresh',title:'Fresh discount',status:'active',shopifyDisplay:{codes:['NEW-SHIP'],type:'Free shipping'}};
  let reads=0,syncs=0;
  await page.route('**/api/admin/coupons?*',route=>route.fulfill({json:{source:'shopify',canWrite:true,shop:'shop.myshopify.com',coupons:[]}}));
  await page.route('**/api/admin/coupons/imports?*',async route=>{
    if(route.request().method()==='GET'){
      reads++;
      if(reads===1)return route.fulfill({status:504,json:{error:'Gateway timeout'}});
      if(reads===2){
        retryStarted.resolve();
        await gate.promise;
      }
    }else syncs++;
    return route.fulfill({json:{campaigns:[candidate],canWrite:true,shopifyBound:true}});
  });
  await go('resources/rewards');
  const entry=page.getByRole('link',{name:'Import from Shopify',exact:true});
  const dialog=page.getByRole('dialog',{name:'Import from Shopify'});
  try{
    await entry.click();
    await retryStarted.promise;
    await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  }finally{gate.resolve();}
  await dialog.waitFor({state:'hidden'});
  await page.waitForLoadState('networkidle');
  assert.equal(syncs,0);
  await entry.click();
  await dialog.getByRole('checkbox',{name:'Select Fresh discount'}).check();
  assert.equal(syncs,1);
},{width:1280,height:840},true));

for(const area of ['Coupons','Points','Redemption','Survey'])test('Reward operations '+area,()=>openLists(async(page,go)=>{
  const id='10000000-0000-4000-8000-000000000001';
  const coupon={id,title:'Tea reward',externalId:'gid://shopify/DiscountCodeNode/123',channel:'dtc',source:'shopify',asins:[],enabled:area!=='Redemption',
    status:'active',publishedOnce:true,campaignId:'tea',claimMode:'points',shopifyLinked:true,campaignStatus:'active',
    shopifyDisplay:{codes:['TEA'],type:'Free shipping',classes:[],details:[]},unlocks:[{conditionKey:'points',audience:'everyone',points:50,writable:true}]};
  const special={...coupon,id:'special',title:'Survey gift',claimMode:'campaign',campaignId:'gift',unlocks:[],shopifyDisplay:{...coupon.shopifyDisplay,codes:['GIFT']}};
  let survey={id,title:'Tea feedback',lifecycleState:'draft',revision:1,points:5,rewardCouponId:id,summary:{filled:0,questions:[]},
    audience:[],questions:[{id,prompt:'Tea?',required:true,questionType:'single_choice',options:['Yes','No']}]};
  await page.route('**/api/auth/me?*',r=>r.fulfill({json:{customer:{nickname:'QA'},access:{canWriteConfig:true}}}));
  await page.route('**/api/admin/surveys?*',r=>{
    if(r.request().method()==='POST'){survey={...survey,...r.request().postDataJSON().data};return r.fulfill({json:{id,revision:2}});}
    return r.fulfill({json:{channel:'dtc',dimensions:[],surveys:[survey]}});
  });
  await page.route('**/api/admin/points?*',r=>r.fulfill({json:{balanceSource:'hommio',tokiConnected:false,coupons:[coupon],
    actions:[{key:'open_card',label:'Open card',points:15,enabled:true,writable:true}]}}));
  await page.route('**/api/admin/coupons**',r=>{
    const req=r.request(),path=new URL(req.url()).pathname;
    if(path.endsWith('/inventory'))return r.fulfill({json:{counts:{tea:4,gift:3},issues:{},campaignCounts:{special:2}}});
    if(path.endsWith('/archive')){coupon.archivedAt=req.postDataJSON().archived?'2026-12-22':null;coupon.enabled=false;}
    if(path.endsWith('/claim-rule'))coupon.enabled=req.postDataJSON().enabled;
    return r.fulfill({json:{shop:'tea.myshopify.com',channel:'dtc',source:'shopify',canWrite:true,coupons:[coupon,special]}});
  });
  const text=s=>page.getByText(s,{exact:true}).first(),btn=name=>page.getByRole('button',{name,exact:true}).first();
  const target={Coupons:'resources/rewards',Points:'resources/points',Redemption:'resources/points?tab=redemption',Survey:'resources/surveys/'+id}[area];
  const saved=()=>({Coupons:text('Points required · 50 pts'),Points:text('+15'),Redemption:text('50 pts'),Survey:page.locator('#ops-survey-coupon option:checked')}[area]);
  const paint=async action=>{
    const start=Date.now();await action();
    if(area==='Survey')await page.waitForFunction(()=>document.querySelector('#ops-survey-coupon option:checked')?.textContent.includes('Tea reward'));
    else await saved().waitFor();
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    return Date.now()-start;
  };
  const direct=await paint(()=>go(target));
  if(area==='Redemption')await text('Points Earning Rules').click();
  else if(area==='Survey')await go('resources/surveys');
  else await go(area==='Points'?'resources/rewards':'resources/points');
  const switched=await paint(()=>area==='Redemption'?text('Coupon Redemption Rules').click():area==='Survey'?text('Tea feedback').click():page.getByRole('link',{name:area,exact:true}).click());
  console.log(area,direct,switched);assert.ok(direct<1000&&switched<1000);
  if(area==='Points'){
    await btn('About Open card').click();await page.getByRole('tooltip').filter({hasText:'Next reset'}).waitFor();
    await btn('Edit rules').click();await page.getByLabel('Points for Open card').fill('-1');
    await text('Enter a valid whole number of points.').waitFor();
    assert.doesNotMatch(await page.locator('main').innerText(),/whole-number survey points/);
    await btn('Cancel').click();
  }else if(area==='Coupons'){
    await text('2 active campaigns').waitFor();
    assert.doesNotMatch(await page.locator('main').innerText(),/Campaign only/i);
    for(const name of ['Shopify status','Hommio status'])await text(name).waitFor();
    assert.match(await page.getByRole('link',{name:'Create in Shopify'}).getAttribute('href'),/tea.*discounts/);
    assert.match(await page.getByRole('link',{name:'Edit in Shopify'}).first().getAttribute('href'),/discounts\/123/);
    await btn('Archive').click();await page.getByRole('dialog').getByText('Archive',{exact:true}).click();
    await btn('Archived (1)').click();await btn('Restore').click();await text('Claims paused').waitFor();
  }else if(area==='Redemption'){
    await text('Claims paused').waitFor();await btn('Edit rule').click();
    assert.equal(await page.getByRole('dialog').getByRole('radio').count(),2);
    await page.getByLabel('Accept new claims').check();await btn('Save').click();await text('Active').waitFor();
  }else{
    await page.locator('#ops-survey-reward').selectOption('both');await page.locator('#ops-survey-coupon').selectOption('special');
    await page.getByText(/3 codes/).first().waitFor();
    assert.doesNotMatch(await page.locator('main').innerText(),/Campaign only/i);
    await btn('Save draft').click();
    await page.waitForResponse(r=>r.url().includes('surveys')&&r.request().method()==='GET',{timeout:1000}).catch(()=>{});
    assert.equal(survey.rewardCouponId,'special');assert.equal(survey.points,5);
  }
  for(const [width,zoom] of [[1280,1],[1920,1],[820,1.25]]){
    await page.setViewportSize({width,height:820});await page.evaluate(z=>document.documentElement.style.zoom=z,zoom);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
}, {width:1440,height:900}));

test('Reward operations validation, daylight saving and coupon-only save',()=>openLists(async(page,go)=>{
  const id='10000000-0000-4000-8000-000000000007';
  const survey={id,title:'Sample survey',revision:1,lifecycleState:'draft',points:null,summary:{filled:0,questions:[]},audience:[],
    questions:[{id,prompt:'Favorite tea?',required:true,options:['Green','Black']}]};
  await page.route('**/api/auth/me?*',r=>r.fulfill({json:{customer:{nickname:'Rewards'},access:{canWriteConfig:true}}}));
  await page.route('**/api/admin/points?*',r=>r.fulfill({json:{balanceSource:'hommio',tokiConnected:false,actions:[
    {key:'open_card',label:'Open card',enabled:true,points:3,writable:true},
    {key:'add_shopping_item',label:'Add shopping list item',enabled:true,points:4,maxCompletionsPerDay:2,writable:true}
  ]}}));
  await page.clock.setFixedTime(new Date('2027-03-14T06:00:00Z'));
  await go('resources/points');
  const about=page.getByRole('button',{name:'About Open card'});
  await about.waitFor();
  const reset=await page.evaluate(()=>window.WorkspaceTime.formatDisplay('2027-03-15T04:00:00Z'));
  assert.ok((await about.getAttribute('aria-description')).includes(reset));
  await page.getByRole('button',{name:'Edit rules'}).click();
  const field=page.getByLabel('Earning limit for Add shopping list item');
  await field.fill('0');
  await page.getByText('Enter a positive whole number for the earning limit.').waitFor();
  await field.fill('3');
  assert.equal(await field.getAttribute('aria-invalid'),null);
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  let saved;
  await page.route('**/api/admin/surveys?*',r=>{
    if(r.request().method()==='POST'){
      saved=r.request().postDataJSON().data;
      return r.fulfill({json:{id,revision:2}});
    }
    return r.fulfill({json:{dimensions:[],surveys:[{...survey,...saved}]}});
  });
  await page.route('**/api/admin/coupons?*',r=>r.fulfill({json:{coupons:[{id,title:'Gift',claimMode:'campaign',enabled:true,status:'active',campaignId:'pool'}]}}));
  await page.route('**/api/admin/coupons/inventory?*',r=>r.fulfill({json:{counts:{pool:2},issues:{}}}));
  await go('resources/surveys/'+id);
  const type=page.getByLabel('Reward type',{exact:true}),coupon=page.getByLabel('Reward coupon',{exact:true});
  assert.equal(await type.inputValue(),'none');
  await type.selectOption('points');await page.locator('#ops-survey-points').fill('10');
  await type.selectOption('coupon');await coupon.selectOption(id);
  await page.getByRole('button',{name:'Save draft'}).click();
  await page.getByText('Survey saved',{exact:true}).waitFor();
  assert.deepEqual([saved.rewardCouponId,saved.points,saved.maxPoints],[id,null,null]);
  await page.reload();await page.getByText(/2 codes/).waitFor();
  assert.equal(await type.inputValue(),'coupon');
  assert.equal(await coupon.inputValue(),id);
  await type.selectOption('none');
  await page.getByRole('button',{name:'Save draft'}).click();
  await page.waitForFunction(()=>document.querySelector('#ops-survey-reward')?.value==='none'&&document.body.innerText.includes('Survey saved'));
  assert.equal(saved.rewardCouponId,null);
},{width:1280,height:860}));

test('Retired claim rule never opens a restricted audience without an explicit selection',()=>openLists(async(page,go)=>{
  const changes=[];
  const coupons=['campaign',null].map((claimMode,i)=>({id:'old-'+i,title:'Restricted '+i,claimMode,unlocks:[],
    enabled:true,status:'active',source:'shopify',channel:'dtc',asins:[],externalId:'gid://shopify/DiscountCodeNode/'+(100+i),
    shopifyDisplay:{codes:['OLD'+i],type:'Free shipping',details:[]}}));
  await page.route('**/api/admin/coupons?*',r=>r.fulfill({json:{source:'shopify',shop:'qa.myshopify.com',canWrite:true,coupons}}));
  await page.route('**/api/admin/coupons/claim-rule?*',r=>{
    const change=r.request().postDataJSON();changes.push(change);
    Object.assign(coupons.find(c=>c.id===change.id),{claimMode:change.mode,enabled:change.enabled});
    return r.fulfill({json:{saved:true}});
  });
  await go('resources/rewards');
  const dialog=page.getByRole('dialog',{name:'Claim rule'});
  for(const [i,previous] of ['campaign',null].entries()){
    const row=page.getByRole('row').filter({hasText:'OLD'+i});
    const edit=row.getByRole('button',{name:'Edit claim rule'});
    await edit.click();
    await dialog.getByText(/restricted audience/i).waitFor();
    assert.equal(await dialog.getByRole('radio').count(),2);
    assert.equal(await dialog.locator('input[type=radio]:checked').count(),0);
    await dialog.getByRole('button',{name:'Save',exact:true}).click();
    await dialog.getByRole('alert').filter({hasText:'Choose a claim rule'}).waitFor();
    await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
    assert.equal(changes.length,i);
    await edit.click();
    await dialog.getByRole('radio',{name:'No points required',exact:true}).check();
    await dialog.getByRole('button',{name:'Save',exact:true}).click();
    await row.getByText('No points required',{exact:true}).waitFor();
    assert.deepEqual(changes[i],{id:'old-'+i,mode:'direct',points:null,enabled:true,expected:{mode:previous,points:null,enabled:true}});
  }
}));
