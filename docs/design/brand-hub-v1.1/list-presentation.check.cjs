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

for (const channel of ['dtc','amazon']) {
  test(channel+' catalog uses only the page title, searches all rows and pages from the footer',()=>openLists(async (page,go)=>{
    await go('resources/products',channel);
    const root = page.locator(channel==='dtc'?'#res-list-products':'#op-amazon-catalog');
    await checkList(page,root,{title:'Products',count:/1–25 of 29 products/,rows:25,first:'Catalog item 01',second:'Catalog item 29'});
    const search = page.getByRole('searchbox',{name:channel==='dtc'?'Search Product catalog':'Search Amazon products'});
    await search.fill(channel==='dtc'?'SKU-29':'B000000029');
    assert.equal(await root.locator('tbody tr:visible').count(),1);
    assert.match(await root.locator('.list-footer').innerText(),/1 product/);
    assert.equal(await root.getByRole('button',{name:'Next',exact:true}).isVisible(),false);
    await search.fill('no matches');
    assert.match(await root.locator('.list-footer').innerText(),/0 products/);
    await search.clear();
    assert.equal(await root.locator('tbody tr:visible').count(),25);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }));
}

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
  await table.getByRole('columnheader',{name:'Magnets with responses',exact:true}).waitFor({timeout:1200});
  const headers=await table.getByRole('columnheader').allTextContents();
  assert.deepEqual(headers,['Survey name','Question count','Audience','Status','Schedule','Magnets with responses','Last updated','Actions']);
  const cell=(name,column)=>table.getByRole('row').filter({has:page.getByRole('button',{name,exact:true})})
    .getByRole('cell').nth(headers.indexOf(column));
  assert.equal(await cell('Coffee preferences','Magnets with responses').innerText(),'2');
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
  const details=page.locator('.survey-review summary');
  await details.click();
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
  await page.locator('#topbar').getByRole('link',{name:'Survey',exact:true}).click();
  await page.getByRole('button',{name:'Closing survey',exact:true}).click();
  await details.click();
  assert.equal(await pointsLink.getAttribute('href'),'/brand/resources/points');
  await page.clock.fastForward(121_000);
  assert.ok(await disabled.isDisabled());
  assert.ok(await page.getByText('Ended · Read only',{exact:true}).isVisible());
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
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
  }
  await quikr.focus();
  assert.ok(await quikr.evaluate(node=>node===document.activeElement));
}));

