const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const entry = process.env.HUB_PREVIEW_ORIGIN || pathToFileURL(join(__dirname, 'index.html')).href+'#';
const url = (path, channel = 'dtc') => entry+'/brand/'+path+'?channel='+channel;
const boards = ['overview', 'conversion', 'quikr', 'utility', 'belonging', 'rewards', 'business'];
let browser;

before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function withPage(viewport, run) {
  const context = await browser.newContext({ viewport });
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(2500);
    await run(page);
  } finally {
    await context.close();
  }
}

function analyseLink(page) {
  return page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Analytics', exact: true });
}

async function verifyAnalyticsFirst(page) {
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  assert.equal(await nav.locator(':scope > :first-child').innerText(), 'Analytics');
  assert.equal(await nav.getByRole('link', { name: 'Dashboard', exact: true }).count(), 0);
  assert.equal(await analyseLink(page).count(), 1);
}

function metric(page, key) {
  return page.locator('[data-analyse-metric="'+key+'"]');
}

function metricKeys(page) {
  return page.locator('[data-analyse-metric]').evaluateAll(elements=>elements.map(element=>element.dataset.analyseMetric));
}

async function expectedMetrics(channel) {
  const {catalogFor,layoutBoards}=await import('../../../src/dashboard/lib/metric-library.js');
  const catalog=catalogFor(channel).filter(metric=>metric.board!=='Business'&&!['synced_posts','related_product_clicks'].includes(metric.key));
  return layoutBoards(catalog.map(metric=>metric.key),catalog)
    .flatMap(({numbers,panels})=>[...numbers,...panels].map(metric=>metric.key));
}

async function paintActiveHouseholds(page) {
  return await metric(page, 'active_household').locator('strong').evaluate(el => new Promise(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const rect = el.getBoundingClientRect();
      resolve({ time: performance.now(), text: el.textContent, visible: rect.top >= 0 && rect.bottom <= innerHeight && rect.width > 0 });
    }));
  }));
}

for (const channel of ['dtc', 'amazon']) {
  test(`${channel}: one dashboard, with the current-month value painted within one second`, async () => {
    const viewport = { width: 1161, height: 960 };
    let direct;
    await withPage(viewport, async page => {
      await page.goto(url('analytics', channel), { waitUntil: 'domcontentloaded' });
      await page.getByRole('heading', { name: 'Analytics', exact: true }).waitFor();
      direct = await paintActiveHouseholds(page);
      assert.ok(direct.visible && direct.time < 1000);
      assert.match(direct.text, /^[1-9][\d,]*$/);
      assert.equal(direct.text, await page.evaluate(() => {
        const days = new Date('2026-12-02T00:00:00Z').getUTCDate();
        return new Intl.NumberFormat('en-US').format(window.Hub.insightTotals(days).active);
      }));
      assert.equal(await page.getByRole('img', { name: /Active Household trend/ }).count(), 1);
      assert.equal(await page.getByRole('img', { name: /Coupon-to-store households trend/ }).count(), 1);
      assert.equal(await metric(page, 'cumulative_revenue').count(), 1);
      assert.match(await page.locator('main').innerText(), /metrics for this month[\s\S]*mockdata/i);
      assert.equal(await page.getByLabel('Date range', { exact: true }).inputValue(), 'month');
    });
    await withPage(viewport, async page => {
      await page.goto(url('resources/rewards', channel));
      await page.getByRole('heading', { name: 'Coupons', exact: true }).waitFor();
      await verifyAnalyticsFirst(page);
      assert.equal(await page.locator('#nav-analytics').count(), 0);
      await page.evaluate(() => document.addEventListener('click', () => {
        window.analyticsClickedAt = performance.now();
      }, { capture: true, once: true }));
      await analyseLink(page).click();
      const switched = await paintActiveHouseholds(page);
      const elapsed = switched.time - await page.evaluate(() => window.analyticsClickedAt);
      assert.ok(switched.visible && elapsed < 1000 && elapsed >= 0);
      assert.equal(switched.text, direct.text);
      assert.equal(await analyseLink(page).getAttribute('aria-current'), 'page');
      console.log(`${channel} Active Household ${direct.text}: ${Math.round(direct.time)} ms direct / ${Math.round(elapsed)} ms sidebar`);
    });
  });
}

