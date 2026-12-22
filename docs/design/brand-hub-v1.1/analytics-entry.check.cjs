const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {readFileSync}=require('node:fs');
const {pathToFileURL}=require('node:url');
const {join}=require('node:path');
const origin=process.env.HUB_PREVIEW_ORIGIN||'http://127.0.0.1:4180';

test('Community names the Analytics report and the Resources entry on both channels', async () => {
  const browser = await chromium.launch();
  try {
    const shell = readFileSync(join(__dirname, 'index.html'), 'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
    for (const [channel, width] of [['dtc', 809], ['amazon', 1600]]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      page.setDefaultTimeout(3500);
      await page.route(origin + '/brand/**', route => route.request().resourceType() === 'document'
        ? route.fulfill({ contentType: 'text/html', body: shell }) : route.continue());
      await page.route(origin + '/api/**', route => {
        const { pathname } = new URL(route.request().url());
        const fixtures = {
          '/api/auth/me': { customer: { id: 824, nickname: 'QA brand' }, access: { canWriteConfig: true } },
          '/api/admin/dashboard-metrics': { readings: [], community: { enabled: true, total: 3, productClicks: 0, posts: [], products: [] } },
          '/api/admin/community': { channel, enabled: true, posts: [], discovery: {
            revision: 1, criteria: { platforms: ['Instagram'], keywords: ['Community fixture'], hashtags: [], accounts: [] }, run: null,
          } },
          '/api/reorder/amazon-setup': { sellingAccounts: [] },
        };
        return route.fulfill({ json: fixtures[pathname] || {} });
      });
      await page.goto(origin + '/brand/resources/community/analytics?channel=' + channel);
      await page.waitForURL(/\/brand\/analytics\?.*section=belonging/);
      const report = page.locator('#analytics-belonging');
      const inventory = report.locator('[data-community-metric]').filter({ hasText: 'Published & visible content' }).getByText('3', { exact: true });
      async function painted(locator) {
        await locator.waitFor();
        await locator.scrollIntoViewIfNeeded();
        return locator.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())))));
      }
      async function clickAndPaint(link, field) {
        await page.evaluate(() => document.addEventListener('click', () => performance.mark('community-navigation'), { once: true, capture: true }));
        await link.click();
        return await painted(field) - await page.evaluate(() => performance.getEntriesByName('community-navigation').at(-1).startTime);
      }
      const reportDirect = await painted(inventory);
      const entry = page.locator('#nav-resources a[href="/brand/resources/community"]');
      assert.deepEqual({
        report: await report.getByRole('heading', { level: 2 }).first().innerText(),
        accessibleName: await report.getAttribute('aria-label'),
        entry: await entry.innerText(),
      }, { report: 'Community', accessibleName: 'Community', entry: 'Community' });
      await entry.click();
      await page.waitForURL(origin + '/brand/resources/community');
      await page.getByRole('main').getByRole('heading', { name: 'Community', exact: true, level: 1 }).waitFor();
      assert.equal(await page.getByRole('navigation', { name: 'Breadcrumb' }).count(), 0);
      assert.equal(await entry.getAttribute('aria-current'), 'page');
      const savedKeyword = page.getByRole('region',{name:'Discovery rules',exact:true}).getByText('Community fixture',{exact:true});
      if (channel === 'dtc') await savedKeyword.waitFor();
      const analytics = page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Analytics', exact: true });
      const reportClick = await clickAndPaint(analytics, inventory);
      assert.ok(reportDirect < 1000 && reportClick >= 0 && reportClick < 1000, `Analytics ${reportDirect}/${reportClick} ms`);
      console.log(`${channel} Community report inventory ${Math.round(reportDirect)}/${Math.round(reportClick)} ms (legacy URL/sidebar)`);
      if (channel === 'dtc') {
        const resourceClick = await clickAndPaint(entry, savedKeyword);
        await page.reload({ waitUntil: 'commit' });
        const resourceDirect = await painted(savedKeyword);
        assert.ok(resourceClick >= 0 && resourceClick < 1000 && resourceDirect < 1000, `Discovery ${resourceDirect}/${resourceClick} ms`);
        console.log(`DTC Community saved keyword ${Math.round(resourceDirect)}/${Math.round(resourceClick)} ms (direct/sidebar)`);
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
});

