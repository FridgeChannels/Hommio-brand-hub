const test = require('node:test');
const assert = require('node:assert/strict');
const {readFile} = require('node:fs/promises');
const {join} = require('node:path');
const {chromium} = require('playwright');
const { revealAction } = require('./action-menu-test.cjs');

const origin = process.env.HUB_RESOURCES_ORIGIN || 'http://127.0.0.1:8081';
const aws = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const product = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const offer = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const promo = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const asin = 'B012345678';
const seller = 'SELLER824';
const pdp = `https://www.amazon.com/dp/${asin}?smid=${seller}`;
const account = {id:aws,label:'QA US',marketplace_code:'US',seller_id:seller,status:'active'};
const item = {id:product,product_name:'QA Amazon granola',asin,selling_account_id:aws,sellingAccount:account};

test('DTC Product catalog shows daily changes and saves a product without a purchase URL', async () => {
  const browser = await chromium.launch({channel:process.env.HUB_BROWSER_CHANNEL||'chrome'});
  try {
    const page = await browser.newPage({viewport:{width:809,height:749},timezoneId:'America/Los_Angeles'});
    page.setDefaultTimeout(3000);
    const destination = '/brand/resources/products';
    const catalogHtml = (await readFile(join(__dirname,'index.html'),'utf8'))
      .replace('<head>','<head><base href="/brand-ui-assets/">');
    await page.route(url => url.origin === origin && url.pathname.startsWith('/brand/'), route =>
      route.request().resourceType() === 'document'
        ? route.fulfill({contentType:'text/html',body:catalogHtml}) : route.continue());
    await page.route('**/api/auth/me?*', route => route.fulfill({json:{
      customer:{nickname:'Catalog test brand'},access:{canWriteConfig:true}
    }}));
    const saved = {id:product,title:'QA catalog granola',sku:'QA-GRANOLA',tags:['Snacks'],price:'9.00',
      status:'active',updated:'2026-12-04',url:'https://example.test/products/granola'};
    const missing = {...saved,id:'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',title:'QA catalog oat bites',sku:'QA-OAT',status:'Active',url:null};
    let dailySyncNotice = {finishedAt:'2026-12-04T00:10:00Z',added:2,updated:1,removed:3};
    let submitted;
    let releaseNotice;
    const noticeReady = new Promise(resolve => { releaseNotice=resolve; });
    await page.route('**/api/admin/products?*', async route => {
      const params=new URL(route.request().url()).searchParams;
      assert.equal(params.get('channel'),'dtc');
      if(params.get('view')==='daily-sync'){
        await noticeReady;
        return route.fulfill({json:{dailySyncNotice}});
      }
      if(route.request().method()==='POST'){
        submitted = route.request().postDataJSON();
        return route.fulfill({json:{id:missing.id}});
      }
      return route.fulfill({json:{channel:'dtc',products:[saved,missing]}});
    });
    await page.goto(origin+destination);
    const table = page.locator('#res-list-products table');
    const rows = table.locator('tbody tr');
    await rows.getByText(saved.title,{exact:true}).waitFor();
    const notice = page.getByRole('status').filter({hasText:'Shopify catalog updated'});
    assert.equal(await notice.count(),0);
    const activeBadges = rows.locator('.badge').filter({hasText:/^active$/i});
    assert.equal(await activeBadges.count(),2);
    assert.deepEqual(await activeBadges.evaluateAll(badges=>{
      const reference=document.createElement('span');
      reference.className='badge green';
      document.body.append(reference);
      const green=getComputedStyle(reference).backgroundColor;
      reference.remove();
      return badges.map(badge=>getComputedStyle(badge).backgroundColor===green);
    }),[true,true]);
    releaseNotice();
    await notice.getByText('2 added · 1 updated · 3 removed',{exact:true}).waitFor();
    await notice.getByText('Dec 3, 2026, 4:10 PM PST',{exact:true}).waitFor();
    assert.ok((await notice.boundingBox()).y < (await table.boundingBox()).y);
    await page.reload();
    await notice.waitFor();
    dailySyncNotice = null;
    await page.reload();
    await rows.getByText(saved.title,{exact:true}).waitFor();
    assert.equal(await notice.count(),0);
    assert.deepEqual(await table.getByRole('columnheader').allTextContents(),
      ['Product','SKU','Price','Tags','Sync status','Last updated']);
    for (const row of await rows.all()) assert.equal(await row.getByRole('cell').count(),6);
    assert.equal(await rows.getByText('Missing',{exact:true}).count(),0);
    assert.equal(await rows.getByText('Ready',{exact:true}).count(),0);
    await rows.getByRole('button',{name:saved.title,exact:true}).click();
    await page.getByRole('dialog').getByRole('link',{name:'Open product',exact:true}).waitFor();
    assert.equal(await page.getByRole('dialog').getByRole('link',{name:'Open product',exact:true}).getAttribute('href'),saved.url);
    await page.getByRole('dialog').getByRole('button',{name:'Cancel',exact:true}).click();
    await page.getByRole('searchbox',{name:'Search Product catalog'}).fill(missing.sku);
    assert.equal(await rows.getByText(saved.title,{exact:true}).isVisible(),false);
    await rows.getByText(missing.title,{exact:true}).waitFor();
    await rows.getByRole('button',{name:missing.title,exact:true}).click();
    const drawer = page.getByRole('dialog');
    await drawer.getByLabel('Product name',{exact:true}).waitFor();
    assert.equal(await drawer.getByLabel('Purchase URL',{exact:true}).count(),0);
    await drawer.getByRole('button',{name:'Save changes'}).click();
    await page.getByText('Changes saved',{exact:true}).waitFor();
    assert.deepEqual(submitted,{action:'edit',id:missing.id,title:missing.title,tags:missing.tags});
  } finally {
    await browser.close();
  }
});

