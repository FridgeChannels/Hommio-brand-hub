// D06 · purchase, packing and content publication through actual prototype entry points.
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {pathToFileURL}=require('node:url');
const {join}=require('node:path');
const {chromium}=require('playwright');
const {revealAction}=require('./action-menu-test.cjs');
const start=pathToFileURL(join(__dirname,'index.html')).href+'#/brand/';
let browser;
before(async()=>{browser=await chromium.launch({channel:process.env.PLAYWRIGHT_CHANNEL || undefined})});
after(async()=>{await browser?.close()});
const bannerPng=background=>require('sharp')({create:{width:640,height:320,channels:3,background}}).png().toBuffer();
const reviewFrame=page=>page.getByRole('region',{name:'Consumer experience preview'}).locator('iframe[data-consumer-home]');
const reviewBanners=async page=>JSON.parse(await reviewFrame(page).getAttribute('data-campaign-banners'));
async function chooseBannerProduct(page){
  const product=page.getByRole('combobox',{name:'Product',exact:true});
  const id=await product.locator('option:not([hidden])').first().getAttribute('value');
  await product.selectOption(id);
  return page.evaluate(id=>Hub.resources('products',{localSample:true}).find(row=>row.id===id).url,id);
}
async function uploadBanner(page,background='#334755'){
  await page.getByRole('button',{name:'03 Creative',exact:true}).click();
  const destination=await chooseBannerProduct(page);
  await page.getByLabel('Upload Image',{exact:true}).setInputFiles({name:'banner.png',mimeType:'image/png',buffer:await bannerPng(background)});
  await page.getByRole('button',{name:'Use This Image',exact:true}).click();
  await page.getByText('Selected image',{exact:true}).waitFor();
  return destination;
}
async function check(work,width=1400){
  const page=await browser.newPage({viewport:{width,height:930}});
  page.setDefaultTimeout(2200);
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  try{await work(page);assert.deepEqual(errors,[])}finally{await page.close()}
}

test('Hosted order details disclose their numbered batches on demand and link to each batch',()=>check(async page=>{
  const origin='http://127.0.0.1:4180';
  const orders=origin+'/brand/orders';
  const batchIds=['10147058-f20d-499a-8ee7-1a5cbc28f81d','b286384b-0f68-4426-8f92-b3931a68e182','d8afa21e-9062-49d2-93c5-3e7825af6e0d'];
  const html=readFileSync(join(__dirname,'index.html'),'utf8').replace('<head>','<head><base href="/brand-ui-assets/">');
  await page.route(origin+'/brand/**',route=>route.fulfill({contentType:'text/html',body:html}));
  await page.route('**/api/**',route=>{
    const { pathname }=new URL(route.request().url());
    const boxes=ids=>ids.map((id,index)=>({id,quantity:2,capacity:1000,sns:['QA-CARD-'+index]}));
    if(pathname==='/api/auth/me')return route.fulfill({json:{customer:{id:824},access:{canWriteConfig:true}}});
    if(pathname==='/api/admin/orders')return route.fulfill({json:{orders:['156','157','158'].map(id=>({
      id,template:'QA magnet',quantity:6,stage:'design_in_progress',
      ...(id==='156'?{demo:{shipment:{estimatedEnd:'2026-12-09'},action:{title:'Confirm receiving window'}}}:{}),
    }))}});
    if(pathname==='/api/admin/batches')return route.fulfill({json:{defaultCapacity:1000,orders:[
      {id:'156',boxes:boxes(batchIds)}, {id:'157',boxes:boxes(['single-batch'])},
    ]}});
    return route.fulfill({json:{}});
  });
  const delivery=page.locator('.order-delivery');
  const count=delivery.locator('summary').getByText('3 batches',{exact:true});
  const batchList=delivery.locator('.order-batches > ol');
  const links=delivery.getByRole('link');
  const title=page.locator('main h1');
  const paint=()=>count.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
    const rect=el.getBoundingClientRect();
    resolve(rect.top>=0&&rect.bottom<=innerHeight?performance.now():Infinity);
  }))));
  await page.goto(orders+'/156?channel=dtc');
  await delivery.getByRole('heading',{name:'Delivery and batches',exact:true}).waitFor();
  const header=page.locator('.order-heading');
  assert.equal(await header.getByText('Demo order',{exact:true}).count(),0,'the order header omits the Demo order badge');
  assert.ok(await header.getByText('Confirm receiving window',{exact:true}).isVisible());
  assert.ok(await header.getByText('Estimated delivery · Dec 9, 2026',{exact:true}).isVisible());
  assert.equal(await page.locator('.order-items-table').getByRole('cell',{name:'6',exact:true}).count(),1);
  assert.deepEqual([await count.count(),await links.count()],[1,0]);
  const direct=await paint();
  await count.press('Enter');
  assert.equal(await batchList.count(),1,'batches use a numbered list');
  assert.equal(await batchList.evaluate(list=>list.start),1);
  assert.deepEqual(await batchList.getByRole('listitem').evaluateAll(items=>items.map(item=>{
    const style=getComputedStyle(item);
    return [style.display,style.listStyleType];
  })),batchIds.map(()=>['list-item','decimal']));
  assert.deepEqual(await links.allTextContents(),batchIds);
  for(const [width,zoom] of [[809,''],[1920,''],[1150,'150%']]){
    await page.setViewportSize({width,height:930});
    await page.evaluate(value=>{document.body.style.zoom=value;},zoom);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await page.setViewportSize({width:1280,height:930});
  await page.evaluate(()=>{document.body.style.zoom='';});
  await count.click();
  assert.equal(await links.count(),0);
  for(const id of batchIds){
    await count.click();
    await delivery.getByRole('link',{name:id,exact:true}).click();
    await page.waitForURL(origin+'/brand/magnets/batches/'+id);
    assert.equal(await title.innerText(),id);
    await page.getByRole('link',{name:'156',exact:true}).click();
    await count.waitFor();
    assert.equal(await links.count(),0);
  }
  await page.getByRole('link',{name:'Back to previous page',exact:true}).click();
  await page.waitForURL(origin+'/brand/magnets/batches/'+batchIds.at(-1));
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Orders',exact:true}).click();
  const orderLink=page.getByRole('main').getByRole('link',{name:'156',exact:true});
  await orderLink.evaluate(el=>el.addEventListener('click',()=>performance.mark('batch-order-click'),{once:true}));
  await orderLink.click();
  const viaList=await paint()-await page.evaluate(()=>performance.getEntriesByName('batch-order-click')[0].startTime);
  assert.ok(direct<1000&&viaList<1000);
  console.log(`Order batch count direct/list ${Math.round(direct)}/${Math.round(viaList)} ms`);
  await page.goto(orders+'/157');
  await delivery.locator('summary').getByText('1 batch',{exact:true}).click();
  assert.equal(await batchList.evaluate(list=>list.start),1);
  assert.deepEqual(await links.allTextContents(),['single-batch']);
  await page.goto(orders+'/158');
  await delivery.getByText('No batches assigned',{exact:true}).waitFor();
  assert.equal(await delivery.locator('summary').count(),0);
},1280));

test('Hosted order and packing headers return to the correct order or list',()=>check(async page=>{
  const origin='http://127.0.0.1:4180';
  const orders=origin+'/brand/orders';
  const packing=origin+'/brand/magnets/batches?channel=dtc&order=QA-ORDER';
  const html=readFileSync(join(__dirname,'index.html'),'utf8').replace('<head>','<head><base href="/brand-ui-assets/">');
  await page.route(origin+'/brand/**',route=>route.fulfill({contentType:'text/html',body:html}));
  await page.route('**/api/auth/me?*',route=>route.fulfill({json:{customer:{id:824},access:{canWriteConfig:true}}}));
  await page.route('**/api/admin/orders?*',route=>route.fulfill({json:{orders:[
    {id:'QA-ORDER',template:'QA magnet',quantity:37,stage:'design_in_progress',createdAt:'2026-12-01'},
  ]}}));
  await page.route('**/api/admin/batches?*',route=>route.fulfill({json:{defaultCapacity:1000,orders:[
    {id:'QA-ORDER',boxes:[{id:'QA-BATCH',quantity:37,capacity:1000,sns:['QA-CARD']}]},
  ]}}));
  const main=page.locator('main');
  const group=main.locator('.heading-title');
  const field=main.locator('.order-items-table').getByRole('cell',{name:'37',exact:true});
  const paint=async target=>{
    await target.waitFor();
    return target.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));
  };
  const timeClick=target=>target.evaluate(el=>el.addEventListener('click',()=>performance.mark('open-order'),{once:true}));
  await page.goto(orders+'/QA-ORDER?channel=dtc');
  const direct=await paint(field);
  await group.getByRole('link',{name:'All orders',exact:true}).click();
  const entry=main.getByRole('link',{name:'QA-ORDER',exact:true});
  await timeClick(entry);
  await entry.click();
  const click=await paint(field)-await page.evaluate(()=>performance.getEntriesByName('open-order').at(-1).startTime);
  assert.ok(direct<1000&&click<1000);
  await page.goto(packing);
  const batch=main.locator('[data-box-id="QA-BATCH"]');
  const packingDirect=await paint(batch);
  assert.ok(packingDirect<1000);
  await group.getByRole('link',{name:'Back to order',exact:true}).click();
  await field.waitFor();
  assert.equal(new URL(page.url()).pathname,'/brand/orders/QA-ORDER');
  assert.equal(await page.getByRole('combobox',{name:'Sales channel'}).inputValue(),'dtc');
  console.log(`809px fixture quantity direct/click ${Math.round(direct)}/${Math.round(click)} ms, packing batch direct ${Math.round(packingDirect)} ms`);
},809));

