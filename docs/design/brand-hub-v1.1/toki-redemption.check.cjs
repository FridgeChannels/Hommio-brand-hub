const assert = require('node:assert/strict');
const {test} = require('node:test');
const {chromium} = require('playwright');
const hub = process.env.HUB_LIVE_ORIGIN || 'http://127.0.0.1:4180';
const wallet = process.env.HOMMIO_TEST_WALLET || 'http://127.0.0.1:5173';
const hubPath = '/brand/resources/rewards?channel=dtc&mode=toki-test';
const walletPath = '/p/TOKI-REWARDS-QA/coupons';
const painted = el => el.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())))));
const recordClick = link => link.evaluate(el=>el.addEventListener('click',event=>{
  sessionStorage.setItem('toki-qa-click',String(performance.timeOrigin+event.timeStamp));
},{once:true,capture:true}));
const elapsedSinceClick = async (page, locator) => await painted(locator)+await page.evaluate(()=>{
  const clickedAt=sessionStorage.getItem('toki-qa-click');
  if(!clickedAt) throw new Error('Navigation click was not recorded');
  return performance.timeOrigin-Number(clickedAt);
});

test('sync, sign in on the same sample card, redeem once and keep both wallets independent', async()=>{
  const browser=await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL || 'chrome'});
  try {
    const context=await browser.newContext();
    const page=await context.newPage();
    page.setDefaultTimeout(3000);
    await page.goto(hub+hubPath);
    await page.getByRole('button',{name:'Sync sample directory',exact:true}).click();
    const name=page.getByRole('cell',{name:'VIP $15 off',exact:true});
    await name.waitFor();
    await page.reload({waitUntil:'domcontentloaded'});
    await name.waitFor();
    const hubDirect=await painted(name);
    await page.locator('.heading-title').getByRole('link',{name:'Back to Coupons'}).click();
    assert.equal(await page.getByRole('link',{name:'Test Toki coupons',exact:true}).count(),0);
    await page.goto(hub+hubPath,{waitUntil:'domcontentloaded'});
    await name.waitFor();
    const hubReopen=await painted(name);
    const openWallet=page.getByRole('link',{name:'Open sample wallet'});
    assert.equal(new URL(await openWallet.getAttribute('href'),hub).pathname,walletPath);
    await page.goto(wallet+walletPath);
    const account=page.getByRole('combobox',{name:'Sample customer'});
    await account.selectOption('sam');
    await page.getByText('100 points',{exact:true}).waitFor();
    assert.equal(await page.getByRole('heading',{name:'VIP $15 off'}).count(),0);
    const publicOffer=page.getByRole('article',{name:'Free shipping'});
    assert.equal(await publicOffer.getByRole('button',{name:'Not enough points'}).isDisabled(),true);
    await account.selectOption('alex');
    const vip=page.getByRole('article',{name:'VIP $15 off'});
    await vip.getByText('120 points',{exact:true}).waitFor();
    await page.reload({waitUntil:'domcontentloaded'});
    await vip.getByText('120 points',{exact:true}).waitFor();
    const walletDirect=await painted(vip.getByText('120 points',{exact:true}));
    await page.goto(wallet+'/p/TOKI-REWARDS-QA');
    const nav=page.getByRole('link',{name:'Coupons',exact:true});
    await recordClick(nav);
    await nav.click();
    await vip.getByText('120 points',{exact:true}).waitFor();
    const walletSwitch=await elapsedSinceClick(page,vip.getByText('120 points',{exact:true}));
    await vip.getByRole('button',{name:'Redeem'}).click();
    await page.getByRole('dialog').getByRole('button',{name:'Confirm redemption'}).click();
    await page.getByText('SAMPLE-VIP15-ALEX',{exact:true}).waitFor();
    await page.locator('.member-total').getByText('30',{exact:true}).waitFor();
    assert.equal(await vip.count(),0);
    const second = await page.evaluate(async () => (await fetch('/api/consumer/toki-coupon-test',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'redeem',id:'vip15',customer:'alex'}),
    })).status);
    assert.equal(second,409);
    const freshContext=await browser.newContext();
    const fresh=await freshContext.newPage();
    await fresh.goto(wallet+walletPath);
    await fresh.getByText('Sync the sample directory in Brand Hub to see rewards.').waitFor();
    assert.equal(await fresh.getByText('SAMPLE-VIP15-ALEX').count(),0);
    await freshContext.close();
    await account.selectOption('guest');
    await page.getByText('Sign in as a sample customer to redeem.').waitFor();
    assert.equal(await page.getByText('SAMPLE-VIP15-ALEX').count(),0);
    await account.selectOption('sam');
    await page.locator('.member-total').getByText('60',{exact:true}).waitFor();
    assert.equal(await page.getByText('SAMPLE-VIP15-ALEX').count(),0);
    for (const elapsed of [hubDirect,hubReopen,walletDirect,walletSwitch]) assert.ok(elapsed>=0&&elapsed<1000,String(elapsed));
    console.log('Toki samples visible in Brand Hub (reload/direct return) and wallet (direct/sidebar), ms:', [hubDirect,hubReopen].map(Math.round).join('/'), [walletDirect,walletSwitch].map(Math.round).join('/'));
  } finally { await browser.close(); }
});