test('Amazon offer operations stay inside the V1.1 resources', async () => {
  const browser = await chromium.launch({channel:process.env.HUB_BROWSER_CHANNEL||'chrome'});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844},timezoneId:'America/Los_Angeles'});
    page.setDefaultTimeout(2500);
    if(process.env.HUB_RESOURCE_FIXTURES==='1')await page.route('**/*',async route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin)return route.abort();
      if(route.request().isNavigationRequest()){
        const html=await readFile(join(__dirname,'index.html'),'utf8');
        return route.fulfill({contentType:'text/html',body:html.replace('<head>','<head><base href="/brand-ui-assets/">')});
      }
      const asset=/^\/brand-ui-assets\/([a-z0-9_/-]+\.(?:js|css|png|webp|svg))$/i.exec(url.pathname)?.[1];
      if(asset==='recipe-presentation.js'||asset==='workspace-time.js')return route.continue();
      if(asset)return route.fulfill({path:join(__dirname,asset)});
      return route.fulfill({status:404});
    });
    const requests = [];
    let readOnly = false, shown = false, mapped = false, promotion, productCreated = false;
    const listed=()=>({id:offer,title:'QA Summer Refill',discount_kind:'amazon_coupon',selling_account_id:aws,
      eligible_asins:[asin],unmatched_asins:mapped?[]:[asin],sellingAccount:account,products:mapped?[item]:[],is_visible_on_fc:shown,amazon_period:'Jun 1 – Jun 30'});
    await page.route('**/api/**', async route => {
      const request = route.request(), url = new URL(request.url()), method = request.method(), path = url.pathname;
      if (path.startsWith('/api/reorder/')) {
        requests.push({path,method,data:request.postDataJSON(),view:url.searchParams.get('view')});
        if(path==='/api/reorder/discounts'&&method==='GET')return route.fulfill({json:{discounts:[listed(),...(promotion?[promotion]:[])],canWrite:!readOnly}});
        if(path==='/api/reorder/products'&&method==='GET')return route.fulfill({json:{products:[item,...(productCreated?[{...item,id:'just-created',product_name:'QA vanilla'}]:[])],canWrite:!readOnly}});
        if(path==='/api/reorder/products'&&method==='POST'){
          const listing=request.postDataJSON();
          if(listing.asin!==asin)return route.fulfill({status:400,json:{error:'ASIN must contain exactly 10 letters or digits'}});
          if(listing.amazonSellerPdpUrl!==pdp)return route.fulfill({status:400,json:{error:'Seller-specific Amazon URL must preserve the matching smid Seller ID'}});
          if(listing.listingConfirmed!==true)return route.fulfill({status:400,json:{error:'Confirm this listing is correct'}});
          productCreated=true;
          return route.fulfill({status:201,json:{id:'just-created'}});
        }
        if(path==='/api/reorder/products/import')return route.fulfill({json:{imported:1,rejected:1,results:[{rowNumber:3,error:'ASIN must contain exactly 10 letters or digits'}]}});
        if(path==='/api/reorder/amazon-setup'&&method==='GET')return route.fulfill({json:{sellingAccounts:[account],canWrite:!readOnly}});
        if(path==='/api/reorder/discounts/coupons/preview')return route.fulfill({json:{rows:[{rowNumber:2,title:'Imported QA coupon',eligibleAsins:[asin],errors:[]}], review:{unmappedColumns:['Extra']}}});
        if(path==='/api/reorder/discounts/coupons/import')return route.fulfill({status:201,json:{imported:1}});
        if(path==='/api/reorder/discounts/promotions'){
          promotion={...listed(),id:promo,title:request.postDataJSON().title,discount_kind:'amazon_promotion',claim_code_mode:'single_use',is_visible_on_fc:false,codePool:{available:1,assigned:0}};
          return route.fulfill({status:201,json:promotion});
        }
        if(path==='/api/reorder/discounts/'+offer+'/products'){mapped=true;return route.fulfill({json:listed()});}
        if(path==='/api/reorder/discounts/'+promo+'/claim-codes/import')return route.fulfill({status:201,json:{accepted:1,duplicates:1,rejected:0,duplicateRows:[{rowNumber:2}]}});
        if(path==='/api/reorder/discounts/'+promo){
          if(method==='PUT')promotion.is_visible_on_fc=request.postDataJSON().isVisibleOnFc;
          return route.fulfill({json:promotion});
        }
        if(path==='/api/reorder/discounts/'+offer){
          if(method==='PUT')shown=request.postDataJSON().isVisibleOnFc;
          return route.fulfill({json:listed()});
        }
        return route.fulfill({status:404,json:{error:'Unexpected request'}});
      }
      if(path==='/api/admin/coupons')return route.fulfill({json:{channel:'amazon',source:'amazon',canWrite:!readOnly,coupons:[]}});
      if(path==='/api/admin/products')return route.fulfill({json:{channel:'amazon',products:[]}});
      if(path==='/api/segment-coupon-config')return route.fulfill({json:{items:[{segmentId:'fc:all',config:{campaignIds:[],isDefault:true},segmentActive:true}],campaigns:[],segmentMode:'all_only'}});
      return route.fulfill({status:404,json:{error:'Unused by the acceptance case'}});
    });
    const directStart=Date.now();
    await page.goto(origin+'/brand/resources/rewards?channel=amazon');
    await page.getByText('QA Summer Refill',{exact:true}).waitFor();
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const couponDirect=Date.now()-directStart;
    const amazonImport=page.getByRole('button',{name:'Import Amazon Coupon'});
    await amazonImport.locator('[data-provider-logo="amazon"]').waitFor();
    await amazonImport.click();
    await page.getByLabel('Coupon workbook',{exact:true}).setInputFiles({name:'qa.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from('isolated fixture')});
    await page.getByText('Imported QA coupon',{exact:false}).waitFor();
    const commit=page.getByRole('button',{name:'Import valid coupons'});
    assert.ok(await commit.isDisabled());
    await page.getByRole('checkbox',{name:'Import recognized fields and keep the unmapped column names'}).check();
    await commit.click();
    const imported=requests.find(request=>request.path.endsWith('/coupons/import'));
    assert.equal(imported.data.sellingAccountId,aws);
    assert.deepEqual(imported.data.assignments,[{rowNumber:2,productVersionIds:[product]}]);
    assert.equal(imported.data.acknowledgeUnmappedColumns,true);
    await page.getByText('QA Summer Refill',{exact:true}).click();
    await (await revealAction(page, 'button', 'Match catalog items')).click();
    await page.getByRole('checkbox',{name:asin+' · '+item.product_name}).check();
    await page.getByRole('button',{name:'Save matches',exact:true}).click();
    await page.getByRole('button',{name:'Show on FC',exact:true}).click();
    await page.getByRole('button',{name:'Confirm',exact:true}).click();
    await page.getByRole('button',{name:'Hide on FC',exact:true}).waitFor();
    assert.ok(shown);
    assert.deepEqual(requests.find(entry=>entry.path.endsWith(offer+'/products')).data,{productVersionIds:[product]});
    await page.locator('[data-do="amz-resource-close"]').click();
    await page.getByRole('button',{name:'Manage promotions'}).click();
    await page.getByRole('button',{name:'Record Amazon promotion'}).click();
    await page.getByLabel('Amazon Catalog Item',{exact:true}).selectOption(product);
    await page.getByLabel('Promotion title',{exact:true}).fill('QA single-use promotion');
    await page.getByLabel('Buyer purchases / qualifying condition',{exact:true}).fill('Two bags');
    await page.getByLabel('Buyer gets / benefit',{exact:true}).fill('10% off');
    await page.getByLabel(/^Start \(E[DS]T\)$/).fill('2026-12-03T10:00');
    await page.getByLabel(/^End \(E[DS]T\)$/).fill('2026-12-10T10:00');
    assert.equal(await page.getByLabel('Start (EST)',{exact:true}).count(),1);
    assert.equal(await page.getByLabel('End (EST)',{exact:true}).count(),1);
    await page.getByText('Your time: Dec 3, 2026, 7:00 AM PST',{exact:true}).waitFor();
    await page.getByText('Your time: Dec 10, 2026, 7:00 AM PST',{exact:true}).waitFor();
    await page.getByLabel('Claim code mode',{exact:true}).selectOption('single_use');
    await page.getByLabel('Import single-use code file',{exact:true}).setInputFiles({name:'codes.txt',mimeType:'text/plain',buffer:Buffer.from('qa-fixture')});
    await page.getByRole('checkbox',{name:'Show on FC'}).check();
    await page.getByRole('button',{name:'Save promotion',exact:true}).click();
    await page.getByRole('heading',{name:'QA single-use promotion',exact:true}).waitFor();
    const savedPromotion=requests.find(entry=>entry.path==='/api/reorder/discounts/promotions').data;
    assert.equal(savedPromotion.isVisibleOnFc,false);
    assert.equal(savedPromotion.startAt,'2026-12-03T15:00:00.000Z');
    assert.equal(savedPromotion.endAt,'2026-12-10T15:00:00.000Z');
    assert.ok(promotion.is_visible_on_fc);
    await page.getByLabel('Import more single-use codes',{exact:true}).setInputFiles({name:'more.txt',mimeType:'text/plain',buffer:Buffer.from('qa-fixture')});
    await page.getByRole('button',{name:'Download duplicate / rejected rows'}).waitFor();
    await page.locator('[data-do="amz-resource-close"]').click();
    await page.getByRole('button',{name:'Open navigation'}).click();
    const openProducts=page.locator('aside').getByRole('link',{name:'Products',exact:true});
    const clickStart=Date.now();
    await openProducts.click();
    await page.getByRole('button',{name:item.product_name,exact:true}).waitFor();
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const productClick=Date.now()-clickStart;
    console.log(`Fixture paint time: Amazon coupon direct ${couponDirect} ms, Amazon product navigation ${productClick} ms`);
    assert.ok(couponDirect<1000&&productClick<1000);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await (await revealAction(page, 'button', 'Add Amazon catalog item')).click();
    await page.getByLabel('Product name',{exact:true}).fill('QA vanilla');
    await page.getByLabel('SKU',{exact:true}).fill('QA-824-V');
    await page.getByRole('textbox',{name:'ASIN',exact:true}).fill('B0-123');
    await page.getByRole('button',{name:'Save catalog item'}).click();
    await page.getByRole('alert').getByText('ASIN must contain exactly 10 letters or digits').waitFor();
    assert.equal(await page.getByLabel('Product name',{exact:true}).inputValue(),'QA vanilla');
    await page.getByRole('textbox',{name:'ASIN',exact:true}).fill(asin);
    await page.getByLabel('Seller product URL',{exact:true}).fill('https://www.amazon.com/dp/'+asin);
    await page.getByRole('button',{name:'Save catalog item'}).click();
    await page.getByRole('alert').getByText(/matching smid Seller ID/).waitFor();
    await page.getByLabel('Seller product URL',{exact:true}).fill(pdp);
    await page.getByRole('button',{name:'Save catalog item'}).click();
    await page.getByRole('alert').getByText('Confirm this listing is correct').waitFor();
    await page.getByRole('checkbox',{name:'Confirm this listing is correct',exact:true}).check();
    await page.getByRole('button',{name:'Save catalog item'}).click();
    await page.getByRole('button',{name:'QA vanilla',exact:true}).waitFor();
    const savedProduct=requests.filter(entry=>entry.path==='/api/reorder/products'&&entry.method==='POST').at(-1);
    assert.equal(savedProduct.data.sellingAccountId,aws);
    assert.equal(savedProduct.data.listingConfirmed,true);
    const csvImport=await revealAction(page, 'button', 'Import catalog CSV');
    assert.equal(await csvImport.locator('[data-provider-logo="excel"]').count(),1);
    await csvImport.click();
    const csv = ['marketplace,seller id,seller sku,asin,product title,variant / size,seller-specific amazon url',
      `US,${seller},,${asin},Valid,,${pdp}`,`US,${seller},,B0-123,Invalid,,${pdp}`].join('\n');
    await page.getByLabel('Catalog CSV',{exact:true}).setInputFiles({name:'qa.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});
    await page.getByRole('button',{name:'Import catalog',exact:true}).click();
    await page.getByText('1 imported · 1 rejected.',{exact:true}).waitFor();
    await page.getByText('Row 3 · ASIN must contain exactly 10 letters or digits').waitFor();
    await page.locator('[data-do="amz-resource-close"]').click();
    await page.goto(origin+'/brand/resources/products?channel=amazon&sellerProduct='+product);
    await page.getByRole('heading',{name:item.product_name,exact:true}).waitFor();
    await page.locator('[data-do="amz-resource-close"]').click();
    assert.equal(new URL(page.url()).searchParams.has('sellerProduct'),false);
    for (const [path,form,heading] of [
      ['rewards','coupon','Import Amazon Coupon'],
      ['rewards','promotion','Record promotion'],
      ['products','product','Add Amazon catalog item'],
    ]) {
      const writeCount=requests.filter(entry=>entry.method!=='GET').length;
      await page.goto(origin+`/brand/resources/${path}?channel=amazon&create=${form}`);
      await page.getByRole('heading',{name:heading,exact:true}).waitFor();
      await page.locator('[data-do="amz-resource-close"]').click();
      assert.equal(new URL(page.url()).searchParams.has('create'),false);
      await page.reload();
      await page.locator('h1').waitFor();
      assert.equal(await page.locator('dialog[open]').count(),0);
      assert.equal(requests.filter(entry=>entry.method!=='GET').length,writeCount);
    }
    assert.ok((await page.locator('a[href^="/reorder"], a[href="/segment-config"]').count())===0);
    assert.ok(requests.every(request=>request.method!=='GET'||request.view==='brand-hub'));
    readOnly=true;
    const setupCount=requests.filter(entry=>entry.path==='/api/reorder/amazon-setup').length;
    await page.goto(origin+'/brand/resources/rewards?channel=amazon&create=coupon');
    await page.getByText('QA Summer Refill',{exact:true}).waitFor();
    assert.equal(requests.filter(entry=>entry.path==='/api/reorder/amazon-setup').length,setupCount);
    assert.equal(await page.getByRole('button',{name:'Import Amazon Coupon'}).count(),0);
    assert.equal(await page.locator('dialog[open]').count(),0);
    await page.goto(origin+'/brand/resources/segments?channel=dtc');
    await page.getByText('All shoppers',{exact:true}).waitFor();
    assert.equal(await page.getByRole('link',{name:'Open segment configuration in Admin'}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Save allocation'}).count(),0);
  } finally { await browser.close(); }
});
