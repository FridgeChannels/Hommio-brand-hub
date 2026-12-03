const assert = require('node:assert/strict');
const {test} = require('node:test');
const {chromium} = require('playwright');
const origin = process.env.HUB_LIVE_ORIGIN || 'http://127.0.0.1:4180';
const painted = locator => locator.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())))));

test('merchant publishes a Toki rate, reads a member tier and checks a rejected key',async()=>{
  const browser=await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    const page=await browser.newPage();
    page.setDefaultTimeout(4000);
    let points=9;
    await page.route('**/api/auth/me?*',route=>route.fulfill({json:{customer:{nickname:'QA brand'},authUser:{email:'qa@example.test'},access:{canWriteConfig:true}}}));
    await page.route('**/api/admin/points?**',async route=>{
      if(route.request().method()==='POST'){
        const data=route.request().postDataJSON();
        assert.equal(data.action,'publish-toki');
        assert.deepEqual(data.thresholds,[]);
        assert.equal(data.actions[0].points,12);
        points=data.actions[0].points;
      }
      await route.fulfill({json:{channel:'dtc',available:true,balanceSource:'toki',tokiConnected:true,shopifyConnected:true,coupons:[],
        actions:[{key:'open_card',label:'Open card',enabled:true,points,writable:true,maxCompletionsPerDay:null}]}});
    });
    await page.route('**/api/admin/integration-status?**',route=>route.fulfill({json:{
      providers:{shopify:{status:'connected'},toki:{status:'connected'}},observedTiers:['Tea VIP']
    }}));
    await page.route('**/api/admin/connections',route=>route.fulfill({json:route.request().method()==='GET'?
      {toki:{connected:true}}:{connected:true,health:'key_rejected'}}));
    await page.goto(origin+'/brand/resources/points?channel=dtc',{waitUntil:'domcontentloaded'});
    const rate=page.getByLabel('Points for Open card',{exact:true});
    await rate.waitFor();
    assert.equal(await rate.inputValue(),'9');
    const direct=await painted(rate);
    await rate.fill('12');
    await page.getByRole('button',{name:'Save Changes',exact:true}).click();
    await page.getByRole('button',{name:'Publish changes',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('#res-value-open_card')?.value==='12'&&!document.querySelector('[role="dialog"]'));
    await page.goto(origin+'/brand/resources/membership?channel=dtc',{waitUntil:'domcontentloaded'});
    await page.getByText('Tea VIP',{exact:true}).waitFor();
    const link=page.getByRole('link',{name:'Points',exact:true}).first();
    await link.evaluate(el=>el.addEventListener('click',e=>{window.pointsClick=e.timeStamp},{once:true}));
    await link.click();
    await rate.waitFor();
    assert.equal(await rate.inputValue(),'12');
    const via=await painted(rate)-await page.evaluate(()=>window.pointsClick);
    assert.ok(direct<1000 && via>=0 && via<1000,'Points display '+direct+' / '+via+' ms');
    await page.goto(origin+'/brand/settings/integrations/toki?channel=dtc');
    await page.getByRole('button',{name:'Check saved key',exact:true}).click();
    await page.getByText(/Toki rejected the saved key/).waitFor();
    console.log('Brand Hub Toki rate visible (fixture): '+Math.round(direct)+' ms direct / '+Math.round(via)+' ms via navigation');
  } finally {await browser.close();}
});

test('merchant reads a priced Toki directory and refreshes the saved price',async()=>{
  const browser=await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    const page=await browser.newPage();
    page.setDefaultTimeout(3500);
    let price=120.5;
    const catalog=()=>({entries:[{id:'tea',title:'Tea club coupon',points:price,segment:'tea-vip'}],
      walletPublished:true,syncedAt:'2026-12-03T10:15:00Z'});
    await page.route('**/api/admin/coupons?**',route=>route.fulfill({json:{
      channel:'dtc',source:'toki',canSync:true,coupons:[],tokiCatalog:catalog(),
    }}));
    await page.route('**/api/admin/coupons/toki-sync?**',route=>{
      assert.equal(route.request().method(),'POST');
      price=100;
      return route.fulfill({json:catalog()});
    });
    await page.goto(origin+'/brand/resources/rewards?channel=dtc',{waitUntil:'domcontentloaded'});
    const coupon=page.getByRole('cell',{name:'Tea club coupon',exact:true});
    await coupon.waitFor();
    const direct=await painted(coupon);
    await page.getByRole('cell',{name:'120.5 pts'}).waitFor();
    await page.getByRole('button',{name:'Sync from Toki',exact:true}).click();
    await page.getByRole('cell',{name:'100 pts',exact:true}).waitFor();
    await page.reload();
    await page.getByRole('cell',{name:'100 pts',exact:true}).waitFor();
    assert.ok(direct<1000,String(direct));
    console.log('Brand Hub priced Toki directory visible (fixture): '+Math.round(direct)+' ms direct');
  } finally {await browser.close();}
});