test('Analytics omits the Business section and keeps Overview revenue for both channels', async () => {
  const browser = await chromium.launch();
  try {
    for (const [width, channel, expected] of [[809, 'dtc', '37'], [1440, 'amazon', '12']]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      page.setDefaultTimeout(2500);
      await page.route('**/api/admin/dashboard-metrics?*', route => route.fulfill({ json: {
        readings: [{ key: 'active_household', display: expected }, { key: 'repurchase_rate', display: '50%' }],
        reports: [{ source: channel === 'dtc' ? 'shopify' : 'amazon_attribution', start: '2026-12-01', end: '2026-12-02',
          currency: 'USD', revenue: 25, orders: 2 }],
        community: { enabled: false },
      } }));
      const main = page.locator('main');
      const active = main.locator('[data-analyse-metric="active_household"] strong').getByText(expected, { exact: true });
      const nav = page.getByRole('navigation', { name: 'Main navigation' });
      async function verify() {
        await active.waitFor();
        const time = await active.evaluate(el => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
          const rect = el.getBoundingClientRect();
          resolve(rect.top >= 0 && rect.bottom <= innerHeight ? performance.now() : Infinity);
        }))));
        assert.equal(await main.getByRole('region', { name: 'Business', exact: true }).count(), 0);
        assert.equal(await main.locator('[data-analyse-metric="repurchase_rate"],[data-analyse-metric="revenue_report"]').count(), 0);
        assert.equal(await main.getByRole('region', { name: 'Overview', exact: true }).getByText('USD 25.00', { exact: true }).count(), 1);
        assert.equal(await main.getByRole('region', { name: 'Conversion', exact: true }).count(), 1);
        return time;
      }
      await page.goto(origin + '/brand/analytics/business?channel=' + channel, { waitUntil: 'commit' });
      const direct = await verify();
      if (await page.getByRole('button', { name: 'Open navigation', exact: true }).isVisible())
        await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
      await nav.getByRole('link', { name: 'Products', exact: true }).click();
      await page.getByRole('heading', { name: 'Products', exact: true }).waitFor();
      if (await page.getByRole('button', { name: 'Open navigation', exact: true }).isVisible())
        await page.getByRole('button', { name: 'Open navigation', exact: true }).click();
      await page.evaluate(() => document.addEventListener('click', event => { window.analyticsStart = event.timeStamp; }, { once: true, capture: true }));
      await nav.getByRole('link', { name: 'Analytics', exact: true }).click();
      const viaSidebar = await verify() - await page.evaluate(() => window.analyticsStart);
      assert.ok(direct < 1000 && viaSidebar >= 0 && viaSidebar < 1000, `${direct}/${viaSidebar}ms`);
      console.log(`${width}px ${channel} Active Household ${expected}: ${Math.round(direct)}ms direct / ${Math.round(viaSidebar)}ms sidebar`);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});

