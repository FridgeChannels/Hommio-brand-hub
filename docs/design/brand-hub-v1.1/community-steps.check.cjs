const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

const origin = 'http://127.0.0.1:4180';
const base = '/brand/resources/community';
const steps = ['Discovery', 'Content Library'];
const post = {
  id: 'post-1', title: 'An oat bar for the long ride', author: '@oatrides', author_display_name: 'Oat Rides', author_avatar_url: 'https://i.ytimg.com/avatar.jpg',
  body: 'A pocket snack for the climb. '.repeat(25).trim(), source: 'instagram', source_url: 'https://www.instagram.com/p/test/',
  posted_at:'2026-12-07T23:00:00Z', image_url:'https://example.test/post.png', product_title:'Trail Oats',
  product_id:'product-1', product_url:'https://example.test/product', product_image:'https://example.test/product.png', rating:5
};
const account = id => ({authUser:{id:'operator-'+id}, customer:{id,nickname:'Community QA'}, access:{canWriteConfig:true}});

async function openCommunity(browser, width, visit, zoom = 1, timezoneId = 'America/New_York') {
  const context = await browser.newContext({ viewport: { width, height: 960 }, timezoneId });
  const page = await context.newPage();
  page.setDefaultTimeout(3500);
  const template = (await readFile(join(__dirname, 'index.html'), 'utf8')).replace('<head>', '<head><base href="/brand-ui-assets/">');
  const state = {
    accountId: 7, enabled: true,
    discovery: { revision: 1, criteria: { platforms: ['Instagram'], keywords: ['Mosh'], hashtags: [], accounts: [] }, run: null },
    posts: [], writes: [], syncReads: 0, syncStatus: null
  };
  await page.route(url => url.origin === origin && url.pathname.startsWith('/brand/'), route => {
    if (route.request().resourceType() !== 'document') return route.continue();
    const snapshot = '<script id="brand-account" type="application/json">'+JSON.stringify(account(state.accountId))+'</script>';
    const style = zoom === 1 ? '' : '<style>html{zoom:'+zoom+'}</style>';
    return route.fulfill({contentType:'text/html',body:template.replace('</head>',style+'</head>')
      .replace('<script src="./workspace-context.js">',snapshot+'<script src="./workspace-context.js">')});
  });
  await page.route('**/api/**', route => {
    const { pathname, searchParams } = new URL(route.request().url());
    if (pathname === '/api/auth/me') return route.fulfill({json:account(state.accountId)});
    if (pathname === '/api/admin/campaigns') return route.fulfill({json:{campaigns:[]}});
    if (pathname === '/api/admin/campaigns/experience-preview') {
      assert.equal(route.request().postDataJSON().mode,'community');
      const sn = searchParams.get('channel') === 'amazon' ? 'PREVIEW-AMAZON' : 'PREVIEW-COMMUNITY';
      return route.fulfill({json:{path:'/p/'+sn+'/community'}});
    }
    if (pathname === '/api/reorder/amazon-setup') return route.fulfill({json:{sellingAccounts:[]}});
    if (pathname !== '/api/admin/community') return route.fulfill({status:404,json:{error:'No fixture'}});
    if (route.request().method() === 'POST') {
      const payload = route.request().postDataJSON();
      state.writes.push(payload);
      if (state.saveError) return route.fulfill({status:503,json:{error:'Could not save Discovery settings.'}});
      if (payload.action === 'save-next-discovery') {
        state.discovery = {...state.discovery, nextRules:{criteria:payload.criteria,effectiveOn:state.effectiveOn || '2026-12-09',revision:Math.max(state.discovery.revision,state.discovery.nextRules?.revision || 0)+1}};
      } else {
        state.discovery = {...state.discovery, criteria:payload.criteria, revision:state.discovery.revision + 1};
      }
      return route.fulfill({json:{discovery:state.discovery}});
    }
    if (searchParams.get('view') === 'discovery-status') {
      state.syncReads++;
      if (state.syncError === 'network') return route.abort();
      if (state.syncError) return route.fulfill(state.syncError);
      return route.fulfill({json:{syncStatus:state.syncStatus,nextWindowAt:state.nextWindowAt}});
    }
    const channel = searchParams.get('channel');
    if (state.libraryError && searchParams.get('scope') === 'library') return route.fulfill({status:503,json:{}});
    if (state.libraryView && channel === 'dtc' && searchParams.get('scope') === 'library') {
      return route.fulfill({json:{channel,enabled:state.enabled,...state.libraryView(searchParams)}});
    }
    return route.fulfill({json:{channel, enabled:state.enabled, sync:true, availableTags:[],
      discovery:channel === 'dtc' ? state.discovery : null, posts:channel === 'dtc' ? state.posts : []}});
  });
  await page.route('http://127.0.0.1:5173/p/PREVIEW-AMAZON/community', route => route.fulfill({contentType:'text/html',
    body:'<h1>No visible reviews yet.</h1>'}));
  const main = page.locator('main');
  const go = (view = '', channel = 'dtc') => page.goto(origin+base+view+'?channel='+channel, {waitUntil:'domcontentloaded'});
  const progress = main.getByRole('navigation', {name:'Community sections',exact:true});
  const step = number => progress.locator('[aria-current="page"]').getByText(steps[number-1], {exact:true});
  const nextDiscovery = progress.getByRole('link', {name:'Content Library',exact:true});
  const back = label => progress.getByRole('link', {name:label,exact:true});
  try { await visit({page, main, go, step, progress, nextDiscovery, back, state}); }
  finally { await context.close(); }
}

async function paint(locator, click, companion) {
  let start = 0;
  if (click) {
    await click.page().evaluate(() => document.addEventListener('click', () => {
      window.communityStepClick = performance.now();
    }, { once:true,capture:true }));
    await click.click();
    start = await locator.page().evaluate(() => window.communityStepClick);
  }
  await locator.waitFor();
  if (companion) await companion.waitFor();
  const end = await locator.evaluate(() => new Promise(resolve => requestAnimationFrame(() =>
    requestAnimationFrame(() => resolve(performance.now())))));
  return Math.round(end - start);
}

