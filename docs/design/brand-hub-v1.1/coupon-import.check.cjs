const {test} = require('node:test');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const Excel = require('exceljs');

const inventory = (process.env.COUPON_CHECK_ORIGIN || 'http://127.0.0.1:4178') + '/brand/resources/rewards';

test('Choose a source, connect if necessary and import only the selected coupons', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({viewport:{width:1161,height:960}});
    page.setDefaultTimeout(3000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const button = name => page.getByRole('button',{name,exact:true});
    const link = name => page.getByRole('link',{name,exact:true});
    const checkbox = name => page.getByRole('checkbox',{name,exact:true});
    const selectSource = async name => {
      await button('Import coupons').click();
      await link(name).click();
      assert.equal(await page.locator('dialog[open]').count(),0);
    };
    async function visibleTime(label, start, field) {
      await page.getByText(field,{exact:true}).waitFor();
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      const elapsed = Date.now() - start;
      console.log(label, elapsed+'ms');
      assert.ok(elapsed <= 1000, label+' took '+elapsed+'ms');
    }
    const shopCoupon = 'Coffee club welcome';
    let start = Date.now();
    await page.goto(inventory+'/import/shopify');
    await visibleTime('Shopify direct', start, shopCoupon);
    await page.goto(inventory);
    await button('Import coupons').click();
    assert.deepEqual(await page.getByRole('navigation',{name:'Coupon import sources'}).getByRole('link').allTextContents(), ['Shopify','Excel','Toki']);
    start = Date.now();
    await link('Shopify').click();
    await visibleTime('Shopify menu', start, shopCoupon);
    await checkbox('Select '+shopCoupon).check();
    await button('Confirm import').click();
    await button('Open '+shopCoupon).waitFor();
    assert.equal(await button('Open Second bag reward').count(),0);

    await selectSource('Toki');
    assert.match(page.url(), /settings\/integrations\/toki\?/);
    await button('Connect').first().click();
    await page.getByRole('dialog').getByRole('button',{name:'Connect',exact:true}).click();
    await page.waitForURL('**/import/toki');
    const tokiCoupon = 'Weekend member reward';
    await page.goto(inventory);
    await button('Import coupons').click();
    start = Date.now();
    await link('Toki').click();
    await visibleTime('Toki menu',start,tokiCoupon);
    start = Date.now();
    await page.goto(inventory+'/import/toki');
    await visibleTime('Toki direct',start,tokiCoupon);
    await checkbox('Select '+tokiCoupon).check();
    await button('Confirm import').click();
    await button('Open '+tokiCoupon).waitFor();
    await selectSource('Shopify');
    await checkbox('Select Second bag reward').check();
    await button('Confirm import').click();
    await button('Open '+tokiCoupon).waitFor();
    assert.equal(await button('Open Second bag reward').count(),0);
    await page.evaluate(()=>window.Hub.setConnection('shopify',false));
    await page.goto(inventory+'/import/shopify');
    await page.waitForURL('**/integrations/shopify?**');
    await button('Connect').first().click();
    await page.getByRole('dialog').getByRole('button',{name:'Connect',exact:true}).click();
    await page.waitForURL('**/import/shopify');
    await link('Cancel').click();
    await page.evaluate(()=>{window.Hub.setConnection('toki',false);window.Hub.render();});
    await button('Open Second bag reward').waitFor();

    const book = new Excel.Workbook(), sheet = book.addWorksheet('Coupons');
    sheet.addRow(['Name','Code','Inventory','Validity']);
    for(let n=1;n<=57;n++) sheet.addRow(['Voucher '+n,'VOUCHER'+n,n,'2027-03-31']);
    const file = {name:'retail.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(await book.xlsx.writeBuffer())};
    await page.setViewportSize({width:390,height:844});
    await selectSource('Excel');
    start = Date.now();
    await page.getByLabel('Excel workbook').setInputFiles(file);
    await visibleTime('Excel file to first coupon',start,'Voucher 1');
    assert.equal(await page.locator('main tbody tr').count(),25);
    await checkbox('Select Voucher 2').check();
    await button('Next').click();
    await checkbox('Select Voucher 26').check();
    await page.getByLabel('Search coupons',{exact:true}).fill('VOUCHER57');
    await checkbox('Select Voucher 57').check();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    await button('Confirm import').click();
    await page.reload();
    for(const n of [2,26,57]) await button('Open Voucher '+n).waitFor();
    assert.equal(await button('Open Voucher 1').count(),0);
    await selectSource('Excel');
    await button('Use example rows').click();
    await checkbox('Select Mug club reward').check();
    await page.evaluate(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function(key,value) {
        if (key.endsWith('resource-rewards')) throw new DOMException('Quota exceeded','QuotaExceededError');
        return write.call(this,key,value);
      };
    });
    await button('Confirm import').click();
    await page.getByRole('alert').filter({hasText:/could not save/i}).waitFor();
    assert.equal(await checkbox('Select Mug club reward').isChecked(),true);
    await link('Cancel').click();
    await page.reload();
    assert.equal(await button('Open Mug club reward').count(),0);
    assert.deepEqual(errors,[]);
  } finally { await browser.close(); }
});
