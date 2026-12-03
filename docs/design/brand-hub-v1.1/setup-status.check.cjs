const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { readFile } = require('node:fs/promises');
const { join, extname } = require('node:path');
const { chromium } = require('playwright');

test('V1.1 Setup Status reads authenticated facts for the selected channel on entry and refresh', async () => {
  const requests = [];
  let published = true;
  let unauthorized = false;
  const files = { '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png' };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/api/admin/setup-status') {
      requests.push([req.method, url.searchParams.get('channel'), url.searchParams.get('view')]);
      res.writeHead(unauthorized ? 401 : 200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(unauthorized ? { error: 'Unauthorized' } : {
        store: false, loyalty: null,
        products: url.searchParams.get('channel') === 'amazon' ? 'empty' : 'available',
        rewards: 'sample', batches: null, published,
      }));
    }
    if (url.pathname.startsWith('/brand/')) {
      const html = await readFile(join(__dirname, 'index.html'), 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end(html.replace('<head>', '<head><base href="/brand-ui-assets/">'));
    }
    if (url.pathname.startsWith('/brand-ui-assets/')) {
      const path = join(__dirname, url.pathname.slice('/brand-ui-assets/'.length));
      try {
        const file = await readFile(path);
        res.writeHead(200, { 'Content-Type': files[extname(path)] || 'application/octet-stream' });
        return res.end(file);
      } catch {}
    }
    res.writeHead(404);
    res.end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ channel: 'chrome' });
    const page = await browser.newPage();
    const origin = 'http://127.0.0.1:' + server.address().port;
    const row = label => page.getByRole('row', { name: new RegExp('^' + label) });
    const expectStatus = (label, status) => row(label).getByText(status, { exact: true }).waitFor({ timeout: 3500 });
    await page.goto(origin + '/brand/setup-status?channel=dtc');
    await expectStatus('Product Sync', 'Catalog available');
    await expectStatus('Shopify Connection', 'Not Connected');
    await expectStatus('Batch Configuration', 'Unknown');
    await expectStatus('Coupons Import', 'Sample data');
    await expectStatus('Recharge Connection', 'Link only');
    assert.deepEqual(requests, [['GET', 'dtc', 'live']]);
    assert.equal(await page.locator('[data-setup-task]').count(), 7);
    assert.equal(await row('Product Sync').getByRole('link').getAttribute('href'), '/brand/resources/products');
    assert.equal(await page.getByRole('link', { name: 'Shopify Connection', exact: true }).first().getAttribute('href'),
      '/brand/settings/integrations');

    await row('Product Sync').getByRole('link').click();
    await page.getByRole('link', { name: 'Setup Status', exact: true }).first().click();
    await expectStatus('Preview & Publish', 'Published');
    assert.deepEqual(requests[1], ['GET', 'dtc', 'live']);

    published = false;
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expectStatus('Preview & Publish', 'Not Published');
    assert.deepEqual(requests[2], ['GET', 'dtc', 'live']);

    await page.getByLabel('Sales channel').selectOption('amazon');
    await expectStatus('Product Sync', 'Not Started');
    assert.deepEqual(requests[3], ['GET', 'amazon', 'live']);
    assert.equal(await page.locator('[data-setup-task]').count(), 5);
    assert.equal(await row('Shopify Connection').count(), 0);

    unauthorized = true;
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expectStatus('Product Sync', 'Unknown');
    const signIn = page.getByRole('link', { name: 'Sign in', exact: true });
    await signIn.waitFor({ timeout: 3500 });
    const signInTarget = new URL(await signIn.getAttribute('href'), origin);
    assert.equal(signInTarget.pathname, '/login');
    assert.equal(signInTarget.searchParams.get('redirectedFrom'), '/brand/setup-status?channel=amazon');
    assert.equal(await page.getByText('Published', { exact: true }).count(), 0);
    assert.equal(await page.getByText('Next step', { exact: true }).count(), 0);
  } finally {
    try { await browser?.close(); } finally { server.close(); }
  }
});