test('Resources navigation places Coupons immediately after Products in both channels',()=>openLists(async (page,go)=>{
  const nav=page.locator('#nav-resources');
  const links=nav.getByRole('link');
  const coupons=nav.getByRole('link',{name:'Coupons',exact:true});
  const separator=nav.getByRole('separator');
  for(const channel of ['dtc','amazon']){
    await go('resources/products',channel);
    assert.deepEqual((await links.allTextContents()).slice(0,2),['Products','Coupons']);
    assert.equal(await separator.count(),1);
    assert.ok(await separator.isVisible());
    assert.deepEqual(await separator.evaluate(line=>[line.previousElementSibling.textContent,line.nextElementSibling.textContent]),['Coupons','Quikr']);
    await coupons.click();
    await page.getByRole('heading',{name:'Coupons',exact:true}).waitFor();
    assert.equal(await coupons.getAttribute('aria-current'),'page');
    assert.equal(await page.getByLabel('Sales channel').inputValue(),channel);
  }
  await go('resources/rewards/import/shopify');
  assert.deepEqual((await links.allTextContents()).slice(0,2),['Products','Coupons']);
  assert.equal(await coupons.getAttribute('aria-current'),'page');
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
  assert.equal(await group.count(),1);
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
      assert.match(await crumbs.innerText(),new RegExp('Campaigns\\s*/\\s*'+label));
      console.log(channel+' '+label+' first record '+Math.round(direct)+' / '+Math.round(switched)+' ms (direct/sidebar)');
    }
  }

  for (const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]) {
    await page.setViewportSize({width,height:900});
    await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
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

test('formal DTC Coupons offers Shopify and Toki as the visible import sources',()=>openLists(async (page,go)=>{
  await page.route('**/api/admin/integration-status?provider=toki&channel=dtc',route=>route.fulfill({json:{
    channel:'dtc',providers:{toki:{status:'connected'}}
  }}));
  await page.route('**/api/admin/coupons/imports?*',route=>route.fulfill({json:{
    campaigns:[{id:'discount-1',title:'Saved Shopify discount',status:'Active',shopifyDisplay:{codes:['SAVED-SHIP'],type:'Free shipping'}}],canWrite:true
  }}));
  const openMenu=async()=>{
    await page.getByRole('button',{name:'Import coupons',exact:true}).click();
    return page.getByRole('navigation',{name:'Coupon import sources'});
  };
  await go('resources/rewards');
  await page.getByText('WELCOME',{exact:true}).waitFor();
  const menu=await openMenu();
  assert.deepEqual(await menu.getByRole('link').allTextContents(),['Shopify','Toki']);
  await menu.getByRole('link',{name:'Shopify',exact:true}).click();
  await page.getByText('SAVED-SHIP',{exact:true}).waitFor();
  await page.getByRole('link',{name:'Cancel',exact:true}).click();
  await page.getByText('WELCOME',{exact:true}).waitFor();
  await (await openMenu()).getByRole('link',{name:'Toki',exact:true}).click();
  await page.getByRole('link',{name:'Open Toki integration',exact:true}).waitFor();
  await go('resources/rewards/import');
  assert.equal(await page.locator('main').getByRole('link',{name:'Import from Excel',exact:true}).count(),0);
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

test('Banner offers creation for an empty channel and clearing for no matching campaigns',()=>openLists(async (page,go)=>{
  const existing = {id:'9ee8a493-b53c-4168-bf61-19c0f6811830',name:'First Banner campaign',blocks:[],status:'draft'};
  await page.route('**/api/admin/campaigns?*',route=>{
    const channel = new URL(route.request().url()).searchParams.get('channel');
    return route.fulfill({json:{campaigns:channel==='amazon'?[existing]:[]}});
  });
  const empty = page.locator('main .empty');
  const create = empty.getByRole('link',{name:'Create campaign',exact:true});
  const createVisibleAt = async ()=>{
    await create.waitFor({state:'visible'});
    return create.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));
  };
  await go('magnets/campaigns');
  await empty.getByRole('heading',{name:'No campaigns yet',exact:true}).waitFor();
  const direct = await createVisibleAt();
  await go('resources/products');
  const nav = page.locator('#nav-magnets').getByRole('link',{name:'Banner',exact:true});
  await nav.evaluate(element=>element.addEventListener('click',()=>{window.bannerOpenTime=performance.now();},{once:true}));
  await nav.click();
  const sidebar = await createVisibleAt()-await page.evaluate(()=>window.bannerOpenTime);
  assert.ok(direct<=1000&&sidebar<=1000,`Banner empty state ${Math.ceil(direct)}/${Math.ceil(sidebar)} ms`);
  console.log(`Banner empty state ${Math.ceil(direct)}/${Math.ceil(sidebar)} ms (direct/sidebar)`);
  assert.equal(await empty.getByRole('button',{name:'Clear filters',exact:true}).count(),0);
  assert.equal(await page.locator('main .list-footer').innerText(),'0 campaigns');
  for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
    await page.setViewportSize({width,height:900});
    await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
    assert.ok(await create.isVisible());
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await create.press('Enter');
  await page.waitForURL('**/brand/magnets/campaigns/new');
  await page.getByRole('textbox',{name:'Campaign name',exact:true}).waitFor();

  await go('magnets/campaigns','amazon');
  const campaign=page.getByRole('link',{name:existing.name,exact:true});
  await campaign.waitFor();
  const campaignCell=page.getByRole('cell').filter({has:campaign});
  assert.equal(await campaignCell.innerText(),existing.name,'The Campaign cell displays its name without the internal ID');
  const search=page.getByRole('searchbox',{name:'Search campaigns',exact:true});
  await search.fill(existing.id);
  await campaign.waitFor();
  await search.fill('no matching record');
  await empty.getByRole('heading',{name:'No matching campaigns',exact:true}).waitFor();
  assert.equal(await empty.getByRole('link',{name:'Create campaign',exact:true}).count(),0);
  await empty.getByRole('button',{name:'Clear filters',exact:true}).click();
  await campaign.waitFor();
  await campaign.click();
  await page.waitForURL('**/brand/magnets/campaigns/'+existing.id);
  await page.getByRole('textbox',{name:'Campaign name',exact:true}).waitFor();
}));

test('Banner, publication lists and Community place quantities below the content',()=>openLists(async (page,go)=>{
  await go('magnets/campaigns');
  await checkList(page,page.locator('main section:has(table)'),{title:'Banner',count:/1–25 of 26 campaigns/,rows:25,
    first:'Campaign 1',second:'Campaign 26'});
  const breadcrumb=page.getByRole('navigation',{name:'Breadcrumb',exact:true});
  assert.equal(await breadcrumb.locator('[aria-current="page"]').innerText(),'Banner');
  const bannerLink=page.locator('#nav-magnets').getByRole('link',{name:'Banner',exact:true});
  assert.equal(await bannerLink.getAttribute('href'),'/brand/magnets/campaigns');
  assert.equal(await bannerLink.getAttribute('aria-current'),'page');
  await go('magnets/publications');
  const publications=page.getByRole('tabpanel',{name:'Campaigns'});
  await publications.getByText('Campaign 1',{exact:true}).waitFor();
  await publications.getByRole('button',{name:'Next',exact:true}).click();
  await publications.getByText('Campaign 26',{exact:true}).waitFor();
  await page.getByRole('tab',{name:'Batch experiences'}).click();
  await page.getByRole('tabpanel',{name:'Batch experiences'}).getByText('1–25 of 26 batches').waitFor();
  await go('resources/community/library');
  await page.locator('.list-footer').getByText('8 posts',{exact:true}).waitFor();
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
      unlocks:[],shopifyDisplay,
    }]}});
  });

  await go('resources/rewards/import/shopify');
  const main=page.locator('main');
  await main.getByText('SHIP-FIRST',{exact:true}).waitFor();
  const header=main.locator('.page-head');
  const heading=header.getByRole('heading',{name:'Import from Shopify',exact:true});
  const back=header.getByRole('link',{name:'Back to Coupons',exact:true});
  const refresh=header.getByRole('button',{name:'Sync coupons',exact:true});
  const integration=header.getByRole('link',{name:'Shopify integration',exact:true});
  const footer=main.locator('.cp-formal-import-actions');
  const confirm=footer.getByRole('button',{name:'Confirm import',exact:true});
  const cancel=footer.getByRole('link',{name:'Cancel',exact:true});
  assert.equal(await back.count(),1,'page back is beside the heading');
  assert.equal(await integration.count(),0,'a bound shop has no integration shortcut');
  assert.ok(await confirm.isDisabled());
  assert.ok(await main.getByRole('checkbox',{name:/Previously imported discount/}).isDisabled());
  const styles=await main.evaluate(root=>{
    const rect=selector=>root.querySelector(selector).getBoundingClientRect();
    const panel=rect('#cp-formal-import'),buttons=rect('.cp-formal-import-actions'), title=rect('h1');
    const back=rect('.heading-title .icon-btn');
    return {ordered:back.right<=title.left && Math.abs(back.y+back.height/2-title.y-title.height/2)<2,
      footerBelow:buttons.top>=panel.bottom,footerRight:Math.abs(rect('.cp-formal-import-actions .primary').right-panel.right)<2};
  });
  assert.deepEqual(styles,{ordered:true,footerBelow:true,footerRight:true});
  assert.match(await refresh.getAttribute('class'),/\bsecondary\b/);
  assert.match(await cancel.getAttribute('class'),/\bsecondary\b/);
  assert.match(await confirm.getAttribute('class'),/\bprimary\b/);
  assert.equal(await heading.count(),1);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));

  await refresh.click();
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
  releaseImport();
  const list=page.locator('#res-list-rewards');
  await list.getByText('SHIP-SECOND',{exact:true}).waitFor();
  await list.getByText('Minimum purchase of $50.00',{exact:true}).waitFor();
  await list.getByText('SHIP-SECOND',{exact:true}).click();
  assert.equal(await list.getByRole('button',{name:/Open Second Shopify/}).count(),0);
  assert.equal(await page.getByRole('dialog').count(),0);
  assert.deepEqual(submitted,[{action:'refresh'},{action:'import',ids:['discount-2']}]);
},{width:809,height:749},true));