test('Hosted Analytics shows KPIs, accurate trend types and sortable reports for sourced data', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    page.setDefaultTimeout(2000);
    const series = [{ date: '2026-12-01', value: 2 }, { date: '2026-12-02', value: 5 }];
    await page.route('**/api/admin/dashboard-metrics?*', route => route.fulfill({ json: {
      from: '2026-12-01T00:00:00Z', to: '2026-12-03T00:00:00Z',
      readings: [
        { key: 'active_household', display: '6', series },
        { key: 'revenue_household', display: '3', series: series.map(point => ({ ...point, value: 1 })) },
        { key: 'recommendation_clicks', display: '13' },
        { key: 'dtc_jump', display: '15' },
      ],
      reports: [
        { source: 'shopify', start: '2026-12-01', end: '2026-12-01', currency: 'USD', revenue: 75, orders: 3 },
        { source: 'shopify', start: '2026-12-02', end: '2026-12-02', currency: 'USD', revenue: 25, orders: null },
      ],
      search: { searches: 7, hits: 5, misses: 2, series, terms: [
        { label: 'Cocoa', searches: 6, misses: 1 }, { label: 'Cinnamon', searches: 1, misses: 1 },
      ] },
      survey: { completed: 2, series: [{ date: '2026-12-02', value: 2 }], questions: [
        { label: 'Which flavor?', kind: 'choice', total: 2, answers: [{ label: 'Cocoa', value: 1 }, { label: 'Cinnamon', value: 1 }] },
        { label: 'How was it?', kind: 'rating', total: 2, answers: [{ label: '4', value: 1 }, { label: '5', value: 1 }] },
        { label: 'Any feedback?', kind: 'text', total: 1, answers: ['More cocoa'] },
      ] },
      products: [{ label: 'Cocoa', impressions: 10, clicks: 4, visits: 2 }, { label: 'Cinnamon', impressions: 20, clicks: 7, visits: 3 },
        { label: 'Decaf', impressions: 0, clicks: 0, visits: 0 }],
      tools: [{ label: 'Shopping list', value: 3 }, { label: 'Recipe', value: 1 }],
      points: { total: 15, series: [{ date: '2026-12-02', value: 15 }] },
      actions: [{ label: 'Complete survey', value: 1 }],
      coupon: { claims: 3, storeVisits: 4 },
      community: { enabled: true, total: 2, productClicks: 4, products: [{ title: 'Cocoa', clicks: 4 }],
        posts: [
          { title: 'Cocoa post', source: 'instagram', productTitle: 'Cocoa', productClicks: 1 },
          { title: 'Cinnamon post', source: 'instagram', productTitle: 'Cinnamon', productClicks: 3 },
        ] },
    } }));
    await page.goto(origin + '/brand/analytics?channel=dtc');
    await page.getByRole('heading', { name: 'Coupon-to-store households', exact: true }).waitFor();
    const metric = key => page.locator('[data-analyse-metric="' + key + '"]');
    assert.equal(await metric('verified_attributed_sales').count(), 0);
    await metric('cumulative_revenue').getByText('USD 100.00', { exact: true }).waitFor();
    await metric('cumulative_revenue').locator('[data-chart-kind="line"]').waitFor();
    await metric('revenue_household').locator('[data-chart-kind="bar"]').waitFor();
    const active = metric('active_household');
    await active.locator('[data-chart-kind="line"]').waitFor();
    const latest = active.getByRole('button', { name: /Dec 2, 2026.*5/ });
    await latest.focus();
    await latest.press('ArrowLeft');
    assert.match(await active.locator('output').innerText(), /Dec 1, 2026.*2/);
    await latest.hover();
    assert.match(await active.locator('output').innerText(), /Dec 2, 2026.*5/);
    await metric('search_hit_rate').getByText('5 / 7 searches', { exact: true }).waitFor();
    await metric('search_jump_rate').getByText('Awaiting data source', { exact: true }).waitFor();
    await metric('no_result_searches').getByRole('table').getByRole('row', { name: /Cinnamon.*1.*1.*100%/ }).waitFor();
    await metric('survey_completion').locator('[data-chart-kind="bar"]').waitFor();
    await metric('survey_results').getByText('1 · 50%', { exact: true }).first().waitFor();
    await metric('survey_results').locator('.in-rating-chart').waitFor();
    await metric('survey_results').getByText('More cocoa', { exact: true }).waitFor();
    const products = metric('product_ranking').getByRole('table');
    assert.deepEqual(await products.getByRole('columnheader').allTextContents(), ['Product', 'Impression', 'Click', 'Jump', 'Conversion rate']);
    await products.getByRole('row', { name: /Cocoa.*10.*4.*2.*50%/ }).waitFor();
    await products.getByRole('row', { name: /Decaf.*0.*0.*0.*—/ }).waitFor();
    assert.match(await products.getByRole('row').nth(1).innerText(), /Cinnamon/);
    await products.getByRole('button', { name: 'Click', exact: true }).press('Enter');
    assert.match(await products.getByRole('row').nth(1).innerText(), /Decaf/);
    await products.getByRole('button', { name: 'Conversion rate', exact: true }).press('Enter');
    assert.match(await products.getByRole('row').nth(1).innerText(), /Cocoa/);
    await metric('tool_usage').getByText('Shopping list', { exact: true }).waitFor();
    await metric('points_issued').locator('[data-chart-kind="bar"]').waitFor();
    await metric('points_action_completion').getByText('Complete survey', { exact: true }).waitFor();
    await metric('coupon_funnel').getByText('Store visits with a coupon', { exact: true }).waitFor();
    assert.equal(await metric('coupon_funnel').locator('[data-chart-kind="funnel"]').count(), 0);
    const belonging = page.getByRole('region', { name: 'Community', exact: true });
    await belonging.getByText('Published & visible content', { exact: true }).waitFor();
    assert.equal(await belonging.locator('[data-community-metric]').count(), 4);
    const content = belonging.getByRole('table');
    await content.getByRole('button', { name: 'Product Clicks', exact: true }).click();
    assert.match(await content.getByRole('row').nth(1).innerText(), /Cinnamon post/);
  } finally {
    await browser.close();
  }
});

