const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { chromium } = require('playwright');

const origin = 'http://127.0.0.1:4180';
const path = '/brand/settings/preview';
const initialTitle = 'Published summer offer';
const secondTitle = 'Pantry member offer';
const draftTitle = 'Summer draft offer';

async function openPreview(browser, viewport, failures = {}) {
  const page = await browser.newPage({ viewport });
  page.setDefaultTimeout(3500);
  const shell = readFileSync(join(__dirname, '../../docs/design/brand-hub-v1.1/index.html'), 'utf8').replace('<head>',
    '<head><base href="/brand-ui-assets/"><meta name="hommio-consumer-origin" content="' + (failures.consumer||origin) + '">');
  await page.route(url => url.origin === origin && url.pathname.startsWith('/brand/'), route =>
    route.request().resourceType() === 'document' ? route.fulfill({ contentType: 'text/html', body: shell }) : route.continue());
  await page.route('**/api/auth/me?*', route => route.fulfill({ json: { customer: { id: 826, nickname: 'Preview QA' } } }));
  await page.route('**/for-you-preview.html', route => route.fulfill({ contentType: 'text/html', body: `
    <!doctype html><main><h1></h1></main><script>
    const notify=(type,session)=>parent.postMessage({type,session},location.origin);
    addEventListener('message',event=>{
      if(event.data.type==='hommio-for-you-hello')notify('hommio-for-you-ready');
      if(event.data.type!=='hommio-for-you-show')return;
      document.querySelector('h1').textContent=event.data.home.banners[event.data.index]?.title||'';
      requestAnimationFrame(()=>notify('hommio-for-you-painted',event.data.session));
    });
    notify('hommio-for-you-ready');
    </script>` }));
  await page.route('**/api/admin/profile-preview/options?*', async route => {
    await failures.pendingOptions;
    if (failures.options) return route.fulfill({ status: 503, json: { error: 'Could not read profile options.' } });
    return route.fulfill({ json: {
      batches: [{ id: 'batch-1', label: 'DTC summer shipment' }],
      filters: [{ key: 'purchase_intent', label: 'Purchase intent', options: [{ value: 'High', label: 'High' }] }],
      drafts: [{ id: 'draft-1', name: 'Summer draft', updated_at: '2026-12-06T10:00:00Z', startsAt: '2090-12-07T10:00:00Z', endsAt:'2090-12-08T10:00:00Z', groups:[{name:'Shipment audience',type:'custom',cardScope:'batches',batchIds:['batch-1'],filters:[],exclusions:[]}] }],
      publishedGroups: { published: [{ name: 'Pantry members', type: 'custom', cardScope: 'batches', batchIds: ['batch-1'], filters: [] }] },
    } });
  });
  await page.route('**/api/admin/component-preview/quikr-card?*',route=>failures.scene
    ? route.fulfill({status:503,json:{error:'Unavailable'}})
    : route.fulfill({json:{sn:'QTEST-LAYOUT'}}));
  await page.route('**/p/QTEST-LAYOUT',route=>route.fulfill({contentType:'text/html',body:'<h1>'+initialTitle+'</h1>'}));
  const requests = [];
  const view = (titles, draft = false) => ({
    home: { banners: titles.map(title => ({ title })) },
    placements: [
      ...titles.map((campaign, index) => ({ position: index + 1, campaignId: 'banner-' + index, campaign,
        priority: index + 1, audience: 'All cards', draft })),
      { campaign: 'Excluded banner', reason: 'Audience conditions do not match' },
      { campaign: 'Sixth banner', position: 6 },
    ],
  });
  await page.route(url => url.pathname === '/api/admin/profile-preview', route => {
    if (failures.scene) return route.fulfill({ status: 503, json: { error: 'For You is temporarily unavailable.' } });
    const body = route.request().method() === 'POST' ? route.request().postDataJSON() : {};
    requests.push(body);
    return route.fulfill({ json: { session: 'PREVIEW-HUB-'+crypto.randomUUID().toUpperCase(), at: new Date().toISOString(), expiresAt: Date.now() + 300000,
      published: view(body.box ? [secondTitle] : [initialTitle, secondTitle]), projected: body.draft ? view([draftTitle], true) : null,
      surveys: [{ id:'eligible', title:'Available survey' }, { id:'excluded', title:'Excluded survey', reason:'Audience conditions do not match' }] } });
  });
  return { page, requests };
}

