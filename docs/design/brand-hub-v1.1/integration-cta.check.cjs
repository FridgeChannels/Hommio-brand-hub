const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { chromium } = require('playwright');
const { revealAction } = require('./action-menu-test.cjs');

const origin = process.env.HUB_LIVE_ORIGIN || 'http://127.0.0.1:4180';
const base = '/brand/settings/integrations';
const providerNames = { shopify: 'Shopify', toki: 'Toki / Loyalty', klaviyo: 'Klaviyo', amazon: 'Amazon' };
const initial = { shopify: { status:'disconnected' }, toki: { status:'connected' },
  klaviyo: { status:'refresh_required' }, amazon: { status:'unknown', configured:true } };

function card(page, provider) {
  return page.locator('[data-provider-card="' + provider + '"]');
}

async function assertHeaderAction(action, sameLine=false) {
  await action.waitFor();
  const placement = await action.evaluate(el => {
    const top = el.closest('.in-provider-top');
    if (!top) return null;
    const heading = top.getBoundingClientRect();
    const control = el.getBoundingClientRect();
    const badge = top.querySelector('[data-integration-status] .badge').getBoundingClientRect();
    return {
      inside: control.top >= heading.top && control.bottom <= heading.bottom + 1,
      right: Math.abs(control.right - heading.right) <= 1,
      beside: control.left >= badge.right - 1 && Math.abs(control.top + control.height / 2 - badge.top - badge.height / 2) <= 2,
    };
  });
  assert.ok(placement?.inside && placement.right, 'Action belongs at the right edge of the card header');
  if (sameLine) assert.ok(placement.beside, 'Action aligns beside its status when space allows');
}

async function disconnected(page, provider) {
  const target = card(page, provider);
  await target.getByText('Not connected', { exact:true }).waitFor();
  const connect = target.getByRole('link', { name:'Connect', exact:true });
  assert.equal(await connect.count(), 1, provider + ' offers Connect when disconnected');
  await assertHeaderAction(connect);
  assert.equal(new URL(await connect.getAttribute('href'), origin).pathname, base + '/' + provider);
  assert.equal(await target.getByRole('link', { name:providerNames[provider] + ' settings', exact:true }).count(), 0);
  assert.equal(await target.getByRole('button', { name:'Disconnect', exact:true }).count(), 0);
  assert.equal(await target.getByRole('link', { name:'Disconnect', exact:true }).count(), 0);
  return connect;
}

async function compactSync(target) {
  const sync = target.locator('.in-provider-identity [data-integration-sync]');
  assert.equal(await sync.count(), 1, 'Last sync belongs beneath the platform name');
  assert.equal(await sync.innerText(), '—');
  const layout = await sync.evaluate(value => {
    const line = value.parentElement;
    const name = line.previousElementSibling.getBoundingClientRect();
    const bounds = line.getBoundingClientRect();
    const style = getComputedStyle(line);
    return { text: line.textContent, below: bounds.top >= name.bottom && Math.abs(bounds.left - name.left) < 1,
      border: style.borderTopWidth, background: style.backgroundColor, padding: style.paddingTop };
  });
  assert.deepEqual(layout, {text:'Last sync —',below:true,border:'0px',background:'rgba(0, 0, 0, 0)',padding:'0px'});
}

async function connected(page, provider) {
  const target = card(page, provider);
  const trigger = target.getByRole('button', { name: /^Actions for / });
  await trigger.waitFor();
  await compactSync(target);
  assert.equal(await trigger.innerText(), '', provider + ' shows an icon-only menu');
  const status = target.locator('.in-provider-top [data-integration-status]');
  const [badge, menu] = await Promise.all([status.boundingBox(), trigger.boundingBox()]);
  assert.ok(menu.x >= badge.x + badge.width - 1, provider + ' menu is to the right of the status');
  assert.ok(Math.abs((menu.y + menu.height/2) - (badge.y + badge.height/2)) <= 2, provider + ' menu aligns with the status');
  assert.equal(await target.getByRole('link', { name:providerNames[provider] + ' settings', exact:true }).count(), 0);
  const settings = await revealAction(target, 'link', providerNames[provider] + ' settings');
  assert.equal(await settings.innerText(), 'Settings');
  assert.equal(new URL(await settings.getAttribute('href'), origin).pathname, base + '/' + provider);
  assert.equal(await target.getByRole('link', { name:'Connect', exact:true }).count(), 0);
  const role = provider === 'amazon' ? 'link' : 'button';
  await target.getByRole(role, { name:'Disconnect', exact:true }).waitFor();
  await trigger.press('Escape');
  return {
    async click() { await (await revealAction(target, role, 'Disconnect')).click(); },
    count() { return target.getByRole(role, { name:'Disconnect', exact:true, includeHidden:true }).count(); },
  };
}