test('Hosted Analytics distinguishes loading, zero counts, missing ratios and incompatible attribution', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 768, height: 900 } });
    page.setDefaultTimeout(2500);
    const shell = readFileSync(join(__dirname, 'index.html'), 'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
    await page.route(origin + '/brand/**', route => route.request().resourceType()==='document'
      ? route.fulfill({ contentType:'text/html', body:shell }) : route.continue());
    await page.route('**/api/auth/me?*', route => route.fulfill({json:{customer:{id:824},access:{canWriteConfig:true}}}));
    let releaseFailure;
    const firstResponse = new Promise(resolve => { releaseFailure = resolve; });
    let requests = 0;
    let productRows = [{ label: 'Cocoa', impressions: null, clicks: 4, visits: 2 }];
    const reports = [
      { source: 'amazon_attribution', start: '2026-12-01', end: '2026-12-02', currency: 'USD', revenue: 25, orders: 1 },
      { source: 'amazon_attribution', start: '2026-12-02', end: '2026-12-03', currency: 'USD', revenue: 20, orders: 1 },
    ];
    await page.route('**/api/admin/dashboard-metrics?*', async route => {
      if (++requests === 1) {
        await firstResponse;
        return route.fulfill({ status: 503, json: {} });
      }
      return route.fulfill({ json: {
        readings: [
          { key: 'active_household', state: 'no_activity', display: null },
        ],
        reports, search: { searches: 0, hits: 0, misses: 0, terms: [], series: [] },
        products: productRows,
        community: { enabled: false },
      } });
    });
    const metric = key => page.locator('[data-analyse-metric="' + key + '"]');
    await page.goto(origin + '/brand/analytics?channel=amazon', { waitUntil: 'domcontentloaded' });
    await metric('active_household').locator('.in-value-skeleton').waitFor();
    assert.equal(await metric('active_household').locator('strong').count(), 0);
    releaseFailure();
    await page.getByRole('alert').getByText('Couldn’t load analytics. Try again.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Try again', exact: true }).click();
    await metric('active_household').getByText('0', { exact: true }).waitFor();
    await metric('search_hit_rate').getByText('—', { exact: true }).waitFor();
    await metric('cumulative_revenue').getByText('Overlapping report periods', { exact: true }).waitFor();
    assert.equal(await metric('cumulative_revenue').locator('strong').count(), 0);
    await page.getByText('Awaiting written authorization for Community.').waitFor();
    assert.equal(await page.getByRole('region', { name: 'Rewards', exact: true }).count(), 0);

    reports[1].currency = 'CAD';
    await page.reload();
    await metric('cumulative_revenue').getByText('Multiple report currencies', { exact: true }).waitFor();
    assert.equal(await metric('cumulative_revenue').locator('[data-chart-kind]').count(), 0);
    await page.addStyleTag({ content: 'html { zoom: 1.5; }' });
    const ranking=metric('product_ranking');
    const table = ranking.locator('.table-scroll');
    assert.ok(await table.evaluate(el => el.scrollWidth > el.clientWidth));
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
    await ranking.getByText(/No impression data is available/).waitFor();
    assert.equal(await table.getByRole('button', { name: 'Impression', exact: true }).count(), 0);
    productRows = null;
    await page.reload();
    await ranking.getByText('Couldn’t load the product catalog. Try again.', { exact: true }).waitFor();
    productRows = [];
    await ranking.getByRole('button', { name: 'Retry product ranking', exact: true }).click();
    await ranking.getByText('No products in this channel.', { exact: true }).waitFor();
    assert.equal(await table.getByRole('columnheader').count(), 5);
    assert.equal(await table.locator('tbody tr').count(), 0);
  } finally {
    await browser.close();
  }
});