async function assertSelectedPlatforms(picker, names) {
  const selection = picker.locator('#community-platform-selection');
  assert.deepEqual(await selection.locator('.community-selected-platform').allTextContents(), names);
  const icons = await selection.locator('img').evaluateAll(async images => {
    await Promise.all(images.map(image => image.decode()));
    return images.map(image => ({
      src: image.getAttribute('src'),
      visible: image.getBoundingClientRect().width > 0 && image.naturalWidth > 0,
    }));
  });
  assert.deepEqual(icons, names.map(name => ({src:'./platform-icons/'+name.toLowerCase()+'.svg', visible:true})));
  assert.ok(await picker.evaluate(button => {
    const bounds = button.getBoundingClientRect();
    return Array.from(button.querySelectorAll('.community-selected-platform')).every(platform => {
      const box = platform.getBoundingClientRect();
      return box.left >= bounds.left && box.right <= bounds.right && box.bottom <= bounds.bottom;
    });
  }));
}

test('DTC Discovery keeps platform selection in one compact multi-select', async () => {
  const browser = await chromium.launch({ channel: process.env.HUB_CHROME_CHANNEL });
  try {
    for (const [width, zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]) {
      await openCommunity(browser, width, async ({page,main,go,nextDiscovery,state}) => {
        const edit = main.getByRole('button',{name:'Change Rules',exact:true});
        const keyword = main.getByRole('region',{name:'Discovery rules',exact:true}).getByText('Mosh',{exact:true});
        await go('/discovery');
        const direct = await paint(keyword);
        assert.ok(await main.locator('.community-lock-note').evaluate(note=>note.scrollWidth<=note.clientWidth));
        await edit.click();
        const picker = main.getByRole('button',{name:'Select platforms',exact:true});
        const menu = main.getByRole('group',{name:'Platforms',exact:true});
        const option = name => menu.getByRole('checkbox',{name,exact:true});
        await picker.waitFor();
        assert.equal(await main.getByRole('heading',{name:'Select Platforms',exact:true}).count(),0);
        await assertSelectedPlatforms(picker, ['Instagram']);
        assert.ok(await menu.isHidden());
        const keywords = main.getByLabel('Keywords',{exact:true});
        for (const [label, placeholder, hint] of [
          ['Keywords', 'BrandName', 'Add a brand name, product type, keyword or URL. Press Enter to add more.'],
          ['Hashtags', 'BrandName', 'Type a hashtag and press Enter to add it.'],
          ['Accounts', 'BrandHandle', 'Type an account handle and press Enter to add it.'],
        ]) {
          const input = main.getByLabel(label,{exact:true});
          assert.equal(await input.getAttribute('placeholder'),placeholder);
          const hintId = await input.getAttribute('aria-describedby');
          assert.equal(await main.locator('#'+hintId).innerText(),hint);
        }
        const sidebar = page.getByRole('navigation',{name:'Main navigation'});
        await sidebar.getByRole('link',{name:'Products',exact:true}).click();
        await page.waitForURL(url=>url.pathname === '/brand/resources/products');
        const started = performance.now();
        await sidebar.getByRole('link',{name:'Community',exact:true}).click();
        await paint(keyword);
        const switched = Math.round(performance.now()-started);
        assert.ok(direct<1000&&switched<1000,`Saved Community keyword direct/sidebar: ${direct}/${switched} ms`);
        console.log(`${width}px at ${zoom*100}% Community keyword direct/sidebar ${direct}/${switched} ms`);
        await edit.click();
        await keywords.fill('oat bars');
        await picker.press('Enter');
        await menu.waitFor();
        assert.deepEqual(await menu.locator('label').allTextContents(),['Instagram','TikTok','YouTube','X','Facebook','Reddit']);
        assert.ok(await option('Instagram').isChecked());
        assert.ok(await menu.evaluate(el=>{
          const box=el.getBoundingClientRect();
          return box.width>0&&box.height>0&&box.left>=-1&&box.right<=innerWidth+1&&box.top>=-1&&box.bottom<=innerHeight+1;
        }));
        await option('TikTok').check();
        await option('YouTube').press('Space');
        assert.ok(await option('YouTube').isChecked());
        assert.ok(await option('TikTok').isChecked());
        await assertSelectedPlatforms(picker, ['Instagram','TikTok','YouTube']);
        await option('TikTok').uncheck();
        await assertSelectedPlatforms(picker, ['Instagram','YouTube']);
        for (const name of ['TikTok','X','Facebook','Reddit']) await option(name).check();
        const allPlatforms = ['Instagram','YouTube','TikTok','X','Facebook','Reddit'];
        assert.equal(await keywords.inputValue(),'oat bars');
        assert.equal(state.writes.length,0);
        await page.keyboard.press('Escape');
        assert.ok(await menu.isHidden());
        assert.ok(await picker.evaluate(el=>document.activeElement===el));
        await assertSelectedPlatforms(picker, allPlatforms);
        await picker.click();
        await main.getByRole('heading',{name:'Community',level:1,exact:true}).click();
        assert.ok(await menu.isHidden());
        await main.getByRole('button',{name:'Save changes',exact:true}).click();
        await page.getByText('Discovery rules updated.',{exact:true}).waitFor();
        assert.deepEqual(state.writes[0].criteria.platforms,allPlatforms);
        await page.reload({waitUntil:'domcontentloaded'});
        await edit.click();
        await assertSelectedPlatforms(picker, allPlatforms);
      }, zoom);
    }
  } finally { await browser.close(); }
});