test('Sample batch configuration previews from its editor and returns to the same batch',()=>check(async page=>{
  await page.addInitScript({path:join(__dirname,'../../../src/lib/workspace-time.cjs')});
  const main=page.locator('main');
  const detail=start+'magnets/batches/BATCH-1048-01';
  await page.goto(detail);
  await main.getByRole('heading',{name:'Batch overview',exact:true}).waitFor();
  assert.equal(await main.getByRole('button',{name:'Preview',exact:true}).count(),0);
  await page.goto(detail+'?tab=Experience&edit=1');
  await main.locator('.page-head .heading-actions').getByRole('button',{name:'Preview',exact:true}).click();
  await page.waitForURL(url=>url.hash.startsWith('#/brand/magnets/preview?mode=batch'));
  await main.getByRole('heading',{name:'Live preview',exact:true}).waitFor();
  await main.getByRole('button',{name:'Back to batch',exact:true}).click();
  await page.waitForURL(url=>url.hash.startsWith('#/brand/magnets/batches/BATCH-1048-01'));
},809));

test('Hosted Batches displays three complete 1,000-card batches and finds a late serial', () => check(async page => {
  const origin = 'http://127.0.0.1:4180';
  const path = origin + '/brand/magnets/batches';
  const html = readFileSync(join(__dirname, 'index.html'), 'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
  const boxes = [1, 2, 3].map(batch => ({
    id: 'B0' + batch, capacity: 1000,
    sns: Array.from({ length: 1000 }, (_, index) => 'VOL-O156-B0' + batch + '-' + index.toString(16).padStart(32, '0').toUpperCase()),
  }));
  await page.route(origin + '/brand/**', route => route.fulfill({ contentType: 'text/html', body: html }));
  await page.route('**/api/auth/me?*', route => route.fulfill({ json: { customer: { id: 826 }, access: { canWriteConfig: true } } }));
  await page.route('**/api/admin/orders?*', route => route.fulfill({ json: {
    orders: [{ id: '156', quantity: 3000, stage: 'ready_to_ship' }],
  } }));
  await page.route('**/api/admin/batches?*', route => route.fulfill({ json: {
    defaultCapacity: 1000, orders: [{ id: '156', boxes }],
  } }));
  const quantities = page.getByRole('cell', { name: '1,000', exact: true });
  const lastQuantity = quantities.nth(2);
  const paint = () => lastQuantity.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())))));
  await page.goto(path + '?channel=dtc', { waitUntil: 'commit' });
  await lastQuantity.waitFor();
  const direct = await paint();
  assert.equal(await quantities.count(), 3);
  const sidebar = page.getByRole('navigation', { name: 'Main navigation', exact: true });
  await sidebar.getByRole('link', { name: 'Orders', exact: true }).click();
  await page.getByRole('heading', { name: 'Orders', exact: true }).waitFor();
  await page.evaluate(() => document.addEventListener('click', event => { window.batchActionAt = event.timeStamp; }, { capture: true, once: true }));
  await sidebar.getByRole('link', { name: 'Batches', exact: true }).click();
  await lastQuantity.waitFor();
  const via = await paint() - await page.evaluate(() => window.batchActionAt);
  assert.equal(await quantities.count(), 3);
  await page.getByRole('link', { name: 'B03', exact: true }).click();
  await page.getByRole('button', { name: 'Cards', exact: true }).click();
  const search = page.getByRole('textbox', { name: 'Search cards or households' });
  await search.fill(boxes[2].sns[999]);
  await page.getByRole('button', { name: boxes[2].sns[999], exact: true }).waitFor();
  await search.fill('TUFT-826-0005');
  await page.getByText('No matching cards', { exact: true }).waitFor();
  console.log('Three batch quantities visible, direct/sidebar ms:', Math.round(direct), Math.round(via));
  assert.ok(direct < 1000 && via < 1000);
}));

