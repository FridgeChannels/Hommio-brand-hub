const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { test } = require('node:test');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const launch = () => chromium.launch({ channel: process.env.HUB_CHROME_CHANNEL });

const origin = process.env.HUB_LIVE_ORIGIN || 'http://127.0.0.1:4180';
const base = '/brand/resources/community';
const storefront = 'https://www.amazon.com/stores/page/ACCEPTANCE';
const review = 'The honey oat bars stayed fresh all week.';
const socialPost = 'An oat bar for the long ride.';
const url = (channel, view = '') => origin + base + view + '?channel=' + channel;

async function useSignedInWorkspace(page) {
  const account = { authUser:{id:'community-operator'}, customer:{id:7,nickname:'Community QA'}, access:{canWriteConfig:true} };
  const html = (await readFile(join(__dirname, 'index.html'), 'utf8'))
    .replace('<head>', '<head><base href="/brand-ui-assets/">')
    .replace('<script src="./workspace-context.js">',
      '<script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script><script src="./workspace-context.js">');
  await page.route(origin+'/brand/**', route => route.request().resourceType() === 'document'
    ? route.fulfill({contentType:'text/html',body:html}) : route.continue());
  await page.route(url => url.pathname === '/api/auth/me', route => route.fulfill({json:account}));
}

async function visibleAt(locator) {
  await locator.waitFor({ state: 'visible' });
  return locator.evaluate(() => new Promise(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())));
  }));
}

async function navigateWithin(page, link) {
  await page.evaluate(() => {
    delete window.communityClickTime;
    document.addEventListener('click', () => {
      window.communityClickTime = performance.now();
    }, { capture: true, once: true });
  });
  await link.click();
  return page.evaluate(() => window.communityClickTime);
}

