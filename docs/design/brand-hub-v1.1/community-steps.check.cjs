const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

const origin = 'http://127.0.0.1:4180';
const base = '/brand/resources/community';
const steps = ['Discovery', 'Content Library', 'Consumer Preview'];
const post = {
  id: 'post-1', title: 'An oat bar for the long ride', author: '@oatrides',
  body: 'A pocket snack for the climb.', source: 'instagram', source_url: 'https://www.instagram.com/p/test/'
};
const account = id => ({authUser:{id:'operator-'+id}, customer:{id,nickname:'Community QA'}, access:{canWriteConfig:true}});

async function openCommunity(browser, width, visit, zoom = 1) {
  const context = await browser.newContext({ viewport: { width, height: 960 } });
  const page = await context.newPage();
  page.setDefaultTimeout(3500);
  const template = (await readFile(join(__dirname, 'index.html'), 'utf8')).replace('<head>', '<head><base href="/brand-ui-assets/">');
  const state = {
    accountId: 7, enabled: true,
    discovery: { revision: 1, criteria: { platforms: ['Instagram'], keywords: ['Mosh'], hashtags: [], accounts: [] }, run: null },
    posts: [], writes: []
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
      return route.fulfill({json:{path:'/p/PREVIEW-COMMUNITY/community'}});
    }
    if (pathname === '/api/reorder/amazon-setup') return route.fulfill({json:{sellingAccounts:[]}});
    if (pathname !== '/api/admin/community') return route.fulfill({status:404,json:{error:'No fixture'}});
    if (route.request().method() === 'POST') {
      const payload = route.request().postDataJSON();
      state.writes.push(payload);
      state.discovery = {...state.discovery, criteria:payload.criteria, run:{status:'queued'}};
      return route.fulfill({json:{discovery:state.discovery}});
    }
    const channel = searchParams.get('channel');
    return route.fulfill({json:{channel, enabled:state.enabled, sync:true, availableTags:[],
      discovery:channel === 'dtc' ? state.discovery : null, posts:channel === 'dtc' ? state.posts : []}});
  });
  await page.route('http://127.0.0.1:5173/p/PREVIEW-COMMUNITY/community', route => route.fulfill({contentType:'text/html',
    body: state.posts.map(item=>'<h1>'+item.title+'</h1>').join('') || '<h1>No visible reviews yet.</h1>'}));
  const main = page.locator('main');
  const go = (view = '', channel = 'dtc') => page.goto(origin+base+view+'?channel='+channel, {waitUntil:'domcontentloaded'});
  const progress = main.getByRole('list', {name:'Community steps',exact:true});
  const step = number => progress.locator('[aria-current="step"]').getByText(steps[number-1], {exact:true});
  const nextLink = label => main.getByRole('link', {name:'Next to '+label,exact:true});
  const nextButton = label => main.getByRole('button', {name:'Next to '+label,exact:true});
  const startDiscovery = main.getByRole('button', {name:'Start',exact:true});
  const back = label => main.getByRole('link', {name:'Back to '+label,exact:true});
  try { await visit({page, main, go, step, progress, nextLink, nextButton, startDiscovery, back, state}); }
  finally { await context.close(); }
}

async function paint(locator, click, companion) {
  let start = 0;
  if (click) {
    await click.evaluate(element => element.addEventListener('click', () => {
      window.communityStepClick = performance.now();
    }, { once:true }));
    await click.click();
    start = await locator.page().evaluate(() => window.communityStepClick);
  }
  await locator.waitFor();
  if (companion) await companion.waitFor();
  const end = await locator.evaluate(() => new Promise(resolve => requestAnimationFrame(() =>
    requestAnimationFrame(() => resolve(performance.now())))));
  return Math.round(end - start);
}

