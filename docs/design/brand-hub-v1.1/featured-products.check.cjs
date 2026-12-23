const test = require('node:test');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { chromium } = require('playwright');

const origin = 'http://127.0.0.1:4180';
const productsPath = '/brand/resources/products';
const settingsPath = '/brand/settings/for-you';
const consumer = 'http://127.0.0.1:5173';
const granola = { id: 'e87bbc7b-59bd-4664-aee1-649440efaffa', title: 'QA granola' };
const oats = { id: '35b17cae-e108-401b-b889-d06bac3dc99d', title: 'QA oat bites' };
const featured = { id: 'gid://shopify/Collection/101', title: 'QA Featured' };
const favorites = { id: 'gid://shopify/Collection/102', title: 'QA Favorites' };
const picker = selectedId => ({ connected: true, selectedId, collections: [featured, favorites], revision: null });

test('Product list stays white while the saved rule is unavailable', async t => {
  const browser = await chromium.launch({ channel: process.env.HUB_BROWSER_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1259, height: 886 } });
    const html = (await readFile(join(__dirname, 'index.html'), 'utf8')).replace('<head>', '<head><base href="/brand-ui-assets/">');
    let unavailable = true;
    await page.route(origin + '/brand/**', route => route.fulfill({ contentType: 'text/html', body: html }));
    await page.route(origin + '/api/**', route => {
      const { pathname, searchParams } = new URL(route.request().url());
      if (pathname === '/api/auth/me') return route.fulfill({ json: { customer: { id: 826, nickname: 'QA Store' }, access: { canWriteConfig: true } } });
      if (pathname === '/api/brand/identity') return route.fulfill({ json: { brand: { brandName: 'QA Store' } } });
      if (pathname === '/api/admin/for-you') return route.fulfill({ json: searchParams.has('options')
        ? { connected: true, options: [featured, favorites] }
        : unavailable ? { unavailable: true } : picker(featured.id) });
      return route.fulfill({ json: {} });
    });
    await page.goto(origin + settingsPath);
    const retry = page.getByRole('button', { name: 'Try again', exact: true });
    const order = page.getByRole('region', { name: 'Product list', exact: true }).getByRole('combobox');
    await retry.waitFor();
    assert.equal(await order.isDisabled(), true);
    const background = () => order.evaluate(el => getComputedStyle(el).backgroundColor);
    assert.equal(await background(), 'rgb(255, 255, 255)');
    unavailable = false;
    await retry.click();
    await order.locator('option[value="' + featured.id + '"]').waitFor({ state: 'attached' });
    assert.equal(await order.inputValue(), featured.id);
    assert.equal(await background(), 'rgb(255, 255, 255)');
    const savedCollection = order.locator('option[value="' + featured.id + '"]:checked');
    const paint = async () => {
      await savedCollection.waitFor({ state: 'attached' });
      return order.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())))));
    };
    await page.reload({ waitUntil: 'commit' });
    const direct = await paint();
    await page.locator('#sidebar').getByRole('link', { name: 'Products', exact: true }).click();
    await page.evaluate(() => document.addEventListener('click', () => performance.mark('open-product-order'), { capture: true, once: true }));
    await page.locator('#sidebar').getByRole('link', { name: 'More QA Store', exact: true }).click();
    const switched = await paint() - await page.evaluate(() => performance.getEntriesByName('open-product-order')[0].startTime);
    t.diagnostic(`Saved product order direct ${Math.round(direct)} ms / sidebar ${Math.round(switched)} ms`);
  } finally {
    await browser.close();
  }
});