test('Hosted Amazon Community uses the revised storefront, review library and preview', async () => {
  const browser = await launch();
  try {
    for (const width of [1161, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 960 } });
      await context.addInitScript(() => {
        localStorage.setItem('hommio.brand.v11.amazon.community-amazon-source', '{"url":"https://mock.example"}');
        localStorage.setItem('hommio.brand.v11.amazon.community-authorized', 'false');
      });
      const page = await context.newPage();
      page.setDefaultTimeout(3000);
      await useSignedInWorkspace(page);
      await page.route('**/api/admin/campaigns/experience-preview?*', route =>
        route.fulfill({json:{path:'/p/PREVIEW-AMAZON/community'}}));
      await page.route('http://127.0.0.1:5173/p/PREVIEW-AMAZON/community', route =>
        route.fulfill({contentType:'text/html',body:'<h1>'+review+'</h1>'}));
      const changes = [];
      const reads = [];
      let sync = true;
      let beforeSaveResponse;
      await page.route('**/api/admin/community?*', async route => {
        const request = route.request();
        const {searchParams} = new URL(request.url());
        const channel = searchParams.get('channel');
        if (searchParams.get('view') === 'discovery-status') {
          assert.equal(channel, 'dtc');
          return route.fulfill({json:{syncStatus:null}});
        }
        assert.equal(searchParams.get('view'), 'live');
        reads.push(channel);
        if (request.method() === 'POST') {
          changes.push(request.postDataJSON());
          sync = request.postDataJSON().sync;
          await beforeSaveResponse;
          return route.fulfill({ json: { sync } });
        }
        return route.fulfill({ json: {
          channel, enabled: true, sync, mode: 'default', sources: [], tags: [], availableTags: [],
          discovery: channel === 'dtc' ? {revision:0,criteria:{platforms:[],keywords:[],hashtags:[],accounts:[]}} : null,
          posts: channel === 'amazon' ? [
            { id: '1', title: 'Great on a long day', author: 'A. Review', body: review, source: 'amazon_review', rating: 5,
              posted_at: '2026-12-02T12:00:00Z', product_title: 'Honey oat bars',
              product_url: 'https://www.amazon.com/dp/B000000001', source_url: 'https://www.amazon.com/gp/customer-reviews/R1' },
            { id: '2', title: 'Another good flavor', author: 'B. Review', body: 'Chocolate makes a good afternoon snack.',
              source: 'amazon_review', rating: 4, product_title: 'Chocolate bars', product_url: 'https://www.amazon.com/dp/B000000002' },
          ] : [{ id: '3', title: 'Out on a ride', author: 'B. Social', body: socialPost, source: 'instagram',
            product_title: 'Honey oat bars', product_url: 'https://shop.example.test/oats' }],
        } });
      });
      await page.route('**/api/reorder/amazon-setup?*', route => {
        assert.equal(new URL(route.request().url()).searchParams.get('view'), 'brand-hub');
        return route.fulfill({ json: {
          sellingAccounts: [{ id: 1, label: 'US shop', marketplace_code: 'US', marketplace_domain: 'amazon.com',
            storefront_url: storefront, status: 'active' }],
        } });
      });
      const main = page.locator('main');
      const nav = page.getByRole('navigation', { name: 'Community workspaces' });
      const storeField = main.getByText(storefront, { exact: true });
      const reviewField = main.getByText(review, { exact: true });
      const previewReview = main.frameLocator('iframe').getByText(review, { exact: true });
      const paintedPreview = async () => {
        await previewReview.waitFor();
        return visibleAt(main.locator('iframe[data-consumer-home]'));
      };
      const go = (channel, view) => page.goto(url(channel, view), { waitUntil: 'domcontentloaded' });

      await go('amazon');
      await main.getByRole('heading', { name: 'Community', exact: true }).waitFor();
      const storefrontDirect = await visibleAt(storeField);
      assert.deepEqual(await main.locator('[data-platform]').allTextContents(), ['Amazon✓']);
      await main.getByText('All products', { exact: true }).waitFor();
      await main.getByText('4–5 star reviews', { exact: true }).waitFor();
      const settings = new URL(await main.getByRole('link', { name: 'Storefront settings', exact: true }).getAttribute('href'), origin);
      assert.equal(settings.pathname, '/brand/settings/integrations/amazon');
      assert.equal(settings.searchParams.has('channel'), false);
      assert.equal(settings.searchParams.get('returnTo'), base);
      await main.getByRole('checkbox', { name: 'Sync incoming posts' }).uncheck();
      await page.getByText('Sync setting saved', { exact: true }).waitFor();
      assert.deepEqual(changes, [{ action: 'set-sync', sync: false }]);
      assert.doesNotMatch(await main.innerText(), /mockdata|Unified post feed|sample reviews/i);

      const libraryClick = await navigateWithin(page, nav.getByRole('link', { name: 'Content Library', exact: true }));
      const libraryClicked = await visibleAt(reviewField) - libraryClick;
      assert.equal(await main.locator('[data-review-rating="5"]').count(), 1);
      await main.getByRole('combobox', { name: 'Product', exact: true }).selectOption({ label: 'Chocolate bars' });
      await main.getByText('Chocolate makes a good afternoon snack.', { exact: true }).waitFor();
      assert.equal(await reviewField.count(), 0);
      await main.getByRole('button', { name: 'Read review', exact: true }).click();
      await page.getByRole('heading', { name: 'Original Review', exact: true }).waitFor();

      await go('amazon', '/library');
      const libraryDirect = await visibleAt(reviewField);
      assert.equal(await main.getByRole('button', { name: '不展示', exact: true }).count(), 0);
      const previewClick = await navigateWithin(page, nav.getByRole('link', { name: 'Consumer Preview', exact: true }));
      const previewClicked = await paintedPreview() - previewClick;
      await go('amazon', '/preview');
      const previewDirect = await paintedPreview();
      await main.getByRole('link', {name:'Back to editor',exact:true}).click();
      const discoveryClick = await navigateWithin(page, nav.getByRole('link', { name: 'Discovery', exact: true }));
      const storefrontClicked = await visibleAt(storeField) - discoveryClick;
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await main.getByRole('link', { name: 'Storefront settings', exact: true }).click();
      await main.getByRole('link', { name: /^(Back to Community|Back to previous page)$/ }).click();
      await storeField.waitFor();
      await page.goto(url('amazon') + '&detail=1');
      await page.getByRole('heading', { name: 'Original Review', exact: true }).waitFor();
      await page.getByRole('dialog').getByRole('button', { name: 'Back to Community', exact: true }).click();
      assert.equal(new URL(page.url()).searchParams.get('detail'), null);
      let finishSave;
      beforeSaveResponse = new Promise(resolve => { finishSave = resolve; });
      const saved = page.waitForResponse(response =>
        response.url().includes('/api/admin/community?') && response.request().method() === 'POST');
      await main.getByRole('checkbox', { name: 'Sync incoming posts' }).check();
      await nav.getByRole('link', { name: 'Content Library', exact: true }).click();
      finishSave();
      await saved;
      await nav.getByRole('link', { name: 'Discovery', exact: true }).click();
      assert.equal(await main.getByRole('checkbox', { name: 'Sync incoming posts' }).isChecked(), true);

      await go('dtc', '/library');
      const dtc = main.getByText(socialPost, { exact: true });
      const dtcDirect = await visibleAt(dtc);
      assert.equal(await reviewField.count(), 0);
      await main.getByRole('navigation', { name: 'Content platforms' }).getByRole('link', { name: /Instagram/ }).click();
      await dtc.waitFor();
      await go('dtc', '/library');
      await main.getByRole('link', { name: 'Discovery', exact: true }).click();
      await main.getByRole('button', { name: 'Select platforms', exact: true }).waitFor();
      assert.equal(await main.getByText('Collection settings', { exact: true }).count(), 0);
      const dtcClick = await navigateWithin(page, main.getByRole('link', { name: 'Content Library', exact: true }));
      const dtcClicked = await visibleAt(dtc) - dtcClick;
      assert.ok(reads.includes('amazon') && reads.includes('dtc'));
      for (const [label, direct, clicked] of [
        ['storefront', storefrontDirect, storefrontClicked], ['review library', libraryDirect, libraryClicked],
        ['preview', previewDirect, previewClicked], ['DTC post', dtcDirect, dtcClicked],
      ]) {
        assert.ok(direct < 1000 && clicked >= 0 && clicked < 1000, label + ' ' + direct + '/' + clicked + ' ms');
        console.log(width + 'px ' + label + ' ' + Math.round(direct) + '/' + Math.round(clicked) + ' ms');
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }
});