test('DTC Discovery keeps platform selection in one compact multi-select', async () => {
  const browser = await chromium.launch();
  try {
    for (const [width, zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]) {
      await openCommunity(browser, width, async ({page,main,go,startDiscovery,state}) => {
        await go('/discovery');
        const picker = main.getByRole('button',{name:'Select platforms',exact:true});
        const menu = main.getByRole('group',{name:'Platforms',exact:true});
        const option = name => menu.getByRole('checkbox',{name,exact:true});
        await picker.waitFor();
        assert.equal(await main.getByRole('heading',{name:'Select Platforms',exact:true}).count(),0);
        assert.match(await picker.innerText(),/Instagram/);
        assert.ok(await menu.isHidden());
        const keywords = main.getByLabel('Keywords',{exact:true});
        const savedKeyword = main.getByRole('button',{name:'Remove Mosh',exact:true});
        const direct = await paint(savedKeyword);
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
        await paint(savedKeyword);
        const switched = Math.round(performance.now()-started);
        assert.ok(direct<1000&&switched<1000,`Saved Community keyword direct/sidebar: ${direct}/${switched} ms`);
        console.log(`${width}px at ${zoom*100}% Community keyword direct/sidebar ${direct}/${switched} ms`);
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
        assert.equal(await keywords.inputValue(),'oat bars');
        assert.equal(state.writes.length,0);
        await page.keyboard.press('Escape');
        assert.ok(await menu.isHidden());
        assert.ok(await picker.evaluate(el=>document.activeElement===el));
        assert.match(await picker.innerText(),/Instagram, TikTok, YouTube/);
        await picker.click();
        await main.getByRole('heading',{name:'Community Discovery',exact:true}).click();
        assert.ok(await menu.isHidden());
        await startDiscovery.click();
        await main.getByText('Discovery is queued.',{exact:true}).waitFor();
        assert.deepEqual(state.writes[0].criteria.platforms,['Instagram','TikTok','YouTube']);
        await page.reload({waitUntil:'domcontentloaded'});
        await picker.waitFor();
        assert.match(await picker.innerText(),/Instagram, TikTok, YouTube/);
      }, zoom);
    }
  } finally { await browser.close(); }
});

