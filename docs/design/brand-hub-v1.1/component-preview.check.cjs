const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

const hub = 'http://127.0.0.1:4180';
const consumer = 'http://127.0.0.1:5173';
const id = 'ee111aa9-af2f-4b22-9654-88fc181f673e';
const recipe = {
  id, title: 'Citrus Spritz', enabled: true, servings: 1, ingredients: [
    { name: 'Orange juice', quantity: 60, amount: '60 ml', unit: 'ml', aliases: [], product: null },
  ], body: 'Mix and serve.', updatedAt: '2026-12-09T00:00:00Z',
};
const survey = {
  id, title: 'Favorite flavor', revision: 1, lifecycleState: 'scheduled', audience: [],
  startsAt: '2099-01-01T00:00:00Z', endsAt: '2099-02-01T00:00:00Z', summary: { filled: 0, questions: [] },
  completionRule: 'all',
  questions: [
    { id: 'question', prompt: 'Which flavor?', options: ['Berry', 'Orange'], required: true },
    ...Array.from({ length: 6 }, (_, index) => ({
      id: 'note-' + index, prompt: 'Tasting note ' + (index + 1),
      questionType: 'text_input', options: [], required: false,
    })),
  ],
};
const subscription = { id: 'subscription', label: 'My subscription', url: 'https://shop.example/account' };
const savedDestination = 'https://shop.example/subscriptions';
const banner = { title: 'Saved launch', imageUrl: hub + '/fixture-banner.svg', alt: 'Saved launch cover',
  ctaLabel: 'Shop now', destinationType: 'product', productId: 'b2cd16ec-793e-4784-bc71-893c57ffe1e6',
  detail: '$21.99', detailCaption: 'Box of 9', url: 'https://shop.example/products/launch' };
const account = { customer: { id: 826, nickname: 'Preview QA' }, authUser: { id: 'operator' },
  channels: ['dtc', 'amazon'], access: { canWriteConfig: true } };
const html = readFileSync(join(__dirname, 'index.html'), 'utf8').replace('<head>',
  '<head><base href="/brand-ui-assets/"><meta name="hommio-consumer-origin" content="' + consumer + '">' +
  '<script id="brand-account" type="application/json">' + JSON.stringify(account) + '</script>');