test('Hosted Batches lets operators open a batch from its entire browse-only directory row', async () => {
  const origin = 'http://127.0.0.1:4180';
  const html = readFileSync(join(__dirname, 'index.html'), 'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
  for (const [width, channel] of [[809, 'dtc'], [1440, 'amazon']]) {
    await check(async page => {
      const order = 'Order ' + channel;
      const id = channel === 'dtc' ? '1327c521-82d4-4bda-8d1c-c2deb722bf72' : '833a9843-81e9-4d1a-a35d-f72a944e71b0';
      const sn = 'CARD-' + channel.toUpperCase();
      const batches = origin + '/brand/magnets/batches';
      const directory = batches + '?channel=' + channel;
      const detail = batches + '/' + id;
      await page.route(origin + '/brand/**', route => route.fulfill({ contentType: 'text/html', body: html }));
      await page.route(url => url.origin === origin && url.pathname === '/api/auth/me', route => route.fulfill({ json: { customer: { id: 824 }, access: { canWriteConfig: true } } }));
      await page.route('**/api/admin/orders?*', route => route.fulfill({ json: {
        orders: [{ id: order, template: 'Sample magnet', quantity: 1, stage: 'design_in_progress', createdAt: '2026-12-01' }],
      } }));
      await page.route('**/api/admin/batches?*', route => route.fulfill({ json: {
        defaultCapacity: 1000, orders: [{ id: order, boxes: [{ id, quantity: 1, capacity: 1000, sns: [sn] }] }],
      } }));
      await page.route('**/api/admin/setup-status?**', route => route.fulfill({status:503,json:{}}));
      const row = page.getByRole('row').filter({ has: page.getByRole('link', { name: id, exact: true }) });
      const listValue = row.getByRole('link', { name: id, exact: true });
      const configValue = page.locator('[data-config-batch]').getByText(id, { exact: true });
      const detailValue = page.locator('.mx-dl').getByText(id, { exact: true });
      const detailTitle = page.locator('main .page-head h1');
      const batchTabs = page.getByRole('navigation', { name: 'Batch details' });
      const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb', exact: true });
      const batchesLink = page.locator('#nav-orders').getByRole('link', { name: 'Batches', exact: true });
      const checkDetailNavigation = async () => {
        assert.equal(await breadcrumb.count(), 0);
        assert.equal(await batchesLink.getAttribute('aria-current'), 'page');
        assert.ok(await batchesLink.isVisible());
      };
      const card = page.getByRole('button', { name: sn, exact: true });
      const paint = async field => {
        await field.waitFor();
        return field.evaluate(el => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
          const rect = el.getBoundingClientRect();
          resolve(rect.top >= 0 && rect.bottom <= innerHeight && rect.left >= 0 && rect.right <= innerWidth ? performance.now() : Infinity);
        }))));
      };
      const markClick = () => page.evaluate(() => document.addEventListener('click', event => { window.batchActionAt = event.timeStamp; }, { capture: true, once: true }));
      const sinceClick = async field => await paint(field) - await page.evaluate(() => window.batchActionAt);
      const fieldHelp = [
        ['Batch ID', 'The printed box code, or the batch reference if there is no box code.'],
        ['Related order', 'The order this batch is part of. Select the order number to view it.'],
        ['Quantity', 'The number of magnets registered in this batch.'],
        ['Fulfillment', 'The production and delivery stage of the related order.'],
        ['Registration', 'Registered serial numbers compared with the expected quantity when it is known. Box capacity is not used.'],
        ['Experience', 'Checks whether registered cards can reach the store. Confirm a physical sample separately in Setup.'],
      ];
      const helpButton = field => page.getByRole('button', { name: 'About ' + field, exact: true });
      const helpTip = async button => page.locator('#' + await button.getAttribute('aria-describedby'));

      await page.goto(detail + '?tab=Experience&channel=' + channel, { waitUntil: 'commit' });
      await batchTabs.waitFor().catch(async problem => {
        throw new Error((await page.locator('main').innerText()).slice(0, 300), { cause: problem });
      });
      assert.deepEqual(await batchTabs.getByRole('button').allTextContents(), ['Overview', 'Cards']);
      await page.getByRole('heading', { name: 'Batch overview', exact: true }).waitFor();
      const detailDirect = await paint(detailValue);
      await page.locator('.mx-dl').getByText('Could not verify',{exact:true}).waitFor();
      assert.deepEqual((await page.locator('.mx-dl dd').allTextContents()).slice(-3),['Design In Progress','Registered','Could not verify']);
      await checkDetailNavigation();
      assert.equal(await page.getByRole('button', { name: /^About / }).count(), fieldHelp.length);
      assert.equal(await page.getByRole('tooltip').count(), 0);
      for (const [field, meaning] of fieldHelp) {
        const trigger = helpButton(field);
        await trigger.hover();
        const tip = await helpTip(trigger);
        await tip.waitFor();
        assert.equal(await tip.innerText(), meaning);
        assert.equal(await tip.locator('code').count(), 0);
        await tip.hover();
        assert.ok(await tip.isVisible());
        await page.mouse.move(0, 0);
        await tip.waitFor({ state: 'hidden' });
      }
      const lastTrigger = helpButton('Experience');
      const lastTip = await helpTip(lastTrigger);
      for (const [desktopWidth, zoom] of [[809, ''], [1280, ''], [1920, ''], [1150, '150%']]) {
        await page.setViewportSize({ width: desktopWidth, height: 930 });
        await page.evaluate(value => { document.body.style.zoom = value; }, zoom);
        await lastTrigger.hover();
        await lastTip.waitFor();
        const bounds = await lastTip.boundingBox();
        assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= desktopWidth + 1);
        assert.ok(bounds.y >= 0 && bounds.y + bounds.height <= 930);
        await page.mouse.move(0, 0);
      }
      await page.setViewportSize({ width, height: 930 });
      await page.evaluate(() => { document.body.style.zoom = ''; });
      await lastTrigger.hover();
      await page.keyboard.press('Escape');
      await lastTip.waitFor({ state: 'hidden' });
      await page.mouse.move(0, 0);
      await helpButton('Fulfillment').focus();
      await page.keyboard.press('Tab');
      assert.ok(await helpButton('Registration').evaluate(el => el === document.activeElement));
      await page.keyboard.press('Tab');
      assert.ok(await lastTrigger.evaluate(el => el === document.activeElement));
      await lastTip.waitFor();
      await page.keyboard.press('Escape');
      await lastTip.waitFor({ state: 'hidden' });
      assert.ok(await lastTrigger.evaluate(el => el === document.activeElement));
      assert.deepEqual([await detailTitle.innerText(), await page.getByRole('heading', { name: 'Card distribution', exact: true }).count()], [id, 0]);
      assert.equal(await page.getByRole('button', { name: 'Confirm distribution', exact: true }).count(), 0);
      assert.equal(await page.locator('main .page-head').getByText('1 magnet', { exact: true }).count(), 1);
      const detailActions = page.locator('main .page-head .heading-actions');
      const preview = detailActions.getByRole('button', { name: 'Preview', exact: true });
      assert.equal(await detailActions.getByText('Edit experience', { exact: true }).count(), 0);
      assert.equal(await detailActions.locator('.hub-actions').count(), 0);
      assert.equal(await preview.count(), 0);
      await markClick();
      await batchTabs.getByRole('button', { name: 'Cards', exact: true }).click();
      const cardsVia = await sinceClick(card);
      assert.equal(await page.locator('.mx-field-help-trigger').count(), 0);
      const cardHelp = page.getByRole('columnheader', {name:'Card ID',exact:true}).getByRole('button', {name:'About Card ID',exact:true});
      assert.equal(await cardHelp.count(), 1);
      await cardHelp.hover();
      const cardTip = page.getByRole('tooltip');
      await cardTip.waitFor();
      assert.equal(await cardTip.innerText(), 'The code that identifies a magnet in this batch. Select it to view its details.');
      await page.keyboard.press('Escape');
      await cardTip.waitFor({state:'hidden'});
      await page.mouse.move(0, 0);
      await checkDetailNavigation();
      assert.equal(await detailTitle.innerText(), id);
      assert.deepEqual(await page.getByRole('columnheader').allTextContents(), ['Card ID']);
      assert.equal(await preview.count(), 0);
      assert.deepEqual(await card.locator('xpath=ancestor::tr').getByRole('cell').allTextContents(), [sn]);
      const searchCards = page.getByRole('textbox', { name: 'Search cards or households' });
      await searchCards.fill('missing-card');
      await page.getByText('No matching cards', { exact: true }).waitFor();
      await searchCards.fill(sn.toLowerCase());
      await card.click();
      const drawer = page.getByRole('dialog');
      await drawer.getByText('Serial number', { exact: true }).waitFor();
      await drawer.getByRole('link', { name: id, exact: true }).waitFor();
      assert.deepEqual(await drawer.locator('dt').allTextContents(), ['Household', 'Serial number', 'Batch']);
      assert.deepEqual(await drawer.locator('dd').allTextContents(), ['—', sn, id]);
      await page.keyboard.press('Escape');
      await drawer.waitFor({ state: 'hidden' });
      await page.goto(detail + '?tab=Cards&channel=' + channel, { waitUntil: 'commit' });
      const cardsDirect = await paint(card);
      for (const [nextWidth, zoom] of [[1280, ''], [1920, ''], [1150, '150%']]) {
        await page.setViewportSize({ width: nextWidth, height: 930 });
        await page.evaluate(value => { document.body.style.zoom = value; }, zoom);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        assert.equal(await detailTitle.innerText(), id);
        assert.ok(await card.isVisible());
        await checkDetailNavigation();
      }
      await page.setViewportSize({ width, height: 930 });

      await page.goto(directory, { waitUntil: 'commit' });
      const listDirect = await paint(listValue);
      assert.equal(await breadcrumb.count(), 0);
      assert.deepEqual(await page.getByRole('columnheader').allTextContents(), ['Batch ID', 'Related order', 'Quantity', 'Fulfillment', 'Registration', 'Experience']);
      assert.equal(await row.getByRole('cell').count(), 6);
      await row.getByText('Could not verify',{exact:true}).waitFor();
      assert.deepEqual((await row.getByRole('cell').allTextContents()).slice(-3),['Design In Progress','Registered','Could not verify']);
      for (const [nextWidth, zoom] of [[1280, ''], [1920, ''], [1150, '150%']]) {
        await page.setViewportSize({ width: nextWidth, height: 930 });
        await page.evaluate(value => { document.body.style.zoom = value; }, zoom);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        assert.ok(await listValue.isVisible());
      }
      await page.setViewportSize({ width, height: 930 });
      await page.evaluate(() => { document.body.style.zoom = ''; });
      assert.equal(await page.getByRole('combobox', { name: 'Filter by status', exact: true }).count(), 0);
      assert.equal(await page.locator('main .mx-bulk-bar').count(), 0);
      assert.equal(await page.getByRole('columnheader', { name: 'Select', exact: true }).count(), 0);
      assert.equal(await row.getByRole('checkbox').count(), 0);
      assert.equal(await row.getByRole('link', { name: 'View', exact: true }).count(), 0);
      assert.equal(await row.locator('.hub-actions').count(), 0);
      assert.equal(await row.getByText('Show SN', { exact: true }).count(), 0);
      const search = page.locator('main > .page-head').getByLabel('Search batches or serial numbers');
      assert.equal(await search.isVisible(), true, 'The batch search belongs to the page heading');
      await search.fill('missing-batch');
      await page.getByText('No matching batches', { exact: true }).waitFor();
      await search.fill(id);
      await listValue.waitFor();
      await search.fill(sn);
      assert.equal(await page.locator('main tbody tr').count(), 1);
      await markClick();
      await row.getByRole('cell', { name: '1', exact: true }).click();
      const detailVia = await sinceClick(detailValue);
      assert.equal(new URL(page.url()).searchParams.has('edit'), false);
      assert.deepEqual(await batchTabs.getByRole('button').allTextContents(), ['Overview', 'Cards']);
      await checkDetailNavigation();
      await batchesLink.press('Enter');
      await page.waitForURL(batches);
      assert.equal(await breadcrumb.count(), 0);
      await listValue.press('Enter');
      await detailValue.waitFor();
      await page.goBack();
      await row.getByRole('link', { name: order, exact: true }).click();
      await page.waitForURL(url => url.pathname === '/brand/orders/' + encodeURIComponent(order));
      await page.goto(origin + '/brand/magnets/batches/' + id + '?tab=Experience&edit=1&channel=' + channel, { waitUntil: 'commit' });
      const configDirect = await paint(configValue);
      await checkDetailNavigation();
      await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Analytics', exact: true }).click();
      await markClick();
      await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Batches', exact: true }).click();
      const listVia = await sinceClick(listValue);
      for (const elapsed of [detailDirect, detailVia, listDirect, listVia, configDirect, cardsDirect, cardsVia]) assert.ok(elapsed >= 0 && elapsed < 1000, elapsed + ' ms');
      console.log(`${width}px ${channel} batch details ${Math.round(detailDirect)}/${Math.round(detailVia)} ms, list ${Math.round(listDirect)}/${Math.round(listVia)} ms, configuration direct ${Math.round(configDirect)} ms`);
      console.log(`${width}px ${channel} Card ID direct/tab ${Math.round(cardsDirect)}/${Math.round(cardsVia)} ms`);
    }, width);
  }
});