async function fixtures(page) {
  const shell = readFileSync(join(__dirname, 'index.html'), 'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
  await page.route(url => url.origin === origin && url.pathname.startsWith('/brand/'), route =>
    route.request().resourceType() === 'document' ? route.fulfill({ contentType:'text/html', body:shell }) : route.continue());
  const providers = structuredClone(initial);
  const calls = [];
  const state = { canWrite:true, status:200, reject:false };
  await page.route('**/api/auth/me?view=account', route => route.fulfill({ json: {
    customer:{ nickname:'Fixture brand' }, authUser:{ email:'fixture@example.test' }, access:{ canWriteConfig:state.canWrite },
  } }));
  await page.route('**/api/admin/integration-status?*', route => {
    const query = new URL(route.request().url()).searchParams;
    const channel = query.get('channel');
    const keys = channel === 'amazon' ? ['amazon'] : ['shopify','toki','klaviyo'];
    return route.fulfill({ status:state.status, json:{
      channel, providers:Object.fromEntries(keys.map(key => [key,providers[key]])),
    } });
  });
  await page.route('**/api/admin/setup-status?*', route => route.fulfill({status:state.status,json:{
    channel:'dtc',providers,canWrite:state.canWrite,store:providers.shopify.status,
    tasks:{subscription:{applicable:null,complete:false,status:'Not Configured'},
      loyalty:{applicable:true,complete:providers.shopify.status==='connected',status:providers.shopify.status==='connected'?'Connected':'Not Connected'}},
  }}));
  await page.route('**/api/brand-config?view=brand-hub-integrations', route => route.fulfill({ json:{
    shopifyOAuthAppConfigured:true, shopify:null, klaviyo:{ oauthAppConfigured:true, hasOAuthToken:false },
  } }));
  async function disconnect(route, provider) {
    calls.push(provider);
    if (state.reject) return route.fulfill({ status:503, json:{ error:'Temporarily unavailable. Try again.' } });
    providers[provider] = { status:'disconnected' };
    return route.fulfill({ json:provider === 'toki' ? { toki:{ connected:false } } : {} });
  }
  for (const provider of ['shopify','klaviyo']) {
    await page.route('**/api/' + provider + '/oauth/disconnect', route => disconnect(route, provider));
  }
  await page.route('**/api/admin/connections', route => route.fulfill({ json:{
    toki:{ connected:providers.toki.status === 'connected' },
  } }));
  const sellers = [{
    id:'seller-1', label:'US shop', marketplace_code:'US', marketplace_domain:'amazon.com',
    marketplace_id:'ATVPDKIKX0DER', seller_id:'EXAMPLE', storefront_url:'https://www.amazon.com/stores/fixture', status:'active',
  }];
  await page.route('**/api/reorder/amazon-setup', route => {
    if (route.request().method() === 'GET') return route.fulfill({ json:{
      settings:{ brand_display_name:'Fixture brand', brand_logo_url:'https://example.test/brand.webp' },
      sellingAccounts:sellers,
    } });
    const input = route.request().postDataJSON();
    assert.equal(input.sellingAccounts[0].id,'seller-1');
    assert.equal(input.sellingAccounts[0].status,'inactive');
    sellers[0].status = 'inactive';
    providers.amazon = { status:'disconnected', configured:false };
    return route.fulfill({ json:{ ok:true } });
  });
  return { calls, providers, state };
}

const shownAt = async target => {
  await target.waitFor({ state:'visible' });
  return target.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())))));
};

