const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { revealAction } = require('./action-menu-test.cjs');

const origin = process.env.HUB_LIVE_ORIGIN || 'http://127.0.0.1:8081';
const settings = '/brand/settings/';
const values = {
  dtc: 'utm_source=qa-mosh&utm_medium=magnet',
  amazon: 'https://www.amazon.com/dp/B0AAAA0001?maas=maas_tracking_qa&tag=maas',
};

async function run() {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const width of [1280, 390]) {
      for (const channel of ['dtc', 'amazon']) {
        const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 } });
        const page = await context.newPage();
        page.setDefaultTimeout(5000);
        const requests = [];
        let status = 200;
        let value = values[channel];
        const provider = channel==='dtc'?'shopify':'amazon';
        await page.route('**/api/admin/integration-status?*', route => route.fulfill({json:{
          channel,providers:{[provider]:{status:'connected'}},
        }}));
        await page.route('**/api/admin/setup-status?*',route=>route.fulfill({json:{
          channel,providers:{[provider]:{status:'connected'}},tasks:{},
        }}));
        await page.route('**/api/auth/me?*', route => route.fulfill({json:{
          customer:{nickname:'Acceptance brand'},access:{canWriteConfig:false},
        }}));
        await page.route('**/api/admin/tracking?*', route => {
          requests.push(new URL(route.request().url()));
          return route.fulfill({ status, json: {
            channel, value, editable: false, label: channel === 'dtc' ? 'UTM' : 'Attribution tag',
          } });
        });
        const destination = settings + (channel === 'dtc' ? 'integrations/shopify' : 'tracking') + '?channel=' + channel;
        const field = page.locator('[data-tracking-value]');
        const panel = page.locator('section.panel').filter({ has: field });
        const waitForValue = expected => panel.getByText(expected, { exact: true }).waitFor({ timeout: 5000 });
        async function paintTime() {
          if(channel==='dtc')await field.evaluate(el=>el.scrollIntoView({block:'center'}));
          return field.evaluate(el => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
            const bounds = el.getBoundingClientRect();
            resolve(bounds.top >= 0 && bounds.bottom <= innerHeight ? performance.now() : Infinity);
          }))));
        }
        try {
          await page.goto(origin + destination, { waitUntil: 'domcontentloaded' });
          if(channel==='dtc')await field.scrollIntoViewIfNeeded();
          assert.doesNotMatch(await panel.innerText(), /utm_source=hommio|tag=hommio-20|mockdata/);
          await waitForValue(value);
          const direct = await paintTime();
          assert.match(await panel.innerText(), /Read only/);
          assert.equal(await panel.locator('a,input,textarea').count(), 0);
          await page.goto(origin + settings + 'integrations?channel=' + channel);
          const destinationLink = await revealAction(page,'link',channel==='dtc'?'Shopify settings':'Amazon settings');
          await page.evaluate(() => document.addEventListener('click', () => {
            performance.mark('tracking-navigation');
          }, { capture: true, once: true }));
          await destinationLink.click();
          if(channel==='dtc')await field.scrollIntoViewIfNeeded();
          await waitForValue(value);
          const switched = await paintTime() - await page.evaluate(() => performance.getEntriesByName('tracking-navigation')[0].startTime);
          assert.ok(direct < 1000 && switched < 1000, channel + ' tracking times: ' + direct + '/' + switched);
          assert.equal(requests.length, 2);
          assert.ok(requests.every(url =>
            url.searchParams.get('channel') === channel && url.searchParams.get('view') === 'configuration'));
          console.log(channel, width + 'px, fixture', Math.round(direct) + '/' + Math.round(switched) + ' ms');

          value = '';
          await page.reload();
          if(channel==='dtc')await field.scrollIntoViewIfNeeded();
          await waitForValue('Not configured');
          status = 503;
          await page.reload();
          if(channel==='dtc')await field.scrollIntoViewIfNeeded();
          await panel.locator('.res-error[role="alert"]').getByText('Couldn’t load tracking settings. Try again.', { exact: true }).waitFor();
          status = 200;
          value = values[channel];
          await panel.getByRole('button', { name: 'Try again', exact: true }).click();
          await waitForValue(value);
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
