const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const origin = 'http://127.0.0.1:4180';
const html = readFileSync(join(__dirname, 'index.html'), 'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
const integrations = '/brand/settings/integrations';
const membership = '/brand/resources/membership';

async function fixturePage(browser, view = { width: 1280, height: 900 }) {
  const page = await browser.newPage({ viewport: view });
  page.setDefaultTimeout(3500);
  await page.route(origin + '/brand/**', route =>
    route.request().resourceType() === 'document'
      ? route.fulfill({ contentType: 'text/html', body: html })
      : route.continue());
  await page.route(origin + '/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/api/admin/integration-status' || path === '/api/admin/setup-status') return route.fulfill({ json: {
      channel: 'dtc', providers: { shopify: { status: 'connected', shop: 'back-test.myshopify.com' }, toki: { status: 'connected' } },
      membershipLevels: [{ name: 'Club Gold', benefits: ['Free shipping'] }],
    } });
    if (path === '/api/brand-config') return route.fulfill({ json: {
      shopify: { shopDomain: 'back-test.myshopify.com', hasAccessToken: true, status: 'active' },
    } });
    return route.fulfill({ json: {
      customer: { id: 824, nickname: 'QA Brand' }, access: { canWriteConfig: true }, surveys: [], recipes: [],
    } });
  });
  return page;
}

test('Resource headers return to their lists with a named icon and no visible label', async () => {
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

test('provider headers return to the actual page and restore Membership Connections', async () => {
  const browser = await chromium.launch();
  try {
    const page = await fixturePage(browser);
    const main = page.getByRole('main');
    const back = main.locator('.heading-title').getByRole('link');
    await page.goto(origin + membership + '?channel=dtc');
    await main.getByRole('button', { name: 'Connections', exact: true }).click();
    const source = page.url();
    for (const [provider, label] of [['shopify', 'Shopify settings'], ['toki', 'Loyalty settings']]) {
      await main.getByRole('link', { name: label, exact: true }).click();
      await page.waitForURL(origin + integrations + '/' + provider);
      if (provider === 'shopify') await page.reload();
      await back.click();
      await page.waitForURL(source);
      assert.equal(new URL(page.url()).pathname, membership);
      assert.equal(page.url(), source);
      await main.getByRole('button', { name: 'Connections', exact: true, pressed: true }).waitFor();
      await main.getByRole('link', { name: label, exact: true }).waitFor();
      await page.goForward();
      await page.waitForURL(origin + integrations + '/' + provider);
      await page.goBack();
      await main.getByRole('link', { name: label, exact: true }).waitFor();
    }

    await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Integrations', exact: true }).click();
    await main.getByRole('button', { name: 'Actions for Shopify', exact: true }).click();
    await main.getByRole('link', { name: 'Shopify settings', exact: true }).click();
    await back.press('Enter');
    await page.waitForURL(origin + integrations);
    await main.getByRole('button', { name: 'Actions for Shopify', exact: true }).waitFor();
  } finally {
    await browser.close();
  }
});

test('recipe page returns through history with the original URL after the unsaved-change prompt', async () => {
  const browser = await chromium.launch();
  try {
    const page = await fixturePage(browser, { width: 890, height: 900 });
    const list = origin + '/brand/resources/recipes?source=qa';
    await page.goto(list);
    const main = page.getByRole('main');
    await main.getByRole('link', { name: 'Create Recipe', exact: true }).first().click();
    const name = main.getByRole('textbox', { name: 'Recipe Name', exact: true });
    await name.fill('An unsaved recipe');
    const back = main.locator('.heading-title').getByRole('link');
    const prompt = page.getByRole('dialog', { name: 'Unsaved Changes' });
    await back.click();
    await prompt.getByRole('button', { name: 'Stay', exact: true }).click();
    assert.equal(await name.inputValue(), 'An unsaved recipe');
    await back.click();
    await prompt.getByRole('button', { name: 'Discard', exact: true }).click();
    await page.waitForURL(list);
    assert.equal(page.url(), list);
    await page.goForward();
    await name.waitFor();
    assert.equal(await name.inputValue(), '');
  } finally {
    await browser.close();
  }
});