test('Toki Actions and direct Connect stay in card headers across desktop widths and authorization errors', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({viewport:{width:1280,height:900}});
    page.setDefaultTimeout(3500);
    const { providers } = await fixtures(page);
    providers.klaviyo = {status:'disconnected', canConnect:true};
    let starts = 0;
    await page.route('**/api/klaviyo/oauth/start', route => {
      ++starts;
      assert.equal(new URL(route.request().postDataJSON().returnTo, origin).pathname, base + '/klaviyo');
      return route.fulfill({status:503, json:{error:'Klaviyo authorization is temporarily unavailable.'}});
    });
    await page.goto(origin + base + '?channel=dtc');
    const toki = card(page,'toki');
    const actions = toki.getByRole('button',{name:'Actions for Loyalty Integration',exact:true});
    assert.equal(await actions.innerText(),'');
    assert.equal(await actions.locator('svg circle').count(),3);
    await assertHeaderAction(actions,true);
    const klaviyo = card(page,'klaviyo');
    const connect = klaviyo.getByRole('button',{name:'Connect',exact:true});
    await assertHeaderAction(connect,true);
    await connect.click();
    await klaviyo.getByRole('alert').getByText('Klaviyo authorization is temporarily unavailable.').waitFor();
    assert.equal(await connect.isEnabled(),true);
    await connect.click();
    await klaviyo.getByRole('alert').getByText('Klaviyo authorization is temporarily unavailable.').waitFor();
    assert.equal(starts,2);
    for (const [width,zoom] of [[809,1],[1920,1],[1150,1.5]]) {
      await page.setViewportSize({width,height:900});
      await page.evaluate(zoom=>{document.documentElement.style.zoom=zoom;},zoom);
      await assertHeaderAction(actions);
      await assertHeaderAction(connect);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
    }
    await (await revealAction(toki,'link','Connect Toki')).click();
    await page.getByRole('region',{name:'Connect your Toki store',exact:true}).waitFor();
    assert.equal(new URL(page.url()).pathname, base + '/toki');
  } finally {
    await browser.close();
  }
});

test('Integration cards show only the current connection actions and refresh after disconnect', async () => {
  const browser = await chromium.launch(process.env.HUB_CHROME_PATH ? {executablePath:process.env.HUB_CHROME_PATH} : {});
  try {
    for (const width of [1194,390]) {
      const context = await browser.newContext({ viewport:{width,height:886} });
      const page = await context.newPage();
      page.setDefaultTimeout(3000);
      const { calls, providers, state } = await fixtures(page);
      await page.goto(origin + base + '?channel=dtc', { waitUntil:'domcontentloaded' });
      const shopifyConnect = await disconnected(page,'shopify');
      const field = card(page,'shopify').getByText('Not connected',{exact:true});
      const direct = await shownAt(field);
      assert.deepEqual(await page.locator('[data-provider-card]').evaluateAll(cards=>cards.map(card=>card.dataset.providerCard)),
        ['shopify','toki','klaviyo']);
      const tokiSettings=card(page,'toki').getByRole('heading').getByRole('link',{name:'Loyalty Integration',exact:true});
      await tokiSettings.waitFor();
      const tokiCard=card(page,'toki');
      await tokiCard.getByText('Not connected',{exact:true}).waitFor();
      assert.equal(await tokiCard.getByRole('button',{name:'Disconnect',exact:true,includeHidden:true}).count(),0);
      const klaviyoDisconnect = await connected(page,'klaviyo');
      await card(page,'klaviyo').locator('.badge.warning').getByText('Token refresh required',{exact:true}).waitFor();

      await shopifyConnect.click();
      await page.getByRole('button',{name:'Connect Shopify',exact:true}).waitFor();
      if (width===390) await page.getByRole('button',{name:'Open navigation',exact:true}).click();
      const sidebar = page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Integrations',exact:true});
      await sidebar.evaluate(el=>el.addEventListener('click',()=>{window.integrationClicked=performance.now();},{once:true}));
      await sidebar.click();
      const switched = await shownAt(field) - await page.evaluate(()=>window.integrationClicked);
      assert.ok(direct<1000 && switched>=0 && switched<1000, direct + '/' + switched + ' ms');
      console.log(width + 'px Shopify direct/sidebar ' + Math.round(direct) + '/' + Math.round(switched) + ' ms');

      await klaviyoDisconnect.click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
      assert.deepEqual(calls,[]);
      await klaviyoDisconnect.click();
      state.reject = true;
      const confirm = dialog.getByRole('button',{name:'Disconnect Klaviyo',exact:true});
      await confirm.click();
      await dialog.locator('.res-error[role="alert"]').getByText('Temporarily unavailable. Try again.',{exact:true}).waitFor();
      assert.deepEqual(calls,['klaviyo']);
      assert.equal(await klaviyoDisconnect.count(),1);
      state.reject = false;
      await confirm.click();
      await disconnected(page,'klaviyo');

      providers.shopify = { status:'connected',shop:'fixture.myshopify.com' };
      await page.reload();
      const shopifyDisconnect = await connected(page,'shopify');
      await shopifyDisconnect.click();
      await dialog.getByRole('button',{name:'Disconnect Shopify',exact:true}).click();
      await disconnected(page,'shopify');
      assert.deepEqual(calls,['klaviyo','klaviyo','shopify']);
      await page.reload();
      for (const provider of ['shopify','klaviyo']) await disconnected(page,provider);
      await tokiSettings.waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await context.close();
    }
  } finally {
    await browser.close();
  }
});