test('Preview uses common controls and keeps the phone and results usable across desktop widths', async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const { page } = await openPreview(browser, { width: 1440, height: 900 });
    await page.goto(origin + path);
    const root = page.locator('[data-preview-root]');
    const frame = page.frameLocator('iframe[title="Consumer For You"]');
    const first = frame.getByRole('heading', { name: initialTitle, exact: true });
    const visibleAt = async () => {
      await first.waitFor();
      await root.locator('[data-preview-status]').waitFor({ state: 'hidden' });
      return page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(performance.now()))));
    };
    const direct = await visibleAt();
    await page.goto(origin + '/brand/settings/identity');
    const nav = page.locator('#sidebar').getByRole('link', { name: 'Preview', exact: true });
    await nav.evaluate(el => el.addEventListener('click', () => performance.mark('preview-sidebar'), { once: true }));
    await nav.click();
    const sidebar = await visibleAt() - await page.evaluate(() => performance.getEntriesByName('preview-sidebar')[0].startTime);
    assert.ok(direct < 1000 && sidebar < 1000, `First banner drawn in ${direct}/${sidebar} ms`);
    console.log(`Fixture banner direct/sidebar ${Math.round(direct)}/${Math.round(sidebar)} ms`);
    await root.getByRole('heading', { name: 'Consumer’s View', exact: true }).waitFor();
    for (const label of ['Banner order', 'Earn surveys', 'Simulated profile · No personal coupons']) {
      assert.equal(await root.getByText(label, { exact: true }).count(), 0, label);
    }
    assert.ok(await root.getByLabel('Audience', { exact: true }).evaluate(control => control.closest('label').classList.contains('field')));
    const draft = root.getByRole('combobox', { name: 'Banner Draft', exact: true });
    assert.equal(await draft.count(), 0, 'Settings Preview hides Banner Draft even when drafts exist');
    assert.equal(await root.getByLabel('Preview channel', { exact: true }).count(),0);
    for (const [width, zoom, height = 900] of [[809, 1], [1024, 1], [1130, 1, 749], [1280, 1], [1440, 1], [1920, 1], [2560, 1], [1150, 1.5], [809, 1.5], [690, 1]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(scale => { document.documentElement.style.zoom = scale; }, zoom);
      await root.getByRole('region', { name: 'Audience scope', exact: true }).waitFor();
      const layout = await root.evaluate((el, zoom) => {
        const box = selector => el.querySelector(selector).getBoundingClientRect();
        const profile = box('.pp-profile'), preview = box('.pp-result');
        const frame = box('iframe'), stage = box('.pp-stage'), title = box('#pp-result-title');
        const profileTitle = box('#pp-profile-title');
        const form = ['[data-pp="audience"]', '[data-pp-scope]'].map(box);
        return { overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          phoneFits: frame.left >= stage.left && frame.right <= stage.right,
          phoneRatio: frame.width / frame.height,
          profileBeside: preview.left >= profile.right, profileAbove: preview.top >= profile.bottom,
          phoneCentered: Math.abs(frame.left + frame.right - stage.left - stage.right) <= 2,
          headersAligned: Math.abs(box('.pp-profile .panel-head').bottom - box('.pp-result .panel-head').bottom) <= 1,
          titleTop: (profileTitle.top - profile.top) / zoom,
          leftInsets: [profileTitle, ...form].map(rect => (rect.left - profile.left) / zoom),
          rightInsets: form.map(rect => (profile.right - rect.right) / zoom),
          bottomInset: (profile.bottom - form.at(-1).bottom) / zoom,
          titleOffset: Math.abs((title.left + title.right - frame.left - frame.right) / 2) };
      }, zoom);
      const view = `${width}px ${zoom}x`;
      for (const inset of [...layout.leftInsets, ...layout.rightInsets]) {
        assert.ok(inset >= 15.5 && inset <= 24.5, `${view} profile inset ${inset}px`);
        assert.ok(Math.abs(inset - layout.leftInsets[0]) <= .5, `${view} profile content must share an inset`);
      }
      assert.ok(layout.titleTop >= 15.5 && layout.bottomInset >= 15.5, `${view} profile needs top and bottom padding`);
      assert.equal(layout.overflow, false, `${width}px ${zoom}x page width`);
      assert.equal(layout.phoneFits, true, `${width}px ${zoom}x phone frame`);
      assert.ok(Math.abs(layout.phoneRatio - 9 / 19.5) <= .005, `${view} phone ratio ${layout.phoneRatio} should be 9:19.5`);
      if (width === 1440) assert.ok(layout.profileBeside && layout.headersAligned);
      if (width === 809 && zoom === 1.5) assert.ok(layout.profileAbove, `${view} uses a single column`);
      assert.ok(layout.phoneCentered);
      assert.ok(layout.titleOffset <= 1, `${width}px ${zoom}x title is off the phone's center by ${layout.titleOffset}px`);
    }
    await page.evaluate(() => { document.documentElement.style.zoom = 1; });
    const phone = root.locator('.pp-phone');
    await page.setViewportSize({ width: 1130, height: 1000 });
    const tallWindowWidth = (await phone.boundingBox()).width;
    await page.setViewportSize({ width: 1130, height: 749 });
    assert.ok(Math.abs((await phone.boundingBox()).width - tallWindowWidth) <= 1, 'Short desktop windows retain the same phone width');
    const phoneBottom = await phone.evaluate(el => {
      el.scrollIntoView({ block: 'end', behavior: 'instant' });
      return el.getBoundingClientRect().bottom;
    });
    assert.ok(phoneBottom <= 750, 'The phone bottom is reachable by scrolling the workspace');
    await page.goto(origin + path + '?channel=amazon');
    await root.locator('[data-preview-status]').waitFor({ state: 'hidden' });
    await root.getByRole('heading', { name: 'Consumer’s View', exact: true }).waitFor();
    assert.equal(await draft.count(), 0, 'Amazon Settings Preview also hides Banner Draft');
    assert.equal(await root.getByRole('complementary', { name: 'Preview details' }).count(), 0);
  } finally { await browser.close(); }
});