test('DTC marks required Discovery groups and focuses the first missing setting on save', async () => {
  const browser = await chromium.launch({ channel: process.env.HUB_CHROME_CHANNEL });
  try {
    for (const [width, zoom, field, input, key, value] of [
      [809, 1, 'Hashtags', '#TrailOats', 'hashtags', '#TrailOats'],
      [1280, 1, 'Keywords', 'Trail Oats', 'keywords', 'Trail Oats'],
      [1920, 1, 'Accounts', '@trailoats', 'accounts', '@trailoats'],
      [1150, 1.5, 'Hashtags', 'TrailOats', 'hashtags', '#TrailOats'],
    ]) {
      await openCommunity(browser, width, async ({page, main, go, nextDiscovery, state}) => {
        state.discovery.criteria = {platforms: [], keywords: [], hashtags: [], accounts: []};
        await page.setViewportSize({width, height: 650});
        await go('/discovery');
        const picker = main.getByRole('button', {name:'Select platforms', exact:true});
        const group = main.getByRole('group', {name:'Search Criteria', exact:true});
        const keywords = main.getByLabel('Keywords', {exact:true});
        const save = main.getByRole('button', {name:'Save settings', exact:true});
        const platformError = main.getByText('Select at least one platform.', {exact:true});
        const criteriaError = main.getByText('Enter at least one keyword, hashtag or account.', {exact:true});
        await main.getByText('Set up your discovery rules to automatically find relevant content across social platforms.').waitFor();
        await picker.waitFor();
        const accounts = main.getByLabel('Accounts', {exact:true});
        const accountsHelp = main.getByText('Type an account handle and press Enter to add it.', {exact:true});
        assert.ok((await save.boundingBox()).y >= (await accountsHelp.boundingBox()).y + (await accountsHelp.boundingBox()).height,
          'Save settings should appear below the Accounts help text');
        await accounts.press('Tab');
        assert.ok(await save.evaluate(el => document.activeElement === el), 'Tab from Accounts should reach Save settings');
        const stars = main.locator('.community-required-mark');
        assert.equal(await stars.count(), 2);
        assert.equal(await picker.locator('.community-required-mark').innerText(), '*');
        assert.equal(await group.getByRole('heading').locator('.community-required-mark').innerText(), '*');
        assert.ok(await stars.evaluateAll(elements => elements.every(el => {
          const style = getComputedStyle(el);
          const [red, green, blue] = style.color.match(/\d+/g).map(Number);
          return style.verticalAlign === 'super' && red > green * 2 && red > blue * 2;
        })));
        assert.ok(await platformError.isHidden() && await criteriaError.isHidden());
        await save.press('Enter');
        await platformError.waitFor();
        await criteriaError.waitFor();
        assert.ok(await picker.evaluate(el => document.activeElement === el && el.getBoundingClientRect().top >= 0));
        assert.equal(await picker.getAttribute('aria-invalid'), 'true');
        assert.equal(await group.getAttribute('aria-invalid'), 'true');
        assert.equal(state.writes.length, 0);
        await picker.click();
        await main.getByRole('checkbox', {name:'Instagram', exact:true}).check();
        await page.keyboard.press('Escape');
        assert.ok(await platformError.isHidden());
        await keywords.fill('   ');
        await save.click();
        assert.ok(await keywords.evaluate(el => document.activeElement === el && el.getBoundingClientRect().bottom <= innerHeight));
        assert.ok(await criteriaError.isVisible());
        assert.equal(state.writes.length, 0);
        const term = main.getByLabel(field, {exact:true});
        await term.fill(input);
        assert.ok(await criteriaError.isHidden());
        await picker.click();
        await main.getByRole('checkbox', {name:'Instagram', exact:true}).uncheck();
        await page.keyboard.press('Escape');
        await save.click();
        await platformError.waitFor();
        assert.ok(await criteriaError.isHidden());
        assert.equal(state.writes.length, 0);
        await picker.click();
        await main.getByRole('checkbox', {name:'Instagram', exact:true}).check();
        await page.keyboard.press('Escape');
        await save.click();
        await page.getByText('Discovery settings saved.', {exact:true}).waitFor();
        assert.equal(state.writes.length, 1);
        assert.deepEqual(state.writes[0].criteria, {platforms:['Instagram'], keywords:[], hashtags:[], accounts:[], [key]:[value]});
        await page.reload({waitUntil:'domcontentloaded'});
        await main.getByRole('region',{name:'Discovery rules'}).getByText(value,{exact:true}).waitFor();
        assert.equal(await save.count(),0);
        await nextDiscovery.click();
        await main.getByRole('heading', {name:'No content yet.', exact:true}).waitFor();
      }, zoom);
    }
  } finally { await browser.close(); }
});

test('DTC Discovery explains invalid hashtags and accounts at their own fields', async () => {
  const browser = await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    for (const [width, zoom, nextRules] of [[809, 1, false], [1280, 1, true], [1920, 1, true], [1150, 1.5, true]]) {
      await openCommunity(browser, width, async ({page, main, go, state}) => {
        const rules = main.getByRole('region', {name:'Discovery rules'});
        const savedKeyword = rules.getByText('tuft & paw', {exact:true});
        state.discovery.criteria.keywords = nextRules ? ['tuft & paw'] : [];
        await go();
        if (nextRules) await main.getByRole('button', {name:'Change Rules',exact:true}).click();
        else await main.getByLabel('Keywords', {exact:true}).fill('tuft & paw');
        const hashtags = page.getByLabel('Hashtags', {exact:true});
        const accounts = page.getByLabel('Accounts', {exact:true});
        const hashtagError = main.locator('.community-field').filter({has:hashtags}).getByRole('alert');
        const accountError = main.locator('.community-field').filter({has:accounts}).getByRole('alert');
        const save = main.getByRole('button', {name:nextRules ? 'Save changes' : 'Save settings',exact:true});
        await hashtags.fill('#tuft & paw');
        await hashtags.press('Enter');
        assert.equal(await hashtags.inputValue(), 'tuft & paw');
        assert.equal(await main.getByRole('button', {name:'Remove #tuft & paw',exact:true}).count(), 0);
        assert.equal(await hashtagError.innerText(), 'Hashtags can only contain letters, numbers, and underscores.');
        assert.equal(await hashtags.getAttribute('aria-invalid'), 'true');
        assert.match(await hashtags.getAttribute('aria-describedby'), /community-hashtags-error/);
        assert.equal(await accountError.count(), 0);

        await accounts.fill('@tuft & paw');
        assert.equal(await accountError.count(), 0);
        await save.click();
        assert.deepEqual(state.writes, []);
        assert.equal(await accounts.inputValue(), 'tuft & paw');
        assert.equal(await accountError.innerText(), 'Account handles can only contain letters, numbers, periods, underscores, and hyphens.');
        assert.equal(await accounts.getAttribute('aria-invalid'), 'true');
        assert.match(await accounts.getAttribute('aria-describedby'), /community-accounts-error/);
        assert.ok(await hashtags.evaluate(el => document.activeElement === el));
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

        await hashtags.fill('#tuftandpaw');
        assert.equal(await hashtagError.count(), 0);
        assert.equal(await hashtags.getAttribute('aria-invalid'), null);
        await hashtags.press('Enter');
        await accountError.waitFor();
        if (nextRules) {
          await accounts.fill('@tuft.and-paw_2');
          await accounts.press('Enter');
        } else {
          await accounts.clear();
          await main.getByRole('button', {name:'Remove #tuftandpaw',exact:true}).click();
        }
        assert.equal(await accountError.count(), 0);
        await save.click();
        await savedKeyword.waitFor();
        assert.equal(state.writes.length, 1);
        assert.equal(state.writes[0].action, nextRules ? 'save-next-discovery' : 'save-discovery');
        assert.deepEqual(state.writes[0].criteria, {platforms:['Instagram'], keywords:['tuft & paw'],
          hashtags:nextRules ? ['#tuftandpaw'] : [], accounts:nextRules ? ['@tuft.and-paw_2'] : []});

        await go();
        const direct = await paint(savedKeyword);
        const sidebar = page.getByRole('navigation', {name:'Main navigation'});
        await sidebar.getByRole('link', {name:'Products',exact:true}).click();
        await main.getByRole('heading', {name:'Products',exact:true}).waitFor();
        const switched = await paint(savedKeyword, sidebar.getByRole('link', {name:'Community',exact:true}));
        assert.ok(direct < 1000 && switched < 1000, `Discovery keyword direct/sidebar ${direct}/${switched} ms`);
        console.log(`${width}px at ${zoom * 100}% Discovery keyword direct/sidebar ${direct}/${switched} ms`);
      }, zoom);
    }
  } finally { await browser.close(); }
});

