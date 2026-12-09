const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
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

test('Recipe search and status stay white while their options are loading', async t => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1259, height: 886 } });
    const html = readFileSync(join(__dirname, 'index.html'), 'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
    const listRequest = Promise.withResolvers();
    await page.route(origin + '/brand/**', route => route.fulfill({ contentType: 'text/html', body: html }));
    await page.route(origin + '/api/**', async route => {
      const { pathname } = new URL(route.request().url());
      if (pathname === '/api/auth/me') return route.fulfill({ json: { customer: { id: 826 }, access: { canWriteConfig: true } } });
      if (pathname !== '/api/admin/recipes') return route.fulfill({ json: {} });
      await listRequest.promise;
      return route.fulfill({ json: { recipes: listFixture('dtc') } });
    });
    await page.goto(origin + path, { waitUntil: 'commit' });
    const status = page.getByRole('combobox', { name: 'Status', exact: true });
    const search = page.getByRole('searchbox', { name: 'Search recipes', exact: true });
    for (const field of [status, search]) assert.equal(await field.isDisabled(), true);
    for (const surface of [status, page.locator('.page-search')]) {
      assert.equal(await surface.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(255, 255, 255)');
    }
    const title = page.getByRole('link', { name: 'Morning oats', exact: true });
    const release = await page.evaluate(() => performance.now());
    listRequest.resolve();
    await title.waitFor();
    const paint = locator => locator.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())))));
    t.diagnostic('Saved recipe painted at ' + Math.round(await paint(title)) + ' ms after navigation, ' + Math.round(await paint(title) - release) + ' ms after releasing the delayed list');
    await status.selectOption('published');
    await search.fill('absent');
    await page.getByText('No recipes match these filters.').waitFor();
    await page.locator('#sidebar').getByRole('link', { name: 'Products', exact: true }).click();
    await page.evaluate(() => document.addEventListener('click', () => performance.mark('open-recipes'), { capture: true, once: true }));
    await page.locator('#sidebar').getByRole('link', { name: 'Recipes', exact: true }).click();
    t.diagnostic('Saved recipe painted ' + Math.round(await paint(title) - await page.evaluate(() => performance.getEntriesByName('open-recipes')[0].startTime)) + ' ms after sidebar click');
  } finally {
    await browser.close();
  }
});

