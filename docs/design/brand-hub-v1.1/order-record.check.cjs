const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const {join} = require('node:path');
const {chromium} = require('playwright');

const entry = pathToFileURL(join(__dirname, 'index.html')).href;
let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function inspect(id, run, channel = 'dtc') {
  const page = await browser.newPage();
  page.setDefaultTimeout(2000);
  try {
    await page.goto(entry + '#/brand/orders/' + id + '?channel=' + channel);
    const main = page.getByRole('main');
    await main.getByRole('heading', {name:id, exact:true}).waitFor();
    await run(page, main);
  } finally { await page.close(); }
}

async function openSection(main, title) {
  const summary = main.locator('summary').filter({hasText:title});
  assert.equal(await summary.count(), 1, 'Expected one disclosure for ' + title);
  const section = summary.locator('..');
  if (await section.getAttribute('open') === null) await summary.click();
  return section;
}

async function renderFixture(main, order, record, stage) {
  await main.evaluate((element, args) => {
    const {payment, timeline} = Hub.orderRecordSections(args.order, args.record, args.stage);
    element.innerHTML = timeline + payment;
  }, {order, record, stage});
}

function valueOf(scope, label) {
  return scope.getByText(label, {exact:true}).locator('+ dd');
}

test('order detail puts the item table directly between the timeline and payment with a responsive delivery rail', async () => {
  for (const [channel, id, quantity] of [['dtc', 'ORD-1048', '2,400'], ['amazon', 'AMZ-1048', '1,500']]) {
    await inspect(id, async (page, main) => {
      assert.equal(await main.getByRole('heading', {name:'Items', exact:true}).count(), 0);
      const itemTable = main.getByRole('table', {name:'Order items', exact:true});
      assert.deepEqual(await itemTable.getByRole('columnheader').allTextContents(), ['Item','Quantity','Unit price','Subtotal']);
      const quantityCell = itemTable.getByRole('cell', {name:quantity, exact:true});
      await quantityCell.waitFor();
      const timelineSummary = main.locator('summary').filter({hasText:/^Order timeline$/});
      const timelineBody = timelineSummary.locator('..').locator('.order-record-body');
      assert.ok(await timelineBody.isVisible(), 'The timeline is expanded on entry');
      await timelineSummary.press('Enter');
      assert.ok(!await timelineBody.isVisible(), 'The timeline can be collapsed with the keyboard');
      await timelineSummary.press('Enter');
      assert.ok(await timelineBody.isVisible(), 'The timeline can be reopened with the keyboard');
      for (const [width, zoom, twoColumns] of [
        [809, 1, false], [1130, 1, true], [1440, 1, true], [1920, 1, true], [1150, 1.5, false],
      ]) {
        await page.setViewportSize({width, height:900});
        await page.evaluate(value => { document.body.style.zoom = value; }, zoom);
        const layout = await main.locator('.order-sheet').evaluate(order => {
          const items = order.querySelector('.order-lines').getBoundingClientRect();
          const deliveryPanel = order.querySelector('.order-delivery');
          const delivery = deliveryPanel.getBoundingClientRect();
          const deliveryStyle = getComputedStyle(deliveryPanel);
          const paperStyle = getComputedStyle(order.querySelector('.order-paper'));
          const sections = [...order.querySelectorAll('details')];
          const panel = title => sections.find(details => details.querySelector('summary').textContent === title);
          const timelinePanel = panel('Order timeline');
          const paymentPanel = panel('Charges and payment');
          const timeline = timelinePanel.getBoundingClientRect();
          const timelineBody = timelinePanel.querySelector('.order-record-body');
          const firstEvent = (timelineBody.querySelector('li') || timelineBody.firstElementChild).getBoundingClientRect();
          const payment = paymentPanel.getBoundingClientRect();
          const quantity = order.querySelector('.order-items-table tbody td').getBoundingClientRect();
          return {
            leftColumnOrdered: timeline.bottom <= items.top + 1 && items.bottom <= payment.top + 1,
            mainAligned: Math.abs(timeline.left - items.left) <= 1 && Math.abs(payment.left - items.left) <= 1,
            deliveryAtRight: delivery.left >= items.right - 1 && Math.abs(delivery.top - timeline.top) <= 1,
            deliveryBelow: delivery.top >= payment.bottom - 1 && Math.abs(delivery.left - items.left) <= 1,
            quantityInView: quantity.top >= 0 && quantity.bottom <= innerHeight,
            firstEventInView: firstEvent.top >= 0 && firstEvent.bottom <= innerHeight,
            noOverflow: document.documentElement.scrollWidth <= innerWidth + 1,
            deliveryHasOwnSurface: deliveryStyle.backgroundColor !== 'rgba(0, 0, 0, 0)' &&
              deliveryStyle.backgroundColor !== paperStyle.backgroundColor && parseFloat(deliveryStyle.paddingInlineEnd) >= 16,
            deliveryFitsContent: deliveryStyle.alignSelf === 'start' || paperStyle.alignItems === 'start',
            defaults: timelinePanel.open && !paymentPanel.open,
            disclosureRows: [timelinePanel, paymentPanel].every(details => {
              const summary = details.querySelector('summary');
              return getComputedStyle(summary, '::after').content !== 'none' &&
                Math.abs(summary.getBoundingClientRect().width - items.width) <= 1;
            }),
            inset: [timelinePanel, paymentPanel].every(details => {
              const content = getComputedStyle(details.querySelector('.order-record-body'));
              const title = getComputedStyle(details.querySelector('summary'));
              return parseFloat(content.paddingInlineStart) > parseFloat(title.paddingInlineStart) &&
                content.paddingInlineEnd === content.paddingInlineStart;
            }),
          };
        });
        assert.ok(layout.leftColumnOrdered && layout.mainAligned, 'Timeline, item table and payment read top-to-bottom in the main column');
        assert.ok(twoColumns ? layout.deliveryAtRight : layout.deliveryBelow, `Delivery position at ${width}px and ${zoom * 100}%`);
        assert.ok(layout.firstEventInView && layout.noOverflow, `The timeline is visible and the page fits at ${width}px and ${zoom * 100}%`);
        if (zoom === 1) assert.ok(layout.quantityInView, `Quantity remains in view at ${width}px`);
        else {
          assert.ok(await quantityCell.evaluate(cell => {
            cell.scrollIntoView({block:'center',behavior:'instant'});
            const text = document.createRange();
            text.selectNodeContents(cell);
            const bounds = text.getBoundingClientRect();
            return bounds.top >= 0 && bounds.bottom <= innerHeight;
          }), 'The quantity is reachable below the expanded timeline at 150% zoom');
        }
        assert.ok(layout.deliveryHasOwnSurface, 'Delivery has a padded surface distinct from the main column');
        if (twoColumns) assert.ok(layout.deliveryFitsContent, 'Delivery ends at its own content');
        assert.ok(layout.defaults, 'Only the timeline is expanded');
        assert.ok(layout.disclosureRows, 'Timeline and payment look like full-width disclosures with a chevron');
        assert.ok(layout.inset, 'The timeline and payment bodies are inset relative to their titles');
      }
    }, channel);
  }
});