test('Shopify import preserves cached selection and distinguishes temporary failure from reconnect',()=>openLists(async (page,go)=>{
  let shopifyBound=false;
  let response='temporary';
  const campaigns=[{id:'discount-1',title:'Saved discount',shopifyDisplay:{codes:['CACHED-SHIP'],type:'Free shipping'}}];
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
  const integration=page.getByRole('link',{name:'Shopify integration',exact:true});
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
    const measurements=await page.locator('.cp-shopify-import').evaluate(root=>{
      const panel=root.querySelector('#cp-formal-import').getBoundingClientRect();
      const actions=[...root.querySelectorAll('.page-head a,.page-head button,.cp-formal-import-actions a,.cp-formal-import-actions button,.cp-discount-search > *')];
      const fits=actions.every(action=>{
        const rect=action.getBoundingClientRect();
        return rect.left>=panel.left-1 && rect.right<=panel.right+1;
      });
      const footer=root.querySelector('.cp-formal-import-actions').getBoundingClientRect();
      const table=root.querySelector('.table-scroll');
      return {fits,footerBelow:footer.top>=panel.bottom,
        tableContained:table.getBoundingClientRect().right<=panel.right+1,
        wholePageOverflow:document.documentElement.scrollWidth>document.documentElement.clientWidth};
    });
    assert.deepEqual(measurements,{fits:true,footerBelow:true,tableContained:true,wholePageOverflow:false},width+' px at '+zoom*100+'%');
  }
},{width:1280,height:900},true));