test('Shopify settings buttons use the same logo file as the Integrations card', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({viewport:{width:1280,height:900}});
    page.setDefaultTimeout(3000);
    const { calls, providers } = await fixtures(page);
    let shopify = null;
    await page.route('**/api/brand-config?view=brand-hub-integrations', route => route.fulfill({json:{
      shopifyOAuthAppConfigured:true, shopifyStoreSelectionConfigured:true, shopify,
    }}));
    await page.route('**/api/admin/storefront?view=verified-domains', route => route.fulfill({json:{domains:[]}}));
    await page.goto(origin + base + '?channel=dtc');
    const logo = card(page,'shopify').locator('img[data-provider-logo="shopify"]');
    const src = await logo.evaluate(async img => { await img.decode(); return img.currentSrc; });
    assert.equal(new URL(src).pathname,'/brand-ui-assets/shopify-logo.png');
    const pixels = await logo.evaluate(img=>{
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=64;
      const ctx=canvas.getContext('2d');
      ctx.drawImage(img,0,0,64,64);
      const {data}=ctx.getImageData(0,0,64,64);
      let clear=0, white=0, green=0;
      for(let i=0;i<data.length;i+=4){
        const [r,g,b,a]=data.subarray(i,i+4);
        if(a===0)clear++;
        if(a>245 && Math.min(r,g,b)>240)white++;
        if(a>245 && g>r+20 && g>b+30)green++;
      }
      return {clear,white,green};
    });
    assert.ok(pixels.clear>64*64*.3,'The area around the Shopify bag must be transparent');
    assert.ok(pixels.white>90 && pixels.white<500,'Only the S should be solid white');
    assert.ok(pixels.green>1000,'Keep the green shopping bag');
    await (await disconnected(page,'shopify')).click();
    const connect = page.getByRole('button',{name:'Connect Shopify',exact:true});
    await connect.waitFor();
    assert.equal(await connect.evaluate(el=>getComputedStyle(el,'::before').backgroundImage),'url("'+src+'")');

    shopify = {shopDomain:'fixture.myshopify.com',hasAccessToken:true,status:'active',shopName:'Fixture store'};
    providers.shopify = {status:'connected',shop:shopify.shopDomain};
    await page.reload();
    const disconnect = page.getByRole('button',{name:'Disconnect Shopify',exact:true});
    await disconnect.waitFor();
    for (const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]) {
      await page.setViewportSize({width,height:900});
      await page.evaluate(zoom=>{document.documentElement.style.zoom=zoom;},zoom);
      assert.equal(await disconnect.evaluate(el=>getComputedStyle(el,'::before').backgroundImage),'url("'+src+'")');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth));
    }
    await disconnect.press('Enter');
    await page.getByRole('dialog').getByRole('button',{name:'Cancel',exact:true}).click();
    assert.deepEqual(calls,[]);
  } finally {
    await browser.close();
  }
});