test('DTC Community advances only in sequence as Discovery runs and publishes content', async () => {
  const browser = await chromium.launch();
  try {
    await openCommunity(browser, 809, async ({page,main,go,step,progress,nextLink,startDiscovery,back,state}) => {
      await go('/discovery');
      const keyword = main.getByRole('button', {name:'Remove Mosh',exact:true});
      await keyword.waitFor();
      assert.equal(await main.getByRole('navigation',{name:'Community workspaces'}).count(),0);
      assert.equal(await progress.count(),1,'the three named steps remain visible above the current page');
      assert.deepEqual(await progress.getByRole('listitem').allTextContents(),steps.map((name,index)=>(index+1)+name));
      assert.equal(await progress.getByRole('link').count(),0);
      await step(1).waitFor();
      assert.equal(await main.getByRole('button',{name:'Next to Content Library',exact:true}).count(),0);
      const nextDiscovery = startDiscovery;
      assert.equal(await nextDiscovery.innerText(),'Start');
      assert.ok(await nextDiscovery.isEnabled());
      await go('/preview');
      await page.waitForURL(url => url.pathname === base+'/discovery');
      await step(1).waitFor();
      const picker = main.getByRole('button',{name:'Select platforms',exact:true});
      await picker.click();
      const instagram = main.getByRole('checkbox',{name:'Instagram',exact:true});
      await instagram.uncheck();
      assert.ok(await nextDiscovery.isDisabled());
      await instagram.check();
      await page.keyboard.press('Escape');
      await main.getByLabel('Keywords',{exact:true}).fill('oat bars');
      await nextDiscovery.click();
      await main.getByText('Discovery is queued.',{exact:true}).waitFor();
      assert.equal(state.writes.length,1);
      assert.equal(state.writes[0].action,'start-discovery');
      assert.deepEqual(state.writes[0].criteria.keywords,['Mosh','oat bars']);
      assert.ok(await nextDiscovery.isDisabled());
      await page.reload({waitUntil:'domcontentloaded'});
      await main.getByText('Discovery is queued.',{exact:true}).waitFor();
      state.posts = [post]; // Previously published content cannot skip an active task.
      state.discovery.run = {status:'running'};
      await main.getByText('Discovery is in progress.',{exact:true}).waitFor({timeout:7500});
      assert.ok(await nextDiscovery.isDisabled());
      assert.equal(await main.getByText(post.body,{exact:true}).count(),0);

      state.discovery.run = {status:'completed',inserted_count:1};
      await page.waitForURL(url => url.pathname === base+'/library',{timeout:7500});
      await step(2).waitFor();
      assert.equal(state.writes.length,1);
      await go('/preview');
      await page.waitForURL(url => url.pathname === base+'/library');
      await step(2).waitFor();
      const library = main.getByText(post.body,{exact:true});
      await library.waitFor();
      await main.getByRole('navigation',{name:'Content platforms'}).getByRole('link',{name:/Instagram/}).click();
      await library.waitFor();
      await back('Discovery').click();
      await step(1).waitFor();
      await nextDiscovery.click();
      assert.equal(state.writes.length,1,'existing results can be opened without another run');
      await nextLink('Consumer Preview').focus();
      await page.keyboard.press('Enter');
      const preview = main.frameLocator('iframe').getByRole('heading',{name:post.title,exact:true});
      await preview.waitFor();
      await page.waitForURL(url=>url.pathname === '/brand/magnets/context-preview');
      assert.equal(await main.getByRole('link',{name:/^Next to /}).count(),0);
      await page.reload();
      await preview.waitFor();
      await main.getByRole('link',{name:'Back to editor',exact:true}).click();
      await step(2).waitFor();
      await page.goBack();
      await preview.waitFor();

      state.accountId = 8;
      await go('/preview');
      await page.waitForURL(url=>url.pathname === base+'/library');
      await step(2).waitFor();
      state.accountId = 7;
      state.discovery.revision += 1;
      await go('/preview');
      await page.waitForURL(url=>url.pathname === base+'/library');
      await step(2).waitFor();

      await nextLink('Consumer Preview').click();
      await page.waitForURL(url=>url.pathname === '/brand/magnets/context-preview');
      await go('/discovery');
      await main.getByRole('button',{name:'Run again',exact:true}).click();
      await main.getByText('Discovery is queued.',{exact:true}).waitFor();
      state.discovery.run = {status:'completed',inserted_count:0};
      await go('/preview');
      await page.waitForURL(url=>url.pathname === base+'/library');
      await step(2).waitFor();

      await back('Discovery').click();
      await main.getByLabel('Keywords',{exact:true}).fill('new search');
      assert.equal(await main.getByRole('button',{name:'Run again',exact:true}).count(),0);
      await nextDiscovery.click();
      await main.getByText('Discovery is queued.',{exact:true}).waitFor();
      assert.equal(state.writes.length,3);
      assert.deepEqual(state.writes.at(-1).criteria.keywords,['Mosh','oat bars','new search']);
      const sidebar = page.getByRole('navigation',{name:'Main navigation'});
      await sidebar.getByRole('link',{name:'Products',exact:true}).click();
      await page.waitForURL(url=>url.pathname === '/brand/resources/products');
      state.discovery.run = {status:'completed',inserted_count:1};
      await sidebar.getByRole('link',{name:'Community',exact:true}).click();
      await main.getByText('1 new posts added to Content Library.',{exact:true}).waitFor();
      await step(1).waitFor();
      await nextDiscovery.click();
      await step(2).waitFor();
      assert.equal(state.writes.length,3);
    });
  } finally { await browser.close(); }
});

