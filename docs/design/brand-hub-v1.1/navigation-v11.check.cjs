const { test } = require('node:test');
const assert = require('node:assert/strict');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

test('Analytics, Orders, Batches and Setup Status stay in the V1.1 workspace', async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const entry = process.env.BRAND_HUB_V11_PREVIEW || pathToFileURL(join(__dirname, 'index.html')).href;
    const entryUrl = new URL(entry);
    if (entryUrl.protocol === 'file:') entryUrl.hash = '/brand/dashboard?channel=dtc';
    else {
      Object.assign(entryUrl, { pathname: '/brand/dashboard', search: '?channel=dtc' });
      for (const path of ['/settings-native.js', '/amazon-resources.js', '/brand-ui-assets/hub.css', '/brand-ui-assets/login.css', '/brand-ui-assets/hommio.png']) {
        const asset = await page.request.get(new URL(path, entryUrl).href);
        assert.equal(asset.status(), 200, 'Standalone preview serves ' + path);
      }
    }
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    const analyticsTitle = page.getByRole('heading', { name: 'Analytics', exact: true });
    const noOriginalWorkspace = async () => {
      assert.equal(await page.locator('.ops-original').count(), 0, 'Original workspace footer must be absent');
      assert.equal(await page.evaluate(() => 'classicLink' in Hub), false);
    };

    await page.goto(entryUrl.href);
    await analyticsTitle.waitFor({ timeout: 4000 });
    await noOriginalWorkspace();
    const ordersGroup = nav.locator('#nav-orders');
    assert.deepEqual(await ordersGroup.getByRole('link').allTextContents(), ['Orders', 'Batches']);
    assert.deepEqual(await nav.locator('#nav-magnets').getByRole('link').allTextContents(), ['Banner', 'Survey']);
    const orders = ordersGroup.getByRole('link', { name: 'Orders', exact: true });
    const batches = ordersGroup.getByRole('link', { name: 'Batches', exact: true });
    const crumbs = page.getByRole('navigation', { name: 'Breadcrumb' });
    const crumbItems = crumbs.locator(':scope > *');
    assert.deepEqual(await crumbItems.allTextContents(), ['Analytics']);
    await orders.click();
    await page.waitForURL('**/brand/orders');
    assert.equal(await orders.getAttribute('aria-current'), 'page');
    assert.deepEqual(await crumbItems.allTextContents(), ['Orders & Batches', '/', 'Orders']);
    await page.getByRole('main').getByRole('link', { name: 'ORD-1048', exact: true }).click();
    await page.waitForURL('**/brand/orders/ORD-1048');
    assert.equal(await nav.locator('[aria-controls="nav-orders"]').innerText(), 'Orders & Batches');
    assert.equal(await orders.getAttribute('aria-current'), 'page');
    assert.deepEqual(await crumbItems.allTextContents(), ['Orders & Batches', '/', 'Orders', '/', 'ORD-1048']);
    assert.equal(await crumbs.locator('[aria-current="page"]').textContent(), 'ORD-1048');
    await crumbs.getByRole('link', { name: 'Orders', exact: true }).click();
    await page.waitForURL('**/brand/orders');
    await noOriginalWorkspace();
    await batches.click();
    await page.waitForURL('**/brand/magnets/batches');
    assert.equal(await orders.getAttribute('aria-current'), null);
    assert.equal(await batches.getAttribute('aria-current'), 'page');
    assert.deepEqual(await crumbItems.allTextContents(), ['Orders & Batches', '/', 'Batches']);
    assert.equal(await crumbs.locator('[aria-current="page"]').textContent(), 'Batches');
    await noOriginalWorkspace();

    await page.setViewportSize({ width: 1150, height: 900 });
    await page.evaluate(() => { document.body.style.zoom = '150%'; });
    await orders.click();
    await page.getByRole('main').getByRole('cell', { name: '2,400', exact: true }).first().waitFor();
    await batches.click();
    await page.getByRole('main').getByRole('link', { name: 'BATCH-1048-01', exact: true }).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.evaluate(() => { document.body.style.zoom = ''; });

    const setupLink = page.locator('#sidebar').getByRole('link', { name: 'Setup Status', exact: true });
    assert.equal(await setupLink.count(), 0);
    const setupUrl = new URL(entryUrl.href);
    if (setupUrl.protocol === 'file:') setupUrl.hash = '/brand/setup-status';
    else Object.assign(setupUrl, { pathname: '/brand/setup-status', search: '' });
    await page.goto(setupUrl.href);
    await page.waitForURL('**/brand/setup-status');
    assert.deepEqual(await crumbItems.allTextContents(), ['Setup Status']);
    await noOriginalWorkspace();

    await page.getByLabel('Sales channel').selectOption('amazon');
    await page.waitForFunction(()=>window.Hub?.channel()==='amazon');
    await page.waitForURL('**/brand/setup-status');
    await noOriginalWorkspace();
    assert.equal(await setupLink.count(), 0);
    await page.getByRole('link', { name: 'Hommio Brand Hub Analytics' }).click();
    await page.waitForURL('**/brand/analytics');
    assert.deepEqual(await crumbItems.allTextContents(), ['Analytics']);
    assert.equal(await page.getByLabel('Sales channel').inputValue(),'amazon');
    await analyticsTitle.waitFor({ timeout: 4000 });
    await noOriginalWorkspace();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