test('Amazon disconnect opens seller deactivation and does not change the OAuth status', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(3000);
    await fixtures(page);
    await page.goto(origin + base + '?channel=amazon');
    const amazon = card(page,'amazon');
    await amazon.getByText('Unknown',{exact:true}).waitFor();
    await amazon.getByText('Configured',{exact:true}).waitFor();
    assert.equal(await card(page,'shopify').count(),0);
    await (await connected(page,'amazon')).click();
    await page.getByText('Turn off Account active for the selling accounts you want to disconnect, then save.',{exact:true}).waitFor();
    await page.getByRole('checkbox',{name:'Account active',exact:true}).uncheck();
    await page.getByRole('button',{name:'Save Amazon setup',exact:true}).click();
    await page.getByText('Amazon setup saved.',{exact:true}).waitFor();
    await page.getByRole('main').getByRole('link',{name:'Integrations',exact:true}).click();
    const connect = await disconnected(page,'amazon');
    await connect.click();
    await page.getByRole('heading',{name:'Amazon settings',exact:true}).waitFor();
  } finally {
    await browser.close();
  }
});

test('Restricted users and unavailable status cannot send a disconnect request', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(3000);
    const { calls,state } = await fixtures(page);
    state.canWrite = false;
    await page.goto(origin + base + '?channel=dtc');
    await (await connected(page,'klaviyo')).click();
    await page.getByRole('dialog').getByText('Configuration is read only for this account.',{exact:true}).waitFor();
    assert.equal(await page.getByRole('dialog').getByRole('button',{name:'Disconnect Klaviyo',exact:true}).count(),0);
    assert.deepEqual(calls,[]);
    state.status = 503;
    await page.reload();
    const shopify = card(page,'shopify');
    await shopify.getByText('Unknown',{exact:true}).waitFor();
    assert.equal(await shopify.locator('.in-provider-buttons').getByRole('link').count(),0);
    state.status = 401;
    await page.reload();
    await shopify.getByRole('link',{name:'Sign in',exact:true}).waitFor();
    assert.equal(await shopify.getByRole('link',{name:'Connect',exact:true}).count(),0);
  } finally {
    await browser.close();
  }
});