test('Logo and retired Dashboard open Analytics with the current channel',async()=>{
 const browser=await chromium.launch();
 const shell=readFileSync(join(__dirname,'index.html'),'utf8').replace('<head>','<head><base href="/brand-ui-assets/">');
 try{for(const width of [1161,390])for(const channel of ['dtc','amazon']){
  const context=await browser.newContext({viewport:{width,height:960}}),page=await context.newPage();page.setDefaultTimeout(3500);
  await page.route('**/api/admin/dashboard-metrics?*',route=>{
   const selectedChannel=new URL(route.request().url()).searchParams.get('channel');
   return route.fulfill({json:{readings:[{key:'active_household',display:selectedChannel==='amazon'?'12':'37',series:[]}]}});
  });
  const response=await page.request.get(origin+'/brand/dashboard?channel='+channel+'&days=7',{maxRedirects:0});
  assert.equal(response.status(),302,'Retired Dashboard redirects instead of serving its old page');
  const signIn=new URL(response.headers().location,origin);
  assert.equal(signIn.pathname,'/login');
  assert.equal(signIn.searchParams.get('next'),'/brand/analytics?days=7');
  assert.equal((await context.cookies(origin)).find(cookie=>cookie.name==='hommio_channel')?.value,channel);
  await page.route(origin+'/brand/**',route=>route.request().resourceType()==='document'
    ?route.fulfill({contentType:'text/html',body:shell}):route.continue());
  await page.route('**/api/auth/me?*',route=>route.fulfill({json:{customer:{id:824,nickname:'QA brand'},access:{canWriteConfig:true}}}));
  await page.goto(new URL(signIn.searchParams.get('next'),origin).href,{waitUntil:'domcontentloaded'});
  await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();
  assert.equal(new URL(page.url()).pathname,'/brand/analytics');assert.equal(new URL(page.url()).searchParams.get('days'),'7');
  assert.equal(await page.getByRole('heading',{name:'Brand overview',exact:true}).count(),0);
  assert.equal(await page.locator('script[src="./dashboard.js"]').count(),0);
  const metric=page.locator('[data-analyse-metric="active_household"] strong').first();
  const paint=async()=>{await metric.getByText(/\d/).waitFor();await metric.scrollIntoViewIfNeeded();return metric.evaluate(el=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(performance.now())))));};
  const direct=await paint();
  await page.goto(origin+'/brand/settings/integrations?channel='+channel);
  if(width===390)await page.getByRole('button',{name:'Open navigation',exact:true}).click();
  const logo=page.locator('.wordmark a');assert.equal(new URL(await logo.getAttribute('href'),origin).pathname,'/brand/analytics');
  await page.evaluate(()=>document.addEventListener('click',e=>window.logoClicked=e.timeStamp,{once:true,capture:true}));
  await logo.click();await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();
  const clicked=await paint()-await page.evaluate(()=>window.logoClicked);
  assert.equal(await page.getByLabel('Sales channel',{exact:true}).inputValue(),channel);
  assert.ok(direct<1000&&clicked>=0&&clicked<1000,`${direct}/${clicked}ms`);
  await page.reload();await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  console.log(`${width}px ${channel} Active Household direct ${Math.round(direct)}ms / Logo ${Math.round(clicked)}ms`);
  await context.close();
 }}finally{await browser.close();}
});

test('First visit and file bookmarks use Analytics, while browser history still works',async()=>{
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage();page.setDefaultTimeout(3500);
  await page.goto(origin+'/');await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();
  const file=pathToFileURL(join(__dirname,'index.html')).href;
  await page.goto(file+'#/brand/dashboard?channel=amazon&days=7');
  await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();
  assert.match(page.url(),/#\/brand\/analytics\?channel=amazon&days=7/);
  await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Products',exact:true}).click();
  await page.locator('.wordmark a').click();await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();
  await page.goBack();await page.getByRole('heading',{name:'Products',exact:true}).waitFor();
 }finally{await browser.close();}
});

test('Login defaults and rejected external return addresses lead to Analytics',async()=>{
 const browser=await chromium.launch();
 try{for(const query of ['','?next='+encodeURIComponent('https://foreign.example/')]){
  const context=await browser.newContext(),page=await context.newPage();page.setDefaultTimeout(3500);
  await page.route('**/api/auth/login',route=>route.fulfill({json:{ok:true}}));
  await page.goto(origin+'/login'+query);
  await page.getByLabel('Email',{exact:true}).fill('navigation-test@example.test');
  await page.getByLabel('Password',{exact:true}).fill('test-navigation-only');
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await page.waitForURL('**/brand/analytics');await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();
  await context.close();
 }}finally{await browser.close();}
});