test('Sample Banner list shows one Matched Magnet column',()=>check(async page=>{
  const origin=process.env.BRAND_HUB_PREVIEW_URL||start.slice(0,-7);
  for(const channel of ['amazon','dtc']){
    const url=path=>origin+'/brand/'+path+'?channel='+channel;
    const first=page.getByRole('link',{name:'Morning ritual',exact:true});
    const paint=()=>first.evaluate(el=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
      const r=el.getBoundingClientRect();
      done(r.width>0 && r.top>=0 && r.bottom<=innerHeight?performance.now():Infinity);
    }))));
    await page.goto(url('magnets/campaigns'),{waitUntil:'domcontentloaded'});
    const direct=await paint();
    const headers=page.getByRole('columnheader');
    const row=page.getByRole('row').filter({has:first});
    assert.deepEqual(await headers.allTextContents(),['Banner','Audience Name','Matched Magnet','Status','Last updated','Manage']);
    assert.equal(await row.getByRole('cell').count(),6);
    assert.equal(await row.getByRole('cell',{name:'By card',exact:true}).count(),0);
    await page.goto(url('resources/rewards'));
    await page.evaluate(()=>document.addEventListener('click',()=>performance.mark('campaign-open'),{once:true,capture:true}));
    await page.locator('#nav-magnets').getByRole('link',{name:'Banner',exact:true}).click();
    const switched=await paint()-await page.evaluate(()=>performance.getEntriesByName('campaign-open')[0].startTime);
    assert.ok(direct<1000 && switched<1000);
    console.log(channel+' Morning ritual: '+Math.round(direct)+' ms direct / '+Math.round(switched)+' ms navigation');
  }
},1161));

test('order stage determines locked artwork; order to batches and global SN lookup preserve order, batch and every serial',()=>check(async page=>{
  await page.goto(start+'orders/ORD-1046');
  assert.equal(await page.locator('[data-fulfillment-stage]').count(),1);
  const currentStage=await page.locator('[data-fulfillment-stage]').textContent();
  assert.match(currentStage,/Awaiting Design Approval/i);
  const timeline=page.locator('summary').filter({hasText:/^Order timeline$/});
  assert.equal(await timeline.count(),1);
  assert.equal(await timeline.locator('..').getAttribute('open'),'');
  assert.ok(!(await timeline.locator('..').innerText()).includes(currentStage));
  assert.match(await page.locator('[data-design-proof]').innerText(),/after design lock/i);
  assert.equal(await page.locator('[data-design-proof] img').count(),0);
  await page.goto(start+'orders/ORD-1048');
  assert.deepEqual(await page.locator('[data-design-proof] img').evaluateAll(xs=>xs.map(x=>x.alt)),['Front design','Back design']);
  await page.locator('.order-delivery summary').click();
  await page.getByRole('link',{name:'BATCH-1048-01',exact:true}).click();
  await page.goto(start+'magnets/batches?order=ORD-1048&batch=BATCH-1048-01');
  const boxes=page.locator('[data-packing-order="ORD-1048"] [data-box-id]');
  assert.ok(await boxes.count()>=2);
  const first=boxes.first();
  const boxID=await first.getAttribute('data-box-id');
  assert.equal(boxID,'BATCH-1048-01');
  assert.equal((await page.locator('main').innerText()).match(/ORD-1048/g)?.length,1);
  await (await revealAction(first,'button','Hide SN')).click();
  await (await revealAction(first,'button','Show SN')).click();
  const firstSN=await first.locator('[data-sn]').first().innerText();
  assert.equal(await first.locator('[data-sn]').count(),Number(await first.getAttribute('data-packed')));
  await page.goto(start+'magnets/batches');
  const search=page.getByLabel('Search batches or serial numbers',{exact:true});
  await search.fill(firstSN);
  const match=page.locator('main tbody tr');
  assert.equal(await match.count(),1);
  assert.match(await match.innerText(),new RegExp(boxID));
  assert.match(await match.innerText(),/ORD-1048/);
  await match.getByRole('cell',{name:'Delivered',exact:true}).click();
  assert.equal(await page.getByRole('heading',{name:'Batch overview',exact:true}).isVisible(),true);
  await page.goto(start+'magnets/batches');
  await search.fill('absent-serial');
  assert.equal(await page.getByText('No matching batches',{exact:true}).isVisible(),true);
},390));

test('filtered fulfillment batches retain legacy links and scope SN lookup to the displayed order',()=>check(async page=>{
  await page.goto(start+'magnets/batches?order=ORD-1048&box=BOX-1048-02');
  const panel=page.locator('main');
  const open=panel.locator('[data-box-id]').filter({has:page.getByRole('button',{name:'Hide SN',includeHidden:true})});
  assert.equal(await open.getAttribute('data-box-id'),'BATCH-1048-02');
  assert.equal(await open.locator('[data-sn]').count(),800);
  assert.equal((await panel.innerText()).match(/ORD-1048/g)?.length,1);
  await page.getByLabel('Search serial number').fill('SN-01005');
  await page.getByRole('button',{name:'Search',exact:true}).click();
  assert.match(await page.locator('[data-sn-result]').innerText(),/BATCH-1048-02/);
  assert.equal((await panel.innerText()).match(/ORD-1048/g)?.length,1);
  await page.getByLabel('Search serial number').fill('SN-02401');
  await page.getByRole('button',{name:'Search',exact:true}).click();
  assert.match(await page.getByRole('alert').innerText(),/this order/i);
  assert.doesNotMatch(await panel.innerText(),/BOX-|ORD-1047/i);
  await page.goto(start+'magnets/batches/BATCH-1048-02?tab=Cards');
  const search=page.getByRole('textbox',{name:/Search cards/});
  for(const id of ['BOX-1048-02','BATCH-1048-02']) {
    await search.fill(id);
    assert.equal(await page.getByRole('button',{name:'CARD-01001',exact:true}).count(),1);
  }
}));

test('campaign saves exact minute, validates a same-day range, uses one Banner image, pairs a survey with a coupon and previews the result',()=>check(async page=>{
  await page.goto(localOrigin+'/brand/magnets/campaigns/new');
  const main=page.locator('main');
  await main.getByLabel('Banner name',{exact:true}).fill('Midday tasting');
  assert.equal(await main.locator('input[type="datetime-local"]').count(),2);
  await main.getByLabel('Starts',{exact:true}).fill('2026-12-04T10:17');
  await main.getByLabel('Ends',{exact:true}).fill('2026-12-04T10:16');
  await main.getByRole('button',{name:'Next',exact:true}).click();
  assert.match(await main.getByRole('alert').innerText(),/after/i);
  await main.getByLabel('Ends',{exact:true}).fill('2026-12-04T18:43');
  await main.getByLabel('Priority',{exact:true}).selectOption('1');
  await main.getByRole('button',{name:'Next',exact:true}).click();
  await main.getByRole('button',{name:'Next',exact:true}).click();
  const experience=main.getByRole('region',{name:'Survey reward'});
  const target=await uploadBanner(page);
  await experience.getByLabel('Enable survey reward').check();
  await experience.getByLabel('Survey',{exact:true}).selectOption('SUR-001');
  await experience.getByLabel('Coupon',{exact:true}).selectOption('RWD-001');
  await main.getByRole('button',{name:'Next',exact:true}).click();
  assert.match(await main.innerText(),/10:17/);
  assert.match(await main.innerText(),/18:43/);
  const summary=main.getByRole('region',{name:'Banner review'});
  await summary.getByText('Find your morning brew',{exact:true}).waitFor();
  await summary.getByText(/^Morning ritual · 10% off$/).waitFor();
  assert.deepEqual((await reviewBanners(page)).filter(row=>row.alt==='Midday tasting').map(row=>row.targetUrl),[target]);
  if(process.env.CAMPAIGN_LIVE_PREVIEW==='1'){
    const iframe=reviewFrame(page);
    await page.getByText('Connected to the consumer dev server.',{exact:false}).waitFor({timeout:7000});
    const carousel=page.frameLocator('iframe[data-consumer-home]').getByRole('region',{name:'Campaign Banners'});
    await carousel.getByRole('img',{name:/Midday tasting/}).waitFor();
    assert.equal(await carousel.getByRole('link').getAttribute('href'),target);
    const size=await iframe.boundingBox();
    assert.ok(Math.abs(size.width/size.height-9/16)<0.02,`${size.width} × ${size.height}`);
  }
  await main.getByRole('button',{name:'Publish',exact:true}).click();
  await page.locator('dialog[open]').getByRole('button',{name:'Confirm publish',exact:true}).click();
  assert.ok((await main.innerText()).includes('Scheduled'));
  await page.reload();
  assert.match(await main.innerText(),/18:43/);
}));