test('Preview shows an editor snapshot and returns to published content from Settings', async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const { page, requests } = await openPreview(browser, { width: 1280, height: 900 });
    await page.goto(origin + '/brand/settings/identity');
    await page.evaluate(() => window.Hub.openProfilePreview({draft:{id:'draft-1',snapshot:{
      startsAt:'2090-12-07T10:00:00.000Z',endsAt:'2090-12-08T10:00:00.000Z',
      audienceGroups:[{name:'Shipment audience',type:'custom',cardScope:'batches',batchIds:['batch-1'],filters:[]}],
    }}}));
    const frame = page.frameLocator('iframe[title="Consumer For You"]');
    const draft = page.getByRole('combobox', { name: 'Banner Draft', exact: true });
    await frame.getByRole('heading', { name: draftTitle, exact: true }).waitFor();
    assert.equal(await draft.count(), 0);
    assert.equal(await page.getByRole('combobox', {name:'Audience',exact:true}).inputValue(),'0');
    assert.ok(await page.getByRole('region', {name:'Audience scope'}).getByText('DTC summer shipment',{exact:true}).isVisible());
    assert.ok(requests.some(request => request.box === 'batch-1' && request.draft?.snapshot));
    assert.ok(requests.some(request => request.at === '2090-12-07T10:00:00.000Z'));
    await page.locator('#sidebar').getByRole('link', { name: 'Preview', exact: true }).click();
    await frame.getByRole('heading', { name: initialTitle, exact: true }).waitFor();
  } finally { await browser.close(); }
});

