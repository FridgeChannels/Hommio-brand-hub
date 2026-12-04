const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { chromium } = require('playwright');

const origin = process.env.HUB_LIVE_ORIGIN || 'http://127.0.0.1:4180';
const integrations = '/brand/settings/integrations';
const shell = readFileSync(join(__dirname, 'index.html'), 'utf8')
  .replace('<head>', '<head><base href="/brand-ui-assets/">');
const accessError = 'Toki did not authorize Manage API reads for this shop. Check the merchant key and shop permissions.';

async function painted(field) {
  await field.waitFor({ state: 'visible' });
  return field.evaluate(el => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
    const rect = el.getBoundingClientRect();
    resolve(rect.top >= 0 && rect.bottom <= innerHeight ? performance.now() : Infinity);
  }))));
}

test('Toki settings explain the observed OAuth screen and how to use a merchant API key', async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const [width, height, zoom] of [[1024, 768, 1], [1440, 900, 1], [1920, 1080, 1], [1050, 900, 1.25]]) {
      const page = await browser.newPage({ viewport: { width, height } });
      page.setDefaultTimeout(3500);
      let connected = false;
      const submitted = [];
      await page.addInitScript(zoom => document.addEventListener('DOMContentLoaded', () => {
        document.documentElement.style.zoom = zoom;
      }), zoom);
      await page.route(url => url.origin === origin && url.pathname.startsWith('/brand/'), route =>
        route.request().resourceType() === 'document' ? route.fulfill({ contentType: 'text/html', body: shell }) : route.continue());
      await page.route('**/api/auth/me?*', route => route.fulfill({ json: { customer: { nickname: 'Toki fixture' }, access: { canWriteConfig: true } } }));
      await page.route('**/api/admin/integration-status?*', route => route.fulfill({ json: {
        channel: 'dtc', providers: { toki: { status: connected ? 'connected' : 'disconnected' } },
      } }));
      await page.route('**/api/admin/setup-status?*', route => route.fulfill({ json: {
        channel: 'dtc', providers: { shopify: { status: 'connected' } }, canWrite: true,
        tasks: { loyalty: { applicable: true, complete: connected, status: connected ? 'Connected' : 'Not Connected' } },
      } }));
      await page.route('**/api/admin/connections', route => {
        if (route.request().method() === 'GET') return route.fulfill({ json: { toki: { connected } } });
        const input = route.request().postDataJSON();
        submitted.push(input);
        if (input.action === 'check-toki') return route.fulfill({ json: { health: 'available', rewardCount: 2 } });
        if (input.apiKey === 'catalog-denied-fixture') return route.fulfill({ status: 403, json: { error: accessError } });
        connected = true;
        return route.fulfill({ json: { toki: { connected } } });
      });
      const status = page.locator('[data-integration-status]');
      await page.goto(origin + integrations + '/toki', { waitUntil: 'commit' });
      const direct = await painted(status.getByText('Not connected', { exact: true }));
      const guide = page.getByRole('region', { name: 'Connect your Toki store' });
      await guide.waitFor();
      assert.match(await guide.innerText(), /External API integrations.*Manage integrations/s);
      for (const label of ['Create integration', 'Client ID', 'Client secret', 'Callback URL', 'Permissions', 'Chat with us', 'Manage API read access']) {
        assert.ok(await guide.getByText(label, { exact: true }).isVisible(), label);
      }
      assert.match(await guide.getByRole('link', { name: 'Shopify settings' }).getAttribute('href'), /^\/brand\/settings\/integrations\/shopify(?:\?|$)/);
      assert.equal(new URL(await guide.getByRole('link', { name: 'Toki’s merchant key guide' }).getAttribute('href')).hostname, 'www.buildwithtoki.com');
      const key = page.getByLabel('Toki API key', { exact: true });
      assert.equal(await key.getAttribute('type'), 'password');
      assert.ok(await key.evaluate(el => el.closest('section').querySelector('[aria-label="Connect your Toki store"]')?.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING));
      await page.locator('main .page-head').getByRole('link', { name: 'Integrations', exact: true }).click();
      const entry = page.getByRole('link', { name: 'Loyalty Integration', exact: true });
      await entry.evaluate(el => el.addEventListener('click', () => { window.tokiEntryClick = performance.now(); }, { once: true }));
      await entry.click();
      const switched = await painted(status.getByText('Not connected', { exact: true })) - await page.evaluate(() => window.tokiEntryClick);
      assert.ok(direct >= 0 && direct < 1000 && switched >= 0 && switched < 1000, `${width}px ${direct} / ${switched} ms`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1));
      if (width === 1440) {
        await key.fill('catalog-denied-fixture');
        await page.getByRole('button', { name: 'Activate Toki points' }).click();
        await page.getByRole('alert').getByText(accessError, { exact: true }).waitFor();
        assert.equal(await key.inputValue(), 'catalog-denied-fixture');
        await key.fill('accepted-fixture');
        await page.getByRole('button', { name: 'Activate Toki points' }).click();
        await status.getByText('Connected', { exact: true }).waitFor();
        const replacement = page.getByLabel('Replacement Toki API key');
        assert.equal(await replacement.inputValue(), '');
        await replacement.fill('replacement-fixture');
        await page.getByRole('button', { name: 'Update key', exact: true }).click();
        await page.waitForFunction(() => document.querySelector('input[name="apiKey"]')?.value === '');
        await page.getByRole('button', { name: 'Check saved key', exact: true }).click();
        await page.getByText('Toki verified this shop and found 2 redemption options.', { exact: true }).waitFor();
        assert.deepEqual(submitted.map(({ action, apiKey }) => apiKey || action), ['catalog-denied-fixture', 'accepted-fixture', 'replacement-fixture', 'check-toki']);
      }
      console.log(`${width}×${height} @ ${zoom * 100}%: ${Math.round(direct)} / ${Math.round(switched)} ms (fixture, direct / from Integrations)`);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
