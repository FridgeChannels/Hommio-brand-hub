const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { chromium } = require('playwright');

const origin = 'http://127.0.0.1:4180';
const groups = [{ id: 'morning', name: 'Morning' }, { id: 'evening', name: 'Evening' }, { id: 'quiet', name: 'Quiet' }];
const campaign = { id: 'launch', name: 'Winter launch', status: 'published', audienceGroups: groups };
const actualConsumer = process.env.BRAND_PREVIEW_USE_CONSUMER === '1';

test('Engagement Preview switches the consumer content and absorbs the old Campaign link', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(3500);
    const failedRequests = [];
    if (actualConsumer) {
      page.on('requestfailed', req => failedRequests.push(req.url() + ': ' + req.failure()?.errorText));
      page.on('console', msg => { if (msg.type() === 'error') failedRequests.push(msg.text()); });
    }
    const html = readFileSync(join(__dirname, 'index.html'), 'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
    if (!actualConsumer) await page.route(origin + '/brand/**', route => route.fulfill({ contentType: 'text/html', body: html }));
    async function go(path) {
      if (!actualConsumer) return page.goto(origin + path);
      // A real loopback response establishes the address space of the parent before adding the fixture HTML.
      await page.goto(origin + '/login');
      await page.evaluate(({ path, html }) => {
        history.replaceState(null, '', path);
        document.open();
        document.write(html);
        document.close();
      }, { path, html });
    }
    await page.route(origin + '/api/**', route => {
      const { pathname, searchParams } = new URL(route.request().url());
      if (pathname === '/api/auth/me') return route.fulfill({ json: { customer: { id: 824 }, access: { canWriteConfig: true, canWriteBrandInfo: true } } });
      if (pathname === '/api/admin/campaigns') return route.fulfill({ json: { campaigns: searchParams.get('channel') === 'amazon' ? [] : [campaign] } });
      if (pathname === '/api/admin/campaigns/experience-preview') {
        const { groupId } = route.request().postDataJSON();
        if (groupId === 'quiet') return route.fulfill({ status: 404, json: { error: 'This audience has no eligible households to preview.' } });
        return route.fulfill({ json: { path: '/p/PREVIEW-' + groupId.toUpperCase() } });
      }
      return route.fulfill({ json: {} });
    });
    if (actualConsumer) await page.route('http://127.0.0.1:5173/api/consumer/cards/**', route => {
      const path = new URL(route.request().url()).pathname;
      const name = path.includes('MORNING') ? 'Morning product' : 'Evening product';
      if (path.endsWith('/events')) return route.fulfill({ status: 204 });
      if (path.endsWith('/records')) return route.fulfill({ json: { coupons: [] } });
      return route.fulfill({ json: { sn: path.split('/').pop(), brand: 'Fixture brand', channel: 'dtc', banners: [{ title: name }], products: [] } });
    });
    else await page.route('http://127.0.0.1:5173/p/PREVIEW-*', route => route.fulfill({
      contentType: 'text/html',
      body: '<h1>' + (route.request().url().endsWith('MORNING') ? 'Morning product' : 'Evening product') + '</h1>',
    }));
    const frame = page.frameLocator('iframe[data-consumer-home]');
    const preview = page.locator('#nav-magnets').getByRole('link', { name: 'Preview', exact: true });
    const picker = page.locator('.ep-picker summary');
    const compare = page.getByRole('combobox', { name: 'Preview audience', exact: true });
    await go('/brand/analytics');
    const click = performance.now();
    await preview.click();
    assert.deepEqual(await Promise.all([picker.count(), page.getByRole('button', { name: 'Preview by SN', exact: true }).count()]), [1, 0]);
    await frame.getByRole('heading', { name: 'Morning product' }).waitFor().catch(async error => {
      const embedded = page.frames().find(item => item !== page.mainFrame());
      const content = embedded ? await embedded.locator('body').textContent({ timeout: 500 }).catch(() => '') : '';
      throw new Error(error.message + '\nEmbedded ' + (embedded?.url() || 'none') + ' at ' +
        await page.locator('iframe').getAttribute('src') + '\n' + content.slice(0, 300) + '\n' + failedRequests.join('\n'));
    });
    const entry = Math.round(performance.now() - click);
    assert.ok((await picker.boundingBox()).x < (await page.locator('iframe').boundingBox()).x);
    await picker.click();
    const morning = page.getByRole('checkbox', { name: /Morning/ });
    const evening = page.getByRole('checkbox', { name: /Evening/ });
    assert.equal(await morning.isChecked(), true);
    const switchAt = performance.now();
    await evening.check();
    await frame.getByRole('heading', { name: 'Evening product' }).waitFor();
    const switched = Math.round(performance.now() - switchAt);
    assert.equal(await morning.isChecked(), true);
    assert.equal(await evening.isChecked(), true);
    await compare.selectOption('audience/launch/morning');
    await frame.getByRole('heading', { name: 'Morning product' }).waitFor();
    const selectedUrl = new URL(page.url());
    await go(selectedUrl.pathname + selectedUrl.search);
    await frame.getByRole('heading', { name: 'Morning product' }).waitFor();
    assert.equal(await compare.locator('option').count(), 2);
    await picker.click();
    await morning.uncheck();
    await frame.getByRole('heading', { name: 'Evening product' }).waitFor();
    await evening.uncheck();
    assert.equal(await page.locator('iframe').count(), 0);
    assert.equal(await picker.innerText(), 'Select audiences');
    const directAt = performance.now();
    await go('/brand/magnets/preview?mode=campaign&id=launch&group=evening');
    await frame.getByRole('heading', { name: 'Evening product' }).waitFor();
    const direct = Math.round(performance.now() - directAt);
    assert.equal(await page.locator('iframe').count(), 1);
    console.log(`${actualConsumer ? 'Consumer app with controlled data' : 'Controlled browser'} entry/switch/direct ${entry}/${switched}/${direct} ms`);
    assert.ok([entry, switched, direct].every(ms => ms < 1000), `preview paint entry/switch/direct ${entry}/${switched}/${direct} ms`);
    for (const [width, zoom] of [[809, ''], [1920, ''], [1150, '150%']]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(value => { document.body.style.zoom = value; }, zoom);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Preview overflows at ${width}px/${zoom || '100%'}`);
      if (!await morning.isVisible()) await picker.press('Enter');
      if (!await morning.isChecked()) await morning.press('Space');
      await compare.selectOption('audience/launch/morning');
      await frame.getByRole('heading', { name: 'Morning product' }).waitFor();
    }
    await page.getByRole('checkbox', { name: /Quiet/ }).check();
    await page.getByRole('alert').filter({ hasText: 'no eligible households' }).waitFor();
    assert.equal(await page.locator('iframe').count(), 0);
    if (!actualConsumer) {
      await page.getByLabel('Sales channel').selectOption('amazon');
      await picker.click();
      await page.getByText('No Audience Groups in this channel.').waitFor();
      assert.equal(await page.getByRole('checkbox').count(), 0);
      assert.equal(await page.locator('iframe').count(), 0);
    }
  } finally {
    await browser.close();
  }
});

test('Recipe draft and Brand identity open Preview without a local frame', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(3500);
    const html = readFileSync(join(__dirname, 'index.html'), 'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
    await page.route(origin + '/brand/**', route => route.fulfill({ contentType: 'text/html', body: html }));
    let title;
    await page.route(origin + '/api/**', route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { customer: { id: 824 }, access: { canWriteConfig: true, canWriteBrandInfo: true } } });
      if (url.pathname === '/api/config') return route.fulfill({ json: { brand: { brandName: 'Saved brand', primaryColor: '#2c4d41' } } });
      if (url.pathname === '/api/admin/recipes' && url.searchParams.get('scope') === 'preview') {
        title = route.request().postDataJSON().title;
        return route.fulfill({ json: { sn: 'PREVIEW-RECIPE-DRAFT', recipeId: 'draft' } });
      }
      if (url.pathname === '/api/admin/campaigns/experience-preview') {
        assert.equal(route.request().postDataJSON().brand, 'Edited brand');
        return route.fulfill({ json: { path: '/p/PREVIEW-BRAND' } });
      }
      return route.fulfill({ json: {} });
    });
    await page.route('http://127.0.0.1:5173/p/**', route => route.fulfill({ contentType: 'text/html',
      body: '<h1>' + (route.request().url().endsWith('PREVIEW-BRAND') ? 'Edited brand' : title) + '</h1>' }));
    await page.goto(origin + '/brand/resources/recipes/new');
    const recipeName = page.getByRole('textbox', { name: 'Recipe Name' });
    await recipeName.fill('Unsaved recipe');
    assert.equal(await page.locator('iframe').count(), 0);
    await page.getByRole('group', { name: 'Recipe actions', exact: true }).getByRole('button', { name: 'Preview', exact: true }).click();
    const frame = page.frameLocator('iframe[data-consumer-home]');
    await frame.getByRole('heading', { name: 'Unsaved recipe' }).waitFor();
    await page.getByRole('link', { name: 'Back to editor' }).click();
    assert.equal(await recipeName.inputValue(), 'Unsaved recipe');
    assert.equal(await page.locator('iframe').count(), 0);
    await page.goto(origin + '/brand/settings/identity');
    await page.getByRole('textbox', { name: 'Brand name' }).fill('Edited brand');
    assert.equal(await page.locator('iframe').count(), 0);
    await page.getByRole('button', { name: 'Preview', exact: true }).click();
    await frame.getByRole('heading', { name: 'Edited brand' }).waitFor();
    await page.getByRole('link', { name: 'Back to editor' }).click();
    assert.equal(await page.getByRole('textbox', { name: 'Brand name' }).inputValue(), 'Edited brand');
    assert.equal(await page.locator('iframe').count(), 0);
  } finally {
    await browser.close();
  }
});
