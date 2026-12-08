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

async function openCommunity(browser, width, visit, zoom = 1) {
  const context = await browser.newContext({ viewport: { width, height: 960 } });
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
      if (payload.action === 'save-next-discovery') {
        state.discovery = {...state.discovery, nextRules:{criteria:payload.criteria,effectiveOn:'2026-12-09',revision:3}};
      } else {
        state.discovery = {...state.discovery, criteria:payload.criteria, revision:state.discovery.revision + 1};
      }
      return route.fulfill({json:{discovery:state.discovery}});
    }
    if (searchParams.get('view') === 'discovery-status') {
      state.syncReads++;
      return route.fulfill({json:{syncStatus:state.syncStatus}});
    }
    const channel = searchParams.get('channel');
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
  const progress = main.getByRole('navigation', {name:'RealVoice sections',exact:true});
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
        await go('/discovery');
        const picker = main.getByRole('button',{name:'Select platforms',exact:true});
        const menu = main.getByRole('group',{name:'Platforms',exact:true});
        const option = name => menu.getByRole('checkbox',{name,exact:true});
        await picker.waitFor();
        assert.equal(await main.getByRole('heading',{name:'Select Platforms',exact:true}).count(),0);
        await assertSelectedPlatforms(picker, ['Instagram']);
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
        await sidebar.getByRole('link',{name:'RealVoice',exact:true}).click();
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
        await main.getByRole('heading',{name:'Discovery',exact:true}).click();
        assert.ok(await menu.isHidden());
        await main.getByRole('button',{name:'Save settings',exact:true}).click();
        await page.getByText('Discovery settings saved.',{exact:true}).waitFor();
        assert.deepEqual(state.writes[0].criteria.platforms,allPlatforms);
        await page.reload({waitUntil:'domcontentloaded'});
        await picker.waitFor();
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
        await main.getByText('Save a platform and at least one search criterion',{exact:true}).waitFor();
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
        await main.getByRole('button', {name:'Remove '+value, exact:true}).waitFor();
        assert.ok(await save.isDisabled());
        await nextDiscovery.click();
        await main.getByRole('heading', {name:'No content yet.', exact:true}).waitFor();
      }, zoom);
    }
  } finally { await browser.close(); }
});

test('DTC exposes two pages, saves separately, and follows the live daily task', async () => {
  const browser = await chromium.launch({ channel: process.env.HUB_CHROME_CHANNEL });
  try {
    await openCommunity(browser, 1280, async ({page,main,go,step,progress,nextDiscovery,back,state}) => {
      await go('/discovery');
      await step(1).waitFor();
      assert.deepEqual(await progress.getByRole('link').allTextContents(), steps);
      const status = main.getByRole('region',{name:'Content sync',exact:true});
      await status.getByText('Waiting for first sync', {exact:true}).waitFor();
      const keywords = main.getByLabel('Keywords',{exact:true});
      await keywords.fill('oat bars');
      await main.getByText('Unsaved changes',{exact:true}).waitFor();
      await main.getByRole('button',{name:'Save settings',exact:true}).click();
      await page.getByText('Discovery settings saved.',{exact:true}).waitFor();
      assert.equal(state.writes.length,1);
      assert.equal(state.writes[0].action,'save-discovery');
      assert.deepEqual(state.writes[0].criteria.keywords,['Mosh','oat bars']);
      state.syncStatus = {status:'running',startedAt:'2026-12-08T01:00:00Z'};
      await page.reload();
      await status.getByText('Collecting posts…',{exact:true}).waitFor();
      assert.equal(await status.locator('time').getAttribute('datetime'),state.syncStatus.startedAt);
      assert.ok(await keywords.isDisabled());
      assert.ok(await main.getByRole('button',{name:'Select platforms',exact:true}).isDisabled());
      const update = main.getByRole('button',{name:'Update rules for tomorrow',exact:true});
      await update.click();
      await main.getByText('The current sync keeps its original rules.',{exact:false}).waitFor();
      await keywords.fill('discard this draft');
      await main.getByRole('button',{name:'Cancel',exact:true}).click();
      assert.ok(await keywords.isDisabled());
      await update.click();
      assert.equal(await keywords.inputValue(),'');
      await keywords.fill('tomorrow keyword');
      await main.getByRole('button',{name:'Save tomorrow’s rules',exact:true}).click();
      await page.getByText('Rules scheduled for the next sync day.',{exact:true}).waitFor();
      assert.equal(state.writes[1].action,'save-next-discovery');
      assert.deepEqual(state.discovery.criteria.keywords,['Mosh','oat bars']);
      assert.deepEqual(state.discovery.nextRules.criteria.keywords,['Mosh','oat bars','tomorrow keyword']);
      assert.ok(await keywords.isDisabled());
      await page.reload();
      await main.getByText(/Scheduled for Dec 9, 2026/).waitFor();
      await update.click();
      await main.getByRole('button',{name:'Remove tomorrow keyword',exact:true}).waitFor();
      await main.getByRole('button',{name:'Cancel',exact:true}).click();
      state.syncStatus = {status:'completed',finishedAt:'2026-12-08T01:05:00Z',insertedCount:0};
      await status.getByText('Sync complete · No new posts',{exact:true}).waitFor({timeout:8000});
      await nextDiscovery.click();
      await step(2).waitFor();
      await main.getByRole('heading',{name:'No content yet.',exact:true}).waitFor();
      assert.equal(await main.getByText('Consumer Preview',{exact:true}).count(),0);
      assert.equal(state.writes.length,2);
      await go('/preview');
      await page.waitForURL(url=>url.pathname===base+'/library');
      await back('Discovery').click();
      await step(1).waitFor();
      for (const [run,label] of [
        [{status:'completed',finishedAt:'2026-12-08T01:05:00Z',insertedCount:8},'Sync complete · 8 new posts'],
        [{status:'failed',finishedAt:'2026-12-08T01:05:00Z',lastSuccessAt:'2026-12-07T01:05:00Z'},'Sync failed'],
        [{status:'interrupted',finishedAt:'2026-12-08T01:20:00Z',lastSuccessAt:'2026-12-07T01:05:00Z'},'Sync interrupted'],
      ]) {
        state.syncStatus=run;
        await go('/discovery');
        await status.getByText(label,{exact:true}).waitFor();
        if(run.lastSuccessAt) await status.locator('time[datetime="'+run.lastSuccessAt+'"]').waitFor();
      }
      state.enabled = false;
      await go('/library');
      await main.getByRole('heading',{name:'Awaiting written authorization',exact:true}).waitFor();
      state.enabled = true;
      await go('/library','amazon');
      const nav = main.getByRole('navigation',{name:'RealVoice workspaces'});
      await nav.getByRole('link',{name:'Consumer Preview',exact:true}).click();
      await main.frameLocator('iframe').getByRole('heading',{name:'No visible reviews yet.',exact:true}).waitFor();
    });
  } finally { await browser.close(); }
});