test('Ingredient photos upload independently and persist on the selected rows', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1259, height: 886 } });
    page.setDefaultTimeout(4000);
    const html = readFileSync(join(__dirname, 'index.html'), 'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
    const edit = origin + path + '/photo-fixture/edit';
    const old = 'https://recipe-test.invalid/original.webp';
    const uploaded = ['https://recipe-test.invalid/tomato.webp','https://recipe-test.invalid/egg.webp'];
    const recipe = { ...record('photo-fixture', 'Ingredient photos', false, '2026-12-04T03:00:00Z'), imageUrl:fixtureCover,
      content:{ totalTime:'10',servings:'1',instructions:['Combine ingredients.'], ingredients:[
        { name:'Tomato',quantity:'1',unit:'Piece',imageUrl:old }, { name:'Egg',quantity:'2',unit:'Piece',imageUrl:null },
      ] } };
    const saves = [];
    let uploads = 0;
    let finishSecond;
    const secondPending = new Promise(resolve=>{finishSecond=resolve;});
    await page.route(origin + path + '/**', route=>route.fulfill({contentType:'text/html',body:html}));
    await page.route('https://recipe-test.invalid/**', async route=>route.fulfill({response:await route.fetch({url:cover})}));
    await page.route(origin + '/api/**', async route=>{
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname === '/api/auth/me') return route.fulfill({json:{customer:{id:826},access:{canWriteConfig:true}}});
      if (url.pathname !== '/api/admin/recipes') return route.fulfill({json:{}});
      if (url.searchParams.get('scope') === 'detail') return route.fulfill({json:{recipe}});
      if (request.method() === 'GET') return route.fulfill({json:{recipes:[recipe]}});
      const body = request.postDataJSON();
      if (url.searchParams.get('asset') === 'ingredient') {
        uploads++;
        if (uploads === 1) return route.fulfill({status:503,json:{error:'Could not upload the ingredient image. Try again.'}});
        const isSecond = body.image.endsWith(Buffer.from('another photo').toString('base64'));
        if (isSecond) await secondPending;
        return route.fulfill({json:{imageUrl:uploaded[isSecond?1:0]}});
      }
      if (body.action === 'ingredient-image') return route.fulfill({json:{status:'fallback'}});
      saves.push(body);
      recipe.content = body.content;
      return route.fulfill({json:{id:recipe.id}});
    });

    const rows = page.locator('.recipe-row[data-kind="ingredients"]');
    const photo = row=>row.locator('img').first();
    const save = page.getByRole('button',{name:'Save Draft',exact:true});
    const open = async()=>{
      await page.goto(edit);
      await page.getByRole('textbox',{name:'Recipe Name',exact:true}).waitFor();
    };
    const saveDraft = async()=>{
      await Promise.all([page.waitForResponse(response=>response.url().includes('response=receipt')),save.click()]);
      await page.waitForURL(origin+path);
    };
    await open();
    const swap = rows.nth(0).getByRole('button',{name:'Replace ingredient image',exact:true});
    const add = rows.nth(1).getByRole('button',{name:'Upload ingredient image',exact:true});
    await swap.waitFor();
    await add.waitFor();
    assert.equal(await photo(rows.nth(0)).getAttribute('src'),old);
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'),swap.click()]);
    await chooser.setFiles(imageFile);
    await rows.nth(0).getByRole('alert').getByText('Could not upload the ingredient image. Try again.').waitFor();
    assert.equal(await photo(rows.nth(0)).getAttribute('src'),old);
    await rows.nth(1).locator('input[type=file]').setInputFiles({...imageFile,buffer:Buffer.from('another photo')});
    await rows.nth(1).getByText('Uploading image…',{exact:true}).waitFor();
    assert.equal(await save.isDisabled(),true);
    await rows.nth(0).getByRole('button',{name:'Retry ingredient image upload',exact:true}).click();
    await rows.nth(0).locator(`img[src="${uploaded[0]}"]`).waitFor();
    assert.equal(await save.isDisabled(),true);
    finishSecond();
    await rows.nth(1).locator(`img[src="${uploaded[1]}"]`).waitFor();
    await rows.nth(0).getByRole('textbox',{name:'Ingredient Name',exact:true}).fill('Cherry tomato');
    await (await revealAction(page,'button','Move ingredient 1 down')).click();
    assert.deepEqual(await rows.locator('.recipe-ingredient-upload img').evaluateAll(images=>images.map(image=>image.src)),[uploaded[1],uploaded[0]]);
    for (const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]) {
      await page.setViewportSize({width,height:900});
      await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
      assert.ok(await photo(rows.nth(0)).isVisible());
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    await saveDraft();
    assert.deepEqual(saves[0].content.ingredients.map(row=>[row.name,row.imageUrl]),[['Egg',uploaded[1]],['Cherry tomato',uploaded[0]]]);
    await open();
    assert.equal(await photo(rows.nth(0)).getAttribute('src'),uploaded[1]);
    assert.equal(await photo(rows.nth(1)).getAttribute('src'),uploaded[0]);
    await rows.nth(0).getByRole('button',{name:'Remove ingredient image',exact:true}).click();
    await saveDraft();
    assert.deepEqual(saves[1].content.ingredients.map(row=>row.imageUrl),[null,uploaded[0]]);
  } finally { await browser.close(); }
});