async function withPage(run) {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(4500);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('requestfailed', request => errors.push(request.url() + ' ' + request.failure()?.errorText));
    const writes = [];
    let savedShortcut = { ...subscription, cardUrl: subscription.url };
    let styleRevision = '2px';
    await page.route(hub + '/brand/**', route => route.fulfill({ contentType: 'text/html', body: html }));
    await page.route(hub + '/fixture-banner.svg', route => route.fulfill({ contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="390" height="520"><rect width="390" height="520" fill="blue"/></svg>' }));
    // The parent is a fulfilled fixture, so use the test client to read the loopback consumer.
    await page.route(consumer + '/**', async route => {
      const { pathname: path, searchParams } = new URL(route.request().url());
      if (path === '/for-you-preview.html' && searchParams.get('component') === 'banner') {
        return route.fulfill({ contentType: 'text/html', body: `<!doctype html>
          <style>body{margin:2rem auto;text-align:center} dialog{max-width:92%;overflow-wrap:anywhere}</style><button hidden></button>
          <dialog><p></p><form method="dialog"><button>Close</button></form></dialog><script>
          const host = ${JSON.stringify(hub)};
          const protocol = 'hommio-component-preview';
          const send = (type, data) => parent.postMessage({ protocol, version: 1, type, ...data }, host);
          addEventListener('message', ({ origin, source, data }) => {
            if (origin !== host || source !== parent || data.protocol !== protocol) return;
            if (data.type === 'hello') return send('ready');
            if (data.type !== 'show') return;
            const { session, data: { banner } } = data;
            const button = document.querySelector('button');
            const dialog = document.querySelector('dialog');
            button.textContent = banner.ctaLabel;
            button.hidden = false;
            button.onclick = () => {
              dialog.querySelector('p').textContent = banner.url;
              dialog.showModal();
              send('action', { session, name: 'banner_destination' });
            };
            send('painted', { session });
          });
          </script>` });
      }
      const response = await route.fetch();
      const style = '.quikr-heading h1 { letter-spacing: ' + styleRevision + ' !important; }';
      if (/\/assets\/CardQuikr-[^/]+\.css$/.test(path))
        return route.fulfill({ response, body: (await response.text()) + '\n' + style });
      if (path.endsWith('/quikr.css')) {
        const body = (await response.text()) + '\n__vite__updateStyle("quikr-preview-fixture", ' + JSON.stringify(style) + ');';
        return route.fulfill({ response, body });
      }
      return route.fulfill({ response });
    });
    await page.route(hub + '/api/**', route => {
      const request = route.request();
      const url = new URL(request.url());
      const path = url.pathname;
      if (path === '/api/auth/me') return route.fulfill({ json: account });
      if (path === '/api/admin/component-preview/appearance') return route.fulfill({ json: { appearance: { name: 'Preview QA' } } });
      if (path === '/api/admin/component-preview/banner') return route.fulfill({ json: { banner } });
      if (path === '/api/admin/campaigns') return route.fulfill({ json: { campaigns: [{ id, status: 'draft', revision: 1,
        name: banner.title, draft: { name: banner.title, priority: 3, startsAt: '2026-01-01T00:00:00Z',
          endsAt: '2099-01-01T00:00:00Z', audienceMode: 'all', banner }, blocks: [] }] } });
      if (path === '/api/admin/campaigns/banner-page') return route.fulfill({ json: { page: { title: banner.title, url: banner.url } } });
      if (path === '/api/admin/campaigns/banner-products') return route.fulfill({ json: { products: [{ id: banner.productId, title: banner.title }] } });
      if (path === '/api/admin/component-preview/recipe') {
        assert.equal(request.postDataJSON().id, id);
        return route.fulfill({ json: { recipe } });
      }
      if (path === '/api/admin/component-preview/quikr') {
        if (request.method() === 'GET') return route.fulfill({ json: { shortcuts: [savedShortcut] } });
        const found = request.postDataJSON().question === 'How do I manage my subscription?';
        const results = found ? [{ ...savedShortcut, id: 'shortcut:subscription', title: savedShortcut.label, source: 'link' }] : [];
        return route.fulfill({ json: { found, result: results[0] ?? null, results, explanation: found ? 'Found.' : 'No match.' } });
      }
      if (path === '/api/admin/quikr') {
        if (request.method() === 'POST') {
          const payload = request.postDataJSON();
          if (payload.action === 'validate-link') return route.fulfill({ json: { cardUrl: payload.url, linkIssue: null } });
          writes.push({ path, data: payload });
          if (payload.action === 'save-shortcut') savedShortcut = { id: payload.id, label: payload.label,
            url: payload.url, cardUrl: payload.url };
        }
        return route.fulfill({ json: { shortcuts: [savedShortcut] } });
      }
      if (path === '/api/admin/profile-preview') return route.fulfill({ json: {
        session: 'PREVIEW-HUB-CC111AA9-AF2F-4B22-9654-88FC181F673E', expiresAt: Date.now() + 300000,
        published: { home: { brand: 'Preview QA', channel: 'dtc', products: [], banners: [] }, placements: [] },
      } });
      if (path === '/api/admin/profile-preview/options') return route.fulfill({ json: { filters: [], drafts: [], batches: [] } });
      if (path === '/api/admin/profile-preview/section') return route.fulfill({ json: { shortcuts: [savedShortcut] } });
      if (request.method() === 'POST') writes.push({ path, data: request.postDataJSON() });
      if (path === '/api/admin/recipes') return route.fulfill({ json: { recipes: [recipe], recipe } });
      if (path === '/api/admin/surveys') return route.fulfill({ json: { surveys: [survey] } });
      return route.fulfill({ json: {} });
    });
    const frame = module => page.frameLocator('iframe[title="' + module + ' consumer preview"]');
    try {
      await run(page, frame, writes, revision => { styleRevision = revision; });
    } catch (error) {
      console.error(errors, await page.locator('iframe')
        .evaluateAll(frames => frames.map(frame => [frame.title, frame.src, frame.inert])));
      throw error;
    }
  } finally {
    await browser.close();
  }
}

test('Banner Review opens its saved destination without a preview log control or request', () => withPage(async (page, frame, writes) => {
  const path = '/brand/magnets/campaigns/' + id + '?step=review';
  const preview = page.locator('[data-component-preview="banner"]');
  const button = frame('banner').getByRole('button', { name: /Shop now/ });
  const open = performance.now();
  await page.goto(hub + path, { waitUntil: 'commit' });
  await button.waitFor();
  const direct = Math.round(performance.now() - open);
  assert.equal(await page.getByRole('checkbox', { name: 'Record preview log' }).count(), 0);
  for (const [width, zoom] of [[809, 1], [1280, 1], [1920, 1], [1150, 1.5]]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(value => { document.documentElement.style.zoom = value; }, zoom);
    assert.ok(await preview.evaluate(el => {
      const bounds = el.getBoundingClientRect();
      const main = document.querySelector('main').getBoundingClientRect();
      return bounds.left >= main.left - 1 && bounds.right <= innerWidth + 1;
    }));
    if (zoom === 1) await button.click();
    else await button.press('Enter');
    const dialog = frame('banner').getByRole('dialog');
    await dialog.getByText(banner.url, { exact: true }).waitFor();
    const close = dialog.getByRole('button', { name: 'Close' });
    if (zoom === 1) await close.click();
    else await close.press('Enter');
  }
  await page.evaluate(() => { document.documentElement.style.zoom = 1; });
  await page.getByRole('button', { name: '03 Creative', exact: true }).click();
  const change = performance.now();
  await page.getByRole('button', { name: '04 Review & Publish', exact: true }).click();
  await button.waitFor();
  console.log(`Banner CTA paint (direct/step): ${direct}/${Math.round(performance.now() - change)} ms`);
  assert.deepEqual(writes.filter(({ path }) => path === '/api/admin/component-preview'), []);
}));

test('Survey detail opens and completes the real isolated reading and response component', () => withPage(async (page, frame, writes) => {
  const path = '/brand/resources/surveys/' + id;
  await page.setViewportSize({ width: 809, height: 650 });
  await page.goto(hub + path);
  await page.getByRole('button', { name: 'Actions for Favorite flavor' }).click();
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  const survey = frame('survey');
  await survey.getByRole('group', { name: 'Which flavor?' }).waitFor();
  await survey.getByRole('button', { name: 'Submit answers' }).click();
  assert.equal(await survey.getByRole('radio', { name: 'Orange' }).evaluate(input => input.validity.valueMissing), true);
  assert.equal(await survey.getByText('Survey complete.', { exact: true }).count(), 0);
  await survey.getByRole('radio', { name: 'Orange' }).check();
  await survey.getByRole('group', { name: 'Which flavor?' }).hover();
  await page.mouse.wheel(0, 1500);
  const consumerFrame = page.frames().find(child => new URL(child.url()).searchParams.get('component') === 'survey');
  await consumerFrame.waitForFunction(() => {
    const questions = document.querySelector('.earn-survey-questions');
    const finalField = questions.lastElementChild.querySelector('textarea').getBoundingClientRect();
    const viewport = questions.getBoundingClientRect();
    return questions.scrollTop > 0 && finalField.top >= viewport.top && finalField.bottom <= viewport.bottom + 1;
  }, undefined, { timeout: 2500 });
  await survey.getByRole('group', { name: 'Tasting note 6' }).getByRole('textbox').fill('Good finish');
  await survey.getByRole('button', { name: 'Submit answers' }).click();
  await survey.getByText('Survey complete.', { exact: true }).waitFor();
  assert.equal(await survey.getByRole('navigation').count(), 0);
  assert.equal(new URL(page.url()).pathname, path);
  assert.deepEqual(writes, []);
}));

test('Recipe list previews only the saved recipe and updates quantities with servings', () => withPage(async (page, frame, writes) => {
  const path = '/brand/resources/recipes';
  await page.goto(hub + path);
  await page.getByRole('button', { name: 'Actions for Citrus Spritz' }).click();
  await page.getByRole('button', { name: 'Preview Citrus Spritz' }).click();
  const recipe = frame('recipe');
  await recipe.getByRole('heading', { name: 'Citrus Spritz' }).waitFor();
  await recipe.getByRole('combobox', { name: 'Servings' }).selectOption('2');
  await recipe.getByText(/120.*ml/i).waitFor();
  assert.equal(await recipe.getByRole('navigation').count(), 0);
  assert.equal(new URL(page.url()).pathname, path);
  assert.deepEqual(writes, []);
}));

test('Quikr settings previews the saved link, handles no match, and shares the consumer stylesheet', () => withPage(async (page, frame, writes, setStyle) => {
  const path = '/brand/resources/quikr';
  await page.goto(hub + path);
  await page.getByRole('rowgroup', { name: 'Manage subscription', exact: true }).getByRole('button', { name: 'Edit' }).click();
  const editor = page.getByRole('dialog', { name: 'Edit request configuration' });
  await editor.getByRole('textbox', { name: 'Destination URL' }).fill(savedDestination);
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await page.getByText(savedDestination, { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  const quikr = frame('quikr');
  const letterSpacing = view => view.getByRole('heading', { name: 'Quikr', exact: true })
    .evaluate(heading => getComputedStyle(heading).letterSpacing);
  await quikr.getByRole('button', { name: 'Type', exact: true }).click();
  assert.equal(await letterSpacing(quikr), '2px');
  await quikr.getByRole('textbox', { name: 'Ask Quikr' }).fill('How do I manage my subscription?');
  await quikr.getByRole('button', { name: 'Search', exact: true }).click();
  await quikr.getByRole('log').getByRole('button', { name: 'My subscription' }).click();
  await quikr.getByRole('dialog').getByText(savedDestination, { exact: true }).waitFor();
  await quikr.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await quikr.getByRole('textbox', { name: 'Ask Quikr' }).fill('Unmatched question');
  await quikr.getByRole('button', { name: 'Search', exact: true }).click();
  await quikr.getByText('No match.', { exact: true }).waitFor();
  assert.equal(await quikr.getByRole('navigation').count(), 0);
  assert.equal(new URL(page.url()).pathname, path);
  assert.deepEqual(writes, [{ path: '/api/admin/quikr', data: {
    action: 'save-shortcut', channel: 'dtc', id: 'subscription', label: subscription.label, url: savedDestination,
  } }]);

  await page.getByRole('dialog', { name: 'Quikr preview' }).getByRole('button', { name: 'Close', exact: true }).click();
  setStyle('4px');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await quikr.getByRole('button', { name: 'Type', exact: true }).waitFor();
  assert.equal(await letterSpacing(quikr), '4px');
  await page.getByRole('dialog', { name: 'Quikr preview' }).getByRole('button', { name: 'Close', exact: true }).click();
  await page.goto(hub + '/brand/settings/preview');
  const fullPreview = page.frameLocator('iframe');
  await fullPreview.getByRole('link', { name: 'Quikr', exact: true }).click();
  await fullPreview.getByRole('button', { name: 'Type', exact: true }).waitFor();
  assert.equal(await letterSpacing(fullPreview), '4px');
}));