test('DTC shows all 15 fields in a scrollable content table at desktop widths', async () => {
  const browser = await chromium.launch({ channel: process.env.HUB_CHROME_CHANNEL });
  try {
    for (const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]) {
      await openCommunity(browser, width, async ({page,main,go,progress,nextDiscovery,back,state}) => {
        state.posts = [post, {...post,id:'post-2',title:'Older post',author:'@older',author_display_name:null,author_avatar_url:null}];
        await page.route(/https:\/\/(i\.ytimg\.com|example\.test)\//, route=>route.fulfill({contentType:'image/svg+xml', body:'<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"/>'}));
        const keyword = main.getByRole('button',{name:'Remove Mosh',exact:true});
        const title = main.getByRole('button',{name:post.title,exact:true});
        await go('/discovery');
        const discoveryDirect = await paint(keyword);
        for (const label of steps) assert.ok(await progress.getByText(label,{exact:true}).isVisible());
        const libraryClick = await paint(title,nextDiscovery);
        await main.getByRole('navigation',{name:'Content platforms'}).getByRole('link',{name:'All',exact:true}).waitFor();
        const table = main.getByRole('table',{name:'Published posts'});
        assert.deepEqual(await table.getByRole('columnheader').allTextContents(), [
          'Title','Post text','Platform','Posted at','Original post','Author handle','Author name','Author avatar',
          'Post image','Rating','Product title','Product link','Product image','Product ID','Post ID',
        ]);
        const row = table.getByRole('row').filter({has:page.getByRole('button',{name:post.title,exact:true})});
        assert.equal(await row.getByRole('link',{name:'Original post ↗',exact:true}).getAttribute('href'),post.source_url);
        assert.equal(await row.getByRole('img').count(),3);
        assert.deepEqual(await row.getByRole('cell').allTextContents().then(values=>values.slice(-2)),['product-1','post-1']);
        assert.match(await table.getByRole('row').filter({hasText:'Older post'}).getByRole('cell').nth(6).innerText(),/—/);
        await row.getByRole('button',{name:'Read more',exact:true}).click();
        await page.getByRole('dialog').getByText(post.body,{exact:true}).waitFor();
        await page.keyboard.press('Escape');
        const scroll = main.getByRole('region',{name:'Published posts'});
        assert.ok(await scroll.evaluate(el=>el.scrollWidth>el.clientWidth));
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        await main.getByRole('navigation',{name:'Content platforms'}).getByRole('link',{name:'TikTok',exact:true}).click();
        await main.getByRole('heading',{name:'No content from TikTok yet.',exact:true}).waitFor();
        await main.getByRole('link',{name:'Clear platform filter',exact:true}).click();
        await title.waitFor();
        assert.equal(await main.getByText('Consumer Preview',{exact:true}).count(),0);
        await go('/library');
        const libraryDirect = await paint(title);
        const discoveryClick = await paint(keyword,back('Discovery'));
        assert.deepEqual(state.writes,[]);
        const times = [discoveryDirect,discoveryClick,libraryDirect,libraryClick];
        console.log(width+'px × '+zoom+' Discovery '+times.slice(0,2).join('/')+
          ', Library '+times.slice(2).join('/')+' ms (direct/click)');
        assert.ok(times.every(time => time >= 0 && time < 1000),times.join(', ')+' ms');
      }, zoom);
    }
  } finally { await browser.close(); }
});


