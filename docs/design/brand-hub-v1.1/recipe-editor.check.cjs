const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { revealAction } = require('./action-menu-test.cjs');

const origin = 'http://127.0.0.1:4180';
const path = '/brand/resources/recipes';
const cover = origin + '/brand-ui-assets/recipe-ingredients/greek-yogurt.webp';
const fixtureCover = 'https://recipe-test.invalid/cover.webp';
const imageFile = { name: 'recipe.webp', mimeType: 'image/webp', buffer: Buffer.from('test upload fixture') };
const record = (id, title, enabled, updatedAt) => ({ id, title, enabled, updatedAt,
  imageUrl: null, totalTime: 15, servings: 1, ingredients: [], body: '' });

function listFixture(channel) {
  return channel === 'amazon' ? [record('amazon', 'Amazon toast', true, '2026-12-03T04:00:00Z')] : [
    record('draft', 'Berries', false, '2026-12-03T01:00:00Z'),
    record('published', 'Morning oats', true, '2026-12-03T04:00:00Z'),
  ];
}

test('Recipes preserves edits on failures, supports actual controls and fits desktop windows', async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const dtc = listFixture('dtc');
  let failNextSave = true, failUpload = true, failAI = true;
  const { recipeAmount } = await import('../../../src/hommio/recipe-presentation.js');
  const previewRecipes = new Map();
  const previewPayloads = new Map();
  let previewCount = 0;
  await page.route('https://recipe-test.invalid/**', async route => route.fulfill({ response: await route.fetch({ url: cover }) }));
  await page.route('**/api/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin || !url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname !== '/api/admin/recipes') {
      await route.fulfill({ status: 401, json: { error: 'Sign in' } });
      return;
    }
    const scope = url.searchParams.get('scope');
    const rows = url.searchParams.get('channel') === 'dtc' ? dtc : listFixture('amazon');
    if (req.method() === 'GET') {
      if (scope === 'detail') return route.fulfill({ json: { recipe: rows.find(row => row.id === url.searchParams.get('id')) } });
      return route.fulfill({ json: { recipes: rows } });
    }
    const body = req.postDataJSON();
    if (scope === 'preview') {
      const sn = body.previewSn || 'PREVIEW-RECIPE-FIXTURE-' + (++previewCount);
      const previewRecipe = body.content
        ? { id: 'draft', title: body.title || 'Untitled recipe', imageUrl: null,
          body: body.content.instructions.join('\n'), ingredients: body.content.ingredients.filter(ingredient => ingredient.name)
            .map(ingredient => ({ ...ingredient, amount: recipeAmount(Number(ingredient.quantity), ingredient.unit) || '' })) }
        : { ...rows.find(row => row.id === body.id), ingredients: [] };
      previewRecipes.set(sn, previewRecipe);
      previewPayloads.set(sn, body);
      return route.fulfill({ json: { sn, recipeId: previewRecipe.id } });
    }
    if (url.searchParams.get('asset') === 'cover') {
      if (failUpload) {
        failUpload = false;
        return route.fulfill({ status: 503, json: { error: 'Could not upload the recipe image. Try again.' } });
      }
      return route.fulfill({ json: { imageUrl: fixtureCover, thumbnailUrl: fixtureCover } });
    }
    if (body.action === 'description') {
      if (failAI) {
        failAI = false;
        return route.fulfill({ status: 503, json: { error: 'Try again or write it manually.' } });
      }
      return route.fulfill({ json: { description: 'Rinse the berries and stir the yogurt.' } });
    }
    if (body.action === 'ingredient-image') {
      return route.fulfill({ json: { status: 'fallback', message: 'No matching image. A placeholder is shown.' } });
    }
    if (failNextSave) {
      failNextSave = false;
      return route.fulfill({ status: 503, json: { error: 'Could not save the recipe. Try again.' } });
    }
    const id = body.id || 'new-recipe';
    const stored = { ...record(id, body.title, body.enabled, '2026-12-03T05:00:00Z'), imageUrl: body.imageUrl, content: body.content };
    const index = dtc.findIndex(row => row.id === id);
    if (index < 0) dtc.push(stored);
    else dtc[index] = stored;
    await route.fulfill({ json: { id } });
  });

  await page.route(url => url.origin === 'http://127.0.0.1:5173' && url.pathname.startsWith('/api/consumer/cards/PREVIEW-RECIPE-FIXTURE-'), route => {
    const pathname = new URL(route.request().url()).pathname;
    const sn = pathname.split('/')[4];
    if (pathname.endsWith('/events')) return route.fulfill({ status: 204 });
    if (pathname.endsWith('/shopping')) return route.fulfill({ json: { items: [], recipes: [previewRecipes.get(sn)] } });
    return route.fulfill({ json: { sn, brand:'Fixture', channel:'dtc', banners:[], products:[] } });
  });

  const button = name => page.getByRole('button', { name, exact: true });
  const link = name => page.getByRole('link', { name, exact: true });
  const field = name => page.getByLabel(name, { exact: true });
  const go = suffix => page.goto(origin + path + suffix, { waitUntil: 'domcontentloaded' });
  const painted = locator => locator.evaluate(el => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
    const rect = el.getBoundingClientRect();
    resolve(rect.top < innerHeight && rect.bottom > 0 ? performance.now() : Infinity);
  }))));
  const measure = async (action, locator) => {
    await page.evaluate(() => document.addEventListener('click', () => performance.mark('recipe-click'), { capture: true, once: true }));
    await action.click();
    return await painted(locator) - await page.evaluate(() => performance.getEntriesByName('recipe-click').at(-1).startTime);
  };

  try {
    await go('?channel=dtc');
    const title = link('Morning oats');
    const listDirect = await painted(title);
    await (await revealAction(page, 'button', 'Preview Morning oats')).click();
    const savedPreview = page.getByRole('dialog', { name: 'Consumer Preview' });
    await savedPreview.locator('.in-preview-screen iframe').waitFor();
    assert.match(await savedPreview.locator('iframe').getAttribute('src'), /:5173\/p\/.+\/shopping\/recipes\/published$/);
    await savedPreview.frameLocator('iframe').getByRole('heading', { name: 'Morning oats', level: 1 }).waitFor();
    const phone = await savedPreview.locator('iframe').boundingBox();
    assert.ok(phone && Math.abs(phone.width / phone.height - 9 / 16) < .01);
    await savedPreview.frameLocator('iframe').locator('.card-published-recipe').waitFor();
    await savedPreview.getByRole('button', { name: 'Done', exact: true }).click();
    await field('Sort by').selectOption('oldest');
    assert.match(await page.locator('.recipe-table tbody tr').first().innerText(), /Berries/);
    await field('Status').selectOption('published');
    await link('Berries').waitFor({ state: 'hidden' });
    await field('Search recipes').fill('absent');
    await page.getByText('No recipes match these filters.').waitFor();
    await link('Products').click();
    const listClick = await measure(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Recipes', exact: true }), title);
    const editClick = await measure(await revealAction(page, 'link', 'Edit Morning oats'), field('Recipe Name'));
    assert.equal(await field('Recipe Name').inputValue(), 'Morning oats');
    await go('/published/edit?channel=dtc');
    const editDirect = await painted(field('Recipe Name'));
    for (const time of [listDirect, listClick, editClick, editDirect]) assert.ok(time < 1000);
    console.log('1280px fixture list direct / click, edit direct / click (ms):', [listDirect, listClick, editDirect, editClick].map(Math.round).join(' / '));

    await page.locator('.heading-title').getByRole('link',{name:'Back to Recipes',exact:true}).click();
    await link('Create Recipe').click();
    await page.getByRole('heading', { name: 'Create Recipe', exact: true }).waitFor();
    const inlinePreview = page.locator('aside.recipe-preview-panel');
    await inlinePreview.locator('.in-preview-screen iframe').waitFor();
    const inlineFrame = inlinePreview.frameLocator('iframe');
    await inlineFrame.getByRole('heading', { name: 'Untitled recipe', level: 1 }).waitFor();
    const inlineSn = new URL(await inlinePreview.locator('iframe').getAttribute('src')).pathname.split('/')[2];
    const inlinePhone = await inlinePreview.locator('iframe').boundingBox();
    assert.ok(inlinePhone && Math.abs(inlinePhone.width / inlinePhone.height - 9 / 16) < .01);
    await (await revealAction(page, 'button', 'Publish')).click();
    assert.equal(await field('Recipe Name').getAttribute('aria-invalid'), 'true');
    assert.equal(await field('Recipe Name').evaluate(el => el === document.activeElement), true);
    await field('Recipe Name').fill('Fresh bowl');
    await inlineFrame.getByRole('heading', { name: 'Fresh bowl', level: 1 }).waitFor();
    assert.equal(await field('Recipe Name').evaluate(el => el === document.activeElement), true);
    assert.equal(new URL(await inlinePreview.locator('iframe').getAttribute('src')).pathname.split('/')[2], inlineSn);
    await field('Description').fill('My existing description');
    await (await revealAction(page, 'button', 'Save Draft')).click();
    await page.getByText('Could not save the recipe. Try again.').waitFor();
    assert.equal(await field('Recipe Name').inputValue(), 'Fresh bowl');

    const fileChooser = page.waitForEvent('filechooser');
    await button('Upload image').click();
    await (await fileChooser).setFiles(imageFile);
    await button('Retry upload').waitFor();
    await button('Retry upload').click();
    await page.getByText('Image uploaded.', { exact: true }).waitFor();
    await (await revealAction(page, 'button', 'Remove image')).click();
    await page.getByText('Upload image', { exact: true }).waitFor();
    await field('Recipe Image').setInputFiles(imageFile);
    await page.getByText('Image uploaded.', { exact: true }).waitFor();
    await field('Recipe Image').setInputFiles(imageFile);
    await page.getByText('Image uploaded.', { exact: true }).waitFor();

    await field('Total Time (minutes)').fill('15');
    await field('Ingredient Name').fill('Greek Yogurt');
    await field('Quantity').fill('0.75');
    await field('Unit').selectOption('Cup');
    await button('Add Ingredient').click();
    await field('Ingredient Name').nth(1).fill('Example unmatched ingredient');
    await field('Quantity').nth(1).fill('0.5');
    await field('Unit').nth(1).selectOption('Other');
    await field('Custom Unit').fill('handful');
    await page.getByText('No matching image. A placeholder is shown.').waitFor();
    await page.locator('[data-kind="ingredients"] .recipe-drag').nth(1).dragTo(page.locator('.recipe-row[data-kind="ingredients"]').first());
    assert.equal(await field('Ingredient Name').first().inputValue(), 'Example unmatched ingredient');
    await (await revealAction(page, 'button', 'Remove ingredient 1')).click();
    await page.getByRole('dialog', { name: 'Remove ingredient?' }).getByRole('button', { name: 'Remove', exact: true }).click();
    assert.equal(await field('Ingredient Name').count(), 1);

    await field('Step Description').fill('Stir the yogurt.');
    await button('Add Step').click();
    await field('Step Description').nth(1).fill('Rinse the berries.');
    await page.locator('[data-kind="instructions"] .recipe-drag').nth(1).dragTo(page.locator('.recipe-row[data-kind="instructions"]').first());
    assert.equal(await field('Step Description').first().inputValue(), 'Rinse the berries.');
    await inlineFrame.locator('.card-recipe-instructions').filter({ hasText: /Rinse the berries.*Stir the yogurt./s }).waitFor();
    await button('Generate with AI').click();
    await page.getByText('Try again or write it manually.', { exact: true }).waitFor();
    assert.equal(await field('Description').inputValue(), 'My existing description');
    await button('Generate with AI').click();
    await button('Use description').waitFor();
    assert.equal(await field('Description').inputValue(), 'My existing description');
    await button('Use description').click();
    assert.equal(await field('Description').inputValue(), 'Rinse the berries and stir the yogurt.');
    await inlineFrame.getByText('· ¾ Cup', { exact: true }).waitFor();
    await field('Servings').fill('2');
    await expectPreviewServings();
    async function expectPreviewServings() {
      await page.waitForEvent('response', response => response.url().includes('scope=preview') &&
        response.request().postDataJSON()?.content?.servings === '2');
      assert.equal(previewPayloads.get(inlineSn).content.servings, '2');
    }

    for (const width of [1024, 1280, 1920, 760]) {
      await page.setViewportSize({ width, height: 860 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), width + 'px page overflow');
      assert.ok(await (await revealAction(page, 'button', 'Publish')).isVisible());
      await (await revealAction(page, 'button', 'Preview')).click();
      const preview = page.getByRole('dialog', { name: 'Consumer Preview' }).frameLocator('iframe');
      await preview.getByRole('heading', { name: 'Fresh bowl', level: 1 }).waitFor();
      assert.match(await preview.locator('.card-recipe-instructions').innerText(), /Rinse the berries/);
      const modalSrc = await page.getByRole('dialog', { name: 'Consumer Preview' }).locator('iframe').getAttribute('src');
      assert.notEqual(new URL(modalSrc).pathname.split('/')[2], inlineSn);
      await page.getByRole('dialog', { name: 'Consumer Preview' }).getByText('Connected to the consumer dev server.').waitFor();
      await button('Done').click();
      await inlineFrame.getByRole('heading', { name: 'Fresh bowl', level: 1 }).waitFor();
    }
    await page.locator('.heading-title').getByRole('link',{name:'Back to Recipes',exact:true}).click();
    await page.getByRole('dialog', { name: 'Unsaved Changes' }).getByRole('button', { name: 'Save', exact: true }).click();
    await link('Fresh bowl').waitFor();
    await (await revealAction(page, 'link', 'Edit Fresh bowl')).click();
    assert.equal(await field('Description').inputValue(), 'Rinse the berries and stir the yogurt.');
    await (await revealAction(page, 'button', 'Publish')).click();
    await page.getByText('Recipe published.', { exact: true }).waitFor();
    await go('?channel=amazon');
    await link('Amazon toast').waitFor();
    assert.equal(await link('Fresh bowl').count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