test('audience attributes follow the channel and provider readiness; Amazon orders and serials are isolated',()=>check(async page=>{
  await page.goto(start+'magnets/campaigns/new');
  const read=()=>page.evaluate(()=>window.Hub.audienceAttributes().map(x=>x.key));
  const attrs=await read();
  assert.ok(attrs.includes('city') && attrs.includes('shopping_ingredient'));
  assert.ok(!attrs.includes('membership_tier'));
  await page.getByLabel('Banner name',{exact:true}).fill('Local brewing');
  await page.getByRole('button',{name:'Next',exact:true}).click();
  await page.getByLabel('Filter by',{exact:true}).selectOption('city');
  await page.getByLabel('Value',{exact:true}).selectOption('Austin');
  const count=await page.locator('.mx-pair-metric strong').first().innerText();
  assert.ok(Number(count.replaceAll(',',''))>0);
  await page.getByLabel('Sales channel',{exact:true}).selectOption('amazon');
  await page.waitForFunction(()=>window.Hub.channel()==='amazon');
  await page.goto(start+'orders');
  assert.match(await page.locator('main').innerText(),/AMZ-1048/);
  assert.doesNotMatch(await page.locator('main').innerText(),/ORD-1048/);
  const amazon=await read();
  assert.ok(amazon.includes('city') && !amazon.includes('klaviyo_opened_email') && !amazon.includes('membership_tier'));
  await page.goto(start+'magnets/batches');
  await page.getByLabel('Search batches or serial numbers').fill('SN-00001');
  assert.equal(await page.locator('main tbody tr').count(),0);
}));

test('order list shows saved totals; order detail retains purchase amount and delivery; card serial opens its fulfillment batch',()=>check(async page=>{
  await page.goto(start+'orders');
  const record=page.locator('tbody tr').filter({hasText:'ORD-1046'});
  assert.equal(await record.getByRole('cell',{name:'Processing',exact:true}).count(),1);
  assert.equal(await record.getByRole('cell',{name:'Not recorded',exact:true}).count(),1);
  const recordedTotal=page.locator('tbody tr').filter({hasText:'ORD-1048'});
  assert.equal(await recordedTotal.getByRole('cell',{name:'$5,760.00',exact:true}).count(),1);
  await record.getByRole('link',{name:'ORD-1046',exact:true}).click();
  assert.equal(await page.locator('[data-fulfillment-stage]').innerText(),'Awaiting Design Approval');
  assert.match(await page.locator('.order-items-table').innerText(),/\$2,080\.00/);
  assert.match(await page.locator('.order-delivery').innerText(),/18 Alder Street/);
  await page.goto(start+'magnets/batches/BATCH-1048-02?tab=Cards');
  await page.getByRole('textbox',{name:/Search cards/}).fill('sn-01005');
  const selected=page.getByRole('button',{name:'CARD-01005',exact:true});
  await selected.click();
  const boxLink=page.locator('dialog[open]').getByRole('link',{name:'BATCH-1048-02',exact:true});
  assert.equal(await page.locator('dialog[open] dt').filter({hasText:/^Batch$/}).count(),1);
  assert.doesNotMatch(await page.locator('dialog[open]').innerText(),/Experience batch|Fulfillment batch/);
  await boxLink.click();
  const box=page.locator('[data-box-id="BATCH-1048-02"]');
  assert.equal(await box.getByRole('button',{name:'Hide SN',includeHidden:true}).count(),1);
  assert.equal(await box.locator('[data-sn]').count(),800);
  assert.ok((await box.locator('[data-sn]').allTextContents()).includes('SN-01005'));
}));

test('the signed-in channel resolves the published winning campaign for the exact physical SN',()=>check(async page=>{
  await page.goto(start+'magnets/campaigns');
  const find=sn=>page.evaluate(sn=>window.Hub.winningCampaignForSn(sn)?.id??null,sn);
  assert.equal(await find(' sn-00001 '),'CMP-012');
  assert.equal(await find('SN-00002'),null);
  assert.equal(await find('AMZ-SN-00001'),null);
  assert.equal(await find('SN-doesnotexist'),null);
  const row=page.locator('tbody tr').filter({hasText:'CMP-012'});
  await row.getByRole('button',{name:'Pause',exact:true}).click();
  const confirm=page.locator('dialog[open]');
  if(await confirm.count())await confirm.getByRole('button',{name:/pause/i}).click();
  assert.equal(await find('SN-00001'),null);
}));

// Measure visible business text across two frames. A page heading or hidden table cell is insufficient.
function installPaintMeasure({dest,selector,expected}) {
  function measure(start) {
    window.magnetPaint=new Promise(resolve=>{
      let previous=false;
      function frame() {
        const elapsed=performance.now()-start;
        const correctRoute=location.pathname+location.search===dest;
        const node=correctRoute && [...document.querySelectorAll(selector)].find(e=>e.textContent.trim()===expected);
        let visible=false;
        if(node){
          const range=document.createRange();
          range.selectNodeContents(node);
          const runs=[...range.getClientRects()];
          visible=runs.length>0 && runs.every(r=>r.width>0 && r.height>0 && r.left>=0 && r.top>=0 && r.right<=innerWidth && r.bottom<=innerHeight &&
            [r.left+1,r.right-1].every(x=>node.contains(document.elementFromPoint(x,r.top+r.height/2))));
        }
        if(visible&&previous)return resolve(elapsed);
        if(elapsed>1500)return resolve(null);
        previous=visible;
        requestAnimationFrame(frame);
      }
      requestAnimationFrame(frame);
    });
  }
  if(location.pathname+location.search===dest)measure(0);
  document.addEventListener('click',event=>{
    const anchor=event.target.closest('a');
    if(anchor)measure(event.timeStamp);
  },true);
}

