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
  offers:[{sku:'OAT-1',price:'12.99',currency:'USD',channel:'DEFAULT',quantity:0}], updated:'2026-12-29T04:00:00Z', id: 'synced-item', title: 'Synced QA oat bar', asin: 'B012345678', channel: 'amazon',
  sellerId: 'SELLER824', marketplace: 'US', brand: 'QA Brand', productTypes: ['GROCERY'],
  classifications: ['Bars'], tags: [], status: 'active',
  imageUrl: '/brand-ui-assets/platform-icons/sandbox-brand.svg',
  url: 'https://www.amazon.com/dp/B012345678?smid=SELLER824',
};

test('Amazon setup and Products share the verified seller and refresh the saved catalog', async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    let connected = false, synced = false, denied = 0, multiple=false;
    const syncPages=[];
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
            accounts: [{ id: accountId, label: 'QA Seller US', marketplace: 'US', sellerId: 'SELLER824', eligible: true, connected, count:synced?1:0 },...(multiple?[{id:'second',label:'Other',marketplace:'US',sellerId:'OTHER',eligible:true,connected:true}]:[])],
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
        syncPages.push(new URL(page.url()).pathname);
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
    await page.getByRole('button', { name: 'Connect Amazon', exact: true }).click();
    const drawer = page.getByRole('dialog');
    await drawer.getByLabel('Amazon catalog brand').fill('QA Brand');
    await drawer.getByLabel('LWA Client ID').fill('test-app-id');
    await drawer.getByLabel('LWA Client Secret').fill('test-client-secret');
    await drawer.getByLabel('LWA Refresh Token').fill('rejected');
    assert.equal(await drawer.getByRole('button',{name:'Connect and sync'}).count(),0);
    await drawer.getByRole('button', { name: 'Verify and save' }).click();
    await drawer.locator('.res-error[role="alert"]').getByText('Amazon denied access.').waitFor();
    assert.equal(await drawer.getByLabel('LWA Refresh Token').inputValue(),'rejected');
    await drawer.getByLabel('LWA Refresh Token').fill('accepted-fixture');
    await drawer.getByRole('button', { name: 'Verify and save' }).click();
    await page.getByText('SP-API credentials saved', { exact: true }).waitFor();
    assert.equal(denied, 1);
    const seller=page.locator('[data-selling-account]');
    const productsLink=page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Products',exact:true});
    await seller.getByText('0 active products',{exact:true}).waitFor();
    assert.equal(await seller.getByRole('link',{name:'Go to Products'}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Sync products',exact:true}).count(),0);
    assert.equal(synced,false);
    assert.equal(await page.locator('input[type="password"]').count(), 0);

    await productsLink.click();
    const catalogActions = page.getByRole('button', { name: 'Actions for Amazon catalog', exact: true });
    await catalogActions.waitFor();
    assert.equal(await catalogActions.locator('svg circle').count(), 3);
    assert.deepEqual(syncPages,[]);
    await page.getByRole('button',{name:'Sync products',exact:true}).click();
    await page.getByText('1 product synced.',{exact:true}).waitFor();
    assert.deepEqual(syncPages,['/brand/resources/products']);
    assert.equal(await drawer.count(),0);
    await saved.waitFor();
    await saved.click();
    await drawer.getByText('USD 12.99',{exact:true}).waitFor();
    await drawer.getByText('Available: 0',{exact:true}).waitFor();
    assert.equal(await drawer.locator('img').count(),1);
    assert.equal(await drawer.locator('img').getAttribute('src'),product.imageUrl);
    assert.equal(await drawer.getByRole('link', { name: 'Open product' }).getAttribute('href'), product.url);
    await drawer.getByRole('button', { name: 'Done' }).click();

    const asin = page.getByText(product.asin,{exact:true});
    const directProducts = await measure(() => page.goto(origin + products, { waitUntil: 'domcontentloaded' }), asin);
    const settingsLink = page.getByRole('link', { name: 'Integrations', exact: true });
    await settingsLink.click();
    const amazonSettingsLink = await revealAction(page, 'link', 'Amazon settings');
    const switchedSettings = await measure(() => amazonSettingsLink.click(), ready, 'SELLER824');
    await page.getByText('SP-API credentials saved', { exact: true }).waitFor();
    await seller.getByText('1 active product',{exact:true}).waitFor();
    await seller.getByRole('button',{name:'Replace SP-API credentials'}).click();
    await drawer.getByLabel('Amazon catalog brand').fill('QA Brand');
    await drawer.getByLabel('LWA Client ID').fill('test-app-id');
    await drawer.getByLabel('LWA Client Secret').fill('test-client-secret');
    await drawer.getByLabel('LWA Refresh Token').fill('accepted-fixture');
    await drawer.getByRole('button',{name:'Verify and save'}).click();
    await drawer.waitFor({state:'hidden'});
    await seller.getByRole('button',{name:'Replace SP-API credentials'}).waitFor();
    assert.equal(await seller.getByRole('link',{name:'Go to Products'}).count(),0);
    assert.deepEqual(syncPages,['/brand/resources/products']);
    const switchedProducts = await measure(() => productsLink.click(), asin);

    multiple=true;
    for (const width of [820, 1366, 1920]) {
      await page.setViewportSize({ width, height: 940 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await page.evaluate(zoom=>document.body.style.zoom=zoom,width===1366?'125%':'100%');
      await saved.click();
      await drawer.getByText('USD 12.99',{exact:true}).waitFor();
      assert.ok(await drawer.evaluate(el=>el.scrollWidth<=el.clientWidth && document.documentElement.scrollWidth<=innerWidth));
      await drawer.getByRole('button', { name: 'Done' }).click();
      await page.getByRole('button',{name:'Sync products',exact:true}).click();
      await drawer.getByLabel('Selling account and marketplace').selectOption(accountId);
      assert.equal(await drawer.getByLabel('Selling account and marketplace').inputValue(), accountId);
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