test('the historical receipt has one credit, no repeated item table, and one fully paid total', () =>
  inspect('ORD-1048', async (page, main) => {
    const finance = await openSection(main, 'Charges and payment');
    assert.equal(await finance.getByRole('table').count(), 0);
    assert.equal(await main.getByText('Counter display stand', {exact:true}).count(), 1);
    assert.equal(await main.getByText(/Roastery launch run/).count(), 1);
    assert.equal(await main.locator('.mock-tag').count(), 1);
    assert.equal(await finance.getByText('Subtotal', {exact:true}).count(), 0);
    for (const [name, expected] of [['Shipping', '$48.00'], ['Tax', '$0.00'], ['Delivery credit', '−$48.00']]) {
      assert.equal(await valueOf(finance, name).innerText(), expected);
    }
    assert.equal(await finance.getByText('Discount', {exact:true}).count(), 0);
    assert.equal(await finance.getByText('Amount paid', {exact:true}).count(), 0);
    assert.equal(await finance.getByText('Balance due', {exact:true}).count(), 0);
    assert.equal(await finance.getByText('USD', {exact:true}).count(), 0);
    for (const value of ['Paid in full', 'Visa', '4242', 'Paid on', 'Invoice', 'INV-1048']) {
      assert.ok((await finance.innerText()).includes(value), 'Missing ' + value);
    }
    const invoiceLink = finance.getByRole('link', {name:'Open invoice PDF', exact:true});
    assert.equal(await invoiceLink.count(), 1);
    const invoiceUrl = await invoiceLink.getAttribute('href');
    assert.match(invoiceUrl, /^data:application\/pdf;base64,/);
    const pdf = await page.evaluate(url => atob(url.split(',')[1]), invoiceUrl);
    assert.ok(pdf.startsWith('%PDF-1.4'));
    assert.ok(pdf.includes('INV-1048') && pdf.includes('ORD-1048'));
    assert.ok(pdf.includes('Currency: USD'));
    const financeRows = await finance.locator('.order-record-facts > div').evaluateAll(rows => rows.map(row => row.getBoundingClientRect().top));
    assert.ok(financeRows.every((top, index) => index === 0 || top > financeRows[index - 1]), 'Finance fields should stack vertically');
    for (const [width, zoom] of [[809, 1], [1280, 1], [1920, 1], [1150, 1.5]]) {
      await page.setViewportSize({width, height:900});
      await page.evaluate(value => { document.body.style.zoom = value; }, zoom);
      const layout = await finance.locator('.order-record-facts > div').evaluateAll(rows => rows.map(row => {
        const label = row.querySelector('dt').getBoundingClientRect();
        const value = row.querySelector('dd').getBoundingClientRect();
        return {
          sameRow: value.left > label.right && value.top < label.bottom && label.top < value.bottom,
          rightEdge: value.right,
          rowRight: row.getBoundingClientRect().right,
        };
      }));
      assert.ok(layout.every(({sameRow}) => sameRow), `Each finance label and value share a line at ${width}px and ${zoom * 100}%`);
      assert.ok(layout.every(({rightEdge, rowRight}) => Math.abs(rightEdge - rowRight) <= 1));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    }
    await page.evaluate(() => { document.body.style.zoom = ''; });
    const timeline = await openSection(main, 'Order timeline');
    assert.equal(await timeline.locator('ol[data-fulfillment-steps]').count(), 1);
    for (const value of ['Design & production', 'Shipped']) {
      assert.ok((await timeline.innerText()).includes(value), 'Missing ' + value);
    }
    assert.doesNotMatch(await timeline.innerText(), /Order placed|Payment confirmed|No action needed|DEMO-1048/);
    assert.equal(await main.locator('a[href="https://www.ups.com/track"]').getAttribute('target'), '_blank');
    assert.match(await main.locator('a[href="https://www.ups.com/track"]').getAttribute('rel'), /noopener/);
    const snapshot = await page.evaluate(() => Hub.orderSnapshot('ORD-1048'));
    assert.ok(snapshot.charges.lines.some(line => line.kind === 'magnet' && line.count === 2400));
    assert.ok(snapshot.charges.lines.some(line => line.kind === 'adjustment' && line.amount === -4800));
    assert.equal(snapshot.shipment.deliveredAt, '2026-12-01T17:40:00Z');
    assert.ok(await main.locator('time[datetime="2026-12-01T17:40:00Z"]').isVisible());
  })
);