test('Shopify DTC tracking aligns with setup steps and gives read-only values room', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({viewport:{width:1761,height:1433}});
    page.setDefaultTimeout(3500);
    const {providers} = await fixtures(page);
    const shopify = {shopDomain:'fixture.myshopify.com',hasAccessToken:true,status:'active',shopName:'Fixture store'};
    providers.shopify = {status:'connected',shop:shopify.shopDomain};
    await page.route('**/api/brand-config?view=brand-hub-integrations',route=>route.fulfill({json:{shopify}}));
    await page.route('**/api/admin/storefront?view=verified-domains',route=>route.fulfill({json:{domains:[]}}));
    const utm = 'utm_source=hommio&utm_medium=nfc';
    let value = utm;
    await page.route('**/api/admin/tracking?*',route=>route.fulfill({json:{channel:'dtc',value,editable:false}}));
    const field = page.locator('[data-live-tracking="dtc"]');
    const panel = page.locator('section').filter({has:field});
    const showValue = async () => {
      await field.scrollIntoViewIfNeeded();
      await panel.getByText(value,{exact:true}).waitFor();
      return field.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
        const box = el.getBoundingClientRect();
        resolve(box.top>=0 && box.bottom<=innerHeight ? performance.now() : Infinity);
      }))));
    };
    await page.goto(origin+base+'/shopify?channel=dtc',{waitUntil:'domcontentloaded'});
    const direct = await showValue();
    for(const [width,zoom] of [[1761,1],[1280,1],[1920,1],[809,1],[1150,1.5]]) {
      await page.setViewportSize({width,height:width===1761?1433:900});
      await page.evaluate(factor=>{document.documentElement.style.zoom=factor;},zoom);
      await field.scrollIntoViewIfNeeded();
      const layout = await panel.evaluate(el=>{
        const box = selector=>el.querySelector(selector).getBoundingClientRect();
        const heading=box('h2'), desc=box('p'), facts=box('dl'), value=box('dd');
        const step=document.querySelector('.in-config-section h2').getBoundingClientRect();
        const [utm,channel,access]=Array.from(el.querySelectorAll('dl > div'),node=>node.getBoundingClientRect());
        return {
          inset:[...['Top','Right','Bottom','Left'].map(side=>getComputedStyle(el.querySelector('dl'))['padding'+side])],
          aligned:[heading.left,desc.left,facts.left].every(x=>Math.abs(x-step.left)<1),
          titleGap:desc.top-heading.bottom, fieldGap:facts.top-desc.bottom,
          shadow:getComputedStyle(el).boxShadow, fullWidth:utm.width>=facts.width*.8,
          wrapped:channel.top>=utm.bottom && Math.abs(channel.top-access.top)<1,
          singleLine:value.height<=parseFloat(getComputedStyle(el.querySelector('dd')).lineHeight)*Number(getComputedStyle(document.documentElement).zoom)+1,
          fits:el.scrollWidth<=el.clientWidth && document.documentElement.scrollWidth<=innerWidth,
        };
      });
      assert.deepEqual(layout.inset,Array(4).fill('20px'),'Tracking data needs card padding on all sides');
      assert.ok(layout.aligned && layout.shadow==='none');
      assert.ok(layout.titleGap>=4*zoom && layout.titleGap<=8*zoom && layout.fieldGap>=16*zoom);
      assert.ok(layout.fits && layout.singleLine,JSON.stringify({width,zoom,layout}));
      if(width===809 || zoom>1)assert.ok(layout.wrapped && layout.fullWidth);
      else assert.ok(!layout.wrapped);
    }
    await page.evaluate(()=>{document.documentElement.style.zoom=1;});
    await page.goto(origin+base+'?channel=dtc');
    const link=await revealAction(card(page,'shopify'),'link','Shopify settings');
    await link.evaluate(el=>el.addEventListener('click',()=>performance.mark('settings-click'),{once:true}));
    await link.click();
    const switched=await showValue()-await page.evaluate(()=>performance.getEntriesByName('settings-click')[0].startTime);
    assert.ok(direct<1000 && switched<1000);
    console.log('DTC tracking direct/switch (ms)',Math.round(direct),Math.round(switched));
    value=utm+'&utm_campaign='+'a'.repeat(130);
    await page.setViewportSize({width:809,height:900});
    await page.reload();
    await showValue();
    assert.ok(await field.evaluate(el=>el.scrollWidth<=el.clientWidth && document.documentElement.scrollWidth<=innerWidth));
    assert.equal(await panel.locator('input,textarea,a,button').count(),0);
  } finally { await browser.close(); }
});

test('explicit Toki disconnect restores Coupons navigation and refreshes the connection', async () => {
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport:{width:1280,height:860}});
    page.setDefaultTimeout(2800);
    const {providers}=await fixtures(page);
    providers.shopify={status:'connected'};
    let called=0;
    await page.route('**/api/admin/setup-status?*',route=>route.fulfill({json:{
      channel:'dtc',providers,canWrite:true,store:'connected',tasks:{subscription:{applicable:null,complete:false},
      loyalty:{applicable:true,configured:providers.toki.status==='connected',complete:providers.toki.status==='connected'}},
    }}));
    await page.route('**/api/admin/connections',route=>{
      if(route.request().method()==='POST'){
        assert.deepEqual(route.request().postDataJSON(),{action:'disconnect-toki'});
        called++;
        providers.toki={status:'disconnected'};
      }
      return route.fulfill({json:{toki:{connected:providers.toki.status==='connected'}}});
    });
    await page.goto(origin+base+'?channel=dtc');
    const target=card(page,'toki');
    await target.getByText('Connected',{exact:true}).waitFor();
    const side=page.getByRole('navigation',{name:'Main navigation'});
    await side.getByRole('link',{name:'Membership',exact:true}).waitFor();
    await (await revealAction(target,'button','Disconnect')).click();
    const dialog=page.getByRole('dialog');
    await dialog.getByText(/Hommio points and Shopify coupons/).waitFor();
    await dialog.getByRole('button',{name:'Cancel'}).click();
    assert.equal(called,0);
    await (await revealAction(target,'button','Disconnect')).click();
    await dialog.getByRole('button',{name:'Disconnect Toki'}).click();
    await target.getByText('Not connected',{exact:true}).waitFor();
    await side.getByRole('link',{name:'Coupons',exact:true}).waitFor();
    assert.equal(await side.getByRole('link',{name:'Membership',exact:true}).count(),0);
    assert.equal(called,1);
  }finally{await browser.close();}
});