test('Shopify refresh errors describe the available collections and link to connection settings', async () => {
  const browser = await chromium.launch({ channel: process.env.HUB_BROWSER_CHANNEL || 'chrome' });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(3500);
    const html = (await readFile(join(__dirname, 'index.html'), 'utf8')).replace('<head>', '<head><base href="/brand-ui-assets/">');
    let saved = picker(featured.id);
    let failure = 'authorization';
    await page.route(origin + '/brand/**', route => route.fulfill({ contentType: 'text/html', body: html }));
    await page.route(origin + '/api/**', route => {
      const url = new URL(route.request().url());
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { customer: { nickname: 'QA Store' }, access: { canWriteConfig: true } } });
      if (url.pathname === '/api/brand/identity') return route.fulfill({ json: { brand: { brandName: 'QA Store' } } });
      if (url.pathname !== '/api/admin/for-you') return route.fulfill({ json: {} });
      if (url.searchParams.has('previewCollection')) return route.fulfill({json:{products:[granola]}});
      if (!url.searchParams.has('options')) return route.fulfill({ json: saved });
      if (failure) return route.fulfill({ status: 502, json: { reconnectRequired: failure === 'authorization', error: 'Could not load collections.' } });
      return route.fulfill({ json: { connected: true, options: [favorites] } });
    });
    const panel = page.getByRole('region', { name: 'Product list' });
    const pickerControl = panel.getByRole('combobox');
    const check = panel.getByRole('link', { name: 'Check Shopify connection', exact: true });
    const warning = panel.getByRole('alert');
    await page.goto(origin + settingsPath);
    await check.waitFor();
    assert.match(await warning.innerText(), /Showing previously synced collections\. We couldn't refresh your Shopify collections\./);
    assert.equal(await pickerControl.inputValue(), featured.id);
    assert.ok(await pickerControl.isEnabled());
    for (const [width, zoom] of [[809, 1], [1280, 1], [1920, 1], [1150, 1.5]]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await panel.evaluate((el, scale) => {
        document.documentElement.style.zoom = scale;
        return el.scrollWidth <= el.clientWidth && document.documentElement.scrollWidth <= innerWidth;
      }, zoom), `Refresh notice overflow at ${width}px with ${zoom}× zoom`);
    }
    await check.click();
    await page.waitForURL(origin + '/brand/settings/integrations/shopify');
    saved = { ...picker(null), collections: [] };
    await page.getByRole('link', { name: 'More QA Store', exact: true }).click();
    await check.waitFor();
    assert.match(await warning.innerText(), /We couldn't refresh your Shopify collections\./);
    assert.doesNotMatch(await warning.innerText(), /previously synced|Reconnect|load more/i);
    assert.ok(await pickerControl.isDisabled());
    failure = 'network';
    await page.reload({waitUntil:"domcontentloaded"});
    const retry = panel.getByRole('button', { name: 'Try again' });
    await retry.waitFor();
    assert.equal(await check.count(), 0);
    failure = null;
    await retry.click();
    await pickerControl.locator('option[value="' + favorites.id + '"]').waitFor({ state: 'attached' });
    assert.ok(await pickerControl.isEnabled());
    assert.equal(await warning.count(), 0);
    assert.equal(await retry.count(), 0);
  } finally {
    await browser.close();
  }
});