test('Preview Audience keeps its normal style and focus while options load', async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const { promise: pendingOptions, resolve: finishOptions } = Promise.withResolvers();
  try {
    const { page } = await openPreview(browser, { width: 809, height: 900 }, { pendingOptions });
    await page.goto(origin + path);
    const audience = page.getByRole('combobox', { name: 'Audience', exact: true });
    const colors = () => audience.evaluate(el => {
      const { color, backgroundColor } = getComputedStyle(el);
      return [color, backgroundColor];
    });
    await audience.waitFor();
    assert.ok(await audience.isEnabled());
    assert.deepEqual(await audience.locator('option:checked').allTextContents(), ['All']);
    const whileLoading = await colors();
    await audience.focus();

    finishOptions();
    await audience.getByRole('option', { name: 'Pantry members', exact: true }).waitFor({ state: 'attached' });
    assert.deepEqual(await colors(), whileLoading);
    assert.ok(await audience.evaluate(el => document.activeElement === el));
    await audience.selectOption({label:'Pantry members'});
    await page.frameLocator('iframe[title="Consumer For You"]').getByRole('heading', { name: secondTitle, exact: true }).waitFor();
    await audience.selectOption('');
    await page.frameLocator('iframe[title="Consumer For You"]').getByRole('heading', { name: initialTitle, exact: true }).waitFor();
    assert.deepEqual(await colors(), whileLoading);
  } finally {
    finishOptions();
    await browser.close();
  }
});

test('Preview retries the scene and profile options independently', async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const failures = { scene: true, options: true };
    const { page } = await openPreview(browser, { width: 1024, height: 850 }, failures);
    await page.goto(origin + path);
    const status = page.locator('[data-preview-status]');
    const options = page.locator('[data-pp-options-error]');
    const audience = page.getByRole('combobox', { name: 'Audience', exact: true });
    await status.getByText('Couldn’t load the preview. Try again.', { exact: true }).waitFor();
    await options.filter({hasText:'Couldn’t load preview options. Try again.'}).waitFor();
    failures.scene = false;
    await status.getByRole('button', { name: 'Retry', exact: true }).click();
    await page.frameLocator('iframe[title="Consumer For You"]').getByRole('heading', { name: initialTitle, exact: true }).waitFor();
    await status.waitFor({ state: 'hidden' });
    assert.ok(await audience.isDisabled());
    failures.options = false;
    await options.getByRole('button', { name: 'Retry options', exact: true }).click();
    await options.waitFor({ state: 'hidden' });
    assert.ok(await audience.isEnabled());
  } finally { await browser.close(); }
});

