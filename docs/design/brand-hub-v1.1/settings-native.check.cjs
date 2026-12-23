const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { revealAction } = require('./action-menu-test.cjs');

const origin = process.env.HUB_LIVE_ORIGIN || 'http://127.0.0.1:8081';
const settings = '/brand/settings/';
const cases = [
  ['integrations/shopify?channel=dtc', 'Connect Shopify'],
  ['integrations/klaviyo?channel=dtc', 'Connect Klaviyo'],
  ['integrations/toki?channel=dtc', 'Connect Toki'],
  ['integrations/amazon?channel=amazon', 'Save Amazon setup'],
  ['identity?channel=dtc', 'Open preview'],
  ['account?channel=dtc', 'Log out'],
];

async function run() {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(5000);
    // This suite supplies both the account and business fixtures in the browser.
    const shell = readFileSync(join(__dirname,'index.html'),'utf8')
      .replace('<head>','<head><base href="/brand-ui-assets/">');
    await page.route(url => url.origin === origin && url.pathname.startsWith('/brand/'), route =>
      route.request().resourceType() === 'document' ? route.fulfill({contentType:'text/html',body:shell}) : route.continue());
    let canWrite = true;
    let tokiConnected=false;
    let canSaveIdentity = true;
    let rejectIdentitySave = false, settingsUnavailable = false;
    let savedIdentity = {
      brandName:'Existing brand title',website:'https://existing.example.test',brandLogo:'',primaryColor:'#112233',secondaryColor:'#B0C0D0'
    };
    const actions = [];
    await page.route('**/api/auth/me?*', route => route.fulfill({ json: {
      customer: { nickname: 'Acceptance brand' }, authUser: { email: 'qa@example.test' },
      access: { canWriteConfig: canWrite, canWriteBrandInfo: canWrite },
    } }));
    await page.route('**/api/admin/integration-status?*', route => {
      const query = new URL(route.request().url()).searchParams;
      const providers = !canWrite && query.get('provider') === 'shopify'
        ? {shopify:{shop:'qa-shop.myshopify.com',status:query.get('view') === 'shop' ? 'unknown' : 'connected'}} : {};
      return route.fulfill({json:{channel:query.get('channel'),providers}});
    });
    const callbackUrl='https://example.test/shopify/customer/callback';
    const registeredUrl='https://cards.example.test/shopify/customer/callback';
    const config={ legacyCustomerCallbackUrl:callbackUrl, consumerCustomerCallbackUrl:registeredUrl, shopifyOAuthAppConfigured:true, shopifyStoreSelectionConfigured:true, shopify:null, klaviyo:{oauthAppConfigured:true} };
    await page.route('**/api/admin/storefront?view=verified-domains',route=>route.fulfill({json:{
      domains:config.shopify?.shopDomain ? [config.shopify.shopDomain] : [],
      connected:Boolean(config.shopify?.shopDomain),canVerify:canWrite && Boolean(config.shopify?.shopDomain),
    }}));
    await page.route('**/api/brand-config*', route => {
      const req=route.request();
      const body=req.postDataJSON();
      actions.push([req.method(),'/api/brand-config', body]);
      if(settingsUnavailable)return route.fulfill({status:503,json:{error:'Could not load provider settings.'}});
      if(req.method()==='PUT')config.shopify={...config.shopify,shopDomain:body.shopify.shopDomain,
        shopifyCustomerAccountClientId:body.shopify.shopifyCustomerAccountClientId};
      return route.fulfill({ json: config });
    });
    await page.route('**/api/brand-config/customer-sign-in',route=>{
      const body=route.request().postDataJSON();
      actions.push(['PUT','/api/brand-config/customer-sign-in',body]);
      config.shopify.shopifyCustomerAccountClientId=body.clientId;
      config.shopify.hasShopifyCustomerAccountClientSecret=true;
      config.shopify.customerSignIn={clientType:body.clientType,revision:'v2',status:'Verification required'};
      return route.fulfill({json:{saved:true}});
    });
    await page.route('**/api/toki/settings', route=>route.fulfill({json:{connected:tokiConnected,usesOAuth:false,callbackUrl:'https://brandhub.hommio.ai/api/toki/oauth/callback'}}));
    await page.route('**/api/admin/connections', route => {
      const req=route.request();
      const body=req.postDataJSON();
      actions.push([req.method(),'/api/admin/connections',body]);
      if(body?.action==='check-toki')return route.fulfill({json:{health:'available',rewardCount:2}});
      if(body?.apiKey==='accepted-fixture')tokiConnected=true;
      return route.fulfill({json:{toki:{connected:tokiConnected,error:body&&!tokiConnected?'Toki rejected this test key.':null}}});
    });
    await page.route('**/api/reorder/amazon-setup', route => {
      const req=route.request();
      actions.push([req.method(),'/api/reorder/amazon-setup', req.postDataJSON()]);
      return route.fulfill({ json: { settings: null, sellingAccounts: [], brandName: savedIdentity.brandName } });
    });
    await page.route('**/api/upload-image', route => {
      assert.equal(route.request().postDataJSON().folder,'brand-logos');
      return route.fulfill({json:{url:'https://example.test/uploaded-mark.webp'}});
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
    await page.route('**/api/brand/identity', route => {
      if(route.request().method()==='GET')return route.fulfill({json:{brand:canSaveIdentity?savedIdentity:null}});
      const body=route.request().postDataJSON();
      actions.push([route.request().method(),'/api/brand',body]);
      if(rejectIdentitySave)return route.fulfill({status:400,json:{error:'Identity save failed. Try again.'}});
      savedIdentity={brandName:body.brandName,brandLogo:body.brandLogo,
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
    config.shopify={shopDomain:'qa-shop.myshopify.com',hasAccessToken:true,status:'active',
      shopName:'Acceptance shop',maskedShopEmail:'s***p@example.test'};
    config.klaviyo={oauthAppConfigured:true,hasOAuthToken:true,tokenExpired:true,
      accountName:'Acceptance list',maskedAccountEmail:'l***t@example.test'};
    const beforeKlaviyo=actions.length;
    await page.goto(origin + settings + 'integrations/klaviyo?channel=dtc');
    const klaviyoSection=page.locator('main section').filter({has:page.getByRole('heading',{name:'Klaviyo OAuth',exact:true})});
    assert.deepEqual(await klaviyoSection.locator('li code').allTextContents(),['accounts:read','profiles:read','segments:read']);
    const expired=klaviyoSection.getByText('Token expired',{exact:true});
    await expired.waitFor();
    assert.deepEqual(actions.slice(beforeKlaviyo),[['GET','/api/brand-config',null]]);
    assert.equal(await klaviyoSection.getByText('Acceptance list',{exact:true}).isVisible(),true);
    assert.equal(await klaviyoSection.getByText('l***t@example.test',{exact:true}).isVisible(),true);
    await page.getByRole('button',{name:'Disconnect Klaviyo',exact:true}).click();
    await page.getByRole('dialog',{name:'Disconnect Klaviyo',exact:true}).getByRole('button',{name:'Cancel'}).click();
    assert.equal(await page.locator('main a[href*="/brand/resources/segments"]').count(),0,
      'Klaviyo settings omits the segment coupon shortcut');
    config.klaviyo={oauthAppConfigured:true};
    for(const [width,zoom] of [[809,1],[1440,1],[1920,1],[1150,1.5]]){
      await page.setViewportSize({width,height:900});
      await page.goto(origin + settings + 'integrations/shopify?channel=dtc');
      await page.evaluate(value=>{document.body.style.zoom=value;},zoom);
      const editor=page.locator('[data-native-setting="shopify"]');
      const disconnect=editor.getByRole('button',{name:'Disconnect Shopify',exact:true});
      const shopUrl=editor.locator('dd[data-shop-domain]');
      await disconnect.waitFor();
      assert.equal(await shopUrl.innerText(),'qa-shop.myshopify.com');
      await editor.getByText('Shopify system domain',{exact:true}).waitFor();
      const steps=page.locator('main h2');
      assert.deepEqual((await steps.allTextContents()).slice(0,3),['Step 1 Authorization','Step 2 Customer Account API','DTC tracking']);
      await editor.getByText('Authorized',{exact:true}).waitFor();
      await editor.getByText('Acceptance shop',{exact:true}).waitFor();
      await editor.getByText('s***p@example.test',{exact:true}).waitFor();
      assert.equal(await disconnect.evaluate(el=>getComputedStyle(el,'::before').backgroundImage),
        'url("'+origin+'/brand-ui-assets/shopify-logo.png")');
      const inputBounds=await shopUrl.boundingBox();
      const buttonBounds=await disconnect.boundingBox();
      assert.ok(Math.abs(buttonBounds.x+buttonBounds.width-inputBounds.x-inputBounds.width)<1 && buttonBounds.width<inputBounds.width-16,
        `${width}px at ${zoom*100}%: Disconnect Shopify should fit its label and align with the right edge (${buttonBounds.width}px button, ${inputBounds.width}px field)`);
      const save=page.getByRole('button',{name:'Save Customer Account credentials',exact:true});
      const clientId=page.getByRole('textbox',{name:'Customer Account Client ID',exact:true});
      await save.waitFor();
      assert.ok((await save.boundingBox()).width<(await clientId.boundingBox()).width);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      console.log(`Shopify ${width}px / ${zoom*100}%: button ${Math.round(buttonBounds.width)}px, field ${Math.round(inputBounds.width)}px`);
    }
    const disconnect=page.locator('[data-native-setting="shopify"]').getByRole('button',{name:'Disconnect Shopify',exact:true});
    await disconnect.click();
    const confirmation=page.getByRole('dialog',{name:'Disconnect Shopify',exact:true});
    await confirmation.getByRole('button',{name:'Cancel',exact:true}).click();
    await confirmation.waitFor({state:'hidden'});
    assert.equal(await disconnect.isVisible(),true);
    assert.ok(!actions.some(([method,path])=>method==='POST'&&path.endsWith('/disconnect')));
    assert.equal(await disconnect.evaluate(el=>el===document.activeElement),true);
    await page.context().grantPermissions(['clipboard-read','clipboard-write'],{origin});
    const callback=page.getByRole('textbox',{name:'Older card callback URL',exact:true});
    assert.equal(await callback.inputValue(),callbackUrl);
    assert.equal(await callback.getAttribute('readonly'),'');
    const registered=page.getByRole('textbox',{name:'Registered magnet callback URL',exact:true});
    assert.equal(await registered.inputValue(),registeredUrl);
    const copyLegacy=page.getByRole('button',{name:'Copy older card callback URL',exact:true});
    assert.equal(await copyLegacy.innerText(),'Copy');
    assert.ok(Math.abs((await callback.boundingBox()).y-(await copyLegacy.boundingBox()).y)<1);
    await page.getByRole('button',{name:'Copy older card callback URL',exact:true}).click();
    await page.getByRole('status').getByText('Callback copied.',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),callbackUrl);
    config.shopify=null;
    await page.setViewportSize({width:390,height:844});

    const click=async name=>(await revealAction(page,'button',name)).click();
    const fill=(name,value)=>page.getByLabel(name,{exact:true}).fill(value);
    const go=path=>page.goto(origin+settings+path);
    await go('integrations/shopify?channel=dtc');
    assert.equal(await page.getByText('Shopify system domain',{exact:true}).count(),0);
    await click('Connect Shopify');
    await page.getByText('OAuth test challenge.',{exact:true}).waitFor();
    assert.deepEqual(actions.at(-1),['POST','/api/shopify/oauth/start',{returnTo:new URL(page.url()).pathname+new URL(page.url()).search}]);
    assert.equal(actions.some(([method,path])=>method==='PUT'&&path==='/api/brand-config'),false);
    config.shopify={shopDomain:'qa-shop.myshopify.com',status:'active',hasAccessToken:true,customerSignIn:{status:'Not configured',revision:'v1',clientType:'public'}};
    await go('integrations/shopify?channel=dtc');
    await page.getByText('Shopify system domain',{exact:true}).waitFor();
    assert.equal(await page.locator('dd[data-shop-domain]').evaluate(el=>el.isContentEditable),false);
    assert.equal(await page.locator('.in-shop-url-domains input').count(),0);
    await fill('Customer Account Client ID','27d04da4-6130-4cd7-b507-238cf5473f6c');
    await page.locator('[name=clientType]').selectOption('confidential');
    await fill('Customer Account Client Secret','fixture-only');
    await click('Save Customer Account credentials');
    await page.getByText('Customer Account credentials saved.',{exact:true}).waitFor();
    const updated=actions.findLast(([method,path])=>method==='PUT'&&path==='/api/brand-config/customer-sign-in')[2];
    assert.equal(updated.clientSecret,'fixture-only');
    assert.equal(updated.shopDomain,'qa-shop.myshopify.com');
    assert.equal(updated.clientType,'confidential');
    assert.equal('couponModes' in updated,false);
    settingsUnavailable=true;
    await go('integrations/klaviyo?channel=dtc&klaviyo_oauth=denied');
    const klaviyo=page.locator('[data-native-setting=klaviyo]');
    await klaviyo.getByRole('alert').getByText('Couldn’t load Klaviyo settings. Try again.',{exact:true}).waitFor();
    settingsUnavailable=false;
    await klaviyo.getByRole('button',{name:'Try again',exact:true}).click();
    await klaviyo.locator('.res-error[role="alert"]').getByText('Authorization was declined. You can try again.',{exact:true}).waitFor();
    await click('Connect Klaviyo');
    await page.getByText('OAuth test challenge.',{exact:true}).waitFor();
    assert.deepEqual(actions.at(-1),['POST','/api/klaviyo/oauth/start',{returnTo:new URL(page.url()).pathname+new URL(page.url()).search}]);
    await go('integrations/toki?channel=dtc');
    await page.locator('summary').filter({hasText:'Existing merchant key'}).click();
    await fill('Toki API key','fixture-key');
    await click('Activate Toki points');
    await page.locator('.res-error[role="alert"]').getByText('Toki rejected this test key.',{exact:true}).waitFor();
    assert.equal(await page.getByLabel('Toki API key',{exact:true}).inputValue(),'fixture-key');
    assert.deepEqual(actions.at(-1),['POST','/api/admin/connections',{action:'connect-toki',apiKey:'fixture-key'}]);
    await fill('Toki API key','accepted-fixture');
    await click('Activate Toki points');
    await click('Check saved key');
    await page.getByRole('status').getByText('Toki verified this shop and found 2 redemption options.',{exact:true}).waitFor();
    assert.equal(await page.getByLabel('Replacement Toki API key').getAttribute('type'),'password');
    await page.setViewportSize({width:809,height:749});
    await go('integrations/amazon?channel=amazon');
    assert.equal(await page.getByLabel('Brand display name').inputValue(),'Existing brand title');
    assert.equal(await page.getByLabel('Brand display name').getAttribute('readonly'),'');
    await page.getByLabel('Upload brand logo').setInputFiles({name:'fixture.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg/>')});
    await page.locator('.res-error[role="alert"]').getByText('Choose a PNG, JPEG or WebP file under 800 KB.',{exact:true}).waitFor();
    await page.getByLabel('Upload brand logo').setInputFiles({name:'fixture.webp',mimeType:'image/webp',buffer:Buffer.from('test fixture')});
    await page.getByRole('status').getByText('Logo uploaded. Save Amazon setup to use it.',{exact:true}).waitFor();
    assert.equal(await page.getByLabel('Brand logo URL').inputValue(),'https://example.test/uploaded-mark.webp');
    await page.getByRole('checkbox',{name:'Amazon Attribution ready'}).check();
    await page.getByRole('checkbox',{name:'Brand referral bonus ready'}).check();
    await fill('Label','Acceptance US');
    await fill('Seller ID','F1234TEST');
    await fill('Storefront URL','https://www.amazon.com/s?me=F1234TEST');
    await click('Add selling account');
    assert.equal(await page.getByRole('group',{name:'Selling account 2',exact:true}).count(),1);
    const sellingAccount=page.getByRole('group',{name:'Selling account 2',exact:true});
    const remove=sellingAccount.getByRole('button',{name:'Remove unsaved account'});
    const removeBounds=await remove.boundingBox(), sellerLabel=await sellingAccount.getByLabel('Label').boundingBox();
    assert.ok(Math.abs(removeBounds.x-sellerLabel.x)<1 && removeBounds.width<sellerLabel.width-16,
      `Amazon remove button ${removeBounds.width}px should fit its label alongside the ${sellerLabel.width}px field`);
    console.log(`Amazon 809px: remove button ${Math.round(removeBounds.width)}px, field ${Math.round(sellerLabel.width)}px`);
    await remove.click();
    await click('Save Amazon setup');
    await page.getByText('Amazon setup saved.',{exact:true}).waitFor();
    const amazon = actions.find(([method,path])=>method==='PUT'&&path==='/api/reorder/amazon-setup')[2];
    assert.equal(Object.hasOwn(amazon,'brandDisplayName'),false);
    assert.equal(amazon.sellingAccounts[0].sellerId,'F1234TEST');
    assert.equal(amazon.attributionReady,true);
    assert.equal(amazon.brbReady,true);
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
    assert.equal(await page.getByRole('button',{name:'Extract website colors',exact:true}).count(),0);
    assert.equal(await page.getByLabel('Official Website',{exact:true}).count(),0);
    await page.getByRole('textbox',{name:'Secondary color',exact:true}).fill('#654321');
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
    await page.getByText('Brand identity saved.',{exact:true}).waitFor();
    assert.deepEqual(actions.at(-1),['POST','/api/brand',{
      brandName:'Existing brand title',brandLogo:'',brandWordmarkUrl:'',primaryColor:'#123456',secondaryColor:'#654321'
    }]);
    assert.equal(actions.some(([,path])=>path==='/api/brand-colors'),false);
    await page.reload();
    assert.equal(await primary.inputValue(),'#123456');
    await go('identity?channel=amazon&setup=1');
    await pageHeading.getByRole('button',{name:'Save brand identity',exact:true}).waitFor();
    const dashboardReturn=await pageHeading.getByRole('link',{name:'Back to dashboard',exact:true}).boundingBox();
    const identityTitle=await pageHeading.getByRole('heading',{name:'Brand identity',exact:true}).boundingBox();
    const identitySave=await saveIdentity.boundingBox();
    assert.ok(dashboardReturn.x+dashboardReturn.width<identityTitle.x&&identityTitle.x+identityTitle.width<identitySave.x,
      'The dashboard return and save actions flank the title');
    await page.setViewportSize({width:1440,height:900});
    canSaveIdentity=false;
    await go('identity?channel=dtc');
    await page.getByLabel('Upload brand logo',{exact:true}).waitFor({state:'attached'});
    assert.equal(await page.getByText('Brand wordmark',{exact:true}).count(),0);
    assert.equal(await saveIdentity.isEnabled(),true,'A brand with no legacy magnet rows can save its first brand identity');
    await go('account?channel=dtc');
    await click('Log out');
    await page.waitForURL(url=>url.pathname==='/login'&&url.searchParams.get('next')==='/brand/settings/account');
    assert.deepEqual(actions.at(-1),['POST','/api/auth/logout']);

    canWrite=false;
    actions.length=0;
    await go('identity?channel=dtc');
    await page.getByText('Brand identity is read only for this account.',{exact:true}).waitFor();
    assert.equal(await saveIdentity.count(),0);
    for(const path of ['integrations/shopify?channel=dtc','integrations/klaviyo?channel=dtc','integrations/toki?channel=dtc','integrations/amazon?channel=amazon']){
      await go(path);
      await page.getByText('Configuration is read only for this account.',{exact:true}).first().waitFor();
      if(path.includes('/shopify'))await page.locator('[data-config-status]').getByText('Connected',{exact:true}).waitFor();
    }
    assert.deepEqual(actions,[],'read-only accounts cannot load the example brand configuration');
    console.log('Six Settings routes, authorization, seller save, extraction, logout and read-only cases passed.');
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
