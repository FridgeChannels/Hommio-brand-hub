const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const origin = process.env.HUB_LIVE_ORIGIN || 'http://127.0.0.1:8081';
const settings = '/brand/settings/';
const cases = [
  ['integrations/shopify?channel=dtc', 'Connect Shopify'],
  ['integrations/klaviyo?channel=dtc', 'Connect Klaviyo'],
  ['integrations/toki?channel=dtc', 'Check connection'],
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
    const actions = [];
    await page.route('**/api/auth/me?*', route => route.fulfill({ json: {
      customer: { nickname: 'Acceptance brand' }, authUser: { email: 'qa@example.test' },
      access: { canWriteConfig: canWrite, canWriteBrandInfo: canWrite },
    } }));
    await page.route('**/api/admin/integration-status?*', route => route.fulfill({ json: {
      channel: new URL(route.request().url()).searchParams.get('channel'), providers: {},
    } }));
    const config={ shopifyOAuthAppConfigured: true, shopify: null, klaviyo: { oauthAppConfigured: true } };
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
    await page.route('**/api/config?view=brand-hub', route => route.fulfill({json:{brand:canSaveIdentity?{
      brandName:'Existing brand title',website:'https://existing.example.test',brandLogo:'',primaryColor:'#112233',secondaryColor:'#B0C0D0'
    }:null}}));
    await page.route('**/api/brand', route => {
      actions.push([route.request().method(),'/api/brand',route.request().postDataJSON()]);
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
      await main.getByRole('button', { name: action, exact: true }).waitFor();
    }
    const click=name=>page.getByRole('button',{name,exact:true}).click();
    const fill=(name,value)=>page.getByLabel(name,{exact:true}).fill(value);
    const go=path=>page.goto(origin+settings+path);
    await go('integrations/shopify?channel=dtc');
    await fill('Shopify URL','qa-shop.myshopify.com');
    await click('Connect Shopify');
    await page.getByText('OAuth test challenge.',{exact:true}).waitFor();
    assert.deepEqual(actions.at(-1),['POST','/api/shopify/oauth/start',{shop:'qa-shop.myshopify.com',returnTo:'/brand/settings/integrations/shopify'}]);
    await fill('Shopify URL','unsaved-different-shop.myshopify.com');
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
    assert.deepEqual(actions.at(-1),['POST','/api/klaviyo/oauth/start',{returnTo:'/brand/settings/integrations/klaviyo'}]);
    await go('integrations/toki?channel=dtc');
    await fill('Toki API key','fixture-key');
    await click('Check connection');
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
    await go('identity?channel=dtc');
    assert.equal(await page.getByRole('textbox',{name:'Brand name',exact:true}).inputValue(),'Existing brand title');
    await fill('Website URL','https://example.test');
    await click('Extract website colors');
    await page.getByText('Website colors applied.',{exact:true}).waitFor();
    assert.equal(await page.getByRole('textbox',{name:'Primary color',exact:true}).inputValue(),'#123456');
    assert.equal(await page.getByRole('textbox',{name:'Secondary color',exact:true}).inputValue(),'#654321');
    await click('Save brand identity');
    await page.getByText('Brand identity saved to 2 cards.',{exact:true}).waitFor();
    assert.deepEqual(actions.at(-1),['POST','/api/brand',{
      brandName:'Existing brand title',brandWebsite:'https://example.test',brandLogo:'',primaryColor:'#123456',secondaryColor:'#654321'
    }]);
    canSaveIdentity=false;
    await go('identity?channel=dtc');
    await page.getByText('This brand has no card that can receive these settings. Changes stay in this preview.',{exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Save brand identity',exact:true}).count(),0);
    await go('account?channel=dtc');
    await click('Log out');
    await page.waitForURL(url=>url.pathname==='/login'&&url.searchParams.get('next')==='/brand/settings/account?channel=dtc');
    assert.deepEqual(actions.at(-1),['POST','/api/auth/logout']);

    canWrite=false;
    actions.length=0;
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