test('Recipe ingredient picker ranks fuzzy product names and saves only the chosen product', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1259, height: 886 } });
    page.setDefaultTimeout(4000);
    const html = readFileSync(join(__dirname, 'index.html'), 'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
    const products = [
      { id:'salmon',title:'Fresh Salmon' }, { id:'yogurt-plain',title:'Plain Greek Yogurt' },
      { id:'yogurt',title:'Greek Yogurt' }, { id:'egg',title:'散养鲜鸡蛋' }, { id:'egg-organic',title:'有机鸡蛋' },
    ];
    const recipe = { ...record('pairing', 'Pairing fixture', false, '2026-12-04T03:00:00Z'), imageUrl:cover,
      content:{ totalTime:'10',servings:'1',instructions:['Combine ingredients.'], ingredients:[
        { name:'Greek Yogurt',quantity:'1',unit:'Cup',productId:'' },
        { name:'鸡蛋',quantity:'2',unit:'Piece',productId:'' },
        { name:'Star anise',quantity:'1',unit:'Piece',productId:'' },
      ] } };
    let productReads = 0;
    const saves = [];
    await page.route(origin + path + '/**', route=>route.fulfill({contentType:'text/html',body:html}));
    await page.route(origin + '/api/**', route => {
      const req = route.request();
      const url = new URL(req.url());
      const scope = url.searchParams.get('scope');
      if (url.pathname === '/api/auth/me') return route.fulfill({json:{customer:{id:826},access:{canWriteConfig:true}}});
      if (url.pathname !== '/api/admin/recipes') return route.fulfill({json:{}});
      if (scope === 'detail') return route.fulfill({json:{recipe}});
      if (scope === 'products') {
        productReads++;
        assert.equal(url.searchParams.get('channel'),'dtc');
        return route.fulfill({json:{products}});
      }
      const body = req.postDataJSON();
      if (body?.action === 'ingredient-image') return route.fulfill({json:{status:'fallback'}});
      saves.push(body);
      return route.fulfill({json:{id:recipe.id}});
    });
    await page.goto(origin + path + '/pairing/edit?channel=dtc');
    const rows = page.locator('.recipe-row[data-kind="ingredients"]');
    const dialog = page.getByRole('dialog',{name:'Select from Products',exact:true});
    const search = dialog.getByRole('searchbox',{name:'Search products',exact:true});
    const options = dialog.locator('.res-choice');
    const open = index=>rows.nth(index).getByRole('button',{name:'Link Product',exact:true}).click();
    await open(0);
    await search.waitFor();
    assert.equal(await search.inputValue(),'Greek Yogurt');
    assert.deepEqual(await options.locator('strong').allTextContents(),['Greek Yogurt','Plain Greek Yogurt']);
    await search.fill('Grek yougurt');
    assert.equal(await options.count(),2);
    await search.fill('a product that is not present');
    assert.equal(await options.count(),0);
    await dialog.getByText('No matching products.',{exact:true}).waitFor();
    await search.clear();
    assert.equal(await options.count(),5);
    await dialog.getByRole('button',{name:'Plain Greek Yogurt',exact:true}).press('Enter');
    await rows.nth(0).getByText('Plain Greek Yogurt',{exact:true}).waitFor();
    assert.equal(saves.length,0);

    await open(1);
    assert.equal(await search.inputValue(),'鸡蛋');
    assert.equal(await options.count(),2);
    await dialog.getByRole('button',{name:'有机鸡蛋',exact:true}).click();
    await rows.nth(1).getByText('有机鸡蛋',{exact:true}).waitFor();
    await open(2);
    await dialog.getByText('No products match this ingredient. Browse all products or search by name.',{exact:true}).waitFor();
    assert.equal(await options.count(),5);
    for (const [width, zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]) {
      await page.setViewportSize({width,height:886});
      await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
      assert.ok(await search.isVisible());
      assert.ok(await dialog.evaluate(el=>{const rect=el.getBoundingClientRect();return rect.left>=0&&rect.right<=innerWidth+1;}));
    }
    await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
    assert.equal(await rows.nth(2).getByRole('button',{name:'Link Product',exact:true}).count(),1);
    assert.equal(productReads,1);
    await Promise.all([
      page.waitForResponse(response=>response.url().includes('response=receipt')),
      page.getByRole('button',{name:'Save Draft',exact:true}).click(),
    ]);
    assert.deepEqual(saves[0].content.ingredients.map(row=>row.productId),['yogurt-plain','egg-organic','']);
  } finally { await browser.close(); }
});

