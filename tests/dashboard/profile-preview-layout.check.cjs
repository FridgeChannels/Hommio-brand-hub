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
    '<head><base href="/brand-ui-assets/"><meta name="hommio-consumer-origin" content="' + origin + '">');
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
      publishedGroups: {},
    } });
  });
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
      published: view([initialTitle, secondTitle]), projected: body.draft ? view([draftTitle], true) : null,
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
    const order = root.getByRole('region', { name: 'Banner order', exact: true });
    const surveys = root.getByRole('region', { name: 'Earn surveys', exact: true });
    assert.deepEqual({
      previewHeading: await root.locator('#pp-result-title').innerText(),
      excludedBanners: await order.getByText(/^Not shown \(/).count(),
      excludedSurveys: await surveys.getByText(/^Surveys not shown \(/).count(),
    }, { previewHeading: 'Consumer’s View', excludedBanners: 0, excludedSurveys: 0 });
    assert.ok(await surveys.getByRole('listitem').getByText('Available survey', { exact: true }).isVisible());
    assert.equal(await surveys.getByText('Simulate a previous card submission', { exact: true }).count(),0);
    assert.equal(await surveys.locator('details, select, input, button').count(),0);
    const overflow = order.getByText('Beyond the first five (1)', { exact: true });
    await overflow.click();
    await order.getByText('Sixth banner', { exact: true }).waitFor();
    await overflow.click();
    await order.getByRole('button', { name: new RegExp(secondTitle) }).press('Enter');
    await frame.getByRole('heading', { name: secondTitle, exact: true }).waitFor();
    assert.ok(await root.getByLabel('Audience', { exact: true }).evaluate(control => control.closest('label').classList.contains('field')));
    const draft = root.getByRole('combobox', { name: 'Banner Draft', exact: true });
    assert.equal(await draft.count(), 1);
    assert.equal(await draft.evaluate(el => el.labels[0].querySelector('span').textContent), 'Banner Draft');
    assert.equal(await root.getByLabel('Preview channel', { exact: true }).count(),0);
    for (const [width, zoom] of [[809, 1], [1024, 1], [1280, 1], [1440, 1], [1920, 1], [1150, 1.5], [690, 1]]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(scale => { document.documentElement.style.zoom = scale; }, zoom);
      const layout = await root.evaluate(el => {
        const box = selector => el.querySelector(selector).getBoundingClientRect();
        const profile = box('.pp-profile'), preview = box('.pp-result');
        const frame = box('iframe'), stage = box('.pp-stage'), delivery = box('[data-pp-delivery]');
        return { overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
          phoneFits: frame.left >= stage.left && frame.right <= stage.right && Math.abs(frame.width / frame.height - 9 / 16) < .02,
          profileBeside: preview.left >= profile.right, deliveryBeside: delivery.left >= stage.right,
          headersAligned: Math.abs(box('.pp-profile .panel-head').bottom - box('.pp-result .panel-head').bottom) <= 1 };
      });
      assert.equal(layout.overflow, false, `${width}px ${zoom}x page width`);
      assert.equal(layout.phoneFits, true, `${width}px ${zoom}x phone frame`);
      if (width === 1440) assert.ok(layout.profileBeside && layout.deliveryBeside && layout.headersAligned);
      if (width === 690) assert.ok(!layout.deliveryBeside);
    }
    await page.goto(origin + path + '?channel=amazon');
    await root.locator('[data-preview-status]').waitFor({ state: 'hidden' });
    await root.getByRole('heading', { name: 'Consumer’s View', exact: true }).waitFor();
    assert.ok(await draft.isVisible());
    assert.equal(await order.getByText(/^Not shown \(/).count(),0);
    assert.equal(await surveys.count(),0);
  } finally { await browser.close(); }
});