test('empty Shopify workspace opens Shopify without a domain and explains active release',async()=>{
  const browser=await chromium.launch(process.env.HUB_CHROME_PATH?{executablePath:process.env.HUB_CHROME_PATH}:{});
  try {
    for(const [width,scale] of [[809,1],[1280,1],[1920,1],[1152,1.5]]){
      const page=await browser.newPage({viewport:{width,height:880}, deviceScaleFactor:scale});
      page.setDefaultTimeout(3500);
      const {calls}=await fixtures(page);
      let shopify=null;
      await page.route('**/api/brand-config?view=brand-hub-integrations',r=>r.fulfill({json:{
        shopifyOAuthAppConfigured:true,shopifyStoreSelectionConfigured:true,shopifyOpenInstalledApp:true,shopify
      }}));
      await page.route('**/api/admin/storefront?view=verified-domains',r=>r.fulfill({json:{domains:[]}}));
      let requested=false;
      await page.route('**/api/shopify/oauth/start',r=>{
        assert.equal(r.request().postDataJSON().shop,undefined);
        requested=true;
        return r.fulfill({json:{mode:'choose_shop',authorizeUrl:'https://admin.shopify.com/'}});
      });
      await page.route('https://admin.shopify.com/',r=>r.fulfill({body:'Shopify admin'}));
      const details=origin+base+'/shopify?channel=dtc';
      const connect=page.getByRole('button',{name:'Connect Shopify',exact:true});
      const ready=async()=>{
        await connect.waitFor();
        assert.ok(await connect.isEnabled());
        await page.getByText('Not connected',{exact:true}).first().waitFor();
        return page.evaluate(()=>performance.now());
      };
      await page.goto(details,{waitUntil:'commit'});
      const first=await ready();
      await page.goto(origin+base+'?channel=dtc');
      const link=await disconnected(page,'shopify');
      const before=await page.evaluate(()=>performance.now());
      await link.click();
      const elapsed=(await ready())-before;
      console.log(width,scale,'first / switch ms',Math.round(first),Math.round(elapsed));
      assert.ok(first<1000&&elapsed<1000);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.getByText(/open Hommio Brand Hub/i).first().waitFor();
      await connect.click();
      await page.waitForURL('https://admin.shopify.com/');
      assert.equal(requested,true);
      shopify={shopDomain:'test.myshopify.com',status:'active',hasAccessToken:true};
      await page.goto(details);
      await page.getByRole('button',{name:'Disconnect Shopify'}).click();
      const dialog=page.getByRole('dialog');
      await dialog.getByText(/another workspace/i).waitFor();
      await dialog.getByRole('button',{name:'Cancel'}).click();
      assert.deepEqual(calls,[]);
      await page.getByRole('button',{name:'Disconnect Shopify'}).click();
      shopify=null;
      await dialog.getByRole('button',{name:'Disconnect Shopify'}).click();
      await connect.waitFor();
      assert.deepEqual(calls,['shopify']);
      await page.close();
    }
  }finally{await browser.close();}
});