test('DTC keeps both tabs, authorization and the legacy preview redirect', async () => {
  const browser = await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    await openCommunity(browser,1280,async ({page,main,go,step,progress,nextDiscovery,back,state}) => {
      const longKeyword='https://example.test/'+'oat'.repeat(25);
      Object.assign(state.discovery.criteria,{keywords:['Mosh',longKeyword],hashtags:['#TrailOats'],accounts:['@oatrides']});
      const summary = main.getByRole('region',{name:'Discovery rules',exact:true});
      const status = main.getByRole('region',{name:'Discovery status',exact:true});
      const tabUnderline = tab => tab.evaluate(element => getComputedStyle(element).borderBottomColor);
      const assertWorkspaceTitle = async () => {
        const title = main.getByRole('heading',{level:1});
        assert.deepEqual(await title.allTextContents(),['Community']);
        const heading = await title.boundingBox(), tabs = await progress.boundingBox();
        assert.ok(heading.y + heading.height <= tabs.y, 'the Community title sits above the tabs');
        assert.equal(await main.getByRole('heading',{name:/^(Discovery|Content Library)$/}).count(),0);
      };
      await go('/discovery');
      await summary.getByText(longKeyword,{exact:true}).waitFor();
      await assertWorkspaceTitle();
      assert.deepEqual(await progress.getByRole('link').allTextContents(),steps);
      assert.deepEqual(await summary.getByRole('term').allTextContents(),['Platforms','Keywords','Hashtags','Accounts']);
      assert.match(await progress.getAttribute('class'),/\btabs\b/);
      const underline = await tabUnderline(back('Discovery'));
      assert.notEqual(underline,'rgba(0, 0, 0, 0)');
      assert.equal(await tabUnderline(nextDiscovery),'rgba(0, 0, 0, 0)');
      await nextDiscovery.press('Enter');
      await step(2).waitFor();
      await assertWorkspaceTitle();
      assert.equal(await tabUnderline(nextDiscovery),underline);
      await go('/preview');
      await page.waitForURL(url=>url.pathname===base+'/library');
      await step(2).waitFor();
      await assertWorkspaceTitle();
      const switched = await paint(summary.getByText(longKeyword,{exact:true}),back('Discovery'));
      assert.ok(switched<1000);
      for (const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]) {
        await page.setViewportSize({width,height:960});
        await page.evaluate(zoom=>{document.documentElement.style.zoom=zoom;},zoom);
        await assertWorkspaceTitle();
        assert.ok(await summary.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && document.documentElement.scrollWidth<=innerWidth));
      }
      for (const [value,label] of [
        ['scheduled','Discovery scheduled'],['completed','Discovery completed'],['partially_completed','Discovery partially completed'],
        ['failed','Discovery failed'],['interrupted','Discovery failed'],
      ]) {
        state.syncStatus={status:value,insertedCount:8};
        await go('/discovery');
        await status.getByText(label,{exact:true}).waitFor();
        if (value === 'completed') await status.getByText('8 new posts',{exact:true}).waitFor();
        else assert.doesNotMatch(await status.innerText(),/8 new posts/);
      }
      state.enabled=false;
      await go('/library');
      await main.getByRole('heading',{name:'Bring your Community to life',exact:true}).waitFor();
      state.enabled=true;
      await go('/library','amazon');
      await main.getByRole('navigation',{name:'Community workspaces'}).getByRole('link',{name:'Consumer Preview',exact:true}).click();
      await main.frameLocator('iframe').getByRole('heading',{name:'No visible reviews yet.',exact:true}).waitFor();
    });
  } finally { await browser.close(); }
});

test('DTC Discovery shows the actual run window and completed result', async () => {
  const browser = await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  const startedAt = '2026-12-08T04:58:00Z';
  const finishedAt = '2026-12-08T05:03:00Z';
  try {
    for (const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]) {
      await openCommunity(browser,width,async ({page,main,go,state}) => {
        const status = main.getByRole('region',{name:'Discovery status',exact:true});
        const started = status.locator(`time[datetime="${startedAt}"]`);
        const finished = status.locator(`time[datetime="${finishedAt}"]`);
        state.discovery.nextRules={revision:2,criteria:state.discovery.criteria,effectiveOn:'2027-07-04'};
        state.syncStatus = {status:'completed',scheduledOn:'2026-12-08',startedAt,finishedAt,insertedCount:0};
        await go();
        const direct = await paint(finished);
        assert.match(await started.innerText(),/Dec 7, 2026.*8:58 PM PST/);
        assert.match(await finished.innerText(),/Dec 7, 2026.*9:03 PM PST/);
        assert.match(await status.innerText(),/Started.*Finished/s);
        const count = status.getByText('0 new posts',{exact:true});
        assert.ok(await count.isVisible());
        const results = status.getByRole('link',{name:'View results'});
        const datePosition = await started.boundingBox();
        assert.ok((await count.boundingBox()).y < datePosition.y, 'the outcome comes before the execution times');
        assert.ok((await results.boundingBox()).y < datePosition.y, 'the results action belongs with the outcome');
        assert.deepEqual(await status.getByRole('term').allTextContents(),['Started','Finished']);
        const background = locator => locator.evaluate(el=>getComputedStyle(el).backgroundColor);
        assert.equal(await background(status),'rgb(233, 240, 242)');
        const ruleNote = main.getByText('Your current rules carry over automatically.',{exact:false});
        assert.equal(await background(ruleNote),'rgb(233, 240, 242)');
        assert.ok(await status.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && document.documentElement.scrollWidth<=innerWidth));
        assert.match(await results.getAttribute('href'),/date=2026-12-08/);
        await results.click();
        await page.waitForURL(url => url.searchParams.get('date') === '2026-12-08');
        const sidebar = page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Community',exact:true});
        const sidebarTime = await paint(finished, sidebar);
        assert.ok(direct<1000 && sidebarTime<1000,`Discovery execution window direct/sidebar ${direct}/${sidebarTime} ms`);
        await main.getByRole('button',{name:'Change Rules',exact:true}).click();
        const timing = main.getByText(/Changes take effect on Jul 4, 2027(?! \(EDT\))/);
        await timing.waitFor();
        assert.equal(await background(timing),'rgb(233, 240, 242)');
        assert.ok(await finished.isVisible());
        assert.ok(await status.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && document.documentElement.scrollWidth<=innerWidth));
        await main.getByRole('button',{name:'Cancel',exact:true}).click();
        console.log(`${width}px at ${zoom*100}% Discovery execution window direct/sidebar ${direct}/${sidebarTime} ms`);

        state.syncStatus = {status:'running',startedAt};
        await go();
        await started.waitFor();
        assert.doesNotMatch(await status.innerText(),/Finished|new posts/);

        state.syncStatus = {status:'completed',scheduledOn:'2026-12-08',finishedAt,insertedCount:1};
        await go();
        await finished.waitFor();
        assert.ok(await status.getByText('Start time unavailable',{exact:true}).isVisible());
        assert.ok(await status.getByText('1 new post',{exact:true}).isVisible());
        assert.equal(await started.count(),0);
      },zoom,'America/Los_Angeles');
    }
  } finally { await browser.close(); }
});