test('Shopify import table shows import status and selects matching discounts across pages',()=>openLists(async (page,go)=>{
  const submitted=[];
  const campaigns=records(27,i=>({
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
    '', 'Code','Type','Details','Import status',
  ]);
  const all=table.getByRole('checkbox',{name:'Select all matching coupons'});
  const choose=i=>table.getByRole('checkbox',{name:new RegExp('Select Shopify coupon '+i+'\\b')});
  assert.match(await choose(1).locator('xpath=../..').innerText(),/15% off/);
  assert.match(await choose(2).locator('xpath=../..').innerText(),/CAD\s*12\.50/);
  assert.ok(await choose(1).locator('xpath=../..').getByText('Not imported',{exact:true}).isVisible());
  assert.ok(await choose(2).locator('xpath=../..').getByText('Already imported',{exact:true}).isVisible());
  assert.ok(await choose(2).isDisabled());
  assert.ok(await choose(3).locator('xpath=../..').getByText('Free shipping',{exact:true}).isVisible());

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
  assert.ok(await choose(27).isChecked());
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
  assert.deepEqual(submitted,[{action:'import',ids:campaigns.slice(2).map(row=>row.id)}]);

  canWrite=false;
  failRead=true;
  await go('resources/rewards/import/shopify');
  await page.getByRole('alert').getByText('Could not load Shopify discounts.',{exact:true}).waitFor();
  failRead=false;
  await page.getByRole('button',{name:'Try again',exact:true}).click();
  await table.waitFor();
  assert.ok(await choose(1).isDisabled());
  assert.ok(await all.isDisabled());
  assert.equal(await page.getByRole('button',{name:'Confirm import',exact:true}).count(),0);
},{width:809,height:749},true));

test('Shopify select all splits imports by the API limit and preserves pending selections on failure',()=>openLists(async (page,go)=>{
  const campaigns=records(102,i=>({id:'gid://shopify/DiscountCodeNode/'+i,title:'Coupon '+i,discountType:'free_shipping'}));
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

test('import sources reuse Integrations artwork and keep their keyboard labels and destinations',()=>openLists(async (page,go)=>{
  const artwork=icon=>icon.evaluate(node=>node.getAttribute('src')||getComputedStyle(node).backgroundImage);
  const logoIn=scope=>scope.locator('.in-logo, .in-logo-image');
  const logos={};
  await go('settings/integrations');
  for(const name of ['Shopify','Toki']){
    const icon=logoIn(page.locator('[data-provider-card="'+name.toLowerCase()+'"] .in-provider-top')).first();
    await icon.waitFor();
    logos[name]=await artwork(icon);
    assert.notEqual(logos[name],'none');
  }

  await go('resources/rewards');
  await page.getByText('WELCOME',{exact:true}).waitFor();
  const trigger=page.getByRole('button',{name:'Import coupons',exact:true});
  await trigger.focus();
  await trigger.press('Enter');
  const menu=page.getByRole('navigation',{name:'Coupon import sources'});
  assert.deepEqual(await menu.getByRole('link').allTextContents(),['Shopify','Toki']);

  for(const name of ['Shopify','Toki']){
    const option=menu.getByRole('link',{name,exact:true});
    const icon=logoIn(option);
    assert.equal(await icon.count(),1,name+' source should use a provider logo');
    assert.equal(await artwork(icon),logos[name]);
    assert.ok(await option.evaluate(row=>row.firstElementChild.hasAttribute('aria-hidden')));
    assert.match(await option.getAttribute('href'),new RegExp('/import/'+name.toLowerCase()+'$'));
  }
  for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
    await page.setViewportSize({width,height:900});
    await page.evaluate(zoom=>{document.documentElement.style.zoom=zoom;},zoom);
    const layout=await menu.evaluate(nav=>{
      const bounds=nav.getBoundingClientRect();
      const icons=[...nav.querySelectorAll('[data-provider-logo]')];
      return bounds.left>=0&&bounds.right<=innerWidth&&icons.every(icon=>{
        const {left,width,height}=icon.getBoundingClientRect();
        return left>=bounds.left&&width>0&&height>0;
      });
    });
    assert.ok(layout,'import options fit at '+width+'px and '+zoom*100+'%');
  }
  await page.keyboard.press('Tab');
  const shopify=menu.getByRole('link',{name:'Shopify',exact:true});
  assert.ok(await shopify.evaluate(node=>node===document.activeElement));
  await shopify.press('Enter');
  await page.getByRole('heading',{name:'Import from Shopify',exact:true}).waitFor();

  await go('resources/rewards/import');
  const chooser=page.locator('main');
  assert.equal(await artwork(logoIn(chooser.getByRole('link',{name:'Import from Shopify',exact:true}))),logos.Shopify);
  assert.equal(await artwork(logoIn(chooser.getByRole('link',{name:'Sync from Toki',exact:true}))),logos.Toki);
},{width:809,height:749},true));

test('Coupons source cells display the matching Shopify and Toki artwork',()=>openLists(async (page,go)=>{
  let source='shopify';
  const shopifyDisplay={codes:['SHOPCODE'],type:'Free shipping',classes:['Shipping discount'],details:['All customers']};
  const coupon={id:'coupon-1',title:'Shopify store coupon',externalId:'SHOP',source:'shopify',asins:[],unlocks:[],shopifyDisplay};
  await page.route('**/api/admin/coupons?*',route=>route.fulfill({json:source==='shopify'?
    {source,coupons:[coupon,{...coupon,id:'excel-1',title:'Workbook coupon',importSource:'excel',
      shopifyDisplay:{...shopifyDisplay,codes:['WORKBOOK-CODE']}}]}:
    {source,canSync:true,coupons:[],tokiCatalog:{entries:[{id:'toki-1',title:'Toki club coupon',points:120}],walletPublished:true}}}));

  const testEntry=page.getByRole('main').getByRole('link',{name:'Test Toki coupons',exact:true});
  for (const [provider,title] of [['Toki','Toki club coupon'],['Shopify','SHOPCODE']]) {
    source=provider.toLowerCase();
    await go('resources/rewards');
    const row=page.getByRole('row',{name:new RegExp(title)});
    await row.waitFor();
    assert.equal(await testEntry.count(),0,provider+' Coupons header must omit the test link');
    const paint=()=>row.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));
    const direct=await paint();
    await go('resources/products');
    const entry=page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Coupons',exact:true});
    await entry.evaluate(el=>el.addEventListener('click',()=>performance.mark('coupon-nav-click'),{once:true}));
    await entry.click();
    const sidebar=await paint()-await page.evaluate(()=>performance.getEntriesByName('coupon-nav-click')[0].startTime);
    assert.ok(direct<1000 && sidebar<1000,provider+' '+direct+' / '+sidebar+' ms');
    console.log(provider+' first coupon '+Math.round(direct)+' / '+Math.round(sidebar)+' ms (direct/sidebar)');
    assert.equal(await testEntry.count(),0);
    if(source==='toki'){
      assert.ok(await page.getByRole('button',{name:'Sync from Toki',exact:true}).isVisible());
      assert.equal(await page.getByRole('link',{name:'Toki settings',exact:true}).getAttribute('href'),'/brand/settings/integrations/toki');
    }
    assert.equal(await page.locator('main').getByText('Current source',{exact:false}).count(),0);
    const cell=row.getByRole('cell',{name:provider,exact:true});
    const mark=cell.locator('[data-provider-logo="'+source+'"]');
    assert.equal(await mark.count(),1,provider+' source must show its logo');
    assert.equal(await mark.getAttribute('aria-hidden'),'true');
    await page.getByRole('button',{name:'Import coupons',exact:true}).click();
    const menuMark=page.getByRole('navigation',{name:'Coupon import sources'}).getByRole('link',{name:provider,exact:true})
      .locator('[data-provider-logo="'+source+'"]');
    const artwork=node=>node.getAttribute('src')||getComputedStyle(node).backgroundImage;
    assert.equal(await mark.evaluate(artwork),await menuMark.evaluate(artwork));
    await page.getByRole('button',{name:'Import coupons',exact:true}).click();
    if(source==='shopify'){
      const workbook=page.getByRole('row',{name:/WORKBOOK-CODE/}).getByRole('cell',{name:'Excel',exact:true});
      assert.equal(await workbook.locator('[data-provider-logo]').count(),0);
    }
    for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
      await page.setViewportSize({width,height:900});
      await page.evaluate(zoom=>{document.documentElement.style.zoom=zoom;},zoom);
      assert.ok(await cell.evaluate(node=>{
        const icon=node.querySelector('[data-provider-logo]').getBoundingClientRect();
        const text=document.createRange();
        text.selectNodeContents(node.querySelector('.provider-label').lastElementChild);
        const label=text.getBoundingClientRect();
        return icon.width>0&&icon.right<=label.left&&icon.top<label.bottom&&label.top<icon.bottom&&
          document.documentElement.scrollWidth<=document.documentElement.clientWidth;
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
  for(const provider of ['shopify','toki','klaviyo','recharge']){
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

test('Points tabs show three redemption columns and preserve earning and redemption drafts',()=>openLists(async (page,go)=>{
  let canWrite=true,points=25,rate=8,reads=0;
  const writes=[];
  await page.route('**/api/auth/me?*',route=>route.fulfill({json:{customer:{nickname:'Points QA'},access:{canWriteConfig:canWrite}}}));
  await page.route('**/api/admin/points?*',route=>{
    const payload=route.request().postDataJSON();
    if(payload){
      writes.push(payload);
      rate=payload.actions[0].points;
      points=payload.thresholds[0].points;
      return route.fulfill({json:{updated:2}});
    }
    reads+=1;
    return route.fulfill({json:{balanceSource:'hommio',actions:[{key:'open_card',label:'Open card',writable:true,points:rate,enabled:true}],coupons:[
      {id:'coupon-1',title:'Existing coupon',enabled:true,unlocks:[{conditionKey:'points',audience:'everyone',points,writable:true}]},
    ]}});
  });

  await go('resources/points');
  const earning=page.getByRole('tab',{name:'Points Earning Rules',exact:true});
  const redemption=page.getByRole('tab',{name:'Coupon Redemption Rules',exact:true});
  const earningTable=page.getByRole('table',{name:'Points Earning Rules',exact:true});
  const couponTable=page.getByRole('table',{name:'Coupon Redemption Rules',exact:true});
  await earningTable.waitFor();
  assert.equal(await page.getByRole('heading',{name:'Points Program',exact:true}).count(),0);
  assert.equal(await earning.getAttribute('aria-selected'),'true');
  assert.equal(await couponTable.isVisible(),false);
  const initialReads=reads;
  const rateInput=earningTable.getByRole('spinbutton',{name:'Points for Open card',exact:true});
  await rateInput.fill('12');
  await earning.press('ArrowRight');
  await couponTable.waitFor();
  assert.equal(await redemption.getAttribute('aria-selected'),'true');
  assert.ok(await redemption.evaluate(node=>node===document.activeElement));
  assert.equal(await earningTable.isVisible(),false);
  assert.deepEqual(await couponTable.getByRole('columnheader').allTextContents(),['Coupon','Status','Points required']);
  const couponRow=couponTable.getByRole('row').filter({hasText:'Existing coupon'});
  const requiredCell=couponRow.getByRole('cell',{name:/25 pts/});
  await requiredCell.getByRole('button',{name:'Edit Existing coupon',exact:true}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByRole('spinbutton',{name:'Required Points',exact:true}).fill('30');
  await dialog.getByRole('button',{name:'Apply',exact:true}).click();
  await couponRow.getByText('30 pts',{exact:true}).waitFor();
  await couponRow.getByText('Pending publication',{exact:true}).waitFor();
  for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
    await page.setViewportSize({width,height:900});
    await page.evaluate(zoom=>{document.documentElement.style.zoom=zoom;},zoom);
    assert.ok(await redemption.evaluate(tab=>{
      const other=tab.previousElementSibling;
      return tab.getBoundingClientRect().top===other.getBoundingClientRect().top&&document.documentElement.scrollWidth<=document.documentElement.clientWidth;
    }),width+' px at '+zoom*100+'%');
  }
  await earning.click();
  assert.equal(await rateInput.inputValue(),'12');
  assert.equal(reads,initialReads);
  await page.getByRole('button',{name:'Review changes',exact:true}).click();
  await dialog.getByText('25 pts → 30 pts',{exact:true}).waitFor();
  await dialog.getByText('Open card applies to eligible activity after publishing.',{exact:true}).waitFor();
  await dialog.getByRole('button',{name:'Publish changes',exact:true}).click();
  await earningTable.waitFor();
  assert.deepEqual(writes,[{action:'publish',actions:[{key:'open_card',expected:{enabled:true,points:8,maxCompletionsPerDay:null},
    enabled:true,points:12,maxCompletionsPerDay:null}],thresholds:[{id:'coupon-1',expected:25,points:30}]}]);

  canWrite=false;
  await go('resources/points?tab=redemption');
  await couponTable.getByText('30 pts',{exact:true}).waitFor();
  assert.equal(await couponTable.getByRole('button',{name:/Edit/}).count(),0);
  assert.equal(await redemption.getAttribute('aria-selected'),'true');
}));

test('Membership, Points and Segment coupons identify their service destinations with the shared marks',()=>openLists(async (page,go)=>{
  await page.route('**/api/admin/integration-status?*',route=>route.fulfill({json:{
    providers:{shopify:{status:'connected'},toki:{status:'connected'}},observedTiers:['Gold']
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
  for(const provider of ['shopify','toki'])assert.equal(await page.locator('.res-kv [data-provider-logo="'+provider+'"]').count(),1);
  await verify('Shopify settings','shopify',/\/integrations\/shopify$/);
  await verify('Loyalty settings','toki',/\/integrations\/toki$/);
  await go('resources/points');
  await verify('Connect Shopify','shopify',/provider=shopify/);
  await verify('Connect Toki','toki',/provider=toki/);
  assert.equal(await page.locator('.points-provider strong [data-provider-logo="toki"]').count(),1);
  await page.getByRole('tab',{name:'Coupon Redemption Rules',exact:true}).click();
  await page.getByRole('link',{name:'View provider coupons',exact:true}).waitFor();
  await go('resources/segments');
  await verify('Connect Klaviyo','klaviyo',/provider=klaviyo/);
  assert.equal(await page.locator('.callout [data-provider-logo="klaviyo"]').count(),1);
}));

test('Toki coupon import uses the settings card for disconnected brands and activates inline',()=>openLists(async (page,go)=>{
  let connected=false;
  let canWrite=true;
  let readFails=false;
  let connectionReads=0;
  const posted=[];
  await page.route('**/api/auth/me?*',route=>route.fulfill({json:{
    customer:{nickname:'Import test'},access:{canWriteConfig:canWrite}
  }}));
  await page.route('**/api/admin/connections',route=>{
    const body=route.request().postDataJSON();
    if(!body)connectionReads+=1;
    if(!body&&readFails)return route.fulfill({status:503,json:{error:'Could not read Toki status.'}});
    if(body){
      posted.push(body);
      if(body.apiKey!=='accepted-test-key')return route.fulfill({status:422,json:{error:'Test key rejected.'}});
      connected=true;
    }
    return route.fulfill({json:{toki:{connected,error:null}}});
  });
  await page.route('**/api/admin/integration-status?*',route=>route.fulfill({json:{
    channel:'dtc',providers:{toki:{status:connected?'connected':'disconnected'}}
  }}));

  await go('resources/rewards/import/toki');
  const settingsCard=page.locator('main section').filter({has:page.getByRole('heading',{name:'Loyalty API key',exact:true})});
  const key=settingsCard.getByLabel('Toki API key',{exact:true});
  const activate=settingsCard.getByRole('button',{name:'Activate Toki points',exact:true});
  await key.waitFor({timeout:1600});
  assert.equal(await key.getAttribute('type'),'password');
  await settingsCard.getByText('Not connected',{exact:true}).waitFor();
  await settingsCard.getByText(/Activation selects Toki as the permanent points provider/).waitFor();
  assert.equal(await page.getByRole('link',{name:'Open Toki integration',exact:true}).count(),0);
  await activate.click();
  await settingsCard.getByText('Enter a Toki API key.',{exact:true}).waitFor();
  assert.deepEqual(posted,[]);
  await key.fill('rejected-test-key');
  await activate.click();
  await settingsCard.getByText('Test key rejected.',{exact:true}).waitFor();
  assert.equal(await key.inputValue(),'rejected-test-key');
  assert.match(page.url(),/\/rewards\/import\/toki$/);
  await key.fill('accepted-test-key');
  await activate.click();
  await page.getByRole('link',{name:'Open Toki integration',exact:true}).waitFor();
  await page.getByText('Toki connected and redemption options synced.',{exact:true}).waitFor();
  assert.equal(await key.count(),0);
  assert.match(page.url(),/\/rewards\/import\/toki$/);
  assert.deepEqual(posted,[
    {action:'connect-toki',apiKey:'rejected-test-key'},{action:'connect-toki',apiKey:'accepted-test-key'}
  ]);
  await page.reload();
  await page.getByRole('link',{name:'Open Toki integration',exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Activate Toki points',exact:true}).count(),0);
  await page.getByRole('link',{name:'Open Toki integration',exact:true}).click();
  await page.getByLabel('Replacement Toki API key',{exact:true}).waitFor();

  connected=false;
  canWrite=false;
  const editorReadsBefore=connectionReads;
  await go('resources/rewards/import/toki');
  await page.getByText('Configuration is read only for this account.',{exact:true}).waitFor();
  assert.equal(await key.count(),0);
  assert.equal(connectionReads,editorReadsBefore,'a read-only visit does not request the editor configuration');
  canWrite=true;
  readFails=true;
  await go('resources/rewards/import/toki');
  await page.getByRole('alert').getByText('Could not read Toki status.',{exact:true}).waitFor();
  assert.equal(await key.count(),0);
  readFails=false;
  await page.getByRole('button',{name:'Try again',exact:true}).click();
  await key.waitFor();
  await go('resources/rewards/import/toki','amazon');
  assert.equal(await page.getByRole('heading',{name:'Loyalty API key',exact:true}).count(),0);
},{width:809,height:749},true));

test('the shared Toki connection card fits desktop widths and zoom',()=>openLists(async (page,go)=>{
  await page.route('**/api/auth/me?*',route=>route.fulfill({json:{customer:{nickname:'Import test'},access:{canWriteConfig:true}}}));
  await page.route('**/api/admin/connections',route=>route.fulfill({json:{toki:{connected:false}}}));
  await go('resources/rewards/import/toki');
  const card=page.locator('[data-toki-connection-card]');
  const status=card.getByText('Not connected',{exact:true});
  await status.waitFor();
  const direct=await status.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));
  assert.ok(direct<=1000,'Toki connection state painted in '+Math.round(direct)+' ms');
  for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
    await page.setViewportSize({width,height:900});
    await page.evaluate(zoom=>{document.documentElement.style.zoom=zoom;},zoom);
    const contained=await card.evaluate(el=>{
      const body=el.getBoundingClientRect();
      const inputs=[...el.querySelectorAll('input,button')];
      return inputs.length===2 && inputs.every(input=>{
        const rect=input.getBoundingClientRect();
        return rect.left>=body.left&&rect.right<=body.right;
      }) && document.documentElement.scrollWidth<=document.documentElement.clientWidth;
    });
    assert.ok(contained,width+' px at '+zoom*100+'%');
  }
},{width:1280,height:900}));