test('artwork review, absent payment evidence and the active production stage stay distinct', () =>
  inspect('ORD-1046', async (page, main) => {
    assert.equal(await main.getByText('Review the magnet artwork', {exact:true}).isVisible(), true);
    assert.equal(await main.locator('time[datetime="2026-12-04"]').isVisible(), true);
    const finance = await openSection(main, 'Charges and payment');
    assert.equal(await finance.getByText('Payment details unavailable.', {exact:true}).isVisible(), true);
    assert.equal(await finance.getByText('Invoice', {exact:true}).count(), 0);
    const timeline = await openSection(main, 'Order timeline');
    assert.equal(await main.getByText('Awaiting Design Approval', {exact:true}).count(), 1);
    assert.equal(await timeline.getByText('Awaiting Design Approval', {exact:true}).count(), 0);
    assert.doesNotMatch(await timeline.innerText(), /Order placed|Payment confirmed|No action needed|Upcoming|Design & production/);
    assert.equal(await main.locator('a[href^="https://www.ups.com/track"]').count(), 0);
    assert.deepEqual(await page.evaluate(() => Hub.orderSnapshot('unknown-id')), {});
  })
);

test('partial payment and missing payment evidence are handled independently', () =>
  inspect('ORD-1048', async (page, main) => {
    for (const payment of [{status:'Pending',paid:4800}, {status:'Unknown',paid:4800}, {status:'Paid'}, {status:'Partially paid',paid:4800}]) {
      await renderFixture(main, {id:'TEST'}, {charges:{currency:'USD', discount:0, shipping:0, tax:null, total:10000, payment}});
      const finance = await openSection(main, 'Charges and payment');
      assert.equal(await finance.getByText('Payment method unavailable', {exact:true}).isVisible(), true);
      assert.equal(await finance.getByText('Paid in full', {exact:true}).count(), 0);
      if (payment.status === 'Partially paid') {
        assert.equal(await valueOf(finance, 'Amount paid').innerText(), '$48.00');
        assert.equal(await valueOf(finance, 'Balance due').innerText(), '$52.00');
      } else {
        assert.equal(await finance.getByText('Amount paid', {exact:true}).count(), 0);
        assert.equal(await finance.getByText('Balance due', {exact:true}).count(), 0);
      }
      assert.equal(await finance.getByText('Discount', {exact:true}).count(), 0);
      assert.equal(await finance.getByText('Invoice', {exact:true}).count(), 0);
      assert.equal(await valueOf(finance, 'Shipping').innerText(), '$0.00');
      assert.equal(await valueOf(finance, 'Tax').innerText(), 'Not recorded');
    }
    await renderFixture(main, {id:'TEST'}, {charges:{currency:'USD', total:10000,
      payment:{status:'Partially paid', paid:10000}}});
    const partial = await openSection(main, 'Charges and payment');
    assert.doesNotMatch(await partial.innerText(), /paid in full/i);
    assert.equal(await valueOf(partial, 'Payment status').innerText(), 'Partially paid');
    assert.equal(await valueOf(partial, 'Amount paid').innerText(), '$100.00');
    await renderFixture(main, {id:'TEST'}, {charges:{total:2500}});
    const finance = await openSection(main, 'Charges and payment');
    assert.equal(await finance.getByText('Currency not recorded.', {exact:true}).isVisible(), true);
    assert.equal(await valueOf(finance, 'Total').innerText(), 'Not recorded');
  })
);