test('Hosted Analytics always renders the complete channel catalog without metric preferences', async () => {
  const { catalogFor, layoutBoards } = await import('../../../src/dashboard/lib/metric-library.js');
  const browser = await chromium.launch();
  const liveOrigin = process.env.HUB_LIVE_ORIGIN || 'http://127.0.0.1:4180';
  try {
    for (const width of [1194, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 886 } });
      await context.addInitScript(() => {
        localStorage.setItem('hommio.brand.v11.overview-metric-layout', '["search_volume","revenue_household"]');
        localStorage.setItem('hommio.brand.v11.amazon.overview-metric-layout', '[]');
      });
      const page = await context.newPage();
      page.setDefaultTimeout(3500);
      await page.route('**/api/admin/dashboard-metrics?*', route => {
        const channel = new URL(route.request().url()).searchParams.get('channel');
        return route.fulfill({ json: { readings: [
          { key: 'active_household', display: channel === 'amazon' ? '12' : '37', series: [] },
          { key: 'cumulative_revenue', note: 'No report yet' },
        ] } });
      });
      async function verify(channel) {
        const pageMain = page.locator('main');
        await pageMain.getByRole('heading', { name: 'Analytics', exact: true }).waitFor();
        const catalog = catalogFor(channel).filter(metric => !['Belonging', 'Business'].includes(metric.board));
        const expected = layoutBoards(catalog.map(metric => metric.key), catalog)
          .flatMap(({ numbers, panels }) => [...numbers, ...panels].map(metric => metric.key));
        const cards = pageMain.locator('[data-analyse-metric]');
        assert.deepEqual(await cards.evaluateAll(elements => elements.map(el => el.dataset.analyseMetric)), expected);
        assert.equal(await pageMain.getByRole('button', { name: 'Metric library', exact: true }).count(), 0);
        assert.equal(await page.locator('[data-do^="in-library"],[data-change^="in-library"]').count(), 0);
        assert.doesNotMatch(await pageMain.innerText(), /choose and arrange|save metrics/i);
        await pageMain.locator('[data-analyse-metric="active_household"] strong')
          .getByText(channel === 'amazon' ? '12' : '37', { exact: true }).waitFor();
        await pageMain.locator('[data-analyse-metric="cumulative_revenue"]').getByText('No report yet', { exact: true }).waitFor();
        await pageMain.locator('[data-analyse-metric="tool_usage"]').getByText('Awaiting data source', { exact: true }).waitFor();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      }
      await page.goto(liveOrigin + '/brand/analytics?channel=dtc');
      await verify('dtc');
      await page.getByLabel('Sales channel', { exact: true }).selectOption('amazon');
      await page.waitForURL(/channel=amazon/);
      await verify('amazon');
      await page.reload();
      await verify('amazon');
      await context.close();
    }
  } finally {
    await browser.close();
  }
});