test('Shopify collections live in For You settings and preview the More section', async () => {
  const browser = await chromium.launch({ channel: process.env.HUB_BROWSER_CHANNEL || 'chrome' });
  try {
    let selectedId = featured.id, canWriteConfig = true, rejectSave = true, unavailable = false, showProducts = true;
    const writes = [];
    let reads = 0;
    let brandName = 'QA Store';
    const data = () => ({
      ...picker(selectedId), products: selectedId === featured.id ? [granola, oats] : [oats, granola],
    });
    const html = (await readFile(join(__dirname, 'index.html'), 'utf8'))
      .replace('<head>', '<head><base href="/brand-ui-assets/"><meta name="hommio-consumer-origin" content="' + consumer + '">');
    const page = await browser.newPage({ viewport: { width: 809, height: 900 } });
    await page.context().grantPermissions(['local-network-access'], { origin });
    page.setDefaultTimeout(3500);
    await page.route('**/*', async route => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.pathname === '/api/admin/component-preview/quikr-card') return route.fulfill({json:{sn:'QTEST-COLLECTION'}});
      if (url.pathname.startsWith('/api/consumer/cards/QTEST-COLLECTION')) {
        if(url.pathname.endsWith('/events'))return route.fulfill({status:204,body:''});
        if(url.pathname.endsWith('/me'))return route.fulfill({json:{connected:false}});
        const identity={sn:'QTEST-COLLECTION',brand:brandName,appearance:{name:brandName},channel:'dtc',communityAvailable:true};
        if(url.pathname.endsWith('/records'))return route.fulfill({json:{...identity,coupons:[],offers:[],points:0}});
        return route.fulfill({json:{...identity,hasReadyCoupon:false,banners:[],products:showProducts?data().products:[]}});
      }
      if (url.origin === consumer) return route.continue();
      if (url.origin !== origin) return route.abort();
      if (request.isNavigationRequest()) return route.fulfill({ contentType: 'text/html', body: html });
      if (url.pathname === '/brand-ui-assets/workspace-time.js') return route.continue();
      const asset = /^\/brand-ui-assets\/([a-z0-9_/-]+\.(?:js|css|png|webp|svg))$/i.exec(url.pathname)?.[1];
      if (asset) return route.fulfill({ path: join(__dirname, asset) }).catch(() => route.fulfill({ status: 404 }));
      const channel = url.searchParams.get('channel');
      if (url.pathname === '/api/auth/me') return route.fulfill({ json: { customer:{nickname:'Account nickname'}, access: { canWriteConfig } } });
      if (url.pathname === '/api/brand/identity') return route.fulfill({json:{brand:{brandName}}});
      if (url.pathname === '/api/admin/products') return route.fulfill({ json: { channel, products: channel === 'dtc'
        ? [{ ...granola, price: '12.00', status: 'active', tags: [] }] : [] } });
      if (url.pathname === '/api/admin/for-you') {
        assert.equal(url.searchParams.get('view'), 'products');
        assert.equal(channel, 'dtc');
        if (request.method() === 'GET') {
          if (url.searchParams.has('options')) return route.fulfill({ json: { connected: true, options: [featured, favorites] } });
          reads++;
          return route.fulfill({ json: unavailable ? { unavailable: true, products: [granola, oats] } : data() });
        }
        const body = request.postDataJSON();
        writes.push(body);
        if (rejectSave) return route.fulfill({ status: 503, json: { error: 'Could not save the collection.' } });
        selectedId = body.collectionId;
        return route.fulfill({ json: data() });
      }
      if (url.pathname === '/api/admin/profile-preview') return route.fulfill({ json: {
        session: 'PREVIEW-HUB-' + crypto.randomUUID().toUpperCase(), at: new Date().toISOString(), expiresAt: Date.now() + 300000,
        published: { home: { brand: 'QA Store', channel, banners: [{ title: 'QA campaign', imageUrl: origin + '/brand-ui-assets/hommio.png' }],
          products: showProducts ? data().products : [] }, placements: [] },
      } });
      if (url.pathname === '/api/admin/profile-preview/options') return route.fulfill({ json: { batches: [], filters: [], drafts: [] } });
      return route.fulfill({ json: {} });
    });

    await page.goto(origin + productsPath);
    await page.getByRole('region', { name: 'Product catalog' }).getByText(granola.title, { exact: true }).waitFor();
    const panel = page.getByRole('region', { name: 'Product list', exact: true });
    assert.equal(await page.getByLabel('Product list').count(), 0, 'Products opens straight to the catalog');
    assert.equal(reads, 0, 'Products does not read the rule');
    const settingsLink = page.getByRole('link', { name: 'For You settings', exact: true });
    assert.equal(await settingsLink.count(), 0);
    const settingsNav = page.locator('#nav-settings');
    const brandLink = settingsNav.getByRole('link', { name: 'More QA Store', exact: true });
    await brandLink.waitFor();
    const labels = await settingsNav.getByRole('link').allTextContents();
    assert.deepEqual(labels.slice(0, 3), ['Brand identity', 'More QA Store', 'Preview']);
    await brandLink.click();
    await page.waitForURL(origin + settingsPath);
    assert.equal(await brandLink.getAttribute('aria-current'), 'page');
    assert.equal(await page.getByRole('heading',{level:2,name:'More products',exact:true}).count(),0);
    await page.getByRole('heading',{level:1,name:'More QA Store',exact:true}).waitFor();
    const selector = panel.getByLabel('Product list');
    const save = panel.getByRole('button', { name: 'Save changes', exact: true });
    await selector.waitFor();
    assert.equal(await selector.inputValue(), featured.id);
    await panel.getByText(granola.title, { exact: true }).waitFor();
    assert.deepEqual(await selector.locator('option').allTextContents(), [favorites.title, featured.title]);
    assert.equal(await save.count(), 0);
    await selector.selectOption(favorites.id);
    assert.equal(writes.length,0);
    await save.click();
    await panel.getByRole('alert').filter({ hasText: 'Could not save the collection.' }).waitFor();
    assert.equal(await selector.inputValue(), favorites.id);
    assert.equal(selectedId,featured.id);
    rejectSave = false;
    await save.click();
    await panel.getByRole('status').filter({ hasText: 'Saved.' }).waitFor();
    assert.deepEqual(writes, [{ collectionId: favorites.id, revision: null }, { collectionId: favorites.id, revision: null }]);
    await page.reload({waitUntil:"domcontentloaded"});
    await selector.waitFor();
    assert.equal(await selector.inputValue(), favorites.id);

    for (const [width, zoom] of [[809, 1], [1440, 1], [1920, 1], [1150, 1.5]]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await panel.evaluate((section, factor) => {
        document.documentElement.style.zoom = factor;
        return section.scrollWidth <= section.clientWidth &&
          document.documentElement.scrollWidth <= document.documentElement.clientWidth;
      }, zoom), `For You settings overflow at ${width}px and ${zoom}× zoom`);
    }
    canWriteConfig = false;
    await page.reload({waitUntil:"domcontentloaded"});
    await panel.getByText('Product list · ' + favorites.title, { exact: true }).waitFor();
    assert.equal(await save.count(), 0);
    assert.equal(await panel.getByRole('list').count(), 0);

    canWriteConfig = true;
    unavailable = true;
    await page.reload({waitUntil:"domcontentloaded"});
    const retry = panel.getByRole('button', { name: 'Try again' });
    await retry.waitFor();
    assert.equal(await selector.isDisabled(), true);
    assert.equal(await panel.getByRole('list').count(), 0);
    unavailable = false;
    await retry.click();
    await selector.locator('option[value="' + favorites.id + '"]').waitFor({ state: 'attached' });
    assert.equal(await selector.inputValue(), favorites.id);
    await selector.selectOption(featured.id);
    await save.click();
    await panel.getByRole('status').filter({ hasText: 'Saved.' }).waitFor();

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.evaluate(() => { document.documentElement.style.zoom = ''; });
    const previewLink = page.locator('main > .page-head .heading-actions').getByRole('link', { name: 'Preview', exact: true });
    assert.equal(await panel.getByRole('link', { name: 'Preview', exact: true }).count(), 0);
    assert.ok(await previewLink.isVisible());
    await previewLink.click();
    await page.waitForURL(origin + '/brand/settings/preview?section=more');
    const frame = page.frameLocator('iframe[title="Consumer For You"]');
    const more = frame.getByRole('heading', { name: 'More QA Store', exact: true });
    await more.waitFor({ timeout: 10000 });
    await page.locator('[data-preview-root][data-ready-channel="dtc"]').waitFor();
    const inPhoneView = (locator, scrolled = true) => locator.evaluate((element, scrolled) => {
      const scroller = element.closest('.page-content');
      const { top, bottom } = element.getBoundingClientRect();
      const scrollReached = !scrolled || scroller.scrollHeight <= scroller.clientHeight || scroller.scrollTop > 0;
      return scrollReached && top >= scroller.getBoundingClientRect().top && bottom < scroller.getBoundingClientRect().bottom;
    }, scrolled);
    assert.ok(await inPhoneView(more), 'The real phone frame opens with More in view');
    assert.ok(await inPhoneView(frame.getByText(granola.title, { exact: true })), 'The first product is in view');
    await page.locator('#nav-settings').getByRole('link', { name: 'Preview', exact: true }).click();
    await page.waitForURL(origin + '/brand/settings/preview');
    await more.waitFor();
    await page.locator('[data-preview-root][data-ready-channel="dtc"]').waitFor();
    assert.equal(await more.evaluate(heading => heading.closest('.page-content').scrollTop), 0);

    showProducts = false;
    await page.goto(origin + '/brand/settings/preview?section=more');
    await page.locator('[data-preview-root][data-ready-channel="dtc"]').waitFor();
    assert.ok(await inPhoneView(frame.getByText('No products have been featured yet.', { exact: true }), false));

    brandName = null;
    await page.evaluate(() => window.dispatchEvent(new Event('brand-identity-change')));
    await settingsNav.getByRole('link',{name:'More',exact:true}).waitFor();
    assert.equal(await settingsNav.getByRole('link',{name:'More Account nickname',exact:true}).count(),0);
    brandName = 'Renamed' + 'Store'.repeat(9);
    await page.evaluate(() => window.dispatchEvent(new Event('brand-identity-change')));
    const renamedLink = settingsNav.getByRole('link', { name: 'More ' + brandName, exact: true });
    await renamedLink.waitFor();
    assert.ok(await renamedLink.evaluate(link => link.scrollWidth <= link.clientWidth));
    await renamedLink.click();
    await page.getByRole('heading',{level:1,name:'More ' + brandName,exact:true}).waitFor();

    await page.evaluate(() => window.brandChannel.save('amazon'));
    await page.goto(origin + productsPath);
    await page.getByRole('heading', { name: 'Products', exact: true }).waitFor();
    assert.equal(await panel.count(), 0);
    assert.equal(await settingsLink.count(), 0);
    assert.equal(await settingsNav.locator('a[href^="/brand/settings/for-you"]').count(), 0);
  } finally {
    await browser.close();
  }
});