test('DTC explains unavailable sync status and keeps Discovery and Content Library usable', async () => {
  const browser = await chromium.launch({ channel: process.env.HUB_CHROME_CHANNEL });
  try {
    await openCommunity(browser, 809, async ({page,main,go,nextDiscovery,step,state}) => {
      const status = main.getByRole('region',{name:'Discovery status',exact:true});
      for (const [response, reason] of [
        [{status:503,json:{reason:'status_setup_required'}},'Daily sync status hasn’t been set up in this environment. Contact Hommio to finish setup.'],
        [{status:503,json:{reason:'status_access_denied'}},'Hommio needs to restore access to the daily sync status service.'],
        [{status:503,json:{error:'Internal database details'}},'The daily sync service couldn’t load the latest status. This page will check again automatically.'],
        [{status:401,json:{}},'Sign in again to check the daily sync status.'],
        [{status:403,json:{}},'Your account doesn’t have permission to read the daily sync status.'],
        [{status:200,json:{}},'The sync service returned a status this page couldn’t read. This page will check again automatically.'],
        ['network','Couldn’t reach the sync status service. This page will check again automatically.'],
      ]) {
        state.syncError = response;
        await go('/discovery');
        await status.getByText(reason,{exact:true}).waitFor();
        assert.equal(await status.getByText('Internal database details',{exact:true}).count(),0);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      }
      assert.ok(await main.getByRole('button',{name:'Change Rules'}).isEnabled());
      await nextDiscovery.click();
      await step(2).waitFor();
      assert.equal(state.writes.length,0);
    });
  } finally { await browser.close(); }
});

test('DTC Content Library shows a loaded logo beside every platform name', async () => {
  const browser = await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    for (const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]) {
      await openCommunity(browser,width,async ({page,main,go,nextDiscovery,state}) => {
        const sources = [['instagram','Instagram'],['tiktok','TikTok'],['youtube','YouTube'],['x','X'],
          ['facebook','Facebook'],['reddit','Reddit'],['product_review','Product review'],[null,'—']];
        const day = '2026-12-08';
        state.libraryView = () => ({
          library:{day,today:day,days:[{date:day,count:sources.length}],platform:'',count:sources.length,page:1,pageCount:1,runs:[{status:'completed',criteria:state.discovery.criteria}]},
          posts:sources.map(([source,label],index)=>({id:'platform-'+index,title:'Post '+label,source})),
        });
        await go('/library');
        const table=main.getByRole('table',{name:'Discovered posts',exact:true});
        const firstIcon=table.locator('tbody td:nth-child(2) img[src$="/instagram.svg"]');
        const direct=await paint(firstIcon);
        const platformCells=table.locator('tbody td:nth-child(2)');
        assert.deepEqual(await platformCells.allTextContents(),sources.map(([,label])=>label));
        const images=platformCells.locator('img');
        assert.equal(await images.count(),6);
        assert.deepEqual(await images.evaluateAll(async elements=>Promise.all(elements.map(async image=>{
          await image.decode();
          return [new URL(image.src).pathname.split('/').pop(),image.alt,image.naturalWidth>0];
        }))),sources.slice(0,6).map(([source])=>[source+'.svg','',true]));
        assert.equal(await platformCells.nth(6).locator('svg[aria-hidden="true"]').count(),1);
        assert.equal(await platformCells.nth(7).locator('img,svg').count(),0);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        await go('/discovery');
        const tab=await paint(firstIcon,nextDiscovery);
        console.log(width+'px × '+zoom+' Platform logo '+direct+'/'+tab+' ms (direct/tab)');
        assert.ok(direct<1000 && tab<1000);
      },zoom);
    }
  } finally { await browser.close(); }
});

test('Community opens read-only and edits only the next cycle', async () => {
  const browser = await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    await openCommunity(browser,1280,async ({page,main,go,nextDiscovery,state}) => {
      state.syncStatus = {status:'running',startedAt:'2026-12-08T01:00:00Z',rulesRevision:1};
      const rules = main.getByRole('region',{name:'Discovery rules',exact:true});
      const keyword = rules.getByText('Mosh',{exact:true});
      await go();
      const direct = await paint(keyword);
      assert.equal(await rules.locator('.community-lock-note').innerText(),
        'Your current rules carry over automatically. Saved changes take effect when the next discovery starts.');
      assert.equal(await main.getByLabel('Keywords',{exact:true}).count(),0);
      await main.getByText('Discovery in progress',{exact:true}).waitFor();
      const edit = main.getByRole('button',{name:'Change Rules',exact:true});
      const save = main.getByRole('button',{name:'Save changes',exact:true});
      await edit.click();
      assert.ok(await save.isDisabled());
      const input = main.getByLabel('Keywords',{exact:true});
      await input.fill('  Oat bars  ');
      await input.press('Enter');
      await nextDiscovery.click();
      const dialog = page.getByRole('dialog',{name:'Discard unsaved changes?'});
      await dialog.getByRole('button',{name:'Keep editing'}).click();
      assert.ok(await main.getByRole('button',{name:'Remove Oat bars'}).isVisible());
      state.saveError = true;
      await save.click();
      await main.getByText('Could not save Discovery settings.').waitFor();
      assert.ok(await main.getByRole('button',{name:'Remove Oat bars'}).isVisible());
      state.saveError = false;
      await save.click();
      await rules.getByText('Mosh',{exact:true}).waitFor();
      const upcoming = main.getByRole('region',{name:'Upcoming changes'});
      await upcoming.getByText('Keywords added').waitFor();
      assert.match(await upcoming.innerText(),/Oat bars/);
      assert.doesNotMatch(await upcoming.innerText(),/Mosh|Instagram/);
      assert.equal(state.writes.at(-1).action,'save-next-discovery');
      await page.getByText('Discovery rules updated.',{exact:true}).waitFor();
      await edit.click();
      await main.getByRole('button',{name:'Remove Oat bars'}).click();
      await main.getByRole('button',{name:'Cancel',exact:true}).click();
      assert.ok(await upcoming.getByText('Keywords added').isVisible());
      await edit.click();
      await main.getByRole('button',{name:'Remove Oat bars'}).click();
      await save.click();
      await keyword.waitFor();
      assert.equal(await upcoming.count(),0);
      await main.getByRole('link',{name:/View results/}).click();
      assert.equal(new URL(page.url()).searchParams.get('date'),'2026-12-08');
      console.log('Discovery saved keyword '+direct+' ms (direct)');
    });
  } finally { await browser.close(); }
});

