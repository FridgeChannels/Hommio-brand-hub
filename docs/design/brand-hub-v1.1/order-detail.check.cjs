// Run serve.mjs on port 4178, then run node --test docs/design/brand-hub-v1.1/order-detail.check.cjs.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const origin = process.env.BRAND_HUB_PREVIEW_URL || 'http://127.0.0.1:4178';
const list = '/brand/orders';
const delivered = list + '/ORD-1048';
const pending = list + '/ORD-1046';
const widths = [{width:1698, height:945}, {width:390, height:844}];
let browser;
const listBreadcrumb = page => page.locator('main a[href$="/brand/orders"]:visible, #topbar a[href$="/brand/orders"]:visible').first();
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

test('the order list shows quantity without per-order module purchases', async () => {
  const page = await browser.newPage();
  try {
    await page.goto(origin + list);
    const main = page.getByRole('main');
    await main.getByRole('link', {name:'ORD-1048', exact:true}).waitFor();
    assert.doesNotMatch(await main.innerText(), /purchased modules|\d+ modules/i);
  } finally { await page.close(); }
});

test('order details show the purchase, delivery and assigned or pending batch', async () => {
  const page = await browser.newPage();
  try {
    await page.goto(origin + list);
    const main = page.getByRole('main');
    await main.getByRole('link', {name:'ORD-1048', exact:true}).click();
    assert.equal(await main.getByRole('heading', {name:'ORD-1048', level:1}).count(), 1);
    assert.equal(await main.getByRole('heading', {name:'Items', exact:true}).count(), 0);
    const items = main.getByRole('table', {name:'Order items', exact:true});
    const magnetRow = items.getByRole('row').filter({hasText:'Daily ritual magnet'});
    assert.equal(await magnetRow.getByRole('cell', {name:'2,400', exact:true}).count(), 1);
    assert.match(await magnetRow.innerText(), /\$2\.40/);
    assert.match(await magnetRow.innerText(), /\$5,760\.00/);
    assert.equal(await main.locator('.mock-tag').count(), 1);
    assert.match(await main.locator('header').first().innerText(), /Dec 1, 2026/);
    const detail = await main.innerText();
    for (const field of ['Delivered', 'Nov 24, 2026', 'Fieldwork Coffee', '18 Alder Street', '3 batches', 'mockdata']) {
      assert.ok(detail.includes(field), 'Missing order field: ' + field);
    }
    assert.doesNotMatch(detail, /purchased modules/i);
    const batchLink = main.getByRole('link', {name:'BATCH-1048-01', exact:true});
    assert.equal(await batchLink.count(), 0);
    await main.locator('.order-delivery summary').click();
    assert.equal(await batchLink.count(), 1);
    await batchLink.click();
    await page.waitForURL(origin + '/brand/magnets/batches/BATCH-1048-01');
    assert.match(await main.innerText(), /BATCH-1048-01/);
    await main.getByRole('link', {name:'ORD-1048', exact:true}).waitFor();
    await page.goto(origin + list);
    await main.getByRole('link', {name:'ORD-1046', exact:true}).click();
    await page.waitForURL(origin + pending);
    assert.equal(await main.locator('.order-items-table').getByRole('cell', {name:'800', exact:true}).count(), 1);
    assert.ok((await main.innerText()).includes('No batches assigned'));
    assert.equal(await batchLink.count(), 0);
    assert.doesNotMatch(await main.innerText(), /purchased modules/i);
  } finally { await page.close(); }
});

test('locked artwork and shipping use only the selected order’s stored records', async () => {
  const page = await browser.newPage();
  const id = 'ORD-1047';
  const imageUrl = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/></svg>');
  try {
    await page.goto(origin + list);
    const main = page.getByRole('main');
    const orderLink = main.getByRole('link', {name:id, exact:true});
    const mockSelected = async fields => {
      // Supply a sparse order in an isolated browser, preserving the normal list-to-detail route.
      await page.evaluate(({id, fields}) => {
        const hub = window.Hub;
        const sample = hub.magnetSummary().orders.find(order => order.id === id);
        const original = hub.magnetOrder;
        hub.magnetOrder = key => key === id ? {...sample, ...fields} : original?.(key);
      }, {id, fields});
      await orderLink.click();
      await main.getByRole('heading', {name:id, exact:true}).waitFor();
    };
    await mockSelected({
      designs:[{side:'back', imageUrl}, {side:'front', imageUrl:''}],
      shippingAddress:{recipientName:'Ann at Dock B', street:'5 Birch Road', addressLine2:'Dock 2', city:'Bend', state:'OR', postalCode:'97701', country:'US'}
    });
    const proof = main.locator('.order-artwork[data-design-proof]');
    assert.deepEqual(await proof.getByRole('img').evaluateAll(images => images.map(image => image.alt)), ['Back design']);
    const back = proof.getByRole('button', {name:'Enlarge back design'});
    await back.click();
    const dialog = page.locator('dialog[open]');
    assert.equal(await dialog.getByRole('img').getAttribute('src'), imageUrl);
    await dialog.getByRole('button', {name:'Close', exact:true}).last().click();
    await back.evaluate(element => { element.dataset.side = 'front'; });
    await back.click();
    assert.equal(await dialog.count(), 0);
    const shipping = main.locator('.order-delivery');
    assert.equal(await shipping.getByText('Ann at Dock B', {exact:true}).count(), 1);
    assert.equal(await shipping.locator('address').innerText(), '5 Birch Road, Dock 2, Bend, OR, 97701, US');

    await listBreadcrumb(page).click();
    await mockSelected({designs:[], shippingAddress:null, delivery:null});
    assert.equal(await proof.getByRole('img').count(), 0);
    assert.match(await proof.innerText(), /No design images available/i);
    assert.doesNotMatch(await proof.innerText(), /after Design Lock|Print approved/i);
    const destination = shipping.locator('dt').filter({hasText:/^Ship to$/}).locator('+ dd');
    assert.match(await destination.innerText(), /to be confirmed|unavailable|pending/i);
    assert.equal(await shipping.locator('time').count(), 0);
    assert.doesNotMatch(await shipping.innerText(), /Fieldwork|Alder Street/);
  } finally { await page.close(); }
});