test('DTC Community handles empty and failed runs and keeps Amazon navigation', async () => {
  const browser = await chromium.launch();
  try {
    await openCommunity(browser, 1280, async ({page,main,go,step,nextLink,nextButton,startDiscovery,state}) => {
      state.discovery.run = {status:'completed',inserted_count:0};
      await go('/discovery');
      await main.getByText('Discovery finished with no new posts.',{exact:true}).waitFor();
      const nextDiscovery = startDiscovery;
      await nextDiscovery.click();
      await step(2).waitFor();
      await main.getByRole('heading',{name:'No content yet.',exact:true}).waitFor();
      assert.ok(await nextButton('Consumer Preview').isDisabled());
      await go('/preview');
      await page.waitForURL(url=>url.pathname === base+'/library');
      await step(2).waitFor();
      state.discovery.run = {status:'failed'};
      await go('/library');
      await page.waitForURL(url=>url.pathname === base+'/discovery');
      const failure = main.getByText('Discovery could not finish. Select Start to try again.',{exact:true});
      await failure.waitFor();
      await nextDiscovery.click();
      await main.getByText('Discovery is queued.',{exact:true}).waitFor();
      state.discovery.run = {status:'failed'};
      await failure.waitFor({timeout:7500});
      assert.ok(await nextDiscovery.isEnabled());
      assert.equal(state.writes.length,1);
      await nextDiscovery.click();
      await main.getByText('Discovery is queued.',{exact:true}).waitFor();
      state.discovery.run = {status:'completed',inserted_count:0};
      await main.getByRole('heading',{name:'No content yet.',exact:true}).waitFor({timeout:7500});
      assert.equal(state.writes.length,2);

      state.enabled = false;
      await go('/preview');
      await main.getByRole('heading',{name:'Awaiting written authorization',exact:true}).waitFor();
      assert.equal(await nextDiscovery.count(),0);
      state.enabled = true;
      await go('/library','amazon');
      const nav = main.getByRole('navigation',{name:'Community workspaces'});
      await nav.getByRole('link',{name:'Consumer Preview',exact:true}).click();
      await page.waitForURL(url=>url.pathname === '/brand/magnets/context-preview');
      await main.frameLocator('iframe').getByRole('heading',{name:'No visible reviews yet.',exact:true}).waitFor();

      state.discovery = null;
      state.posts = [post];
      await go('/discovery');
      await nextDiscovery.click();
      await nextLink('Consumer Preview').click();
      await main.frameLocator('iframe').getByRole('heading',{name:post.title,exact:true}).waitFor();
    });
  } finally { await browser.close(); }
});

test('DTC Community opens the shared Preview with visible posts across desktop widths', async () => {
  const browser = await chromium.launch();
  try {
    for (const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]) {
      await openCommunity(browser, width, async ({page,main,go,step,progress,nextLink,startDiscovery,back,state}) => {
        state.posts = [post];
        state.discovery.run = {status:'completed',inserted_count:1};
        const longKeyword = 'https://shop.example.test/products/'+'oat-bar-'.repeat(12);
        state.discovery.criteria = {platforms:['Instagram','TikTok'],keywords:['Mosh',longKeyword],
          hashtags:['#OatBars'],accounts:['@oatrides']};
        const keyword = main.getByRole('button',{name:'Remove Mosh',exact:true});
        const library = main.getByText(post.body,{exact:true});
        const preview = main.frameLocator('iframe').getByRole('heading',{name:post.title,exact:true});
        const audience = main.getByRole('heading',{name:'Audience',exact:true});
        const phone = main.locator('iframe[data-consumer-home]');
        await go('/discovery');
        const discoveryDirect = await paint(keyword);
        for (const label of steps) assert.ok(await progress.getByText(label,{exact:true}).isVisible());
        const libraryClick = await paint(library,startDiscovery);
        await back('Discovery').click();
        await main.getByLabel('Keywords',{exact:true}).fill('unsaved keyword');
        await page.goBack();
        await main.getByRole('navigation',{name:'Content platforms'}).getByRole('link',{name:'TikTok',exact:true}).click();
        await main.getByRole('heading',{name:'No content from TikTok yet.',exact:true}).waitFor();
        const clicked = performance.now();
        await nextLink('Consumer Preview').click();
        await preview.waitFor();
        const previewClick = Math.round(performance.now()-clicked);
        assert.equal(await main.getByRole('region',{name:'Discovery criteria',exact:true}).count(),0);
        assert.deepEqual(state.writes,[]);
        assert.ok((await audience.boundingBox()).x < (await phone.boundingBox()).x);
        const direct = performance.now();
        await go('/preview');
        await preview.waitFor();
        const previewDirect = Math.round(performance.now()-direct);
        assert.ok(await main.getByRole('link',{name:'Back to editor',exact:true}).isVisible());
        await go('/library');
        const libraryDirect = await paint(library);
        const discoveryClick = await paint(keyword,back('Discovery'));
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        const times = [discoveryDirect,discoveryClick,libraryDirect,libraryClick,previewDirect,previewClick];
        console.log(width+'px × '+zoom+' Discovery '+times.slice(0,2).join('/')+
          ', Library '+times.slice(2,4).join('/')+', Preview '+times.slice(4).join('/')+' ms (direct/click)');
        assert.ok(times.every(time => time >= 0 && time < 1000),times.join(', ')+' ms');
      }, zoom);
    }
  } finally { await browser.close(); }
});