test('Legacy Analytics addresses display all applicable metrics and retain sample refresh', async () => {
  await withPage({ width: 1161, height: 960 }, async page => {
    for (const channel of ['dtc', 'amazon']) {
      const expected=await expectedMetrics(channel);
      await page.goto('about:blank');
      for (const board of boards) {
        await page.goto(url('analytics/'+board, channel));
        await page.getByRole('heading', { name: 'Analytics', exact: true }).waitFor();
        if (board === 'overview') {
          assert.equal(await page.getByRole('heading', {name:/^Selected metrics\b/i}).count(), 0);
          await metric(page, 'active_household').locator('strong').waitFor();
        }
        assert.equal(await analyseLink(page).getAttribute('aria-current'), 'page');
        assert.deepEqual(await metricKeys(page),expected);
      }
    }
    await page.goto('about:blank');
    await page.goto(url('analytics'));
    const value = metric(page, 'active_household').locator('strong');
    const initial = await value.innerText();
    await page.getByRole('button', { name: 'Load sample data' }).click();
    const sampled = await value.innerText();
    assert.notEqual(sampled, initial);
    await page.getByRole('button', { name: 'Run scheduled update' }).click();
    assert.notEqual(await value.innerText(), sampled);
    const previousDocument = await page.evaluate(() => performance.timeOrigin);
    await page.getByLabel('Sales channel').selectOption('amazon');
    await page.waitForURL(/channel=amazon/);
    await page.waitForFunction(origin => performance.timeOrigin !== origin, previousDocument);
    await metric(page, 'active_household').waitFor();
    assert.deepEqual(await metricKeys(page),await expectedMetrics('amazon'));
    assert.equal(await metric(page, 'points_issued').count(), 0);
    assert.equal(await metric(page, 'amazon_jump').count(), 1);
    await page.goto('about:blank');
    await page.goto(url('analytics'));
    assert.deepEqual(await metricKeys(page),await expectedMetrics('dtc'));
  });
});

test('mobile menu opens the same dashboard without horizontal overflow', async () => {
  await withPage({ width: 390, height: 844 }, async page => {
    await page.goto(url('resources/rewards'));
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await verifyAnalyticsFirst(page);
    await analyseLink(page).click();
    const value = await paintActiveHouseholds(page);
    assert.ok(value.visible);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  });
});