const localOrigin=process.env.BRAND_HUB_PREVIEW_URL||'http://127.0.0.1:4178';
test('Campaign and Brand identity Live Preview use the same consumer link',()=>check(async page=>{
  const campaigns=localOrigin+'/brand/magnets/campaigns';
  await page.goto(localOrigin+'/brand/settings/identity?channel=amazon',{waitUntil:'domcontentloaded'});
  const consumerUrl=await page.getByRole('link',{name:/Open consumer app/}).getAttribute('href');
  assert.equal(await page.locator('iframe[data-consumer-home]').getAttribute('src'),consumerUrl);
  const preview=page.frameLocator('iframe[data-consumer-home]');
  await preview.getByRole('link',{name:'Use Coupons',exact:true}).waitFor({timeout:6000});
  const savedCondition=page.getByRole('main').locator('dd').getByText('Coffee ritual is Morning brewer',{exact:true});
  async function painted(){
    return savedCondition.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
      const rect=el.getBoundingClientRect();
      resolve(rect.width>0&&rect.top>=0&&rect.bottom<=innerHeight?performance.now():Infinity);
    }))));
  }
  await page.goto(campaigns+'/CMP-012?channel=amazon',{waitUntil:'domcontentloaded'});
  assert.equal(await reviewFrame(page).getAttribute('src'),consumerUrl);
  const direct=await painted();
  await page.goto(campaigns+'?channel=amazon');
  await page.evaluate(()=>document.addEventListener('click',event=>{window.sharedPreviewClick=event.timeStamp},{once:true,capture:true}));
  await page.getByRole('main').getByRole('link',{name:'Morning ritual',exact:true}).click();
  const fromList=await painted()-await page.evaluate(()=>window.sharedPreviewClick);
  assert.ok([direct,fromList].every(value=>value>=0&&value<1000),[direct,fromList].join(' / ')+' ms');
  assert.equal(await reviewFrame(page).getAttribute('src'),consumerUrl);
  const featuredBanner=preview.getByRole('img',{name:'Daybreak blend',exact:true});
  await featuredBanner.waitFor({timeout:6000});
  const ratio=await featuredBanner.evaluate(img=>{
    const bounds=img.getBoundingClientRect();
    return bounds.width/bounds.height;
  });
  assert.ok(Math.abs(ratio-3/4)<0.01,'the consumer preview uses the same 3:4 Banner area');
  const recommendations=preview.locator('main.recommendation');
  await recommendations.getByRole('heading',{name:'More Mosh',exact:true}).waitFor();
  await recommendations.getByRole('region',{name:'Campaign Banners'}).waitFor();
  await recommendations.getByRole('img',{name:/MOSH bar/}).waitFor();
  await recommendations.getByRole('link',{name:/Buy it now/}).waitFor();
  await recommendations.getByRole('link',{name:'Use Coupons',exact:true}).waitFor();
  const parent=page.url();
  await reviewFrame(page).scrollIntoViewIfNeeded();
  await preview.getByRole('link',{name:'Community',exact:true}).click();
  await preview.locator('.bottom-nav-item[aria-current="page"][aria-label="Community"]').waitFor();
  assert.ok(page.frames().some(frame=>frame.url()===new URL('community',consumerUrl).href));
  assert.equal(page.url(),parent);
  console.log('Saved Amazon audience rule '+Math.round(direct)+' ms direct / '+Math.round(fromList)+' ms list click');
},1161));
test('Campaign Review embeds an interactive consumer preview and checks only when publishing',()=>check(async page=>{
  const campaigns=localOrigin+'/brand/magnets/campaigns';
  const main=page.getByRole('main');
  const savedCondition=main.locator('dd').getByText('Coffee ritual is Morning brewer',{exact:true});
  async function painted(field){
    return field.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
      const rect=el.getBoundingClientRect();
      resolve(rect.width>0&&rect.top>=0&&rect.bottom<=innerHeight?performance.now():Infinity);
    }))));
  }
  async function clicked(button,field){
    await page.evaluate(()=>document.addEventListener('click',event=>{window.reviewClicked=event.timeStamp},{once:true,capture:true}));
    await button.click();
    return await painted(field)-await page.evaluate(()=>window.reviewClicked);
  }
  await page.goto(campaigns+'/CMP-012?channel=amazon',{waitUntil:'domcontentloaded'});
  const direct=await painted(savedCondition);
  assert.equal(await main.getByRole('heading',{name:'Validation',exact:true}).count(),0);
  const preview=main.getByRole('region',{name:'Consumer experience preview'});
  const frame=preview.locator('iframe[data-consumer-home]');
  await frame.waitFor();
  assert.equal(await main.getByRole('heading',{name:'Experience summary',exact:true}).count(),0);
  assert.equal(await main.getByRole('button',{name:'Preview experience',exact:true}).count(),0);
  assert.equal(await preview.getByRole('link',{name:/Open consumer app/}).count(),0);
  await page.goto(campaigns+'?channel=amazon');
  const fromList=await clicked(main.getByRole('link',{name:'Morning ritual',exact:true}),savedCondition);
  await page.goto(campaigns+'/new?channel=amazon');
  await main.getByLabel('Banner name',{exact:true}).fill('Review preview');
  await main.getByLabel('Priority',{exact:true}).selectOption('1');
  await main.getByRole('button',{name:'Next',exact:true}).click();
  await main.getByRole('button',{name:'Next',exact:true}).click();
  await uploadBanner(page);
  const reviewButton=main.getByRole('button',{name:'Next',exact:true});
  const estimate=main.locator('dd').getByText(/^\d[\d,]* \/ \d[\d,]*$/);
  const reviewAt=await clicked(reviewButton,estimate);
  assert.ok([direct,fromList,reviewAt].every(value=>value>=0&&value<1000),[direct,fromList,reviewAt].join(' / ')+' ms');
  console.log('Amazon sample saved condition '+Math.round(direct)+' ms direct / '+Math.round(fromList)+' ms list click; matched audience '+Math.round(reviewAt)+' ms Review click');
  const url=page.url();
  const card=preview.getByLabel('Preview card',{exact:true});
  const matching=await card.inputValue();
  const different=await card.locator('option').last().getAttribute('value');
  assert.notEqual(different,matching);
  const banners=async()=>JSON.parse(await frame.getAttribute('data-campaign-banners'));
  assert.equal((await banners())[0].alt,'Review preview');
  await card.selectOption(different);
  assert.equal(await card.inputValue(),different);
  await card.selectOption(matching);
  assert.equal((await banners())[0].alt,'Review preview');
  if(process.env.CAMPAIGN_LIVE_PREVIEW==='1'){
    const carousel=preview.frameLocator('iframe').getByRole('region',{name:'Campaign Banners'});
    await carousel.getByRole('img',{name:'Review preview',exact:true}).waitFor({timeout:6000});
    await carousel.getByRole('button',{name:'Show Banner 2',exact:true}).click();
    await carousel.getByRole('img',{name:'Daybreak blend',exact:true}).waitFor();
    await carousel.getByRole('button',{name:'Show Banner 1',exact:true}).click();
    await carousel.getByRole('img',{name:'Review preview',exact:true}).waitFor();
  }
  assert.equal(page.url(),url);
  await main.getByRole('button',{name:'Publish',exact:true}).click();
  await page.getByRole('dialog',{name:'Publish Banner?'}).waitFor();
},1161));
test('Campaign Banner wizard keeps a saved product and confirmed Creative across steps',()=>check(async page=>{
  const name='Creative round trip';
  const main=page.getByRole('main');
  const next=main.getByRole('button',{name:'Next',exact:true});
  const creative=main.getByRole('button',{name:'03 Creative',exact:true});
  const product=main.getByRole('combobox',{name:'Product',exact:true});
  await page.goto(localOrigin+'/brand/magnets/campaigns/new?channel=amazon');
  await main.getByLabel('Banner name',{exact:true}).fill(name);
  await next.click();
  await next.click();
  assert.equal(await creative.getAttribute('aria-current'),'step');
  assert.equal(await next.isDisabled(),true);
  const target=await uploadBanner(page);
  const productId=await product.inputValue();
  await main.getByRole('button',{name:'Save draft',exact:true}).click();
  await page.waitForURL(/\/CMP-\d+/);
  await page.reload();
  await creative.click();
  await main.getByRole('img',{name,exact:true}).waitFor();
  assert.equal(await product.inputValue(),productId);
  await next.click();
  assert.equal((await reviewBanners(page)).find(row=>row.name===name).targetUrl,target);
},1161));
test('Campaign Audience shows the selected attribute source beside its filter',()=>check(async page=>{
  const campaigns=localOrigin+'/brand/magnets/campaigns';
  const main=page.getByRole('main');
  const rule=main.locator('dd').getByText('Coffee ritual is Morning brewer',{exact:true});
  async function visibleAt(field) {
    await field.waitFor();
    return field.evaluate(node=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
      const rect=node.getBoundingClientRect();
      resolve(rect.width>0&&rect.top>=0&&rect.bottom<=innerHeight?performance.now():Infinity);
    }))));
  }
  async function markClick(){
    await page.evaluate(()=>document.addEventListener('click',event=>{window.audienceClick=event.timeStamp},{once:true,capture:true}));
  }
  const lastClick=()=>page.evaluate(()=>window.audienceClick);
  await page.goto(campaigns+'/CMP-012?channel=amazon',{waitUntil:'domcontentloaded'});
  const direct=await visibleAt(rule);
  await page.goto(campaigns+'?channel=amazon');
  await markClick();
  await main.getByRole('link',{name:'Morning ritual',exact:true}).click();
  const fromList=await visibleAt(rule)-await lastClick();
  await (await revealAction(main,'button','Edit')).click();
  await markClick();
  await main.getByRole('button',{name:'02 Audience',exact:true}).click();
  assert.equal(await main.getByRole('heading',{name:'Available data sources',exact:true}).count(),0);
  const source=main.locator('.mx-condition').getByText('Hommio behavioral data',{exact:true});
  const estimate=main.locator('.mx-pair-metric strong').first();
  const audienceAt=Math.max(await visibleAt(source),await visibleAt(estimate))-await lastClick();
  assert.equal(await main.getByRole('heading',{name:'Estimated audience',exact:true}).count(),1);
  assert.ok(Number((await estimate.innerText()).replaceAll(',',''))>0);
  assert.ok([direct,fromList,audienceAt].every(value=>value>=0&&value<1000),[direct,fromList,audienceAt].join(' / ')+' ms');
  console.log('Amazon sample campaign rule '+Math.round(direct)+' ms direct / '+Math.round(fromList)+' ms list click; source and estimate '+Math.round(audienceAt)+' ms Audience click');
  await page.goto(campaigns+'/new?channel=dtc');
  await page.evaluate(()=>Hub.set('integration-klaviyo',true));
  await main.getByLabel('Banner name',{exact:true}).fill('Local brewing');
  await main.getByRole('button',{name:'Next',exact:true}).click();
  await main.getByLabel('Filter by',{exact:true}).selectOption('engagement');
  await main.locator('.mx-condition').getByText('Klaviyo',{exact:true}).waitFor();
  assert.equal(await source.count(),0);
  assert.equal(await main.getByLabel('Value',{exact:true}).inputValue(),'Subscriber');
},1161));
test('Campaign Banner publishes a single confirmed 3:4 upload',()=>check(async page=>{
  const name='Seasonal Banner';
  await page.goto(localOrigin+'/brand/magnets/campaigns/new?channel=amazon');
  await page.getByLabel('Banner name',{exact:true}).fill(name);
  const next=page.getByRole('button',{name:'Next',exact:true});
  await next.click();
  await next.click();
  await uploadBanner(page);
  const preview=page.getByRole('img',{name,exact:true});
  assert.equal(await preview.evaluate(async image=>{await image.decode();return image.naturalWidth/image.naturalHeight;}),3/4);
  const imageUrl=await preview.getAttribute('src');
  await next.click();
  await page.getByRole('button',{name:'Publish',exact:true}).click();
  await page.getByRole('button',{name:'Confirm publish',exact:true}).click();
  assert.deepEqual((await reviewBanners(page)).filter(row=>row.name===name).map(row=>row.imageUrl),[imageUrl]);
}));
test('Campaign draft previews one Banner and one complete survey reward',()=>check(async page=>{
  await page.goto(localOrigin+'/brand/magnets/campaigns/new');
  await page.getByLabel('Banner name',{exact:true}).fill('Tasting reward');
  await page.getByRole('button',{name:'Next',exact:true}).click();
  await page.getByRole('button',{name:'Next',exact:true}).click();
  const experience=page.getByRole('region',{name:'Survey reward'});
  await experience.getByRole('heading',{name:'Survey reward',exact:true}).waitFor();
  await uploadBanner(page);
  const banner=page.getByRole('img',{name:'Tasting reward',exact:true});
  assert.equal(await banner.count(),1);
  assert.ok((await banner.getAttribute('src')).startsWith('data:image/jpeg'));
  await page.getByRole('button',{name:'03 Creative',exact:true}).click();
  await experience.getByLabel('Enable survey reward').check();
  await experience.getByLabel('Survey',{exact:true}).selectOption('SUR-001');
  await page.getByRole('button',{name:'Next',exact:true}).click();
  await page.getByRole('button',{name:'Publish',exact:true}).click();
  await page.getByRole('dialog').getByText(/choose both a survey and an available coupon/i).waitFor();
  await page.getByRole('button',{name:'Back to edit',exact:true}).last().click();
  await page.getByRole('button',{name:'03 Creative',exact:true}).click();
  await experience.getByLabel('Coupon',{exact:true}).selectOption('RWD-001');
  await page.getByRole('button',{name:'Save draft',exact:true}).click();
  await page.reload();
  await page.getByRole('button',{name:'03 Creative',exact:true}).click();
  assert.ok(await page.getByRole('combobox',{name:'Product',exact:true}).inputValue());
  assert.equal(await experience.getByLabel('Survey',{exact:true}).inputValue(),'SUR-001');
  assert.equal(await experience.getByLabel('Coupon',{exact:true}).inputValue(),'RWD-001');
}));
for(const width of [1161,390]){
  test('campaign Experience shows the saved legacy Banner at '+width+'px',()=>check(async page=>{
    const campaigns=localOrigin+'/brand/magnets/campaigns';
    const main=page.getByRole('main');
    const name=main.getByRole('heading',{name:'Morning ritual',exact:true});
    async function painted(field){
      return field.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
        const rect=el.getBoundingClientRect();
        resolve(rect.width>0 && rect.top>=0 && rect.bottom<=innerHeight?performance.now():Infinity);
      }))));
    }
    async function startClick(){
      await page.evaluate(()=>document.addEventListener('click',event=>{
        window.campaignClickedAt=event.timeStamp;
      },{once:true,capture:true}));
    }
    const clickedField=async field=>await painted(field)-await page.evaluate(()=>window.campaignClickedAt);
    await page.goto(campaigns+'/CMP-012',{waitUntil:'domcontentloaded'});
    const direct=await painted(name);
    await page.goto(campaigns);
    await startClick();
    await main.getByRole('link',{name:'Morning ritual',exact:true}).click();
    const clicked=await clickedField(name);
    await (await revealAction(main,'button','Edit')).click();
    await startClick();
    await main.getByRole('button',{name:'03 Creative',exact:true}).click();
    const product=await clickedField(main.getByRole('img',{name:'Daybreak blend',exact:true}));
    assert.ok([direct,clicked,product].every(ms=>ms>=0&&ms<1000),[direct,clicked,product].join(' / ')+' ms');
    console.log(`${width}px Morning ritual ${Math.round(direct)} ms direct / ${Math.round(clicked)} ms list click; Daybreak blend ${Math.round(product)} ms Experience click`);
  },width));
}
for(const width of [1440,390]){
  test('direct and clicked nonempty order batch, directory and campaign fields paint within one second at '+width+'px',async t=>{
    const paths=[
      {dest:'/brand/magnets/batches/configure?batch=BATCH-1048-01&batch=BATCH-1048-02&order=ORD-1048',from:'/brand/magnets/batches?order=ORD-1048',selector:'[data-config-batch]',expected:'BATCH-1048-01',link:'a[href*="/batches/configure?"]',choose:true},
      {dest:'/brand/magnets/batches/BATCH-1048-01',from:'/brand/magnets/batches',selector:'.mx-dl dd',expected:'BATCH-1048-01',link:'main a[data-path$="/BATCH-1048-01"]'},
      {dest:'/brand/magnets/batches?order=ORD-1048&batch=BATCH-1048-01',from:'/brand/magnets/batches',selector:'.mx-box-line strong',expected:'BATCH-1048-01',link:'a[href*="order=ORD-1048"]'},
      {dest:'/brand/magnets/batches',from:'/brand/magnets/batches?order=ORD-1048',selector:'main tbody .mx-textlink',expected:'BATCH-1048-01',link:'#sidebar nav a[href$="/magnets/batches"]'},
      {dest:'/brand/magnets/campaigns',from:'/brand/magnets/campaigns/CMP-012',selector:'.mx-chip',expected:'Morning brewer',link:'#sidebar nav a[href$="/magnets/campaigns"]'},
      {dest:'/brand/magnets/campaigns/CMP-012',from:'/brand/magnets/campaigns',selector:'main dd',expected:'Coffee ritual is Morning brewer',link:'main a[data-path$="/CMP-012"]'},
    ];
    for(const row of paths){
      for(const mode of ['Direct','Click']){
        const context=await browser.newContext({viewport:{width,height:width===390?844:950}});
        try {
          await context.addInitScript(installPaintMeasure,row);
          const page=await context.newPage();
          await page.goto(localOrigin+(mode==='Direct'?row.dest:row.from));
          if(mode==='Click'){
            if(row.choose){
              for(const id of ['BATCH-1048-01','BATCH-1048-02']) await page.getByLabel('Select '+id,{exact:true}).check();
            }
            const target=page.locator(row.link).first();
            if(row.link.startsWith('#sidebar ') && width===390) await page.getByRole('button',{name:'Open navigation'}).click();
            await target.click();
          }
          await page.waitForURL(localOrigin+row.dest);
          const elapsed=await page.evaluate(()=>window.magnetPaint);
          assert.ok(Number.isFinite(elapsed)&&elapsed<1000,mode+' '+row.expected+' '+elapsed+'ms');
          t.diagnostic(mode+' '+row.dest+' '+row.expected+' '+Math.round(elapsed)+' ms');
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        } finally {await context.close()}
      }
    }
  });
}