test('Shopify domains show verified URL, refresh without reauthorizing and clear after disconnect',async()=>{
  const browser=await chromium.launch(process.env.HUB_CHROME_PATH?{executablePath:process.env.HUB_CHROME_PATH}:{});
  try {
    for(const [width,scale] of [[809,1],[1280,1],[1920,1],[1152,1.5]]){
      const page=await browser.newPage({viewport:{width,height:880},deviceScaleFactor:scale});
      page.setDefaultTimeout(3500);
      await fixtures(page);
      let shopify={shopDomain:'demo.myshopify.com',status:'active',hasAccessToken:true};
      let primary='https://shop.example',writes=0;
      const domainState=()=>shopify?{primary,connected:true,canVerify:true,domains:[...(primary?[new URL(primary).hostname]:[]),shopify.shopDomain]}:{domains:[],connected:false};
      await page.route('**/api/brand-config?view=brand-hub-integrations',r=>r.fulfill({json:{shopifyOAuthAppConfigured:true,shopifyStoreSelectionConfigured:true,shopify}}));
      await page.route('**/api/admin/storefront?view=verified-domains',r=>r.fulfill({json:domainState()}));
      await page.route('**/api/admin/storefront',r=>{
        assert.deepEqual(r.request().postDataJSON(),{action:'reverify'});
        writes++;primary='https://new.example';return r.fulfill({json:domainState()});
      });
      const addresses=page.locator('.in-shop-url-domains');
      const url=addresses.getByRole('link',{name:'https://shop.example',exact:true});
      const domains=addresses.getByRole('group',{name:'Verified domains for store links',exact:true});
      const refresh=domains.getByRole('button',{name:'Refresh from Shopify',exact:true});
      const details=origin+base+'/shopify?channel=dtc';
      await page.goto(details,{waitUntil:'commit'});
      const first=await shownAt(url);
      await page.goto(origin+base+'?channel=dtc');
      const link=await disconnected(page,'shopify');
      const before=await page.evaluate(()=>performance.now());
      await link.click();
      const elapsed=(await shownAt(url))-before;
      console.log(width,scale,'verified URL first / switch ms',Math.round(first),Math.round(elapsed));
      assert.ok(first<1000&&elapsed<1000);
      assert.deepEqual(await addresses.locator('dt').allTextContents(),['Online store URL','Shopify system domain']);
      assert.equal(await addresses.getByRole('textbox').count(),0);
      assert.equal(await addresses.locator('dd').last().textContent(),shopify.shopDomain);
      assert.equal(await page.locator('.in-config-status').getByText(shopify.shopDomain).count(),0);
      assert.equal(await url.getAttribute('href'),primary);
      assert.equal(await url.getAttribute('target'),'_blank');
      const system=addresses.locator('dd').last();
      assert.ok((await url.boundingBox()).y < (await system.boundingBox()).y);
      assert.ok((await system.boundingBox()).y < (await domains.boundingBox()).y);
      assert.deepEqual(await domains.getByRole('listitem').allTextContents(),['shop.example',shopify.shopDomain]);
      assert.equal(await domains.locator('li svg[aria-hidden="true"]').count(),2);
      await domains.getByText(/Hommio uses these domains to verify/).waitFor();
      await domains.getByText('Automatically synced from Shopify.',{exact:true}).waitFor();
      if(width===809){
        await page.context().route('https://shop.example/',r=>r.fulfill({body:'QA store'}));
        const opened=page.waitForEvent('popup');
        await url.click();
        const store=await opened;
        assert.equal(store.url(),primary+'/');
        await store.close();
      }
      assert.equal(writes,0);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      primary=null;await page.goto(details);
      await addresses.getByText('Not verified',{exact:true}).waitFor();
      assert.equal(await addresses.getByRole('link').count(),0);
      await refresh.click();
      await page.getByText('new.example',{exact:true}).waitFor();
      assert.equal(await addresses.getByRole('link',{name:primary,exact:true}).getAttribute('href'),primary);
      assert.equal(writes,1);
      await page.getByRole('button',{name:'Disconnect Shopify'}).click();
      shopify=null;
      await page.getByRole('dialog').getByRole('button',{name:'Disconnect Shopify'}).click();
      await page.getByRole('button',{name:'Connect Shopify',exact:true}).waitFor();
      assert.equal(await page.getByText('new.example',{exact:true}).count(),0);
      assert.equal(await page.getByRole('button',{name:'Refresh from Shopify'}).count(),0);
      assert.equal(await addresses.getByRole('link').count(),0);
      await page.close();
    }
  } finally {await browser.close();}
});