test('Analytics uses spacing between sections and consistent Community cards on both channels', async () => {
  const browser = await chromium.launch();
  try {
    const shell = readFileSync(join(__dirname, 'index.html'), 'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
    for (const [width, zoom] of [[809, 1], [1024, 1], [1440, 1], [1920, 1], [1150, 1.5]]) {
      const context = await browser.newContext({ viewport: { width, height: 886 } });
      const page = await context.newPage();
      page.setDefaultTimeout(2500);
      await page.route(origin + '/brand/**', route => route.request().resourceType() === 'document'
        ? route.fulfill({ contentType: 'text/html', body: shell }) : route.continue());
      await page.route(origin + '/api/**', route => {
        const { pathname } = new URL(route.request().url());
        const fixtures = {
          '/api/auth/me': { customer: { id: 824, nickname: 'Analytics layout fixture' }, access: { canWriteConfig: true } },
          '/api/admin/products': { products: [] },
        };
        return route.fulfill({ json: fixtures[pathname] || {} });
      });
      await page.addInitScript(value => { document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.zoom = value; }); }, zoom);
      await page.route('**/api/admin/dashboard-metrics?*', route => {
        const amazon = new URL(route.request().url()).searchParams.get('channel') === 'amazon';
        const title = amazon ? 'Amazon review' : 'Instagram post';
        return route.fulfill({ json: {
          readings: [{ key: 'active_household', display: amazon ? '12' : '37', series: [] }],
          survey: { completed: 5, series: [{ date: '2026-12-08', value: 5 }] },
          community: { enabled: true, total: amazon ? 1 : 3, productClicks: amazon ? 2 : 4,
            posts: [{ title, source: amazon ? 'amazon_review' : 'instagram', productTitle: 'Honey oat bars', rating: amazon ? 5 : null, productClicks: 2 }],
            products: [{ title: 'Honey oat bars', clicks: 2 }] },
        } });
      });
      const panel = page.getByRole('region', { name: 'Community', exact: true });
      const cards = panel.locator('[data-community-metric]');
      async function inventoryPaint(value) {
        const count = cards.filter({ hasText: 'Published & visible content' }).locator('strong').getByText(value, { exact: true });
        await count.waitFor();
        await count.scrollIntoViewIfNeeded();
        return count.evaluate(el => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
          const rect = el.getBoundingClientRect();
          resolve({ time: performance.now(), visible: rect.top >= 0 && rect.bottom <= innerHeight && rect.width > 0 });
        }))));
      }
      const activeHouseholds = page.locator('[data-analyse-metric="active_household"]').getByText('37', { exact: true });
      async function activeHouseholdPaint() {
        await activeHouseholds.waitFor();
        return activeHouseholds.evaluate(el => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
          const rect = el.getBoundingClientRect();
          resolve(rect.top >= 0 && rect.bottom <= innerHeight ? performance.now() : Infinity);
        }))));
      }
      await page.goto(origin + '/brand/analytics?channel=dtc', { waitUntil: 'commit' });
      const activeDirect = await activeHouseholdPaint();
      const submissions = page.locator('[data-analyse-metric="survey_completion"]');
      assert.equal(await submissions.getByRole('heading').textContent(), 'Survey submissions');
      await submissions.getByRole('img', { name: 'Survey submissions trend', exact: true }).waitFor();
      assert.equal(await submissions.locator('strong').textContent(), '5');
      await page.goto(origin + '/brand/analytics?channel=dtc&section=belonging', { waitUntil: 'commit' });
      const direct = await inventoryPaint('3');
      assert.deepEqual(await cards.locator('span').allTextContents(), ['Published & visible content', 'Impressions', 'Content Clicks', 'Product Clicks']);
      async function verifyLayout() {
        const styles = await panel.evaluate(section => {
          const report = section.closest('.in-report');
          const overview = report.querySelector('[aria-label="Overview"]');
          const community = section.querySelector('.community-analytics');
          const overviewCard = overview.querySelector('.in-metric-card');
          const boardDividers = [...report.querySelectorAll(':scope > .in-metric-board')].filter(board => board !== section).map(board => {
            const style = getComputedStyle(board);
            return style.borderBottomStyle === 'solid' && parseFloat(style.borderBottomWidth) > 0;
          });
          const cardStyle = card => {
            const style = getComputedStyle(card);
            return {
              visibleBorder: ['Top', 'Right', 'Bottom', 'Left'].every(side =>
                style['border' + side + 'Style'] === 'solid' && parseFloat(style['border' + side + 'Width']) > 0),
              border: style.borderTopColor,
              background: style.backgroundColor,
              padding: style.padding,
              radius: style.borderRadius,
            };
          };
          return {
            boardDividers,
            communityBorderWidth: getComputedStyle(section).borderBottomWidth,
            overviewCard: cardStyle(overviewCard),
            cards: [...report.querySelectorAll('.in-metric-card, .community-analytics [data-community-metric], .community-analytics .community-surface')].map(cardStyle),
            heading: getComputedStyle(section.querySelector(':scope > h2')).color,
            overviewHeading: getComputedStyle(overview.querySelector(':scope > h2')).color,
            reportBackground: getComputedStyle(community).backgroundColor,
            reportPadding: getComputedStyle(community).paddingInlineStart,
            tableContained: [...section.querySelectorAll('.table-scroll')].every(table =>
              table.getBoundingClientRect().right <= section.getBoundingClientRect().right + 1),
          };
        });
        assert.equal(styles.communityBorderWidth, '0px', 'Community has no bottom divider');
        assert.ok(styles.boardDividers.length >= 4 && styles.boardDividers.every(visible => !visible), 'primary sections have no bottom dividers');
        assert.ok(styles.overviewCard.visibleBorder, 'the Analytics cards have visible borders');
        for (const card of styles.cards) assert.deepEqual(card, styles.overviewCard, 'the cards share the same surface, border and padding');
        assert.equal(styles.heading, styles.overviewHeading);
        assert.equal(styles.reportBackground, 'rgba(0, 0, 0, 0)');
        assert.equal(styles.reportPadding, '0px');
        assert.ok(styles.tableContained);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      }
      await verifyLayout();
      assert.equal(await panel.locator('[data-analyse-metric]').count(), 0);
      await panel.getByRole('heading', { name: 'Content Performance', exact: true }).waitFor();
      await panel.getByRole('row', { name: /Instagram post.*Honey oat bars/ }).waitFor();
      await panel.getByRole('heading', { name: 'Product Performance', exact: true }).waitFor();
      await panel.getByRole('meter', { name: 'Honey oat bars product clicks' }).waitFor();
      const unavailable = cards.filter({ hasText: 'Impressions' }).locator('strong');
      assert.equal(await unavailable.innerText(), 'Awaiting data source');
      assert.equal(await unavailable.evaluate(el => {
        const text = document.createRange();
        text.selectNodeContents(el);
        return text.getClientRects().length;
      }), 1);
      assert.equal(await cards.filter({ hasText: 'Product Clicks' }).locator('strong').innerText(), '4');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

      await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Products', exact: true }).click();
      await page.getByRole('heading', { name: 'Products', exact: true }).waitFor();
      const nav = page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Analytics', exact: true });
      await page.evaluate(() => document.addEventListener('click', event => {
        window.belongingClickedAt = event.timeStamp;
      }, { capture: true, once: true }));
      await nav.click();
      const activeSwitched = await activeHouseholdPaint();
      const switched = await inventoryPaint('3');
      const clickedAt = await page.evaluate(() => window.belongingClickedAt);
      const activeClick = activeSwitched - clickedAt;
      const clickTime = switched.time - clickedAt;
      assert.ok(activeDirect < 1000 && activeClick >= 0 && activeClick < 1000, `Active Household ${activeDirect}/${activeClick}ms`);
      assert.ok(direct.visible && switched.visible && direct.time < 1000 && clickTime >= 0 && clickTime < 1000, `Community ${direct.time}/${clickTime}ms`);
      console.log(`${width}px @ ${zoom}: Active Household ${Math.round(activeDirect)}/${Math.round(activeClick)}ms, Community content ${Math.round(direct.time)}/${Math.round(clickTime)}ms (direct/sidebar)`);

      const channelPicker = page.getByLabel('Sales channel', { exact: true });
      await channelPicker.selectOption('amazon');
      await inventoryPaint('1');
      assert.equal(await channelPicker.inputValue(), 'amazon');
      await verifyLayout();
      await panel.getByRole('row', { name: /Amazon review.*Honey oat bars/ }).waitFor();
      assert.equal(await panel.getByText('Instagram post', { exact: true }).count(), 0);
      await page.goto(origin + '/brand/resources/community/analytics?channel=amazon');
      await page.waitForURL(/\/brand\/analytics\?.*section=belonging/);
      await panel.getByRole('row', { name: /Amazon review.*Honey oat bars/ }).waitFor();
      await page.reload();
      await inventoryPaint('1');
      await context.close();
    }
  } finally {
    await browser.close();
  }
});

