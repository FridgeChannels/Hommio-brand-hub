const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { revealAction } = require('./action-menu-test.cjs');

const origin = process.env.HUB_LIVE_ORIGIN || 'http://127.0.0.1:8081';
const settings = '/brand/settings/integrations';
const oldLinks='main a[href*="/brand-config"], main a[href*="/reorder/settings"]';
const result = {
  dtc: {
    shopify: { status: 'connected', shop: 'tracking-test.myshopify.com' },
    klaviyo: { status: 'refresh_required', account: 'Acceptance list' },
    toki: { status: 'disconnected' },
  },
  amazon: { amazon: { status: 'unknown', configured: true } },
};

async function run() {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const [channel, width] of [['dtc', 1280], ['dtc', 390], ['amazon', 1280], ['amazon', 390]]) {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(5000);
        const requests = [];
        let status = 200;
        await page.route('**/api/admin/integration-status?*', route => {
          const url = new URL(route.request().url());
          requests.push([route.request().method(), url.searchParams.get('channel'), url.searchParams.get('view')]);
          const provider = url.searchParams.get('provider');
          const providers = provider ? { [provider]: result[channel][provider] } : result[channel];
          return route.fulfill({ status, json: { channel, providers } });
        });
        const id = channel === 'dtc' ? 'shopify' : 'amazon';
        const field = page.locator('[data-integration-config="' + id + '"]');
        const value = channel === 'dtc' ? 'tracking-test.myshopify.com' : 'Configured';
        const direct = settings + '/' + id + '?channel=' + channel;
        await page.goto(origin + direct, { waitUntil: 'domcontentloaded' });
        assert.doesNotMatch(await page.locator('main').innerText(), /fieldwork-coffee|Sample workspace connection|mockdata/i);
        await field.getByText(value, { exact: true }).waitFor({ timeout: 5000 });
        assert.equal(requests.length,1,'each first screen uses a single scoped status request');
        if(channel==='dtc')assert.equal(requests[0][2],'shop');
        const paintTime = () => field.evaluate(el => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
          const bounds = el.getBoundingClientRect();
          resolve(bounds.top >= 0 && bounds.bottom <= innerHeight ? performance.now() : Infinity);
        }))));
        const directMs = await paintTime();
        assert.equal(await page.locator(oldLinks).count(), 0);

        await page.locator('main').getByRole('link', { name: 'Integrations', exact: true }).click();
        for (const [provider, label] of Object.entries(channel === 'dtc'
          ? { shopify: 'Connected', klaviyo: 'Token refresh required', toki: 'Not connected', recharge: 'Unavailable' }
          : { amazon: 'Unknown' })) {
          const card = page.locator('[data-provider-card="' + provider + '"]');
          await card.locator('[data-integration-status]').getByText(label, { exact: true }).waitFor();
          assert.equal(await card.locator('[data-integration-sync]').innerText(), '—');
        }
        assert.equal(await page.locator('[data-do="in-authorize"],[data-do="in-disconnect"]').count(), 0);
        assert.equal(await page.locator('[data-provider-card="' + (channel === 'dtc' ? 'amazon' : 'shopify') + '"]').count(), 0);
        assert.equal(await page.locator('[data-provider-card="instagram"]').count(), 0);

        await page.evaluate(() => document.addEventListener('click', () => performance.mark('integrations-click'), { capture: true, once: true }));
        await (await revealAction(page, 'link', (channel === 'dtc' ? 'Shopify' : 'Amazon') + ' settings')).click();
        await field.getByText(value, { exact: true }).waitFor();
        const switchMs = await paintTime() - await page.evaluate(() => performance.getEntriesByName('integrations-click')[0].startTime);
        assert.ok(directMs < 1000 && switchMs < 1000, channel + ' integrations times: ' + directMs + '/' + switchMs);
        assert.ok(requests.every(([method, scope]) => method === 'GET' && scope === channel));
        console.log(channel, width + 'px, fixture', Math.round(directMs) + '/' + Math.round(switchMs) + ' ms');

        if (channel === 'dtc') {
          for (const [provider, action] of [['klaviyo', 'Klaviyo settings'], ['toki', 'Connect']]) {
            await page.locator('main').getByRole('link', { name: 'Integrations', exact: true }).click();
            const card = page.locator('[data-provider-card="' + provider + '"]');
            await (await revealAction(card, 'link', action)).click();
            assert.equal(new URL(page.url()).pathname, settings + '/' + provider);
            assert.equal(await page.locator(oldLinks).count(), 0);
          }
          await page.goto(origin + direct);
        }

        status = 503;
        await page.reload();
        await page.locator('[data-integration-status]').getByText('Unknown', { exact: true }).waitFor();
        assert.equal(await page.locator(oldLinks).count(), 0);
        if (channel === 'dtc') {
          status = 401;
          await page.reload();
          await page.locator('[data-integration-status]').getByRole('link', { name: 'Sign in', exact: true }).waitFor();
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