test('Recipes publishes complete drafts from the list and guides incomplete drafts to the editor', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(3500);
    const recipes = [...listFixture('dtc'), {
      ...record('ready', 'Yogurt bowl', false, '2026-12-03T02:00:00Z'), imageUrl: cover,
      content: { totalTime: '15', servings: '1', ingredients: [{ name: 'Yogurt', quantity: '1', unit: 'cup', aliases: [] }],
        instructions: ['Stir the yogurt.'] },
    }];
    const writes = [];
    const reads = [];
    await page.route(origin + '/api/**', async route => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { customer: { id: 824 }, access: { canWriteConfig: true } } });
      if (url.pathname !== '/api/admin/recipes') return route.fulfill({ json: {} });
      if (req.method() === 'GET') {
        const id = url.searchParams.get('id');
        if (!id) return route.fulfill({ json: { recipes: recipes.map(({ content, ingredients, body, ...row }) => row) } });
        reads.push(id);
        return route.fulfill({ json: { recipe: recipes.find(item => item.id === id) } });
      }
      const body = req.postDataJSON();
      writes.push(body);
      if (writes.length === 1) return route.fulfill({ status: 503, json: { error: 'Could not publish. Try again.' } });
      recipes.find(item => item.id === body.id).enabled = true;
      return route.fulfill({ json: { id: body.id } });
    });

    const openList = async () => {
      const html = readFileSync(join(__dirname, 'index.html'), 'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
      await page.goto(origin + '/login', { waitUntil: 'domcontentloaded' });
      await page.evaluate(({ url, html }) => {
        history.replaceState(null, '', url);
        document.open();
        document.write(html);
        document.close();
      }, { url: path + '?channel=dtc', html });
    };
    const row = name => page.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) });
    const publish = name => row(name).getByRole('button', { name: 'Publish ' + name, exact: true });
    await openList();
    await row('Yogurt bowl').getByRole('button', { name: 'Actions for Yogurt bowl' }).waitFor();
    assert.deepEqual(await page.getByRole('columnheader').allTextContents(), ['Recipe name', 'Last updated', 'Status', 'Actions']);
    assert.equal(await row('Yogurt bowl').getByRole('cell').count(), 4);
    assert.equal(await publish('Yogurt bowl').count(), 1, 'Draft exposes Publish alongside Actions');
    assert.equal(await publish('Morning oats').count(), 0);
    assert.deepEqual(reads, []);
    for (const [width, zoom] of [[809, ''], [1920, ''], [1150, '150%']]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(value => { document.body.style.zoom = value; }, zoom);
      await publish('Yogurt bowl').scrollIntoViewIfNeeded();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.evaluate(() => { document.body.style.zoom = ''; });
    await publish('Berries').click();
    await page.waitForURL(url => url.pathname === path + '/draft/edit');
    await page.getByText('Upload a finished recipe image.', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.textContent.trim()), 'Upload image');
    assert.equal(writes.length, 0);

    await page.getByRole('link', { name: 'Back to Recipes' }).click();
    await publish('Yogurt bowl').click();
    await page.getByRole('alert').getByText('Could not publish. Try again.').waitFor();
    await row('Yogurt bowl').getByText('Draft', { exact: true }).waitFor();
    await publish('Yogurt bowl').click();
    await row('Yogurt bowl').getByText('Published', { exact: true }).waitFor();
    assert.equal(new URL(page.url()).pathname, path);
    assert.equal(await publish('Yogurt bowl').count(), 0);
    assert.equal(writes.length, 2);
    for (const write of writes) {
      assert.equal(write.id, 'ready');
      assert.equal(write.channel, 'dtc');
      assert.equal(write.enabled, true);
      assert.deepEqual(write.content.instructions, ['Stir the yogurt.']);
    }
    await openList();
    await row('Yogurt bowl').getByText('Published', { exact: true }).waitFor();
  } finally { await browser.close(); }
});