for (const communityAvailable of [true,false]) test('Settings All opens the same consumer card with '+(communityAvailable?'five':'four')+' working DTC destinations', async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const consumer='http://127.0.0.1:5173';
    const {page} = await openPreview(browser,{width:1280,height:900},{consumer});
    const sn='QTEST-PREVIEW';
    await page.context().grantPermissions(['local-network-access'],{origin});
    await page.route('**/api/admin/component-preview/quikr-card?channel=dtc',route=>route.fulfill({json:{sn}}));
    await page.route('**/api/consumer/cards/'+sn+'**',route=>new URL(route.request().url()).pathname!=='/api/consumer/cards/'+sn ? route.fulfill({status:503,json:{error:'fixture has no content'}}) : route.fulfill({json:{
      sn,channel:'dtc',brand:'Preview QA',appearance:{},communityAvailable,shortcuts:[],products:[],banners:[]
    }}));
    await page.goto(origin+path);
    const nav=page.frameLocator('iframe').getByRole('navigation',{name:'Main navigation'});
    await nav.waitFor();
    await nav.getByRole('link',{name:'Coupons',exact:true}).waitFor();
    assert.equal(await page.getByRole('link',{name:'Open card in new tab'}).count(),0);
    const links=nav.getByRole('link');
    const paths=await links.evaluateAll(items=>items.map(a=>new URL(a.href).pathname));
    assert.deepEqual(paths,['','/shopping','/quikr',...(communityAvailable?['/community']:[]),'/coupons'].map(suffix=>'/p/'+sn+suffix));
    await page.locator('iframe').evaluate(el=>el.scrollIntoView({block:'end',behavior:'instant'}));
    for(const index of [...paths.slice(1).keys()].map(index=>index+1).concat(0)){
      await links.nth(index).click();
      await nav.locator('a[aria-current="page"][href="'+paths[index]+'"]').waitFor();
      assert.equal(await nav.locator('a[aria-current="page"]').getAttribute('href'),paths[index]);
    }
  } finally {await browser.close();}
});

test('local preview describes an external destination only after click and confirms in place', async () => {
  const browser=await chromium.launch({channel:'chrome'});
  try {
    const consumer='http://127.0.0.1:5173';
    const {page}=await openPreview(browser,{width:1280,height:900},{consumer});
    await page.context().grantPermissions(['local-network-access'],{origin});
    await page.route('**/api/admin/component-preview/quikr-card?*',r=>r.fulfill({json:{sn:'QTEST-LINK'}}));
    await page.route('**/api/consumer/cards/QTEST-LINK',route=>route.fulfill({json:{
      sn:'QTEST-LINK',channel:'dtc',brand:'Preview QA',appearance:{},outboundPolicy:1,banners:[],
      products:[{id:'cherry',title:'Cherry Eclipse',name:'Cherry Eclipse',url:'https://shop.example/products/cherry'}]
    }}));
    await page.goto(origin+path);
    const frame=page.frameLocator('iframe');
    const link=frame.getByRole('link',{name:/Cherry Eclipse/i});
    await link.click();
    const dialog=frame.getByRole('dialog');
    await dialog.getByText('shop.example',{exact:true}).waitFor();
    await dialog.getByRole('button',{name:'Got it'}).click();
    await dialog.waitFor({state:'hidden'});
    assert.equal(page.context().pages().length,1);
    assert.ok(await link.isVisible());
  } finally {await browser.close();}
});

test('preview can demonstrate Shopify sign-in without starting account authorization',async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try {
    const {page}=await openPreview(browser,{width:1280,height:1200},{consumer:'http://127.0.0.1:5173'});
    await page.context().grantPermissions(['local-network-access'],{origin});
    const sn='QTEST-ACCOUNT';
    const started=[];
    page.on('request',req=>{if(new URL(req.url()).pathname.endsWith('/connect'))started.push(req.url());});
    await page.route('**/api/admin/component-preview/quikr-card?*',r=>r.fulfill({json:{sn}}));
    await page.route('**/api/consumer/cards/'+sn+'**',r=>r.fulfill({json:{
      sn,brand:'Preview QA',channel:'dtc',points:0,offers:[],coupons:[],products:[],banners:[],canConnect:false,connected:false
    }}));
    await page.goto(origin+path);
    const frame=page.frameLocator('iframe');
    await frame.getByRole('link',{name:'Coupons',exact:true}).click();
    await frame.getByRole('button',{name:'My Account'}).click();
    await frame.getByRole('button',{name:'Connect with Shopify'}).click();
    await frame.getByText('Shoppers sign in with Shopify to connect their store account.').waitFor();
    await frame.getByRole('button',{name:'Got it'}).click();
    assert.equal(await frame.getByRole('dialog',{name:'My account'}).count(),0);
    assert.deepEqual(started,[]);
  } finally {await browser.close();}
});