test('scheduled campaigns can choose a future survey coupon valid on the effective day',()=>check(async page=>{
  await page.goto(start+'magnets/campaigns/new');
  await page.evaluate(()=>{
    const H=window.Hub,base=H.resources('rewards')[0];
    H.set('resource-rewards',[
      {...base,id:'MIDWINTER',name:'Midwinter brew offer',starts:'2026-12-15',expires:'2026-12-21'},
      {...base,id:'THISWEEK',name:'This week only',starts:'2026-12-01',expires:'2026-12-06'}
    ]);
  });
  await page.getByLabel('Banner name',{exact:true}).fill('Midwinter');
  await page.getByLabel('Starts',{exact:true}).fill('2026-12-16T09:30');
  await page.getByLabel('Ends',{exact:true}).fill('2026-12-17T10:15');
  await page.getByRole('button',{name:'Next',exact:true}).click();
  await page.getByRole('button',{name:'Next',exact:true}).click();
  await page.getByLabel('Enable survey reward').check();
  await page.getByLabel('Survey',{exact:true}).selectOption('SUR-001');
  const coupons=page.getByLabel('Coupon',{exact:true});
  assert.equal(await coupons.locator('option[value="MIDWINTER"]').count(),1);
  assert.equal(await coupons.locator('option[value="THISWEEK"]').count(),0);
  await coupons.selectOption('MIDWINTER');
  await uploadBanner(page);
  await page.getByRole('button',{name:'03 Creative',exact:true}).click();
  await page.getByRole('button',{name:'Next',exact:true}).click();
  await page.getByRole('button',{name:'Publish',exact:true}).click();
  await page.getByRole('button',{name:'Confirm publish',exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>Hub.campaignOffers('coupon').map(x=>x.id)),['THISWEEK']);
}));

test('equal-priority household campaigns sharing a date compete only while their minute ranges overlap',()=>check(async page=>{
  await page.goto(start+'magnets/campaigns');
  await page.getByRole('link',{name:'Morning ritual',exact:true}).click();
  await (await revealAction(page,'button','Edit')).click();
  assert.equal(await page.getByLabel('Starts',{exact:true}).inputValue(),'2026-11-20T00:00');
  assert.equal(await page.getByLabel('Ends',{exact:true}).inputValue(),'2026-12-31T23:59');
  await page.getByLabel('Starts',{exact:true}).fill('2026-12-08T08:00');
  await page.getByLabel('Ends',{exact:true}).fill('2026-12-08T09:00');
  await page.getByRole('button',{name:'Next',exact:true}).click();
  await page.getByRole('button',{name:'Next',exact:true}).click();
  await uploadBanner(page);
  await page.getByRole('button',{name:'Next',exact:true}).click();
  await page.getByRole('button',{name:'Publish',exact:true}).click();
  await page.getByRole('button',{name:'Confirm publish',exact:true}).click();
  await page.goto(start+'magnets/campaigns/new');
  await page.getByLabel('Banner name',{exact:true}).fill('Second morning');
  await page.getByLabel('Starts',{exact:true}).fill('2026-12-08T09:01');
  await page.getByLabel('Ends',{exact:true}).fill('2026-12-08T11:00');
  await page.getByLabel('Priority',{exact:true}).selectOption('2');
  async function review(first=false){
    await page.getByRole('button',{name:'Next',exact:true}).click();
    await page.getByRole('button',{name:'Next',exact:true}).click();
    if(first){
      await uploadBanner(page);
    }
    await page.getByRole('button',{name:'03 Creative',exact:true}).click();
    await page.getByRole('button',{name:'Next',exact:true}).click();
  }
  await review(true);
  await page.getByRole('button',{name:'Publish',exact:true}).click();
  await page.getByRole('button',{name:'Confirm publish',exact:true}).waitFor();
  await page.getByRole('dialog').getByRole('button',{name:'Back to edit',exact:true}).click();
  await page.getByRole('main').getByRole('button',{name:'01 Basic Information',exact:true}).click();
  await page.getByLabel('Starts',{exact:true}).fill('2026-12-08T09:00');
  await review();
  await page.getByRole('button',{name:'Publish',exact:true}).click();
  await page.getByRole('dialog').getByText(/Equal priority with Morning ritual/).waitFor();
}));

