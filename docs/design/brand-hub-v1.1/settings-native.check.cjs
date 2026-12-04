const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { revealAction } = require('./action-menu-test.cjs');

const origin = process.env.HUB_LIVE_ORIGIN || 'http://127.0.0.1:8081';
const settings = '/brand/settings/';
const cases = [
  ['integrations/shopify?channel=dtc', 'Connect Shopify'],
  ['integrations/klaviyo?channel=dtc', 'Connect Klaviyo'],
  ['integrations/toki?channel=dtc', 'Activate Toki points'],
  ['integrations/amazon?channel=amazon', 'Save Amazon setup'],
  ['identity?channel=dtc', 'Extract website colors'],
  ['account?channel=dtc', 'Log out'],
];

async function run() {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(5000);
    let canWrite = true;
    let canSaveIdentity = true;
    let rejectIdentitySave = false;
    let savedIdentity = {
      brandName:'Existing brand title',website:'https://existing.example.test',brandLogo:'',primaryColor:'#112233',secondaryColor:'#B0C0D0'
    };
    const actions = [];
    await page.route('**/api/auth/me?*', route => route.fulfill({ json: {
      customer: { nickname: 'Acceptance brand' }, authUser: { email: 'qa@example.test' },
      access: { canWriteConfig: canWrite, canWriteBrandInfo: canWrite },
    } }));
    await page.route('**/api/admin/integration-status?*', route => route.fulfill({ json: {
      channel: new URL(route.request().url()).searchParams.get('channel'), providers: {},
    } }));
    const config={ shopifyOAuthAppConfigured: true, shopifyStoreSelectionConfigured: true, shopify: null, klaviyo: { oauthAppConfigured: true } };
    await page.route('**/api/brand-config*', route => {
      const req=route.request();
      const body=req.postDataJSON();
      actions.push([req.method(),'/api/brand-config', body]);
      if(req.method()==='PUT')config.shopify={...config.shopify,shopDomain:body.shopify.shopDomain,
        shopifyCustomerAccountClientId:body.shopify.shopifyCustomerAccountClientId};
      return route.fulfill({ json: config });
    });
    await page.route('**/api/admin/connections', route => {
      const req=route.request();
      actions.push([req.method(),'/api/admin/connections', req.postDataJSON()]);
      return route.fulfill({ json: { toki: { connected: false, error: req.method()==='POST'?'Toki rejected this test key.':null } } });
    });
    await page.route('**/api/reorder/amazon-setup', route => {
      const req=route.request();
      actions.push([req.method(),'/api/reorder/amazon-setup', req.postDataJSON()]);
      return route.fulfill({ json: { settings: null, sellingAccounts: [] } });
    });
    for (const provider of ['shopify','klaviyo']) await page.route('**/api/'+provider+'/oauth/start', route => {
      const req=route.request();
      actions.push([req.method(),'/api/'+provider+'/oauth/start', req.postDataJSON()]);
      return route.fulfill({ status:400, json:{error:'OAuth test challenge.'} });
    });
    await page.route('**/api/brand-colors', route => {
      actions.push([route.request().method(),'/api/brand-colors',route.request().postDataJSON()]);
      return route.fulfill({json:{colors:{primary:'#123456',accent:'#654321'}}});
    });
    await page.route('**/api/config?view=brand-hub', route => route.fulfill({json:{brand:canSaveIdentity?savedIdentity:null}}));
    await page.route('**/api/brand', route => {
      const body=route.request().postDataJSON();
      actions.push([route.request().method(),'/api/brand',body]);
      if(rejectIdentitySave)return route.fulfill({status:400,json:{error:'Identity save failed. Try again.'}});
      savedIdentity={brandName:body.brandName,website:body.brandWebsite,brandLogo:body.brandLogo,
        primaryColor:body.primaryColor,secondaryColor:body.secondaryColor};
      return route.fulfill({json:{updatedCount:2}});
    });
    await page.route('**/api/auth/logout', route => {
      actions.push([route.request().method(),'/api/auth/logout']);
      return route.fulfill({json:{ok:true}});
    });
    for (const [path, action] of cases) {
      await page.goto(origin + settings + path);
      const main = page.locator('main');
      assert.equal(await main.locator('a[href*="/brand-config"],a[href*="/brand-collect"],a[href*="/reorder/settings"],a[href*="/segment-config"]').count(), 0, path);
      await revealAction(main, 'button', action);
    }
    const click=async name=>(await revealAction(page,'button',name)).click();
    const fill=(name,value)=>page.getByLabel(name,{exact:true}).fill(value);
    const go=path=>page.goto(origin+settings+path);
    await go('integrations/shopify?channel=dtc');
    assert.equal(await page.getByLabel('Shopify store',{exact:true}).count(),0);
    await click('Connect Shopify');
    await page.getByText('OAuth test challenge.',{exact:true}).waitFor();
    assert.deepEqual(actions.at(-1),['POST','/api/shopify/oauth/start',{returnTo:'/brand/settings/integrations/shopify?channel=dtc'}]);
    assert.equal(actions.some(([method,path])=>method==='PUT'&&path==='/api/brand-config'),false);
    config.shopify={shopDomain:'qa-shop.myshopify.com',status:'active',hasAccessToken:true};
    await go('integrations/shopify?channel=dtc');
    assert.equal(await page.getByLabel('Shopify store',{exact:true}).evaluate(input=>input.readOnly),true);
    await fill('Customer Account Client ID','27d04da4-6130-4cd7-b507-238cf5473f6c');
    await fill('Customer Account Client Secret','fixture-only');
    await click('Save Customer Account credentials');
    await page.getByText('Customer Account credentials saved.',{exact:true}).waitFor();
    assert.equal(actions.at(-1)[2].shopify.shopifyCustomerAccountClientSecret,'fixture-only');
    assert.equal(actions.at(-1)[2].shopify.shopDomain,'qa-shop.myshopify.com');
    assert.equal('couponModes' in actions.at(-1)[2],false);
    await go('integrations/klaviyo?channel=dtc&klaviyo_oauth=denied');
    await page.getByText('Authorization was declined. You can try again.',{exact:true}).waitFor();
    await click('Connect Klaviyo');
    await page.getByText('OAuth test challenge.',{exact:true}).waitFor();
    assert.deepEqual(actions.at(-1),['POST','/api/klaviyo/oauth/start',{returnTo:'/brand/settings/integrations/klaviyo?channel=dtc&klaviyo_oauth=denied'}]);
    await go('integrations/toki?channel=dtc');
    await fill('Toki API key','fixture-key');
    await click('Activate Toki points');
    await page.getByText('Toki rejected this test key.',{exact:true}).waitFor();
    assert.deepEqual(actions.at(-1),['POST','/api/admin/connections',{action:'connect-toki',apiKey:'fixture-key'}]);
    await go('integrations/amazon?channel=amazon');
    await fill('Brand display name','Acceptance brand');
    await fill('Brand logo URL','https://example.test/mark.webp');
    await fill('Label','Acceptance US');
    await fill('Seller ID','F1234TEST');
    await fill('Storefront URL','https://www.amazon.com/s?me=F1234TEST');
    await click('Add selling account');
    assert.equal(await page.getByRole('group',{name:'Selling account 2',exact:true}).count(),1);
    await page.getByRole('group',{name:'Selling account 2',exact:true}).getByRole('button',{name:'Remove unsaved account'}).click();
    await click('Save Amazon setup');
    await page.getByText('Amazon setup saved.',{exact:true}).waitFor();
    const amazon = actions.find(([method,path])=>method==='PUT'&&path==='/api/reorder/amazon-setup')[2];
    assert.equal(amazon.sellingAccounts[0].sellerId,'F1234TEST');
    await page.setViewportSize({width:809,height:749});
    await go('identity?channel=amazon');
    const brandName=page.getByRole('textbox',{name:'Brand name',exact:true});
    const saveIdentity=page.getByRole('button',{name:'Save brand identity',exact:true});
    const pageHeading=page.locator('main > header.page-head');
    assert.equal(await brandName.inputValue(),'Existing brand title');
    assert.equal(await saveIdentity.count(),1);
    assert.equal(await pageHeading.getByRole('button',{name:'Save brand identity',exact:true}).isVisible(),true,
      'The only save action belongs to the page heading');
    const saveBounds=await saveIdentity.boundingBox();
    const titleBounds=await pageHeading.getByRole('heading',{name:'Brand identity',exact:true}).boundingBox();
    assert.ok(saveBounds.x>titleBounds.x+titleBounds.width && saveBounds.y+saveBounds.height<749,
      'Save is to the right of the title in the first viewport');
    assert.equal(await page.locator('.in-identity').getByRole('button',{name:'Extract website colors',exact:true}).isVisible(),true);
    await fill('Website URL','https://example.test');
    await click('Extract website colors');
    await page.getByText('Website colors applied.',{exact:true}).waitFor();
    assert.equal(await page.getByRole('textbox',{name:'Primary color',exact:true}).inputValue(),'#123456');
    assert.equal(await page.getByRole('textbox',{name:'Secondary color',exact:true}).inputValue(),'#654321');
    const primary=page.getByRole('textbox',{name:'Primary color',exact:true});
    await primary.fill('invalid');
    const requestCount=actions.length;
    await saveIdentity.click();
    assert.equal(await primary.evaluate(input=>input===document.activeElement),true);
    assert.equal(actions.length,requestCount);
    await primary.fill('#123456');
    rejectIdentitySave=true;
    await saveIdentity.click();
    await page.getByText('Identity save failed. Try again.',{exact:true}).waitFor();
    assert.equal(await primary.inputValue(),'#123456');
    rejectIdentitySave=false;
    await saveIdentity.click();
    await page.getByText('Brand identity saved to 2 cards.',{exact:true}).waitFor();
    assert.deepEqual(actions.at(-1),['POST','/api/brand',{
      brandName:'Existing brand title',brandWebsite:'https://example.test',brandLogo:'',primaryColor:'#123456',secondaryColor:'#654321'
    }]);
    await page.reload();
    assert.equal(await primary.inputValue(),'#123456');
    await go('identity?channel=amazon&setup=1');
    await pageHeading.getByRole('button',{name:'Save brand identity',exact:true}).waitFor();
    assert.equal(await pageHeading.getByRole('link',{name:'Back to dashboard',exact:true}).isVisible(),true);
    await page.setViewportSize({width:1440,height:900});
    canSaveIdentity=false;
    await go('identity?channel=dtc');
    const unavailableNotice=page.getByText('This brand has no card that can receive these settings. Changes stay in this preview.',{exact:true});
    await unavailableNotice.waitFor();
    assert.equal(await pageHeading.getByRole('button',{name:'Save brand identity',exact:true}).isVisible(),true);
    assert.equal(await saveIdentity.isDisabled(),true);
    assert.equal(await saveIdentity.getAttribute('aria-describedby'),await unavailableNotice.getAttribute('id'));
    assert.ok((await unavailableNotice.boundingBox()).y<(await page.locator('.in-identity').boundingBox()).y);
    await go('account?channel=dtc');
    await click('Log out');
    await page.waitForURL(url=>url.pathname==='/login'&&url.searchParams.get('next')==='/brand/settings/account?channel=dtc');
    assert.deepEqual(actions.at(-1),['POST','/api/auth/logout']);

    canWrite=false;
    actions.length=0;
    await go('identity?channel=dtc');
    await page.getByText('Brand identity is read only for this account.',{exact:true}).waitFor();
    assert.equal(await saveIdentity.count(),0);
    for(const path of ['integrations/shopify?channel=dtc','integrations/toki?channel=dtc','integrations/amazon?channel=amazon']){
      await go(path);
      await page.getByText('Configuration is read only for this account.',{exact:true}).first().waitFor();
    }
    assert.deepEqual(actions,[],'read-only accounts cannot load the example brand configuration');
    console.log('Six Settings routes, authorization, seller save, extraction, logout and read-only cases passed.');
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