test('Community Content Library paints the full rule panel and header row with a white brand theme', async () => {
  const browser = await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    for (const [width, zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]) {
      await openCommunity(browser,width,async ({page,main,go,state}) => {
        await page.route('**/api/brand/identity', route => route.fulfill({json:{brand:{
          brandName:'Community QA',primaryColor:'#D00036',secondaryColor:'#FFFFFF'
        }}}));
        const day = '2026-12-08';
        const platforms = ['TikTok','YouTube','X','Facebook','Instagram','Reddit'];
        state.libraryView = () => ({library:{today:day,day,platform:'',platforms,days:[],count:1,page:1,pageCount:1,
          runs:[{status:'completed',criteria:{platforms,keywords:['December oats'],hashtags:[],accounts:[]}}]},posts:[post]});
        await go('/library');
        const rules = main.getByRole('button',{name:/^Discovery rules/});
        const keyword = main.getByText('December oats',{exact:true});
        await keyword.waitFor();
        await page.waitForFunction(() => document.documentElement.style.getPropertyValue('--surface-secondary') === '#FFFFFF');
        const header = main.getByRole('table',{name:'Discovered posts'}).getByRole('columnheader');
        await rules.hover();
        const styles = await rules.evaluate(button => {
          const panel = button.closest('section');
          const body = document.getElementById(button.getAttribute('aria-controls'));
          const info = document.createElement('span');
          info.style.color = 'var(--info-background)';
          panel.append(info);
          const panelColor = getComputedStyle(panel).backgroundColor;
          const buttonColor = getComputedStyle(button).backgroundColor;
          const infoColor = getComputedStyle(info).color;
          info.remove();
          const title = button.firstElementChild.getBoundingClientRect();
          const field = body.querySelector('dt').getBoundingClientRect();
          const lastRule = body.querySelector('dl > :last-child dd').getBoundingClientRect();
          return {
            fullPanel:panelColor === infoColor,
            filledHeading:![panelColor,'rgba(0, 0, 0, 0)','rgb(255, 255, 255)'].includes(buttonColor),
            comfortableTarget:button.offsetHeight >= 44,
            alignedRules:Math.abs(title.left - field.left) <= 1,
            spaceBelowRules:panel.getBoundingClientRect().bottom - lastRule.bottom >= 16
          };
        });
        const headerColors = await header.evaluateAll(cells => cells.map(cell => getComputedStyle(cell).backgroundColor));
        assert.deepEqual({...styles,shadedHeader:headerColors.length === 3 && new Set(headerColors).size === 1 &&
          !['rgb(255, 255, 255)','rgba(0, 0, 0, 0)'].includes(headerColors[0])}, {
          fullPanel:true,filledHeading:true,comfortableTarget:true,alignedRules:true,spaceBelowRules:true,shadedHeader:true
        });
        await rules.press('Enter');
        assert.equal(await rules.getAttribute('aria-expanded'),'false');
        assert.ok(await keyword.isHidden());
        assert.match(await rules.innerText(),/6 platforms · 1 keyword/);
        assert.ok(await rules.evaluate(button => button.matches(':focus-visible') && getComputedStyle(button).outlineStyle === 'solid'));
        await rules.click();
        await keyword.waitFor();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      },zoom);
    }
  } finally { await browser.close(); }
});