test('Hosted Community requires authentication before showing the workspace', async () => {
  const browser = await launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(3000);
    await page.goto(url('amazon', '/library'));
    await page.waitForURL(next => next.pathname === '/login');
    assert.equal(new URL(page.url()).searchParams.get('next'), base+'/library');
    assert.equal(await page.getByRole('navigation', { name: 'Community workspaces' }).count(),0);
  } finally {
    await browser.close();
  }
});

test('Hosted Amazon Community shows empty and awaiting-authorization states from the official read', async () => {
  const browser = await launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(3000);
    await useSignedInWorkspace(page);
    let enabled = false;
    await page.route('**/api/admin/community?*', route => route.fulfill({ json: {
      enabled, channel: 'amazon', mode: null, sync: false, sources: [], tags: [], availableTags: [], posts: [],
    } }));
    await page.route('**/api/reorder/amazon-setup?view=brand-hub', route => route.fulfill({ json: { sellingAccounts: [] } }));
    await page.goto(url('amazon', '/library'));
    await page.getByRole('heading', { name: 'Awaiting written authorization', exact: true }).waitFor();
    enabled = true;
    await page.reload();
    await page.getByRole('heading', { name: 'No reviews to display.', exact: true }).waitFor();
    await page.getByRole('link', { name: 'Discovery', exact: true }).click();
    await page.getByText('No storefront configured', { exact: true }).waitFor();
    await page.goto(url('amazon', '/analytics'));
    await page.waitForURL(next => next.pathname === '/brand/analytics');
    assert.equal(new URL(page.url()).searchParams.get('section'), 'belonging');
    assert.equal(new URL(page.url()).searchParams.has('channel'), false);
    assert.equal(await page.getByRole('combobox',{name:'Sales channel'}).inputValue(), 'amazon');
  } finally {
    await browser.close();
  }
});

