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

function metric(page, key) {
  return page.locator('[data-analyse-metric="'+key+'"]');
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
      assert.equal(await page.getByRole('img', { name: /Revenue Household trend/ }).count(), 1);
      assert.equal(await metric(page, 'cumulative_revenue').count(), 1);
      assert.match(await page.locator('main').innerText(), /metrics for this month[\s\S]*mockdata/i);
    });
    await withPage(viewport, async page => {
      await page.goto(url('resources/rewards', channel));
      await page.getByRole('heading', { name: 'Coupons', exact: true }).waitFor();
      assert.equal(await analyseLink(page).count(), 1);
      assert.equal(await page.locator('#nav-analytics').count(), 0);
      await page.evaluate(() => document.addEventListener('click', () => {
        window.analyticsClickedAt = performance.now();
      }, { capture: true, once: true }));
      await analyseLink(page).click();
      const switched = await paintActiveHouseholds(page);
      const elapsed = switched.time - await page.evaluate(() => window.analyticsClickedAt);
      assert.ok(switched.visible && elapsed < 1000 && elapsed >= 0);
      assert.equal(switched.text, direct.text);
      console.log(`${channel} Active Household ${direct.text}: ${Math.round(direct.time)} ms direct / ${Math.round(elapsed)} ms sidebar`);
    });
  });
}

test('metric choices, order, sample refresh and legacy links', async () => {
  await withPage({ width: 1161, height: 960 }, async page => {
    const library = page.getByRole('button', { name: 'Metric library', exact: true });
    const dialog = page.getByRole('dialog');
    const keys = () => page.locator('[data-analyse-metric]').evaluateAll(els => els.map(el => el.dataset.analyseMetric));
    for (const channel of ['dtc', 'amazon']) {
      for (const board of boards) {
        await page.goto(url('analytics/'+board, channel));
        await page.getByRole('heading', { name: 'Analytics', exact: true }).waitFor();
        if (board === 'overview') {
          assert.equal(await page.getByRole('heading', {name:/^Selected metrics\b/i}).count(), 0);
          await metric(page, 'active_household').locator('strong').waitFor();
        }
        assert.equal(await analyseLink(page).getAttribute('aria-current'), 'page');
      }
    }
    await page.goto(url('analytics'));
    await library.click();
    assert.equal(await dialog.getByRole('checkbox', { name: 'Points issued', exact: true }).count(), 1);
    await dialog.getByRole('checkbox', { name: 'Search volume', exact: true }).check();
    await dialog.getByRole('checkbox', { name: 'Cumulative revenue', exact: true }).uncheck();
    await dialog.getByRole('button', { name: 'Move Revenue Household earlier' }).click();
    await dialog.getByRole('button', { name: 'Save metrics' }).click();
    const chosen = ['revenue_household', 'active_household', 'search_volume'];
    assert.deepEqual(await keys(), chosen);
    await page.reload();
    assert.deepEqual(await keys(), chosen);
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
    assert.deepEqual(await keys(), ['active_household', 'revenue_household', 'cumulative_revenue']);
    await library.click();
    assert.equal(await dialog.getByRole('checkbox', { name: 'Points issued' }).count(), 0);
    await dialog.getByRole('checkbox', { name: 'Amazon jump', exact: true }).check();
    await dialog.getByRole('button', { name: 'Save metrics' }).click();
    assert.equal(await metric(page, 'amazon_jump').count(), 1);
    await page.goto(url('analytics'));
    assert.deepEqual(await keys(), chosen);
  });
});

test('mobile menu opens the same dashboard without horizontal overflow', async () => {
  await withPage({ width: 390, height: 844 }, async page => {
    await page.goto(url('resources/rewards'));
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await analyseLink(page).click();
    const value = await paintActiveHouseholds(page);
    assert.ok(value.visible);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  });
});

test('Select all reflects partial selections, preserves order and saves by channel', async () => {
  await withPage({width:1161,height:960}, async page => {
    const open = () => page.getByRole('button',{name:'Metric library',exact:true}).click();
    const dialog = page.getByRole('dialog');
    const all = dialog.getByRole('checkbox',{name:'Select all',exact:true});
    const choices = dialog.locator('fieldset input[type=checkbox]');
    const checked = () => choices.evaluateAll(nodes=>nodes.filter(node=>node.checked).map(node=>node.dataset.key));
    const state = () => all.evaluate(node=>node.indeterminate?'mixed':node.checked?'all':'none');
    const save = () => dialog.getByRole('button',{name:'Save metrics'}).click();
    const cards = () => page.locator('[data-analyse-metric]').evaluateAll(nodes=>nodes.map(node=>node.dataset.analyseMetric));
    await page.goto(url('analytics/overview'));
    await open();
    assert.equal(await state(),'mixed');
    const defaults=await checked();
    await dialog.getByRole('button',{name:'Move Revenue Household earlier'}).click();
    const reordered=await checked();
    assert.notDeepEqual(reordered,defaults);
    await all.focus();await page.keyboard.press('Space');
    assert.equal(await state(),'all');
    assert.ok(await all.evaluate(node=>node===document.activeElement));
    const dtc=await checked();
    assert.deepEqual(dtc.slice(0,reordered.length),reordered);
    assert.equal(dtc.length,await choices.count());
    await dialog.getByRole('checkbox',{name:'Search volume',exact:true}).uncheck();
    assert.equal(await state(),'mixed');
    await all.click();
    assert.equal(await state(),'all');
    await dialog.getByRole('button',{name:'Cancel'}).click();
    assert.deepEqual(await cards(),defaults);
    await open();assert.deepEqual(await checked(),defaults);
    await all.click();await save();await page.reload();
    assert.deepEqual(new Set(await cards()),new Set(dtc));

    await page.setViewportSize({width:390,height:844});
    await page.goto(url('analytics','amazon'));await open();
    assert.equal(await state(),'mixed');
    assert.equal(await dialog.getByRole('checkbox',{name:'Points issued',exact:true}).count(),0);
    await all.click();assert.equal(await state(),'all');
    const amazon=await checked();
    assert.ok(amazon.includes('amazon_jump') && !amazon.includes('dtc_jump'));
    await save();await page.reload();
    assert.deepEqual(new Set(await cards()),new Set(amazon));
    await open();await all.click();assert.equal(await state(),'none');
    assert.deepEqual(await checked(),[]);
    await save();await page.reload();assert.deepEqual(await cards(),[]);
    await open();assert.equal(await state(),'none');
    await all.click();await page.keyboard.press('Escape');await open();
    assert.equal(await state(),'none');
    await page.goto(url('analytics','dtc'));await open();
    assert.equal(await state(),'all');
    assert.deepEqual(new Set(await checked()),new Set(dtc));
  });
});