test('Community date navigation keeps snapshots, filters and post detail scoped', async () => {
  const browser = await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    for (const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]) {
      await openCommunity(browser,width,async ({page,main,go,nextDiscovery,back,state}) => {
        const today = '2026-12-08';
        const prior = {...post,id:'older',title:'Yesterday on YouTube',source:'youtube'};
        state.libraryView = query => {
          const day = query.get('date') || today;
          const platform = query.get('platform') || '';
          const statuses = {'2026-12-08':'running','2026-12-07':'completed','2026-12-06':'failed'};
          const platforms = day === today ? ['Instagram','TikTok'] : ['YouTube'];
          const criteria = {platforms,keywords:[day === today ? 'December oats' : 'Yesterday oats'],hashtags:[],accounts:[]};
          const posts = day === today ? (platform === 'TikTok' ? [] : [post]) : day === '2026-12-07' ? [prior] : [];
          return {library:{today,day,platform,platforms,days:[],count:posts.length,page:1,pageCount:1,
            runs:statuses[day] ? [{status:statuses[day],criteria:day === '2026-12-06' ? null : criteria}] : []},posts};
        };
        const title = main.getByRole('button',{name:post.title,exact:true});
        await go('/library');
        const direct = await paint(title);
        const table = main.getByRole('table',{name:'Discovered posts',exact:true});
        assert.deepEqual(await table.getByRole('columnheader').allTextContents(),['Content','Platform','Published']);
        const date = main.getByLabel('Discovery date',{exact:true});
        assert.equal(await date.inputValue(),today);
        assert.equal(await date.getAttribute('max'),today);
        assert.ok(await main.getByRole('button',{name:'Next day'}).isDisabled());
        const rules = main.getByText('December oats',{exact:true});
        await rules.waitFor();
        const scroller = table.locator('..');
        const checkRoundedTable = async () => {
          const shape = await scroller.evaluate(el => {
            const style = getComputedStyle(el);
            const {left,right,top} = el.getBoundingClientRect();
            const corners = [style.borderTopLeftRadius,style.borderTopRightRadius,
              style.borderBottomRightRadius,style.borderBottomLeftRadius];
            return {
              corners,
              expected: style.getPropertyValue('--radius-panel').trim(),
              clipped: [left+1,right-1].every(x => !el.contains(document.elementFromPoint(x,top+1)))
            };
          });
          assert.deepEqual(shape.corners,Array(4).fill(shape.expected),'The posts table matches other table corners');
          assert.ok(shape.clipped,'The header background clips at both top corners');
        };
        await checkRoundedTable();
        assert.ok(await scroller.evaluate(el=>el.scrollWidth<=el.clientWidth));
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        await title.click();
        const drawer = page.getByRole('dialog',{name:post.title});
        await drawer.getByText(post.body,{exact:true}).waitFor();
        assert.equal(await drawer.getByRole('link',{name:/View original post/}).getAttribute('target'),'_blank');
        await drawer.getByRole('button',{name:'Close'}).click();
        await rules.waitFor();
        const platformFilter = main.getByRole('combobox',{name:'Platform',exact:true});
        await platformFilter.waitFor();
        assert.equal(await main.getByRole('navigation',{name:'Content platforms',exact:true}).count(),0);
        assert.equal(await platformFilter.inputValue(),'');
        assert.deepEqual(await platformFilter.locator('option').allTextContents(),['All','Instagram','TikTok']);
        await platformFilter.focus();
        await platformFilter.selectOption('TikTok');
        await main.getByText('No posts from this platform',{exact:true}).waitFor();
        assert.equal(await main.locator('#community-day-count').textContent(),'0 posts');
        assert.equal(await platformFilter.inputValue(),'TikTok');
        assert.ok(await platformFilter.evaluate(el=>el===document.activeElement));
        assert.equal(await date.inputValue(),today);
        await platformFilter.selectOption('');
        await title.waitFor();
        await checkRoundedTable();
        assert.equal(await main.locator('#community-day-count').textContent(),'1 post');
        await platformFilter.selectOption('TikTok');
        await main.getByText('No posts from this platform',{exact:true}).waitFor();
        const before = main.getByRole('button',{name:'Previous day'});
        const older = main.getByRole('button',{name:prior.title,exact:true});
        const dateTime = await paint(older,before);
        await checkRoundedTable();
        assert.equal(await platformFilter.inputValue(),'');
        assert.deepEqual(await platformFilter.locator('option').allTextContents(),['All','YouTube']);
        assert.equal(await main.locator('#community-day-count').textContent(),'1 post');
        const fold = main.getByText('Discovery rules',{exact:true});
        await fold.click();
        assert.ok(await main.getByText('Yesterday oats',{exact:true}).isHidden());
        await before.click();
        await main.getByText('Failed',{exact:true}).waitFor();
        assert.ok(await main.getByText('Discovery rules unavailable',{exact:true}).isHidden());
        await fold.click();
        await main.getByText('Discovery rules unavailable',{exact:true}).waitFor();
        await fold.click();
        await before.click();
        await main.getByRole('heading',{name:'No discovery record'}).waitFor();
        await main.getByRole('button',{name:'Today',exact:true}).click();
        await title.waitFor();
        assert.ok(await rules.isHidden());
        await back('Discovery').click();
        await main.getByRole('region',{name:'Discovery rules',exact:true}).getByText('Mosh',{exact:true}).waitFor();
        const tab = await paint(title,nextDiscovery);
        console.log(width+'px × '+zoom+' post title '+direct+'/'+tab+'/'+dateTime+' ms (direct/tab/date)');
        assert.ok(direct<1000 && tab<1000 && dateTime<1000);
      },zoom);
    }
  } finally { await browser.close(); }
});

test('Community preserves unsaved input across a cycle rollover and requires confirmation', async () => {
  const browser = await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    await openCommunity(browser,1280,async ({page,main,go,state,nextDiscovery,step}) => {
      await page.clock.install({time:new Date('2026-12-08T01:10:00Z')});
      state.syncStatus = {status:'running',startedAt:'2026-12-08T01:00:00Z',rulesRevision:1};
      state.discovery.nextRules = {criteria:{...state.discovery.criteria,keywords:['Across the cycle']},revision:2,effectiveOn:'2026-12-09'};
      await go();
      await main.getByText('Discovery in progress',{exact:true}).waitFor();
      const edit = main.getByRole('button',{name:'Change Rules'});
      await edit.click();
      const input = main.getByLabel('Keywords',{exact:true});
      await input.fill('Keep this input');
      const save = main.getByRole('button',{name:'Save changes'});
      assert.ok(await save.isEnabled());
      state.syncStatus = {status:'running',startedAt:'2026-12-09T01:00:00Z',rulesRevision:2};
      state.discovery = {revision:2,criteria:state.discovery.nextRules.criteria,nextRules:null};
      state.effectiveOn = '2026-12-10';
      await page.clock.fastForward(4500);
      await main.getByText('A new discovery cycle has started.',{exact:true}).waitFor();
      assert.equal(await input.inputValue(),'Keep this input');
      assert.ok(await save.isDisabled());
      await main.getByRole('button',{name:'Confirm new cycle'}).click();
      assert.ok(await save.isEnabled());
      assert.equal(state.writes.length,0);
      await save.click();
      const summary = main.getByRole('region',{name:'Discovery rules',exact:true});
      await summary.getByText('Across the cycle',{exact:true}).waitFor();
      assert.equal(await summary.getByText('Keep this input',{exact:true}).count(),0);
      assert.equal(state.writes.at(-1).revision,2);
      assert.equal(state.writes.at(-1).action,'save-next-discovery');
      await edit.click();
      await input.fill('Discard this draft');
      await nextDiscovery.click();
      await page.getByRole('button',{name:'Discard changes'}).click();
      await step(2).waitFor();
      assert.equal(state.writes.length,1);
    });
  } finally { await browser.close(); }
});

