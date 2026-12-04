const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chromium } = require('playwright');

const origin = process.env.HUB_LIVE_ORIGIN || 'http://127.0.0.1:4180';
const membership = '/brand/resources/membership';
const demoUrl = origin + membership + '?channel=dtc&mode=test';
const businessRequests = /\/api\/(admin\/(connections|integration-status)|consumer\/cards)(?:[/?]|$)/;

async function painted(locator) {
  await locator.waitFor({ state: 'visible' });
  return locator.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())))));
}

test('Membership test binds a sample key and previews a Shopify customer independently of live data', async () => {
  const browser = await chromium.launch({ channel: process.env.HUB_CHROME_CHANNEL });
  try {
    for (const width of [1161, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 960 } });
      page.setDefaultTimeout(3500);
      const requests = [];
      await page.route('**/api/admin/integration-status?**', route => route.fulfill({ json: {
        providers: { shopify: { status: 'disconnected' }, toki: { status: 'disconnected' } },
      } }));
      page.on('request', request => {
        if (businessRequests.test(request.url())) requests.push(request.method() + ' ' + request.url());
      });
      const main = page.getByRole('main');
      await page.goto(origin + membership + '?channel=dtc');
      await main.getByText('Not connected', { exact: true }).first().waitFor();
      const start = main.getByRole('link', { name: 'Test Membership', exact: true });
      await start.click();
      assert.equal(new URL(page.url()).searchParams.get('mode'), 'test');
      await main.getByText('Local test mode', { exact: true }).waitFor();
      const requestCount = requests.length;

      const key = main.getByLabel('Toki API key', { exact: true });
      await key.fill('invalid-test-key');
      await key.press('Enter');
      await main.getByRole('alert').getByText('Use the test key shown above.').waitFor();
      const levels = main.getByRole('region', { name: 'Membership levels', exact: true });
      assert.equal(await levels.getByText('VIP', { exact: true }).count(), 0);

      await main.getByRole('button', { name: 'Use test key', exact: true }).click();
      await main.getByRole('button', { name: 'Check connection', exact: true }).click();
      await levels.getByText('VIP', { exact: true }).waitFor();
      await levels.getByText('Free shipping', { exact: true }).waitFor();
      const preview = main.getByRole('region', { name: 'Test card membership', exact: true });
      await preview.getByRole('strong').getByText('Guest', { exact: true }).waitFor();
      const customer = preview.getByLabel('Test Shopify customer');
      await customer.selectOption('alex');
      await preview.getByText('VIP', { exact: true }).waitFor();
      await preview.getByText('Free shipping', { exact: true }).waitFor();

      await preview.getByText('120 pts', {exact:true}).waitFor();
      await preview.getByRole('button',{name:'Complete sample survey (+10 pts)'}).click();
      await preview.getByText('130 pts', {exact:true}).waitFor();
      assert.equal(await preview.getByRole('button',{name:'Complete sample survey (+10 pts)'}).count(),0);
      await page.reload({ waitUntil: 'domcontentloaded' });
      const direct = await painted(levels.getByText('VIP', { exact: true }));
      assert.equal(await customer.inputValue(), 'alex');
      await preview.getByText('VIP', { exact: true }).waitFor();
      assert.equal(requests.length, requestCount, 'test actions and refresh must not use live membership or consumer APIs');

      await main.locator('.heading-title').getByRole('link', { name: 'Back to Membership', exact: true }).click();
      await main.getByText('Not connected', { exact: true }).first().waitFor();
      assert.equal(await main.getByText('VIP', { exact: true }).count(), 0);
      await start.evaluate(link => link.addEventListener('click', event => { window.membershipClick = event.timeStamp; }, { once: true }));
      await start.click();
      const viaLink = (await painted(levels.getByText('VIP', { exact: true }))) - await page.evaluate(() => window.membershipClick);
      assert.ok(direct < 1000 && viaLink >= 0 && viaLink < 1000, `${direct}/${viaLink} ms`);

      await customer.selectOption('sam');
      await preview.getByText('No membership level', { exact: true }).waitFor();
      await preview.getByText('20 pts',{exact:true}).waitFor();
      await customer.selectOption('guest');
      await preview.getByRole('strong').getByText('Guest', { exact: true }).waitFor();
      await main.getByRole('button', { name: 'Disconnect Toki', exact: true }).click();
      await key.waitFor();
      await page.reload();
      await key.waitFor();
      assert.equal(await levels.getByText('VIP', { exact: true }).count(), 0);
      await page.getByLabel('Sales channel').selectOption('amazon');
      await page.waitForURL('**/brand/analytics?channel=amazon');
      await page.goto(demoUrl.replace('channel=dtc', 'channel=amazon'));
      assert.equal(new URL(page.url()).pathname, '/brand/analytics');
      assert.equal(await main.getByText('Local test mode', { exact: true }).count(), 0);
      assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes('hommio-toki-test')), false);
      console.log(`${width}px sample VIP visible at ${Math.round(direct)}/${Math.round(viaLink)} ms (direct / Test Membership link)`);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
