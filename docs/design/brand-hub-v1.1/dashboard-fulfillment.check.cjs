const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { readFile } = require('node:fs/promises');
const { join, extname } = require('node:path');
const { chromium } = require('playwright');

test('V1.1 Dashboard shows selected-channel orders and batch cards from the live APIs', async () => {
  const requests = [];
  let failOrders = false;
  const contentTypes = { '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png' };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    if (['/api/admin/orders', '/api/admin/batches'].includes(url.pathname)) {
      const channel = url.searchParams.get('channel');
      requests.push([url.pathname, channel]);
      const isOrder = url.pathname === '/api/admin/orders';
      if (isOrder && failOrders) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: 'Service unavailable' }));
      }
      const orders = channel === 'amazon' ? [] : isOrder
        ? [{ id: '82401', quantity: 537, stage: 'ready_to_ship', template: 'QA card' }]
        : [{ id: '82401', boxes: [{ id: 'QA-BOX-13', orderId: '82401', capacity: 500, sns: ['QA-1', 'QA-2'] }] }];
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ channel, orders, defaultCapacity: 1000 }));
    }
    if (url.pathname.startsWith('/brand/')) {
      const html = await readFile(join(__dirname, 'index.html'), 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html' });
      return res.end(html.replace('<head>', '<head><base href="/brand-ui-assets/">'));
    }
    if (url.pathname.startsWith('/brand-ui-assets/')) {
      const file = join(__dirname, url.pathname.slice('/brand-ui-assets/'.length));
      try {
        const body = await readFile(file);
        res.writeHead(200, { 'Content-Type': contentTypes[extname(file)] || 'application/octet-stream' });
        return res.end(body);
      } catch {}
    }
    res.writeHead(404).end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({ channel: 'chrome' });
    const page = await browser.newPage();
    const origin = 'http://127.0.0.1:' + server.address().port;
    const panel = name => page.locator('section.panel').filter({ has: page.getByRole('heading', { name, exact: true }) });
    const orders = panel('Recent orders');
    const batches = panel('Batch overview');
    const wait = locator => locator.waitFor({ timeout: 3500 });
    await page.goto(origin + '/brand/dashboard?channel=dtc');
    const row = orders.getByRole('row', { name: /82401/ });
    const batch = batches.getByRole('link', { name: /QA-BOX-13/ });
    await wait(row);
    await wait(batch);
    await wait(batch.getByText('Ready To Ship', { exact: true }));
    assert.deepEqual(await row.getByRole('cell').allTextContents(), ['82401', '537', '—', 'Ready To Ship']);
    assert.equal(await row.getByRole('link').getAttribute('href'), '/brand/orders/82401');
    assert.equal(await batch.getAttribute('href'), '/brand/magnets/batches/QA-BOX-13');
    assert.match(await batch.innerText(), /2 cards/);
    assert.match(await batch.innerText(), /Ready To Ship/);
    assert.doesNotMatch(await batches.innerText(), /QA-1|500 cards|Published/);
    assert.doesNotMatch(await orders.innerText(), /Mock Data|ORD-1048/i);
    assert.deepEqual(requests.slice().sort(), [['/api/admin/batches', 'dtc'], ['/api/admin/orders', 'dtc']]);

    await page.getByLabel('Sales channel').selectOption('amazon');
    await wait(orders.getByText('No orders for this channel.', { exact: true }));
    await wait(batches.getByText('No batches for this channel.', { exact: true }));
    assert.equal(await row.count(), 0);
    assert.equal(await batch.count(), 0);
    assert.deepEqual(requests.slice(2).sort(), [['/api/admin/batches', 'amazon'], ['/api/admin/orders', 'amazon']]);

    failOrders = true;
    await page.goto(origin + '/brand/setup-status?channel=dtc');
    await page.getByRole('link', { name: 'Hommio Brand Hub dashboard', exact: true }).click();
    await wait(orders.getByRole('alert').getByText('Could not load orders.'));
    await wait(batch);
    assert.equal(await row.count(), 0);
    assert.match(await batch.innerText(), /2 cards/);
    assert.doesNotMatch(await batch.innerText(), /Ready To Ship|Published/);
    assert.deepEqual(requests.slice(4).sort(), [['/api/admin/batches', 'dtc'], ['/api/admin/orders', 'dtc']]);
  } finally {
    try { await browser?.close(); } finally { server.close(); }
  }
});