test('DTC Content Library shows daily capture counts and opens a date without using Posted at', async () => {
  const browser = await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    for (const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]) {
      await openCommunity(browser,width,async ({page,main,go,nextDiscovery,state}) => {
        const previous = {...post,id:'older',title:'Content from the previous sync',source:'youtube'};
        state.libraryView = query => {
          const date = query.get('date') || '2026-12-08';
          const platform = query.get('platform') || '';
          const days = [{date:'2026-12-08',count:platform==='YouTube'?0:2},
            {date:'2026-12-07',count:1},{date:'2026-12-06',count:0}];
          const count = days.find(entry=>entry.date===date).count;
          const posts = !count ? [] : date==='2026-12-08' ? [post,{...post,id:'post-2',title:'Another result'}] : [previous];
          return {library:{day:date,days,platform,count,total:days.reduce((sum,item)=>sum+item.count,0),page:1,pageCount:1},posts};
        };
        const dates = main.getByRole('navigation',{name:'Sync dates',exact:true});
        const latest = dates.getByRole('link',{name:/Dec 8, 2026.*2 posts/});
        await go('/library');
        const direct = await paint(latest);
        const filters = main.getByRole('navigation',{name:'Content platforms',exact:true});
        const all = filters.getByRole('link',{name:'All',exact:true});
        await all.waitFor();
        assert.equal(await all.getAttribute('aria-current'),'page');
        assert.equal(await main.getByRole('link',{name:'Back to Discovery',exact:true}).count(),0);
        assert.deepEqual(await dates.getByRole('link').allTextContents(),['Dec 8, 2026 2 posts','Dec 7, 2026 1 post','Dec 6, 2026 0 posts']);
        assert.equal(await latest.getAttribute('aria-current'),'page');
        await main.getByRole('button',{name:post.title,exact:true}).waitFor();
        await dates.getByRole('link',{name:/Dec 7, 2026.*1 post/}).click();
        await main.getByRole('button',{name:previous.title,exact:true}).waitFor();
        assert.equal(new URL(page.url()).searchParams.get('date'),'2026-12-07');
        await dates.getByRole('link',{name:/Dec 6, 2026.*0 posts/}).click();
        await main.getByRole('heading',{name:'No posts for this sync date',exact:true}).waitFor();
        await dates.getByRole('link',{name:/Dec 7, 2026.*1 post/}).click();
        await main.getByRole('navigation',{name:'Content platforms'}).getByRole('link',{name:'YouTube',exact:true}).click();
        await dates.getByRole('link',{name:/Dec 8, 2026.*0 posts/}).waitFor();
        await main.getByRole('button',{name:previous.title,exact:true}).waitFor();
        await all.click();
        await latest.waitFor();
        assert.equal(new URL(page.url()).searchParams.get('date'),'2026-12-07');
        assert.equal(new URL(page.url()).searchParams.get('platform'),null);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        await main.getByRole('navigation',{name:'RealVoice sections'}).getByRole('link',{name:'Discovery',exact:true}).click();
        await main.getByRole('heading',{name:'Discovery',exact:true}).waitFor();
        const switched = await paint(latest,nextDiscovery);
        console.log(width+'px × '+zoom+' Sync date count '+direct+'/'+switched+' ms (direct/tab)');
        assert.ok(direct<1000 && switched<1000);
      },zoom);
    }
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
          library:{day,days:[{date:day,count:sources.length}],platform:'',count:sources.length,total:sources.length,page:1,pageCount:1},
          posts:sources.map(([source,label],index)=>({id:'platform-'+index,title:'Post '+label,source})),
        });
        await go('/library');
        const table=main.getByRole('table',{name:'Published posts',exact:true});
        const firstIcon=table.locator('tbody td:nth-child(3) img[src$="/instagram.svg"]');
        const direct=await paint(firstIcon);
        const platformCells=table.locator('tbody td:nth-child(3)');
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
