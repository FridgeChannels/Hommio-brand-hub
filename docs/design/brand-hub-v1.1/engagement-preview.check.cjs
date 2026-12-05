const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { chromium } = require('playwright');

const origin = 'http://127.0.0.1:4180';
const groups = [{ id: 'morning', name: 'Morning' }, { id: 'evening', name: 'Evening' }, { id: 'quiet', name: 'Quiet' }];
const campaign = { id: 'launch', name: 'Winter launch', status: 'published', audienceGroups: groups };
const actualConsumer = process.env.BRAND_PREVIEW_USE_CONSUMER === '1';

test('saved DTC Survey preview restores edits only while the stored draft remains current', async () => {
  const browser = await chromium.launch({ channel: process.env.HUB_CHROME_CHANNEL || 'chrome' });
  const path = '/brand/resources/surveys/82400000-0000-4000-8000-000000000081';
  const id = path.split('/').pop();
  const title = 'Saved flavor survey';
  let survey = {
    id, channel: 'dtc', title, revision: 1, lifecycleState: 'draft', audience: [],
    startsAt: '2026-12-05T00:00:00Z', endsAt: '2026-12-06T00:00:00Z', repeatDays: 0,
    points: 3, maxPoints: 12, hasHistory: false,
    questions: [{ id: 'q1', prompt: 'Saved question?', options: ['Berry', 'Vanilla'], required: true }],
    summary: { filled: 0, questions: [] },
  };
  const writes = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.clock.setFixedTime(new Date('2026-12-05T12:00:00Z'));
    page.setDefaultTimeout(5000);
    const html = readFileSync(join(__dirname, 'index.html'), 'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
    await page.route(origin + '/brand/**', route => route.fulfill({ contentType: 'text/html', body: html }));
    await page.route(origin + '/api/**', route => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() !== 'GET') writes.push(url.pathname);
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: {
        customer: { id: 824, nickname: 'QA Brand' }, access: { canWriteConfig: true },
      } });
      if (url.pathname === '/api/admin/surveys') return route.fulfill({ json: {
        channel: 'dtc', surveys: [survey], dimensions: [],
      } });
      return route.fulfill({ json: {} });
    });
    await page.goto(origin + path);
    const question = page.getByLabel('Question text', { exact: true });
    const points = page.getByLabel('Points per submission', { exact: true });
    const editorActions = page.locator('main .page-head');
    const openPreview = async () => {
      await editorActions.getByRole('button', { name: 'Actions for ' + title, exact: true }).click();
      await editorActions.getByRole('button', { name: 'Preview', exact: true }).click();
      const frame = page.frameLocator('[data-ep-result] iframe[data-consumer-home]');
      await frame.getByText('Unsaved question?', { exact: true }).waitFor();
      return frame;
    };
    await question.fill('Unsaved question?');
    await points.fill('7');
    const frame = await openPreview();
    await frame.getByRole('radio', { name: 'Berry', exact: true }).check();
    await frame.getByRole('button', { name: 'Complete preview', exact: true }).click();
    await frame.getByText('Survey complete. Thank you for sharing your preferences.', { exact: true }).waitFor();
    await page.getByRole('link', { name: 'Back to editor', exact: true }).click();
    assert.equal(await question.inputValue(), 'Unsaved question?');
    assert.equal(await points.inputValue(), '7');
    assert.deepEqual(writes, []);

    await openPreview();
    survey = { ...survey, revision: 2, lifecycleState: 'scheduled' };
    await page.getByRole('link', { name: 'Back to editor', exact: true }).click();
    await page.getByText('Active · Read only', { exact: true }).waitFor();
    await page.getByText('Saved question?', { exact: true }).waitFor();
    assert.equal(await question.count(), 0);
    assert.equal(await page.getByText('Unsaved question?', { exact: true }).count(), 0);
    assert.deepEqual(writes, []);
  } finally { await browser.close(); }
});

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
