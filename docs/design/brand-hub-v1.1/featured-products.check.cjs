const test = require('node:test');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { chromium } = require('playwright');

const origin = 'http://127.0.0.1:4180';
const path = '/brand/resources/products';
const granola = { id: 'e87bbc7b-59bd-4664-aee1-649440efaffa', title: 'QA granola' };
const oats = { id: '35b17cae-e108-401b-b889-d06bac3dc99d', title: 'QA oat bites' };

test('Shopify Products shows and saves rules without displaying a featured product list', async () => {
  const browser = await chromium.launch({ channel: process.env.HUB_BROWSER_CHANNEL || 'chrome' });
  try {
    let rule = 'recommended', rated = false, canWriteConfig = true, rejectSave = true, unavailable = false;
    const writes = [];
    const data = () => {
      const effectiveRule = rule === 'rating' && !rated ? 'recommended' : rule;
      return { rule, effectiveRule, configured: true, ratingAvailable: rated,
        products: effectiveRule === 'recommended' ? [granola, oats] : [oats, granola] };
    };
    const html = (await readFile(join(__dirname, 'index.html'), 'utf8'))
      .replace('<head>', '<head><base href="/brand-ui-assets/">');
    const page = await browser.newPage({ viewport: { width: 809, height: 900 } });
    page.setDefaultTimeout(3500);
    await page.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      if (request.isNavigationRequest()) return route.fulfill({ contentType: 'text/html', body: html });
      const asset = /^\/brand-ui-assets\/([a-z0-9_/-]+\.(?:js|css|png|webp|svg))$/i.exec(url.pathname)?.[1];
      if (asset) return route.fulfill({ path: join(__dirname, asset) }).catch(() => route.fulfill({ status: 404 }));
      const channel = url.searchParams.get('channel');
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { access: { canWriteConfig } } });
      if (url.pathname === '/api/admin/products') return route.fulfill({ json: { channel, products: channel === 'dtc'
        ? [{ ...granola, price: '12.00', status: 'active', tags: [] }] : [] } });
      if (url.pathname === '/api/admin/for-you') {
        assert.equal(url.searchParams.get('view'), 'products');
        assert.equal(channel, 'dtc');
        if (request.method() === 'GET') return route.fulfill({ json: unavailable ? { unavailable: true, products: [granola, oats] } : data() });
        const body = request.postDataJSON();
        writes.push(body);
        if (rejectSave) return route.fulfill({ status: 503, json: { error: 'Could not save the rule.' } });
        rule = body.rule;
        return route.fulfill({ json: data() });
      }
      return route.fulfill({ json: {} });
    });

    await page.goto(origin + path);
    const panel = page.getByRole('region', { name: 'Featured on For You' });
    const selector = panel.getByLabel('Product order');
    const save = panel.getByRole('button', { name: 'Save rule' });
    await selector.waitFor();
    assert.equal(await selector.inputValue(), 'recommended');
    assert.equal(await panel.getByText(granola.title, { exact: true }).count(), 0);
    await page.getByRole('region', { name: 'Product catalog' }).getByText(granola.title, { exact: true }).waitFor();
    assert.equal(await selector.locator('option[value="rating"]').evaluate(option => option.disabled), true);
    assert.equal(await panel.getByLabel('Add a product').count(), 0);
    await selector.selectOption('price');
    await save.click();
    await panel.getByRole('alert').filter({ hasText: 'Could not save the rule.' }).waitFor();
    assert.equal(await panel.getByRole('list').count(), 0);
    rejectSave = false;
    await save.click();
    await panel.getByRole('status').filter({ hasText: 'Rule saved.' }).waitFor();
    assert.deepEqual(writes, [{ rule: 'price' }, { rule: 'price' }]);
    await page.reload();
    await selector.waitFor();
    assert.equal(await selector.inputValue(), 'price');

    rated = true;
    await page.reload();
    await selector.selectOption('rating');
    await save.click();
    await panel.getByRole('status').filter({ hasText: 'Rule saved.' }).waitFor();
    rated = false;
    await page.reload();
    await panel.getByText('Showing Hommio recommendations until ratings are available.').waitFor();
    assert.equal(await panel.getByRole('list').count(), 0);
    for (const [width, zoom] of [[809, 1], [1440, 1], [1920, 1], [1150, 1.5]]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await panel.evaluate((section, factor) => {
        document.documentElement.style.zoom = factor;
        return section.scrollWidth <= section.clientWidth &&
          document.documentElement.scrollWidth <= document.documentElement.clientWidth;
      }, zoom), `Products overflows at ${width}px and ${zoom}× zoom`);
    }
    canWriteConfig = false;
    await page.reload();
    await panel.getByText('Product order · Rating: high to low', { exact: true }).waitFor();
    assert.equal(await save.count(), 0);
    assert.equal(await panel.getByRole('list').count(), 0);

    canWriteConfig = true;
    unavailable = true;
    await page.reload();
    const retry = panel.getByRole('button', { name: 'Try again' });
    await retry.waitFor();
    assert.equal(await selector.isDisabled(), true);
    assert.equal(await panel.getByRole('list').count(), 0);
    unavailable = false;
    await retry.click();
    await selector.locator('option[value="rating"]').waitFor({ state: 'attached' });
    assert.equal(await selector.inputValue(), 'rating');
    await page.evaluate(() => window.brandChannel.save('amazon'));
    await page.reload();
    await page.getByRole('heading', { name: 'Products', exact: true }).waitFor();
    assert.equal(await panel.count(), 0);
  } finally {
    await browser.close();
  }
});