test('Community shows recorded impressions, original opens and per-post click rate',async()=>{
  const browser=await chromium.launch();
  try {
    const shell=readFileSync(join(__dirname,'index.html'),'utf8').replace('<head>','<head><base href="/brand-ui-assets/">');
    for (const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]) {
      const page=await browser.newPage({viewport:{width,height:900}});
      page.setDefaultTimeout(3500);
      await page.addInitScript(z=>document.addEventListener('DOMContentLoaded',()=>document.documentElement.style.zoom=z),zoom);
      await page.route(origin+'/brand/**',r=>r.fulfill({contentType:'text/html',body:shell}));
      await page.route(origin+'/api/**',r=>{
        const path=new URL(r.request().url()).pathname;
        const fixtures={
          '/api/auth/me':{customer:{id:824,nickname:'Analytics QA'},access:{canWriteConfig:true}},
          '/api/admin/products':{products:[]},
          '/api/admin/dashboard-metrics':{readings:[],community:{enabled:true,total:2,impressions:25,contentClicks:3,productClicks:1,
            posts:[{title:'Morning ritual',source:'instagram',impressions:25,contentClicks:3,productClicks:1},
              {title:'Afternoon tea',source:'youtube',impressions:0,contentClicks:0,productClicks:0}],products:[]}},
        };
        return r.fulfill({json:fixtures[path]||{}});
      });
      const panel=page.locator('#analytics-belonging');
      const value=panel.locator('[data-community-metric]').filter({hasText:'Impressions'}).getByText('25',{exact:true});
      async function read() {
        await value.waitFor();
        await value.scrollIntoViewIfNeeded();
        return value.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));
      }
      await page.goto(origin+'/brand/analytics?channel=dtc',{waitUntil:'commit'});
      const direct=await read();
      assert.equal(await panel.locator('[data-community-metric]').filter({hasText:'Content Clicks'}).locator('strong').innerText(),'3');
      await panel.getByRole('row',{name:/Morning ritual.*12\.0%/}).waitFor();
      assert.doesNotMatch(await panel.getByRole('row',{name:/Afternoon tea/}).innerText(),/%/);
      assert.match(await panel.innerText(),/since tracking began/);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      const nav=page.getByRole('navigation',{name:'Main navigation'});
      await nav.getByRole('link',{name:'Products',exact:true}).click();
      await page.getByRole('heading',{name:'Products',exact:true}).waitFor();
      await page.evaluate(()=>document.addEventListener('click',()=>window.startTiming=performance.now(),{capture:true,once:true}));
      await nav.getByRole('link',{name:'Analytics',exact:true}).click();
      const switched=(await read())-await page.evaluate(()=>window.startTiming);
      console.log({width,zoom,direct,switched});
      assert.ok(direct<1000 && switched>=0 && switched<1000);
      await page.close();
    }
  } finally {await browser.close()}
});