test('Recipe description is edited manually on new and saved recipes', async t => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1259, height: 886 } });
    const html = readFileSync(join(__dirname, 'index.html'), 'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
    const recipe = {
      ...record('manual-description', 'Citrus refresher', false, '2026-12-09T03:00:00Z'),
      content: { description: 'Serve cold.', totalTime: '5', servings: '1', ingredients: [], instructions: [] },
    };
    const listUrl = origin + path;
    const editUrl = listUrl + '/' + recipe.id + '/edit';
    await page.route(origin + '/brand/**', route => route.fulfill({ contentType: 'text/html', body: html }));
    await page.route(origin + '/api/**', route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { customer: { id: 824 }, access: { canWriteConfig: true } } });
      if (url.pathname !== '/api/admin/recipes') return route.fulfill({ json: {} });
      if (url.searchParams.get('scope') === 'detail') return route.fulfill({ json: { recipe } });
      if (request.method() === 'GET') return route.fulfill({ json: { recipes: [recipe] } });
      recipe.content = request.postDataJSON().content;
      return route.fulfill({ json: { id: recipe.id } });
    });

    const description = page.getByRole('textbox', { name: 'Description', exact: true });
    const generate = page.getByRole('button', { name: 'Generate with AI', exact: true });
    const recipeLink = page.getByRole('link', { name: recipe.title, exact: true });
    const paintedAt = () => description.evaluate(() => new Promise(resolve => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())));
    }));
    await page.goto(editUrl, { waitUntil: 'commit' });
    await description.waitFor();
    const directTime = await paintedAt();
    assert.equal(await description.inputValue(), 'Serve cold.');
    assert.equal(await generate.count(), 0, 'Saved recipes must offer only manual description entry');
    for (const [width, zoom] of [[809, 1], [1280, 1], [1920, 1], [1150, 1.5]]) {
      await page.setViewportSize({ width, height: 886 });
      await page.evaluate(zoom => { document.documentElement.style.zoom = zoom; }, zoom);
      assert.ok(await description.isVisible());
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    }
    await page.setViewportSize({ width: 1259, height: 886 });
    await page.evaluate(() => { document.documentElement.style.zoom = ''; });
    await description.fill('Serve immediately over ice.');
    await page.getByRole('button', { name: 'Save Draft', exact: true }).click();
    await recipeLink.waitFor();
    await recipeLink.evaluate(link => link.addEventListener('click', () => performance.mark('open-recipe'), { capture: true, once: true }));
    await recipeLink.click();
    await description.waitFor();
    const clickTime = await paintedAt() - await page.evaluate(() => performance.getEntriesByName('open-recipe')[0].startTime);
    assert.equal(await description.inputValue(), 'Serve immediately over ice.');
    t.diagnostic(`Saved description direct / list click: ${Math.round(directTime)} / ${Math.round(clickTime)} ms`);
    assert.ok(directTime < 1000 && clickTime < 1000);

    await page.getByRole('link', { name: 'Back to Recipes', exact: true }).click();
    await page.getByRole('link', { name: 'Create Recipe', exact: true }).click();
    await description.waitFor();
    assert.equal(await generate.count(), 0, 'New recipes must offer only manual description entry');
    assert.equal(await description.inputValue(), '');
    await description.fill('A new recipe description.');
    assert.equal(await description.inputValue(), 'A new recipe description.');
  } finally { await browser.close(); }
});

