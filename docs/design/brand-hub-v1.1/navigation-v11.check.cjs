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
    await nav.getByRole('link', { name: 'Order list', exact: true }).click();
    await page.waitForURL('**/brand/orders');
    await noOriginalWorkspace();
    await nav.getByRole('link', { name: 'Batches', exact: true }).click();
    await page.waitForURL('**/brand/magnets/batches');
    await noOriginalWorkspace();
    await page.getByRole('link', { name: 'Setup Status', exact: true }).click();
    await page.waitForURL('**/brand/setup-status');
    await noOriginalWorkspace();

    await page.getByLabel('Sales channel').selectOption('amazon');
    await page.waitForFunction(()=>window.Hub?.channel()==='amazon');
    await page.waitForURL('**/brand/setup-status');
    await noOriginalWorkspace();
    await page.getByRole('link', { name: 'Hommio Brand Hub Analytics' }).click();
    await page.waitForURL('**/brand/analytics');
    assert.equal(await page.getByLabel('Sales channel').inputValue(),'amazon');
    await analyticsTitle.waitFor({ timeout: 4000 });
    await noOriginalWorkspace();
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