test('Standalone Analytics ignores empty and reordered legacy layouts on desktop and mobile', async () => {
  await withPage({width:1161,height:960}, async page => {
    for(const [channel,width,previous] of [['dtc',1161,['revenue_household','active_household']],['amazon',390,[]]]){
      await page.setViewportSize({width,height:844});
      await page.goto('about:blank');
      await page.goto(url('analytics/overview',channel));
      await page.evaluate(layout=>Hub.set('overview-metric-layout',layout),previous);
      await page.reload();
      await metric(page,'active_household').waitFor();
      assert.deepEqual(await metricKeys(page),await expectedMetrics(channel));
      assert.equal(await page.getByRole('button',{name:'Metric library',exact:true}).count(),0);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    await page.goto('about:blank');
    await page.goto(url('analytics','dtc'));
    assert.deepEqual(await metricKeys(page),await expectedMetrics('dtc'));
  });
});

test('date range and physical batch filter the dashboard, keep channel revenue scoped and restore history',async()=>{
  await withPage({width:1161,height:960},async page=>{
    await page.goto(url('analytics/overview'));
    const range=page.getByLabel('Date range',{exact:true}), batch=page.getByLabel('Batch',{exact:true});
    const apply=()=>page.getByRole('button',{name:'Apply filters',exact:true}).click();
    const active=metric(page,'active_household').locator('strong');
    const revenue=metric(page,'cumulative_revenue').locator('strong');
    const trend=page.getByRole('img',{name:'Active Household trend',exact:true});
    const tickLabels=metric(page,'active_household').locator('.in-chart-dates');
    const month=await active.innerText();
    assert.equal(await range.inputValue(),'month');
    assert.equal(await batch.inputValue(),'');
    await range.selectOption('7');await apply();
    const week=await active.innerText(),weekRevenue=await revenue.innerText();
    assert.equal(week,await page.evaluate(()=>Hub.insightTotals(7).active.toLocaleString('en-US')));
    assert.notEqual(week,month);assert.match(await tickLabels.innerText(),/Nov 26/);
    await range.selectOption('90');await apply();
    assert.ok((await tickLabels.locator('span').count()) < 12,'long trends have a readable time axis');
    await range.selectOption('7');await batch.selectOption('BATCH-1048-01');await apply();
    const filtered=await active.innerText();
    assert.ok(Number(filtered)>0 && Number(filtered)<Number(month.replaceAll(',','')));
    assert.equal(await revenue.innerText(),weekRevenue);
    assert.match(await metric(page,'cumulative_revenue').innerText(),/channel total/i);
    await page.reload();assert.equal(await batch.inputValue(),'BATCH-1048-01');
    assert.equal(await range.inputValue(),'7');assert.equal(await active.innerText(),filtered);
    const selectedURL=page.url();
    const batched=await browser.newContext({viewport:{width:1161,height:960}});
    try{
      const tab=await batched.newPage();await tab.goto(selectedURL,{waitUntil:'commit'});
      const cold=await paintActiveHouseholds(tab);
      assert.ok(cold.visible && cold.time<1000);assert.equal(cold.text,filtered);
      console.log('DTC BATCH-1048-01, last 7 days, Active Household '+cold.text+' · cold '+Math.round(cold.time)+'ms');
    } finally{await batched.close();}
    const otherBatches=await batch.locator('option').evaluateAll(opts=>opts.map(o=>o.value).filter(Boolean));
    let sum=0;
    for(const id of otherBatches){
      await batch.selectOption(id);await apply();
      const text=await active.innerText();
      sum+=Number(text.replaceAll(',',''));
    }
    assert.equal(sum,Number(week.replaceAll(',','')),'each household belongs to exactly one manifest batch');
    await batch.selectOption('BATCH-1048-01');await range.selectOption('custom');
    const from=page.getByLabel('Start date',{exact:true}),to=page.getByLabel('End date',{exact:true});
    await from.fill('2026-12-02');await to.fill('2026-12-01');await apply();
    assert.ok(await to.evaluate(el=>!el.validity.valid));assert.doesNotMatch(page.url(),/days=custom/);
    await from.fill('2026-11-30');await to.fill('2026-11-30');await apply();
    assert.equal(await active.innerText(),'0');assert.equal(await trend.count(),0);
    assert.equal(await revenue.innerText(),await page.evaluate(()=>new Intl.NumberFormat('en-US',{style:'currency',currency:'USD',currencyDisplay:'code'}).format(Hub.insightTotals(1,2).revenue).replace('\u00a0',' ')));
    await batch.selectOption('');await apply();
    assert.equal(await active.innerText(),await page.evaluate(()=>Hub.insightTotals(1,2).active.toLocaleString('en-US')));
    assert.match(await tickLabels.innerText(),/Nov 30/);
    assert.equal(await metric(page,'search_volume').locator('strong').innerText(),await page.evaluate(()=>Hub.insightTotals(1,2).searches.toLocaleString('en-US')));
    await page.getByRole('button',{name:'Reset filters',exact:true}).click();
    assert.equal(await active.innerText(),month);assert.equal(await range.inputValue(),'month');
    await page.goBack();assert.equal(await from.inputValue(),'2026-11-30');assert.equal(await to.inputValue(),'2026-11-30');
    await page.goto(url('analytics/overview')+'&days=30&batch=unknown');
    assert.equal(await active.innerText(),'0');
    await page.getByLabel('Sales channel').selectOption('amazon');await page.waitForURL(/channel=amazon/);
    await batch.locator('option[value="AMZ-BATCH-1048-01"]').waitFor({state:'attached'});
    assert.equal(await batch.inputValue(),'');
    assert.equal(await batch.locator('option[value="BATCH-1048-01"]').count(),0);
    await page.setViewportSize({width:390,height:844});
    await batch.selectOption('AMZ-BATCH-1048-01');await apply();
    assert.ok(Number(await active.innerText())>0);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  });
});