test('sparse receipts retain the ordered magnet and amount-only extras, and closed orders suppress artwork tasks', async () => {
  const page = await browser.newPage();
  try {
    await page.goto(origin + list);
    const main = page.getByRole('main');
    await page.evaluate(() => {
      const hub = window.Hub;
      const getOrder = hub.magnetOrder;
      hub.magnetOrder = id => ({...getOrder(id), status:'distribution_planning'});
      hub.orderSnapshot = () => ({
        charges:{currency:'USD', lines:[{kind:'accessory', name:'Rush packing', amount:500}]},
        action:{title:'Obsolete approval request'}
      });
    });
    await main.getByRole('link', {name:'ORD-1048', exact:true}).click();
    const items = main.locator('.order-items-table');
    const ordered = items.getByRole('row').filter({hasText:'Daily ritual magnet'});
    assert.equal(await ordered.getByRole('cell',{name:'2,400',exact:true}).count(), 1);
    assert.equal(await ordered.getByRole('button',{name:'Enlarge front design'}).count(), 1);
    assert.match(await items.getByRole('row').filter({hasText:'Rush packing'}).innerText(), /\$5\.00/);
    assert.doesNotMatch(await main.innerText(), /obsolete approval|distribution_planning/i);
  } finally { await page.close(); }
});

// Install before navigation to observe first paint without including driver round-trips.
function installQuantityObserver({list, delivered}) {
  function visibleQuantity(path) {
    if (location.pathname !== path) return false;
    const main = document.querySelector('main');
    let field;
    if (path === list) {
      const firstOrder = main?.querySelector('tbody tr');
      if (!firstOrder?.textContent.includes('ORD-1048')) return false;
      field = [...firstOrder.cells].find(cell => cell.textContent.trim() === '2,400');
    } else {
      if (main?.querySelector('h1')?.textContent !== 'ORD-1048') return false;
      const items = main.querySelector('.order-items-table');
      const row = items?.tBodies[0]?.rows[0];
      if (!row?.innerText.includes('Daily ritual magnet')) return false;
      const qtyIndex = [...items.tHead.rows[0].cells].findIndex(th => /^qty$|^quantity$/i.test(th.textContent.trim()));
      field = row.cells[qtyIndex];
      if (field?.textContent.trim() !== '2,400') return false;
    }
    if (!field?.checkVisibility({visibilityProperty:true, opacityProperty:true})) return false;
    const range = document.createRange();
    range.selectNodeContents(field);
    const rect = range.getBoundingClientRect();
    if (!rect.width || !rect.height || rect.top < 0 || rect.left < 0 ||
        rect.right > innerWidth || rect.bottom > innerHeight) return false;
    // Also catch text clipped by an ancestor with horizontal overflow.
    const y = rect.top + rect.height / 2;
    return [rect.left + 1, rect.right - 1].every(x => field.contains(document.elementFromPoint(x, y)));
  }
  function measure(path, start) {
    if (path !== list && path !== delivered) return;
    window.orderQuantityPaint = new Promise(resolve => {
      let previousFrameVisible = false;
      function check() {
        const visible = visibleQuantity(path);
        const elapsed = performance.now() - start;
        if (visible && previousFrameVisible) return resolve(elapsed);
        if (elapsed > 1500) return resolve(null);
        previousFrameVisible = visible;
        requestAnimationFrame(check);
      }
      requestAnimationFrame(check);
    });
  }
  measure(location.pathname, 0);
  document.addEventListener('click', event => {
    const link = event.target.closest('a[href]');
    if (link) measure(link.dataset.path || new URL(link.href).pathname, event.timeStamp);
  }, true);
}

async function checkPaint(page, label, t) {
  const duration = await page.evaluate(() => window.orderQuantityPaint);
  assert.ok(Number.isFinite(duration), label + ': the expected order quantity never became visible');
  t.diagnostic(label + ': ' + Math.round(duration) + ' ms');
  assert.ok(duration <= 1000, label + ': ' + Math.round(duration) + ' ms exceeded 1000 ms');
}

for (const viewport of widths) {
  test('order quantities paint on direct navigation and clicks at ' + viewport.width + 'px', async t => {
    for (const path of [list, delivered]) {
      const context = await browser.newContext({viewport});
      try {
        await context.addInitScript(installQuantityObserver, {list, delivered});
        const page = await context.newPage();
        await page.goto(origin + path);
        await checkPaint(page, 'Direct ' + path, t);
        let navigation;
        if (path === list) {
          navigation = page.getByRole('main').getByRole('link', {name:'ORD-1048', exact:true});
        } else {
          navigation = listBreadcrumb(page);
        }
        assert.ok(await navigation.isVisible(), 'The navigation link must be visible in this viewport');
        await navigation.click();
        const destination = path === list ? delivered : list;
        await page.waitForURL(origin + destination);
        await checkPaint(page, 'Click to ' + destination, t);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      } finally { await context.close(); }
    }
  });
}