test('Community refreshes a running library without replacing the open details or filter', async () => {
  const browser = await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    await openCommunity(browser,1280,async ({page,main,go,state}) => {
      await page.clock.install({time:new Date('2026-12-08T01:10:00Z')});
      const day = '2026-12-08';
      let status = 'running';
      let posts = [];
      state.libraryView = query => ({library:{
        day,today:day,platform:query.get('platform') || '',platforms:['Instagram'],count:posts.length,
        page:Number(query.get('page') || 1),pageCount:2,
        runs:[{status,criteria:state.discovery.criteria}],
      },posts});
      state.libraryError = true;
      await go('/library');
      await main.getByRole('heading',{name:'Unable to load content'}).waitFor();
      state.libraryError = false;
      await main.getByRole('button',{name:'Try again'}).click();
      await main.getByRole('heading',{name:'No posts discovered yet'}).waitFor();
      posts = [post];
      await page.clock.fastForward(4500);
      const title = main.getByRole('button',{name:post.title,exact:true});
      await title.waitFor();
      const platformFilter = main.getByRole('combobox',{name:'Platform',exact:true});
      await platformFilter.selectOption('Instagram');
      await title.waitFor();
      await main.getByRole('link',{name:'Next page'}).click();
      await title.waitFor();
      await title.click();
      const drawer = page.getByRole('dialog',{name:post.title});
      await drawer.waitFor();
      const closed = drawer.getByRole('button',{name:'Close'});
      await closed.focus();
      posts = [{...post,id:'new',title:'New post after refresh'},post];
      status = 'completed';
      await page.clock.fastForward(4500);
      await main.getByText('Completed',{exact:true}).waitFor();
      assert.ok(await closed.evaluate(el=>el===document.activeElement));
      await closed.click();
      await main.getByRole('button',{name:'New post after refresh'}).waitFor();
      assert.equal(await main.locator('#community-day-count').textContent(),'2 posts');
      assert.equal(await platformFilter.inputValue(),'Instagram');
      assert.ok(await main.getByText('Page 2 of 2',{exact:true}).isVisible());
      assert.equal(await main.getByLabel('Discovery date',{exact:true}).inputValue(),day);
    });
  } finally { await browser.close(); }
});

test('Platform window and first run are distinct from a failed read or an empty library day',async()=>{
  const browser=await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    for (const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]) {
      await openCommunity(browser,width,async({page,main,go,state,nextDiscovery,back})=>{
        state.nextWindowAt='2026-12-23T01:00:00.000Z';
        const today='2026-12-22';
        state.libraryView=()=>({library:{today,day:today,runs:[],days:[],nextWindowAt:state.nextWindowAt},posts:[]});
        const status=main.getByRole('region',{name:'Discovery status'});
        await go();
        const field=status.getByText('Not run yet',{exact:true});
        const direct=await paint(field);
        assert.match(await status.innerText(),/Next estimated run.*Dec 23, 2026.*9:00 AM/s);
        assert.doesNotMatch(await main.innerText(),/Run now|Run discovery now|Pause Discovery|Deactivate|status unavailable/i);
        const empty=main.getByRole('heading',{name:'No discovery record'});
        const library=await paint(empty,nextDiscovery);
        assert.match(await main.innerText(),/Next estimated run.*Dec 23, 2026.*9:00 AM/s);
        assert.doesNotMatch(await main.innerText(),/No discovery was scheduled/);
        const switched=await paint(field,back('Discovery'));
        console.log({width,zoom,direct,library,switched});
        assert.ok(Math.max(direct,library,switched)<1000);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      },zoom,'Asia/Shanghai');
    }
  } finally {await browser.close()}
});

test('Discovery date keyboard typing commits only on Enter or blur without replacing the input',async()=>{
  const browser=await chromium.launch();
  try {
    await openCommunity(browser,1280,async({page,main,go,state})=>{
      const today='2026-12-22', queries=[];
      state.libraryView=q=>{
        const day=q.get('date')||today;
        queries.push(day);
        return {library:{today,day,runs:[],days:[]},posts:[]};
      };
      const loaded=()=>main.getByRole('heading',{name:'No discovery record'}).waitFor();
      const date=main.getByLabel('Discovery date');
      await go('/library');
      await loaded();
      for(const [digits,target,key] of [['12172026','2026-12-17','Enter'],['12192026','2026-12-19','Tab']]){
        queries.length=0;
        await date.blur();
        await date.focus();
        const original=await date.elementHandle();
        await page.keyboard.type(digits,{delay:85});
        assert.deepEqual(queries,[]);
        assert.ok(await original.evaluate(el=>el.isConnected));
        assert.equal(await date.inputValue(),target);
        await page.keyboard.press(key);
        await page.waitForURL(url=>url.searchParams.get('date')===target);
        await loaded();
        assert.deepEqual(queries,[target]);
      }
      queries.length=0;
      await date.fill('2026-12-25');
      await date.blur();
      assert.equal(await date.inputValue(),'2026-12-19');
      await date.fill('2026-12-18');
      await loaded();
      assert.deepEqual(queries,['2026-12-18']);
    });
  }finally{await browser.close()}
});

test('Library distinguishes missing rules, failed attempts and completed zero-result days',async()=>{
  const browser=await chromium.launch();
  try {
    await openCommunity(browser,1280,async({main,state,go})=>{
      const today='2026-12-22',nextWindowAt='2026-12-24T01:00:00Z';
      for(const [status,label] of [['','Save discovery rules'],['failed','Discovery failed'],['completed','No matching posts found']]){
        state.libraryView=()=>({library:{today,day:today,runs:status?[{status,criteria:state.discovery.criteria}]:[],
          days:[],platforms:['Instagram'],count:0,configured:!!status,skippedCompletedDay:status==='completed',nextWindowAt},posts:[]});
        await go('/library');
        await main.getByRole('heading',{name:label,exact:true}).waitFor();
        const text=await main.innerText();
        if (!status) assert.doesNotMatch(text,/Next estimated run/);
        else assert.match(text,/Next estimated run/);
        if (status==='completed') assert.match(text,/already completed/);
        if (status==='failed') assert.doesNotMatch(text,/No matching posts/);
      }
    });
  } finally {await browser.close()}
});

test('DTC first save confirms daily automatic discovery', async () => {
  const browser = await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    await openCommunity(browser,1280,async ({page,main,go,state}) => {
      state.discovery.criteria={platforms:[],keywords:[],hashtags:[],accounts:[]};
      await go('/discovery');
      await main.getByRole('button',{name:'Select platforms',exact:true}).click();
      await main.getByRole('checkbox',{name:'Instagram',exact:true}).check();
      await page.keyboard.press('Escape');
      await main.getByLabel('Keywords',{exact:true}).fill('Trail Oats');
      await main.getByRole('button',{name:'Save settings',exact:true}).click();
      await main.getByText('Your preferences are saved. HOMMIO will automatically discover matching content every day.',{exact:true}).waitFor();
      assert.equal(state.writes.length,1);
      await main.getByRole('link',{name:'Open Content Library',exact:true}).click();
      await main.getByRole('heading',{name:'No content yet.',exact:true}).waitFor();
    });
  } finally { await browser.close(); }
});
