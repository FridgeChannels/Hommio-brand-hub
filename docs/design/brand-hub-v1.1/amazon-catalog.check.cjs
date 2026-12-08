const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { chromium } = require('playwright');
const { revealAction } = require('./action-menu-test.cjs');

const origin = 'http://127.0.0.1:4180';
const settings = '/brand/settings/integrations/amazon?channel=amazon';
const products = '/brand/resources/products?channel=amazon';
const accountId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const product = {
  id: 'synced-item', title: 'Synced QA oat bar', asin: 'B012345678', channel: 'amazon',
  sellerId: 'SELLER824', marketplace: 'US', brand: 'QA Brand', productTypes: ['GROCERY'],
  classifications: ['Bars'], tags: [], status: 'active',
  url: 'https://www.amazon.com/dp/B012345678?smid=SELLER824',
};

test('Amazon setup and Products share the verified seller and refresh the saved catalog', async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    let connected = false, synced = false, denied = 0;
    const page = await browser.newPage({ viewport: { width: 1161, height: 950 } });
    page.setDefaultTimeout(4500);
    const shell = readFileSync(join(__dirname, 'index.html'), 'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
    await page.route(origin + '/brand/**', route => route.request().resourceType() === 'document'
      ? route.fulfill({ contentType: 'text/html', body: shell }) : route.continue());
    await page.route('**/api/**', async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.pathname === '/api/auth/me') {
        return route.fulfill({ json: { customer: { nickname: 'QA Brand' }, access: { canWriteConfig: true } } });
      }
      if (url.pathname === '/api/admin/integration-status') {
        return route.fulfill({ json: {
          channel: 'amazon', providers: { amazon: { status: connected ? 'connected' : 'unknown', configured: true } },
        } });
      }
      if (url.pathname === '/api/reorder/amazon-setup') {
        return route.fulfill({ json: {
          settings: { brand_display_name: 'QA Brand', brand_logo_url: 'https://example.com/logo.png' },
          sellingAccounts: [{
            id: accountId, label: 'QA Seller US', marketplace_code: 'US', marketplace_domain: 'amazon.com',
            marketplace_id: 'ATVPDKIKX0DER', seller_id: 'SELLER824', status: 'active',
            storefront_url: 'https://www.amazon.com/sp?me=SELLER824',
          }],
        } });
      }
      if (url.pathname === '/api/reorder/products') return route.fulfill({ json: { canWrite: true, products: [] } });
      if (url.pathname === '/api/admin/products') {
        assert.equal(url.searchParams.get('channel'), 'amazon');
        if (url.searchParams.get('view') === 'amazon-sources') {
          return route.fulfill({ json: {
            accounts: [{ id: accountId, label: 'QA Seller US', marketplace: 'US', sellerId: 'SELLER824', eligible: true, connected }],
          } });
        }
        if (request.method() === 'GET') {
          return route.fulfill({ json: { channel: 'amazon', products: synced ? [product] : [] } });
        }
        const payload = request.postDataJSON();
        assert.equal(payload.accountId, accountId);
        if (payload.action === 'amazon-connect') {
          if (payload.refreshToken === 'rejected') {
            ++denied;
            return route.fulfill({ status: 400, json: { error: 'Amazon denied access.' } });
          }
          assert.equal(payload.refreshToken, 'accepted-fixture');
          assert.equal(payload.brand, 'QA Brand');
          connected = true;
          return route.fulfill({ json: { connected } });
        }
        assert.deepEqual(payload, { action: 'amazon-sync', accountId });
        assert.equal(connected, true);
        synced = true;
        return route.fulfill({ json: { count: 1, archived: 0 } });
      }
      return route.fulfill({ json: {} });
    });
    const paint = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const ready = page.getByLabel('Seller ID', { exact: true });
    const saved = page.getByRole('button', { name: product.title, exact: true });
    const measure = async (action, field, value) => {
      const start = Date.now();
      await action();
      await field.waitFor();
      if (value) assert.equal(await field.inputValue(), value);
      await paint();
      return Date.now() - start;
    };
    const directSettings = await measure(() => page.goto(origin + settings, { waitUntil: 'domcontentloaded' }), ready, 'SELLER824');
    await page.getByRole('button', { name: 'Connect SP-API', exact: true }).click();
    const drawer = page.getByRole('dialog');
    await drawer.getByLabel('Amazon catalog brand').fill('QA Brand');
    await drawer.getByLabel('LWA Client ID').fill('test-app-id');
    await drawer.getByLabel('LWA Client Secret').fill('test-client-secret');
    await drawer.getByLabel('LWA Refresh Token').fill('rejected');
    await drawer.getByRole('button', { name: 'Verify and save' }).click();
    await drawer.locator('.res-error[role="alert"]').getByText('Amazon denied access.').waitFor();
    assert.equal(await drawer.getByLabel('LWA Refresh Token').inputValue(),'rejected');
    await drawer.getByLabel('LWA Refresh Token').fill('accepted-fixture');
    await drawer.getByRole('button', { name: 'Verify and save' }).click();
    await page.getByText('SP-API credentials saved', { exact: true }).waitFor();
    assert.equal(denied, 1);
    assert.equal(await page.locator('input[type="password"]').count(), 0);

    await page.getByRole('link', { name: 'Products', exact: true }).click();
    const catalogActions = page.getByRole('button', { name: 'Actions for Amazon catalog', exact: true });
    await catalogActions.waitFor();
    assert.equal(await catalogActions.locator('svg circle').count(), 3);
    await (await revealAction(page, 'button', 'Sync SP-API catalog')).click();
    assert.equal(await drawer.getByLabel('Selling account and marketplace').inputValue(), accountId);
    await drawer.getByRole('button', { name: 'Sync catalog', exact: true }).click();
    await saved.waitFor();
    await saved.click();
    assert.equal(await drawer.getByRole('link', { name: 'Open product' }).getAttribute('href'), product.url);
    await drawer.getByRole('button', { name: 'Done' }).click();

    const directProducts = await measure(() => page.goto(origin + products, { waitUntil: 'domcontentloaded' }), saved);
    const settingsLink = page.getByRole('link', { name: 'Integrations', exact: true });
    await settingsLink.click();
    const amazonSettingsLink = await revealAction(page, 'link', 'Amazon settings');
    const switchedSettings = await measure(() => amazonSettingsLink.click(), ready, 'SELLER824');
    await page.getByText('SP-API credentials saved', { exact: true }).waitFor();
    const switchedProducts = await measure(() => page.getByRole('link', { name: 'Products', exact: true }).click(), saved);

    for (const width of [809, 1440]) {
      await page.setViewportSize({ width, height: 940 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await (await revealAction(page, 'button', 'Sync SP-API catalog')).click();
      await drawer.getByRole('button', { name: 'Sync catalog', exact: true }).waitFor();
      await drawer.getByLabel('Close', { exact: true }).click();
    }
    t.diagnostic(JSON.stringify({ directSettings, switchedSettings, directProducts, switchedProducts }));
    for (const duration of [directSettings, switchedSettings, directProducts, switchedProducts]) {
      assert.ok(duration < 1000, 'Saved business data must be visible in under 1s');
    }
  } finally {
    await browser.close();
  }
});

