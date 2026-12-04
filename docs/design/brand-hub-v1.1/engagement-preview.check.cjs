const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { chromium } = require('playwright');

const origin = 'http://127.0.0.1:4180';
const groups = [{ id: 'morning', name: 'Morning' }, { id: 'evening', name: 'Evening' }, { id: 'quiet', name: 'Quiet' }];
const campaign = { id: 'launch', name: 'Winter launch', status: 'published', audienceGroups: groups };
const actualConsumer = process.env.BRAND_PREVIEW_USE_CONSUMER === '1';

test('Recipe draft opens its read-only preview and preserves editor input', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(3500);
    const html = readFileSync(join(__dirname, 'index.html'), 'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
    await page.route(origin + '/brand/**', route => route.fulfill({ contentType: 'text/html', body: html }));
    let title;
    await page.route(origin + '/api/**', route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { customer: { id: 824 }, access: { canWriteConfig: true, canWriteBrandInfo: true } } });
      if (url.pathname === '/api/config') return route.fulfill({ json: { brand: { brandName: 'Saved brand', primaryColor: '#2c4d41' } } });
      if (url.pathname === '/api/admin/recipes' && url.searchParams.get('scope') === 'preview') {
        title = route.request().postDataJSON().title;
        return route.fulfill({ json: { sn: 'PREVIEW-RECIPE-DRAFT', recipeId: 'draft' } });
      }
      return route.fulfill({ json: {} });
    });
    await page.route('http://127.0.0.1:5173/p/**', route => route.fulfill({ contentType: 'text/html',
      body: '<h1>' + title + '</h1>' }));
    await page.goto(origin + '/brand/resources/recipes/new');
    const recipeName = page.getByRole('textbox', { name: 'Recipe Name' });
    await recipeName.fill('Unsaved recipe');
    assert.equal(await page.locator('iframe').count(), 0);
    await page.getByRole('group', { name: 'Recipe actions', exact: true }).getByRole('button', { name: 'Preview', exact: true }).click();
    const frame = page.frameLocator('iframe[data-consumer-home]');
    await frame.getByRole('heading', { name: 'Unsaved recipe' }).waitFor();
    await page.getByRole('link', { name: 'Back to editor' }).click();
    assert.equal(await recipeName.inputValue(), 'Unsaved recipe');
    assert.equal(await page.locator('iframe').count(), 0);
  } finally {
    await browser.close();
  }
});