test('Hosted DTC Discovery keeps the platform choices and search fields of the standalone form', async () => {
  const browser = await launch();
  const previewUrl = pathToFileURL(join(__dirname, 'index.html')).href + '#' + base;
  const expectedPlatforms = ['Instagram', 'TikTok', 'YouTube', 'X', 'Facebook', 'Reddit'];
  const sampleKey = 'hommio.brand.v11.dtc.community-workspace';
  const sampleState = JSON.stringify({criteria:{platforms:['X'], keywords:['sample only']}});
  try {
    for (const width of [1194, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 886 } });
      const page = await context.newPage();
      page.setDefaultTimeout(3000);
      await useSignedInWorkspace(page);
      await page.addInitScript(({key,value})=>{
        if (location.protocol !== 'file:') localStorage.setItem(key,value);
      }, {key:sampleKey,value:sampleState});
      let discovery = {revision:1, criteria:{platforms:['YouTube'],keywords:['saved topic'],hashtags:[],accounts:[]},run:null};
      const updates = [];
      await page.route('**/api/admin/community?*', route => {
        if (new URL(route.request().url()).searchParams.get('view') === 'discovery-status') {
          return route.fulfill({json:{syncStatus:null}});
        }
        if (route.request().method() === 'POST') {
          const payload = route.request().postDataJSON();
          updates.push(payload);
          discovery = {...discovery,nextRules:{revision:discovery.revision+1,criteria:payload.criteria,effectiveOn:'2026-12-09'}};
          return route.fulfill({json:{discovery}});
        }
        return route.fulfill({json:{channel:'dtc',enabled:true,discovery,posts:[]}});
      });
      await page.goto(previewUrl);
      await page.getByRole('heading', { name:'Select Platforms', exact:true }).waitFor();
      const standalone = await page.locator('.community-surface').first().locator('button[data-platform]').evaluateAll(
        buttons => buttons.map(button => [button.dataset.platform,new URL(button.querySelector('img').src).pathname.split('/').pop()]),
      );
      assert.deepEqual(standalone.map(([name])=>name),expectedPlatforms);
      const previewFields = await page.locator('.community-field label').allTextContents();
      await page.getByRole('button',{name:'Instagram',exact:true}).click();
      await page.getByLabel('Keywords',{exact:true}).fill('oat bars');
      await page.getByLabel('Keywords',{exact:true}).press('Enter');
      assert.equal(await page.getByRole('button',{name:'Start Discovery',exact:true}).isEnabled(),true);

      await page.goto(url('dtc'), { waitUntil:'domcontentloaded' });
      const main = page.locator('main');
      const picker = main.getByRole('button',{name:'Select platforms',exact:true});
      const menu = main.getByRole('group',{name:'Platforms',exact:true});
      const edit = main.getByRole('button',{name:'Change Rules',exact:true});
      await edit.click();
      await picker.click();
      const options = menu.locator('label');
      assert.deepEqual(await options.evaluateAll(labels => labels.map(label => [label.querySelector('input').dataset.platform,
        new URL(label.querySelector('img').src).pathname.split('/').pop()]),
      ),standalone);
      assert.deepEqual(await main.locator('.community-field label').allTextContents(),previewFields);
      assert.ok(await options.locator('img').evaluateAll(async images=>{
        await Promise.all(images.map(image=>image.decode()));
        return images.every(image=>image.naturalWidth>0);
      }));
      assert.equal(await main.getByText('Collection settings',{exact:true}).count(),0);
      assert.equal(await main.getByRole('button',{name:'Start',exact:true}).count(),0);
      const next = main.getByRole('link',{name:'Content Library',exact:true});
      assert.equal(await next.isVisible(),true);
      assert.equal(await menu.getByRole('checkbox',{name:'X',exact:true}).isChecked(),false);
      const instagram = menu.getByRole('checkbox',{name:'Instagram',exact:true});
      await instagram.check();
      assert.ok(await instagram.isChecked());
      await page.keyboard.press('Escape');
      for (const [label,input,tag] of [['Keywords','oat bars','oat bars'],['Hashtags','#morning','#morning'],['Accounts','@example','@example']]) {
        const field = main.getByLabel(label,{exact:true});
        await field.fill(input);
        await field.press('Enter');
        await main.getByRole('button',{name:'Remove '+tag,exact:true}).waitFor();
      }
      await main.getByRole('button',{name:'Remove #morning',exact:true}).click();
      assert.deepEqual(updates,[]);
      assert.equal(await page.evaluate(key=>localStorage.getItem(key),sampleKey),sampleState);
      assert.doesNotMatch(await main.innerText(),/mockdata|sample workspace|sample only/i);

      await main.getByRole('button',{name:'Save changes',exact:true}).click();
      await page.getByText('Discovery rules updated.',{exact:true}).waitFor();
      await page.reload({waitUntil:'domcontentloaded'});
      const tag = main.getByRole('region',{name:'Upcoming changes'}).getByText('@example',{exact:false});
      const direct = await visibleAt(tag);
      const discoveryUrl = page.url();
      await next.click();
      assert.deepEqual(updates.map(update=>[update.action,update.revision]), [['save-next-discovery',1]]);
      assert.deepEqual(updates[0].criteria,{platforms:['YouTube','Instagram'],keywords:['saved topic','oat bars'],hashtags:[],accounts:['@example']});
      await main.getByRole('heading',{name:'No content yet.',exact:true}).waitFor({timeout:7500});
      const clicked = await navigateWithin(page,main.getByRole('link',{name:'Discovery',exact:true}));
      await page.waitForURL(discoveryUrl);
      const switched = await visibleAt(tag)-clicked;
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.ok(direct<1000 && switched>=0 && switched<1000,`${width}px DTC settings ${direct}/${switched} ms`);
      console.log(`${width}px DTC saved criteria visible ${Math.round(direct)}/${Math.round(switched)} ms (direct/Back)`);
      await context.close();
    }
  } finally {
    await browser.close();
  }
});