const consumerOrigin = process.env.HOMMIO_TEST_CONSUMER_ORIGIN;
test('registered card opens the seller-specific Amazon purchase URL', { skip: !consumerOrigin }, async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce' });
    const page = await context.newPage();
    page.setDefaultTimeout(4500);
    const tagged = product.url + '&maas=maas_adg_test&tag=maas';
    await context.route('https://www.amazon.com/**', route => route.fulfill({ body: 'Controlled seller destination' }));
    await context.route('**/api/consumer/cards/AMZ-SPAPI-TEST**', route => route.fulfill({ json: {
      sn: 'AMZ-SPAPI-TEST', channel: 'amazon', brand: 'QA Brand', outboundPolicy: 1, banners: [],
      products: [{ ...product, url: tagged }, { id: 'unavailable', title: 'Unavailable seller offer', url: null }],
    } }));
    await page.goto(consumerOrigin + '/p/AMZ-SPAPI-TEST');
    const purchase = page.getByRole('link', { name: product.title, exact: true });
    await purchase.waitFor();
    assert.equal(await purchase.getAttribute('href'), tagged);
    assert.equal(await page.getByRole('link', { name: 'Unavailable seller offer' }).count(), 0);
    const [popup] = await Promise.all([page.waitForEvent('popup'), purchase.click()]);
    await popup.waitForURL(tagged);
    assert.equal(new URL(popup.url()).searchParams.get('smid'), 'SELLER824');
  } finally {
    await browser.close();
  }
});