test('material subtotals, exceptions and distinct confirmation times remain visible', () =>
  inspect('ORD-1048', async (page, main) => {
    const record = {
      completed:[null, '2026-11-24T22:20:00Z'],
      guidance:'Leave the delivery at the receiving desk after 3 pm.',
      shipment:{status:'Held at depot'},
      charges:{currency:'USD', lines:[{kind:'magnet', amount:10000}, {kind:'accessory', amount:500}],
        subtotal:10500, shipping:1000, total:11500, payment:{status:'Paid', at:'2026-11-24T18:10:00Z', paid:11500}}
    };
    await renderFixture(main, {id:'TEST', status:'In transit'}, record, 'Shipped');
    const finance = await openSection(main, 'Charges and payment');
    assert.equal(await valueOf(finance, 'Subtotal').innerText(), '$105.00');
    const timeline = await openSection(main, 'Order timeline');
    for (const field of ['Held at depot', record.guidance, 'Payment confirmed']) {
      assert.ok((await timeline.innerText()).includes(field));
    }
    assert.equal(await timeline.locator('time[datetime="2026-11-24T22:20:00Z"]').count(), 1);
  })
);

test('legacy discount lines retain an independent aggregate and a closed order retains its saved original estimate', () =>
  inspect('ORD-1048', async (page, main) => {
    await renderFixture(main, {id:'TEST',status:'Delivered',delivery:'2026-11-30'}, {
      charges:{currency:'USD', lines:[{name:'Sample credit',amount:-1000}], discount:-1200}
    });
    const finance = await openSection(main, 'Charges and payment');
    assert.equal(await valueOf(finance, 'Sample credit').innerText(), '−$10.00');
    assert.equal(await valueOf(finance, 'Total discount').innerText(), '−$12.00');
    const timeline = await openSection(main, 'Order timeline');
    assert.equal(await valueOf(timeline, 'Original delivery estimate').innerText(), 'Nov 30, 2026');
  })
);

test('tracking links require a saved trusted URL independent of the tracking number', () =>
  inspect('ORD-1046', async (page) => {
    const verified = 'https://www.fedex.com/fedextrack/';
    for (const url of [undefined, 'http://ups.com/path', 'https://wrong.example', 'https://user@www.ups.com/track', verified]) {
      assert.equal(await page.evaluate(input => Hub.orderTrackingUrl(input), url), url === verified ? verified : '');
    }
  })
);

test('holds preserve the recorded stage and cancellations suppress outstanding work', () =>
  inspect('ORD-1046', async (page, main) => {
    for (const order of [
      {id:'ORD-1046', status:'On hold', holdReason:'Waiting for address verification'},
      {id:'ORD-1046', status:'Cancelled', cancelReason:'Cancelled before the print run'}
    ]) {
      await renderFixture(main, order, undefined, 'Awaiting Design Approval');
      const timeline = await openSection(main, 'Order timeline');
      assert.equal(await timeline.getByText(order.holdReason || order.cancelReason, {exact:true}).isVisible(), true);
      if (order.status === 'Cancelled') assert.equal(await timeline.locator('[aria-current=step]').count(), 0);
      else assert.match(await timeline.locator('[aria-current=step]').innerText(), /Awaiting Design Approval/);
    }
  })
);
