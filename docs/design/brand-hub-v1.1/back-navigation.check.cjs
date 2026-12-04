const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

test('Resource headers return to their lists with a named icon and no visible label', async () => {
  const origin = 'http://127.0.0.1:4180';
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 809, height: 749 } });
    const html = readFileSync(join(__dirname, 'index.html'), 'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
    await page.route(/\/brand\/resources\/(surveys|recipes)/, route => route.fulfill({ contentType: 'text/html', body: html }));
    await page.route('**/api/**', route => route.fulfill({ json: {
      customer: { id: 824 }, access: { canWriteConfig: true }, surveys: [],
    } }));
    for (const [resource, label] of [['surveys', 'Survey list'], ['recipes', 'Back to Recipes']]) {
      const list = '/brand/resources/' + resource;
      await page.goto(origin + list + '/new?channel=dtc');
      const back = page.locator('.page-head').getByRole('link', { name: label, exact: true });
      await back.waitFor({ timeout: 5000 });
      assert.equal(await back.textContent(), '');
      assert.equal(await back.locator('svg').count(), 1);
      for (const [width, zoom] of [[809, 1], [1280, 1], [1920, 1], [1150, 1.5]]) {
        await page.setViewportSize({ width, height: 900 });
        await page.evaluate(value => { document.documentElement.style.zoom = value; }, zoom);
        assert.ok(await back.evaluate(link => {
          const arrow = link.getBoundingClientRect();
          const title = link.parentElement.querySelector('h1').getBoundingClientRect();
          return arrow.left >= 0 && arrow.width > 0 && arrow.right <= title.left;
        }));
      }
      const destination = new URL(await back.getAttribute('href'), origin);
      await back.focus();
      await back.press('Enter');
      assert.equal(new URL(page.url()).pathname, list);
      assert.equal(new URL(page.url()).searchParams.get('channel'), destination.searchParams.get('channel'));
    }
  } finally {
    await browser.close();
  }
});