test('Amazon campaign phones can choose a Banner image and pair a survey with a channel coupon',()=>check(async page=>{
  await page.goto(start+'magnets/campaigns');
  await page.getByLabel('Sales channel',{exact:true}).selectOption('amazon');
  await page.waitForFunction(()=>window.Hub.channel()==='amazon');
  await page.goto(start+'magnets/campaigns/new');
  await page.getByLabel('Banner name',{exact:true}).fill('Refill');
  await page.getByRole('button',{name:'Next',exact:true}).click();
  await page.getByRole('button',{name:'Next',exact:true}).click();
  await uploadBanner(page);
  await page.getByRole('button',{name:'03 Creative',exact:true}).click();
  await page.getByLabel('Enable survey reward').check();
  await page.getByLabel('Survey',{exact:true}).selectOption('SUR-001');
  const coupons=page.getByLabel('Coupon',{exact:true});
  assert.equal(await coupons.locator('option[value="RWD-001"]').count(),0);
  await coupons.selectOption('AMZ-COUPON-01');
  await page.getByRole('button',{name:'Next',exact:true}).click();
  await page.getByRole('region',{name:'Banner review'}).getByText('Daybreak refill coupon',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Publish',exact:true}).click();
  await page.getByRole('button',{name:'Confirm publish',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
},390));

const bulkStart=process.env.BRAND_HUB_PREVIEW_URL ? new URL('/brand/',localOrigin).href : start;

test('bulk configuration edits only chosen fields on the selected batches and survives reopening',()=>check(async page=>{
  const ids=['BATCH-1048-01','BATCH-1047-01','BATCH-1048-03'];
  const [first,second,other]=ids;
  await page.goto(bulkStart+'magnets/batches');
  const drafts=()=>page.evaluate(ids=>ids.map(id=>window.Hub.get('mx.batchdraft.'+id,null)),ids);
  await page.evaluate(id=>window.Hub.set('mx.batchdraft.'+id,{screen:'Local message',utility:'existing-survey'}),second);
  const query=new URLSearchParams([['batch',first],['batch',second]]);
  const open=()=>page.goto(bulkStart+'magnets/batches/configure?'+query);
  const main=page.getByRole('main');
  await open();
  await main.getByRole('heading',{name:'Batch configuration',exact:true}).waitFor();
  assert.equal(await page.getByRole('dialog').count(),0);
  const editorUrl=page.url();
  assert.ok(editorUrl.includes('/magnets/batches/configure?'));
  await page.reload();
  const header=main.getByRole('table',{name:'Batch information'});
  const headerRows=header.locator('tbody tr');
  assert.equal(await headerRows.count(),2);
  assert.match(await headerRows.nth(0).innerText(),/BATCH-1048-01[\s\S]*Daily ritual magnet[\s\S]*ORD-1048[\s\S]*1,000/);
  assert.match(await headerRows.nth(1).innerText(),/BATCH-1047-01[\s\S]*Brew guide magnet[\s\S]*ORD-1047[\s\S]*1,000/);
  assert.equal(await main.getByRole('heading',{name:'Default experience',exact:true}).count(),1);
  assert.match(await main.innerText(),new RegExp(first));
  assert.match(await main.innerText(),new RegExp(second));
  assert.equal(await main.getByLabel('Headline',{exact:true}).getAttribute('placeholder'),'Multiple values');
  await main.getByLabel('Headline',{exact:true}).fill('Shared welcome');
  assert.equal(await main.getByLabel('First Screen',{exact:true}).isChecked(),true);
  await main.getByRole('link',{name:'Cancel',exact:true}).click();
  assert.deepEqual(await drafts(),[null,{screen:'Local message',utility:'existing-survey'},null]);
  await open();
  await main.getByLabel('First Screen',{exact:true}).check();
  await (await revealAction(main,'button','Save drafts')).click();
  assert.equal(await main.getByRole('alert').isVisible(),true);
  await main.getByLabel('Headline',{exact:true}).fill('Shared welcome');
  await main.locator('.mx-exp-row').filter({hasText:'Product Recommendation'}).getByRole('button',{name:'Choose resource'}).click();
  const productChoice=page.getByRole('dialog').locator('.res-choice').first();
  const product=await productChoice.getAttribute('data-id');
  await productChoice.click();
  assert.equal(await main.getByLabel('Product Recommendation',{exact:true}).isChecked(),true);
  await (await revealAction(main,'button','Save drafts')).click();
  await main.getByRole('heading',{name:'Batches',exact:true}).waitFor();
  await page.reload();
  const [a,b,c]=await drafts();
  assert.equal(a.screen,'Shared welcome');assert.equal(a.product,product);
  assert.deepEqual(b,{screen:'Shared welcome',utility:'existing-survey',product});
  assert.equal(c,null);
  await page.goto(bulkStart+'magnets/batches/'+second+'?tab=Experience&edit=1');
  assert.equal(await main.getByLabel('Headline',{exact:true}).inputValue(),'Shared welcome');
  await page.goto(bulkStart+'magnets/batches?order=ORD-1048');
  await page.getByLabel('Select all visible batches').check();
  await page.getByRole('link',{name:'Configure selected (3)'}).click();
  assert.doesNotMatch(await main.innerText(),new RegExp(second));
  assert.match(await main.innerText(),new RegExp(other));
  await main.getByRole('link',{name:'Cancel'}).click();
  await main.getByRole('heading',{name:'Order Batches',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
},390));

test('bulk publish confirms only the selected changes and keeps unrelated drafts, versions and channels separate',()=>check(async page=>{
  const ids=['BATCH-1048-01','BATCH-1048-02','BATCH-1048-03'];
  await page.goto(bulkStart+'magnets/batches?order=ORD-1048');
  for(const id of ids.slice(0,2)) await page.getByLabel('Select '+id,{exact:true}).check();
  await page.evaluate(id=>Hub.set('mx.batchdraft.'+id,{screen:'Old draft',utility:'My unpublished survey'}),ids[0]);
  await page.getByRole('link',{name:'Configure selected (2)'}).click();
  const modal=page.getByRole('dialog');
  const main=page.getByRole('main');
  await main.getByLabel('First Screen',{exact:true}).check();
  await main.getByLabel('Headline').fill('Welcome both boxes');
  await (await revealAction(main,'button','Review and publish')).click();
  await modal.getByRole('button',{name:'Back to edit'}).click();
  assert.equal(await main.getByLabel('Headline').inputValue(),'Welcome both boxes');
  await (await revealAction(main,'button','Review and publish')).click();
  assert.match(await modal.innerText(),/1,800 cards/);
  assert.match(await modal.innerText(),/Welcome both boxes/);
  assert.doesNotMatch(await modal.innerText(),/My unpublished survey/);
  assert.equal(await page.evaluate(id=>Hub.get('mx.batch.'+id,null),ids[0]),null);
  await modal.getByRole('button',{name:'Confirm publish'}).click();
  await modal.waitFor({state:'hidden'});
  await page.reload();
  const getStates=()=>page.evaluate(ids=>ids.map(id=>({published:Hub.get('mx.batch.'+id,null),draft:Hub.get('mx.batchdraft.'+id,null)})),ids);
  const [a,b,c]=await getStates();
  for(const state of [a,b]){
    assert.equal(state.published.v,3);
    assert.equal(state.published.values.screen,'Welcome both boxes');
    assert.equal(state.published.history[1].v,2);
    assert.notEqual(state.published.values.utility,'My unpublished survey');
  }
  assert.equal(a.draft.utility,'My unpublished survey');
  assert.equal(a.draft.screen,'Welcome both boxes');
  assert.equal(b.draft,null);assert.deepEqual(c,{published:null,draft:null});
  await page.getByLabel('Sales channel').selectOption('amazon');
  await page.waitForFunction(()=>Hub.channel()==='amazon');
  assert.ok((await getStates()).every(state=>!state.published&&!state.draft));
}));