test('Preview keyboard controls keep focus while changing the banner and draft', async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const { page, requests } = await openPreview(browser, { width: 1280, height: 900 });
    await page.goto(origin + path);
    const frame = page.frameLocator('iframe[title="Consumer For You"]');
    const order = page.getByRole('region', { name: 'Banner order', exact: true });
    const second = order.getByRole('button', { name: new RegExp(secondTitle) });
    await second.press('Enter');
    await frame.getByRole('heading', { name: secondTitle, exact: true }).waitFor();
    assert.equal(await second.getAttribute('aria-pressed'), 'true');
    assert.ok(await second.evaluate(el => el === document.activeElement));
    const draft = page.getByRole('combobox', { name: 'Banner Draft', exact: true });
    await draft.selectOption('draft-1');
    await frame.getByRole('heading', { name: draftTitle, exact: true }).waitFor();
    assert.equal(await page.getByRole('combobox', {name:'Audience',exact:true}).inputValue(),'0');
    assert.ok(await page.getByRole('region', {name:'Audience scope'}).getByText('DTC summer shipment',{exact:true}).isVisible());
    assert.ok(requests.some(request => request.box === 'batch-1' && request.draft?.id === 'draft-1'));
    assert.ok(requests.some(request => request.at === '2090-12-07T10:00:00.000Z'));
    await draft.selectOption('');
    await frame.getByRole('heading', { name: initialTitle, exact: true }).waitFor();
    assert.equal(await draft.inputValue(), '');
    await page.goto(origin + path + '?channel=amazon');
    await page.locator('[data-preview-root][data-ready-channel="amazon"]').waitFor();
    assert.equal(await draft.inputValue(), '');
  } finally { await browser.close(); }
});

test('Preview dropdowns keep their normal style while options load', async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const { promise: pendingOptions, resolve: finishOptions } = Promise.withResolvers();
  try {
    const { page } = await openPreview(browser, { width: 809, height: 900 }, { pendingOptions });
    await page.goto(origin + path);
    const audience = page.getByRole('combobox', { name: 'Audience', exact: true });
    const draft = page.getByRole('combobox', { name: 'Banner Draft', exact: true });
    const controls = page.locator('.pp-profile select');
    const colors = () => controls.evaluateAll(elements => elements.map(el => {
      const { color, backgroundColor } = getComputedStyle(el);
      return [color, backgroundColor];
    }));
    await audience.waitFor();
    assert.deepEqual(await Promise.all([audience.isEnabled(), draft.isEnabled()]), [true, true]);
    assert.deepEqual(await controls.locator('option:checked').allTextContents(), ['All registered cards in this channel', 'Select a draft']);
    const whileLoading = await colors();
    await audience.focus();
    await page.keyboard.press('Tab');
    assert.ok(await draft.evaluate(el => document.activeElement === el));

    finishOptions();
    await draft.getByRole('option', { name: 'Summer draft', exact: true }).waitFor({ state: 'attached' });
    assert.deepEqual(await colors(), whileLoading);
    assert.ok(await draft.evaluate(el => document.activeElement === el));
    await draft.selectOption('draft-1');
    await page.frameLocator('iframe[title="Consumer For You"]').getByRole('heading', { name: draftTitle, exact: true }).waitFor();
    await draft.selectOption('');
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
    const draft = page.getByRole('combobox', { name: 'Banner Draft', exact: true });
    await status.getByText('For You is temporarily unavailable.', { exact: true }).waitFor();
    await options.filter({hasText:'Could not read profile options.'}).waitFor();
    failures.scene = false;
    await status.getByRole('button', { name: 'Retry', exact: true }).click();
    await page.frameLocator('iframe[title="Consumer For You"]').getByRole('heading', { name: initialTitle, exact: true }).waitFor();
    await status.waitFor({ state: 'hidden' });
    assert.ok(await audience.isDisabled() && await draft.isDisabled());
    failures.options = false;
    await options.getByRole('button', { name: 'Retry options', exact: true }).click();
    await options.waitFor({ state: 'hidden' });
    assert.ok(await audience.isEnabled() && await draft.isEnabled());
  } finally { await browser.close(); }
});
