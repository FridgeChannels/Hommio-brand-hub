const assert = require('node:assert/strict');
const { test } = require('node:test');
const { pathToFileURL } = require('node:url');
const { join } = require('node:path');
const { revealAction } = require('./action-menu-test.cjs');
const { chromium } = require('playwright');

test('sample integration cards and audience sources use supported providers only', async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const entry = pathToFileURL(join(__dirname, 'index.html')).href + '#/brand/';
  for (const [width, zoom] of [[809,1], [1280,1], [1920,1], [1150,1.5]]) {
    const page = await browser.newPage({ viewport: { width, height: 920 } });
    page.setDefaultTimeout(4000);
    await page.addInitScript(scale => document.addEventListener('DOMContentLoaded', () => {
      document.body.style.zoom = scale;
    }), zoom);
    const cards = page.locator('[data-provider-card]');
    const connected = page.locator('[data-provider-card="shopify"]').getByText('Connected', {exact:true});
    const painted = async () => {
      await connected.waitFor();
      return connected.evaluate(el => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
        const {top,bottom} = el.getBoundingClientRect();
        resolve(top >= 0 && bottom <= innerHeight ? performance.now() : Infinity);
      }))));
    };
    await page.goto(entry+'settings/integrations', {waitUntil:'domcontentloaded'});
    const direct = await painted();
    assert.deepEqual(await cards.evaluateAll(nodes => nodes.map(n => n.dataset.providerCard)), ['shopify','toki','klaviyo']);
    assert.deepEqual(await page.evaluate(() => {
      const hub = window.Hub;
      const connected = hub.connected;
      hub.connected = () => true;
      try { return [...new Set(hub.audienceAttributes().map(a => a.source))].sort(); }
      finally { hub.connected = connected; }
    }), ['Hommio','Klaviyo','Toki / Loyalty']);
    await (await revealAction(page.locator('[data-provider-card="shopify"]'), 'link', 'Shopify settings')).click();
    const back = page.locator('main').getByRole('link',{name:'Integrations', exact:true}).first();
    await back.evaluate(el => el.addEventListener('click', () => window.started = performance.now(), {once:true}));
    await back.click();
    const switched = await painted() - await page.evaluate(() => window.started);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    console.log(width, zoom, 'Shopify Connected', Math.round(direct), Math.round(switched));
    assert.ok(direct < 1000 && switched > 0 && switched < 1000);
    await page.close();
  }
});

test('a saved draft with an unavailable source matches nobody until the brand replaces the filter', async t => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(3000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(pathToFileURL(join(__dirname, 'index.html')).href + '#/brand/magnets/campaigns/new');
  await page.getByRole('textbox',{name:'Banner name'}).fill('Test banner');
  await page.evaluate(() => {
    const draft = window.Hub.get('mx.draft.new', {});
    window.Hub.set('mx.draft.new', {...draft, conditions:[{attr:'retired', op:'is', val:'Historic'}]});
  });
  await page.getByRole('button',{name:'02 Audience'}).click();
  assert.deepEqual(errors, []);
  const filter = page.getByRole('combobox',{name:'Filter by'});
  await page.getByText('Unavailable filter', {exact:true}).first().waitFor({state:'attached'});
  const count = page.locator('.mx-pair-metric strong').first();
  assert.equal(await count.innerText(),'0');
  assert.equal(await filter.locator('option:checked').innerText(),'Choose a filter');
  await filter.selectOption('activity');
  assert.ok(Number((await count.innerText()).replaceAll(',', '')) > 0);
  assert.deepEqual(errors, []);
});