test('Recipes preserves edits on failures, supports actual controls and fits desktop windows', async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const dtc = listFixture('dtc');
  let failNextSave = true, failUpload = true;
  const { recipeAmount } = await import('../../../src/hommio/recipe-presentation.js');
  const previewRecipes = new Map();
  let previewCount = 0;
  await page.route('https://recipe-test.invalid/**', async route => route.fulfill({ response: await route.fetch({ url: cover }) }));
  await page.route('**/api/**', async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== origin || !url.pathname.startsWith('/api/')) return route.continue();
    if (url.pathname === '/api/auth/me') return route.fulfill({json:{customer:{id:824},access:{canWriteConfig:true}}});
    if (url.pathname === '/api/admin/campaigns') return route.fulfill({json:{campaigns:[]}});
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
      assert.equal(body.content, undefined);
      const sn = 'PREVIEW-RECIPE-FIXTURE-' + (++previewCount);
      const stored = rows.find(row => row.id === body.id);
      const content = stored.content;
      const previewRecipe = { ...stored, enabled: true,
        ...(content && { servings: Number(content.servings),
          instructions: content.instructions.map(description => ({ description })),
          ingredients: content.ingredients.filter(ingredient => ingredient.name)
            .map(ingredient => ({ ...ingredient, amount: recipeAmount(Number(ingredient.quantity), ingredient.unit) || '' })) }),
      };
      previewRecipes.set(sn, previewRecipe);
      return route.fulfill({ json: { sn, recipeId: previewRecipe.id } });
    }
    if (url.searchParams.get('asset') === 'cover') {
      if (failUpload) {
        failUpload = false;
        return route.fulfill({ status: 503, json: { error: 'Could not upload the recipe image. Try again.' } });
      }
      return route.fulfill({ json: { imageUrl: fixtureCover, thumbnailUrl: fixtureCover } });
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
    if (pathname.endsWith('/shopping')) return route.fulfill({ json: { sn, brand:'Fixture', channel:'dtc', items: [], recipes: [previewRecipes.get(sn)] } });
    return route.fulfill({ json: { sn, brand:'Fixture', channel:'dtc', banners:[], products:[] } });
  });

  const button = name => page.getByRole('button', { name, exact: true });
  const recipeActions = page.locator('main > .page-head .heading-actions');
  const recipeAction = name => recipeActions.getByRole('button', { name, exact: true });
  const link = name => page.getByRole('link', { name, exact: true });
  const field = name => page.getByLabel(name, { exact: true });
  const html = readFileSync(join(__dirname, 'index.html'), 'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
  async function go(suffix) {
    await page.goto(origin + '/login', {waitUntil:'domcontentloaded'});
    await page.evaluate(({url,html})=>{
      history.replaceState(null,'',url);
      document.open();
      document.write(html);
      document.close();
    },{url:path+suffix,html});
  }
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
    assert.equal(await field('Sort by').count(), 0);
    assert.deepEqual(await page.locator('.recipe-table tbody .order-link').allTextContents(), ['Morning oats', 'Berries']);
    await (await revealAction(page, 'button', 'Preview Morning oats')).click();
    const savedPreview = page.locator('[data-ep-result]');
    await savedPreview.locator('.in-preview-screen iframe').waitFor();
    assert.match(await savedPreview.locator('iframe').getAttribute('src'), /:5173\/p\/.+\/shopping\/recipes\/published$/);
    await savedPreview.frameLocator('iframe').getByRole('heading', { name: 'Morning oats', level: 1 }).waitFor();
    const phone = await savedPreview.locator('iframe').boundingBox();
    assert.ok(phone && Math.abs(phone.width / phone.height - 9 / 16) < .01);
    await savedPreview.frameLocator('iframe').getByRole('article',{name:'Morning oats',exact:true}).waitFor();
    await link('Back to Recipes').click();
    await page.getByRole('combobox',{name:'Status',exact:true}).selectOption('published');
    await link('Berries').waitFor({ state: 'hidden' });
    await field('Search recipes').fill('absent');
    await page.getByText('No recipes match these filters.').waitFor();
    await link('Products').click();
    const listClick = await measure(page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Recipes', exact: true }), title);
    const editClick = await measure(await revealAction(page, 'link', 'Edit Morning oats'), field('Recipe Name'));
    assert.equal(await field('Recipe Name').inputValue(), 'Morning oats');
    assert.deepEqual(await recipeActions.getByRole('button').allTextContents(), ['Preview', 'Save Changes']);
    await go('/published/edit?channel=dtc');
    const editDirect = await painted(field('Recipe Name'));
    for (const time of [listDirect, listClick, editClick, editDirect]) assert.ok(time < 1000);
    console.log('1280px fixture list direct / click, edit direct / click (ms):', [listDirect, listClick, editDirect, editClick].map(Math.round).join(' / '));

    await page.locator('.heading-title').getByRole('link',{name:'Back to Recipes',exact:true}).click();
    await link('Create Recipe').click();
    await page.getByRole('heading', { name: 'Create Recipe', exact: true }).waitFor();
    assert.deepEqual(await recipeActions.getByRole('button').allTextContents(), ['Preview', 'Save Draft', 'Publish']);
    assert.equal(await page.locator('iframe').count(),0);
    await recipeAction('Publish').click();
    assert.equal(await field('Recipe Name').getAttribute('aria-invalid'), 'true');
    assert.equal(await field('Recipe Name').evaluate(el => el === document.activeElement), true);
    await field('Recipe Name').fill('Fresh bowl');
    assert.equal(await field('Recipe Name').evaluate(el => el === document.activeElement), true);
    await field('Description').fill('My existing description');
    await recipeAction('Save Draft').click();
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
    await page.locator('[data-kind="ingredients"] .recipe-drag').nth(1).dragTo(
      page.locator('.recipe-row[data-kind="ingredients"]').first().getByRole('button', { name: 'Link Product', exact: true }));
    assert.equal(await field('Ingredient Name').first().inputValue(), 'Example unmatched ingredient');
    await (await revealAction(page, 'button', 'Remove ingredient 1')).click();
    await page.getByRole('dialog', { name: 'Remove ingredient?' }).getByRole('button', { name: 'Remove', exact: true }).click();
    assert.equal(await field('Ingredient Name').count(), 1);

    const stepHeaders = page.locator('#recipe-instructions .recipe-row-head');
    const expectStepIcons = async (step, commands) => {
      const controls = stepHeaders.nth(step - 1).getByRole('button');
      assert.equal(await controls.count(), commands.length);
      for (const [index, [label, icon]] of commands.entries()) {
        const control = controls.nth(index);
        assert.equal(await control.innerText(), '', 'Step actions must be icon-only');
        assert.equal(await control.getAttribute('aria-label'), label);
        assert.equal(await control.getAttribute('title'), label);
        assert.equal(await control.locator('svg').getAttribute('aria-hidden'), 'true');
        assert.equal(await control.evaluate((element, icon) => {
          const expected = new DOMParser().parseFromString(window.Hub.icon(icon, 16), 'text/html').body.firstElementChild;
          return element.firstElementChild.isEqualNode(expected);
        }, icon), true);
      }
    };
    await expectStepIcons(1, [['Remove step 1', 'close']]);
    await field('Step Description').fill('Stir the yogurt.');
    await button('Add Step').click();
    await field('Step Description').nth(1).fill('Rinse the berries.');
    await expectStepIcons(1, [['Move step 1 down', 'arrow-down'], ['Remove step 1', 'close']]);
    await expectStepIcons(2, [['Move step 2 up', 'arrow-up'], ['Remove step 2', 'close']]);
    await button('Move step 1 down').press('Enter');
    assert.equal(await field('Step Description').first().inputValue(), 'Rinse the berries.');
    await button('Move step 2 up').click();
    assert.equal(await field('Step Description').first().inputValue(), 'Stir the yogurt.');
    await button('Add Step').click();
    await expectStepIcons(2, [['Move step 2 up', 'arrow-up'], ['Move step 2 down', 'arrow-down'], ['Remove step 2', 'close']]);
    await button('Remove step 3').click();
    const removeStep = page.getByRole('dialog', { name: 'Remove step?' });
    await removeStep.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(await field('Step Description').count(), 3);
    await button('Remove step 3').click();
    await removeStep.getByRole('button', { name: 'Remove', exact: true }).click();
    assert.equal(await field('Step Description').count(), 2);
    await page.locator('[data-kind="instructions"] .recipe-drag').nth(1).dragTo(page.locator('.recipe-row[data-kind="instructions"]').first());
    assert.equal(await field('Step Description').first().inputValue(), 'Rinse the berries.');
    assert.equal(await field('Description').inputValue(), 'My existing description');
    await field('Description').fill('Rinse the berries and stir the yogurt.');
    await field('Servings').fill('2');
    for (const [width, zoom] of [[1024, ''], [1280, ''], [1920, ''], [760, ''], [1150, '150%']]) {
      await page.setViewportSize({ width, height: 860 });
      await page.evaluate(value => { document.documentElement.style.zoom = value; }, zoom);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), width + 'px page overflow');
      assert.ok(await button('Move step 1 down').isVisible());
      assert.ok(await button('Remove step 2').isVisible());
      assert.ok(await recipeAction('Publish').isVisible());
      assert.ok(await recipeAction('Preview').isDisabled());
    }
    await page.evaluate(() => { document.documentElement.style.zoom = ''; });
    await page.locator('.heading-title').getByRole('link',{name:'Back to Recipes',exact:true}).click();
    await page.getByRole('dialog', { name: 'Unsaved Changes' }).getByRole('button', { name: 'Save', exact: true }).click();
    await link('Fresh bowl').waitFor();
    await (await revealAction(page, 'link', 'Edit Fresh bowl')).click();
    assert.equal(await field('Description').inputValue(), 'Rinse the berries and stir the yogurt.');
    await recipeAction('Preview').click();
    const preview = page.locator('[data-ep-result]').frameLocator('iframe');
    await preview.getByRole('heading', { name: 'Fresh bowl', level: 1 }).waitFor();
    await preview.getByRole('list',{name:'Steps',exact:true}).getByText('Rinse the berries.',{exact:true}).waitFor();
    await preview.getByRole('list',{name:'Ingredients',exact:true}).getByText('¾ Cup',{exact:true}).waitFor();
    const src = await page.locator('[data-ep-result] iframe').getAttribute('src');
    assert.equal(previewRecipes.get(new URL(src).pathname.split('/')[2]).servings, 2);
    await link('Back to editor').click();
    assert.equal(await field('Recipe Name').inputValue(), 'Fresh bowl');
    assert.equal(await page.locator('iframe').count(), 0);
    await recipeAction('Publish').click();
    await page.getByText('Recipe published.', { exact: true }).waitFor();
    await go('?channel=amazon');
    await link('Amazon toast').waitFor();
    assert.equal(await link('Fresh bowl').count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
