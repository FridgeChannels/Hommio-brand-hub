const { test } = require('node:test');
const assert = require('node:assert/strict');
const { resolve } = require('node:path');
const { existsSync, readFileSync } = require('node:fs');
const { chromium } = require('playwright');

test('Analytics hides intelligence shortcuts for an enabled DTC store', async t => {
  const root = resolve('docs/design/brand-hub-v1.1');
  const origin = 'http://127.0.0.1:4180';
  const account = { customer: { id: 826 }, access: { canWriteConfig: true } };
  const html = readFileSync(resolve(root, 'index.html'), 'utf8')
    .replace('<head>', '<head><base href="/brand-ui-assets/"><script id="brand-account" type="application/json">' + JSON.stringify(account) + '</script>')
    .replace('</head>', '<script defer src="./intelligence-profile.js"></script><script defer src="./card-groups.js"></script></head>');
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  let storeLookups = 0;
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith('/brand/')) return route.fulfill({ contentType: 'text/html', body: html });
    if (url.pathname.startsWith('/brand-ui-assets/')) {
      const path = resolve(root, url.pathname.slice('/brand-ui-assets/'.length));
      return route.fulfill(existsSync(path) ? { path } : { status: 404 });
    }
    if (url.pathname === '/api/auth/me') return route.fulfill({ json: account });
    if (url.pathname === '/api/admin/intelligence/profile') {
      storeLookups++;
      return route.fulfill({ json: [{ id: 'store', name: 'QA store' }] });
    }
    if (url.pathname === '/api/admin/dashboard-metrics') return route.fulfill({ json: { readings: [{ key: 'active_household', display: '37' }] } });
    return route.fulfill({ json: {} });
  });
  for (const width of [1073, 1440, 1920]) {
    await page.setViewportSize({ width, height: 985 });
    await page.goto(origin + '/brand/analytics?channel=dtc');
    await page.locator('[data-analyse-metric="active_household"] strong').getByText('37', { exact: true }).waitFor({timeout:5000});
    const header = page.locator('main .page-head');
    assert.deepEqual(await header.getByRole('link', { name: /^(Profiles|Card groups)$/ }).allTextContents(), []);
    assert.equal(storeLookups, 0);
  }
});
