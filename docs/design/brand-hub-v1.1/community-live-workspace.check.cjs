const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { test } = require('node:test');
const { join } = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');
const launch = () => chromium.launch({ channel: process.env.HUB_CHROME_CHANNEL });

const origin = process.env.HUB_LIVE_ORIGIN || 'http://127.0.0.1:4180';
const base = '/brand/resources/community';
const storefront = 'https://www.amazon.com/stores/page/ACCEPTANCE';
const review = 'The honey oat bars stayed fresh all week.';
const socialPost = 'An oat bar for the long ride.';
const url = (channel, view = '') => origin + base + view + '?channel=' + channel;

async function useSignedInWorkspace(page,canWriteConfig=true) {
  const account = { authUser:{id:'community-operator'}, customer:{id:7,nickname:'Community QA'}, access:{canWriteConfig} };
  const html = (await readFile(join(__dirname, 'index.html'), 'utf8'))
    .replace('<head>', '<head><base href="/brand-ui-assets/">')
    .replace('<script src="./workspace-context.js">',
      '<script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script><script src="./workspace-context.js">');
  await page.route(origin+'/brand/**', route => route.request().resourceType() === 'document'
    ? route.fulfill({contentType:'text/html',body:html}) : route.continue());
  await page.route(url => url.pathname === '/api/auth/me', route => route.fulfill({json:account}));
}

async function visibleAt(locator) {
  await locator.waitFor({ state: 'visible' });
  return locator.evaluate(() => new Promise(resolve => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())));
  }));
}

async function checkAgreementButton(button) {
  const layout = await button.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const notice = el.closest('.community-activation').querySelector('.community-notice').getBoundingClientRect();
    return {
      primary: el.matches('.btn.primary'),
      height: el.offsetHeight,
      belowNotice: rect.top > notice.bottom,
      rightOffset: Math.round(Math.abs(rect.right - notice.right)),
      fits: rect.left >= notice.left - 1 && document.documentElement.scrollWidth <= innerWidth + 1,
    };
  });
  assert.deepEqual(layout, {primary:true, height:28, belowNotice:true, rightOffset:0, fits:true});
}

async function navigateWithin(page, link) {
  await page.evaluate(() => {
    delete window.communityClickTime;
    document.addEventListener('click', () => {
      window.communityClickTime = performance.now();
    }, { capture: true, once: true });
  });
  await link.click();
  return page.evaluate(() => window.communityClickTime);
}

test('Hosted Amazon Community uses the revised storefront, review library and preview', async () => {
  const browser = await launch();
  try {
    for (const width of [1161, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 960 } });
      await context.addInitScript(() => {
        localStorage.setItem('hommio.brand.v11.amazon.community-amazon-source', '{"url":"https://mock.example"}');
        localStorage.setItem('hommio.brand.v11.amazon.community-authorized', 'false');
      });
      const page = await context.newPage();
      page.setDefaultTimeout(3000);
      await useSignedInWorkspace(page);
      await page.route('**/api/admin/campaigns/experience-preview?*', route =>
        route.fulfill({json:{path:'/p/PREVIEW-AMAZON/community'}}));
      await page.route('http://127.0.0.1:5173/p/PREVIEW-AMAZON/community', route =>
        route.fulfill({contentType:'text/html',body:'<h1>'+review+'</h1>'}));
      const changes = [];
      const reads = [];
      let sync = true;
      let beforeSaveResponse;
      await page.route('**/api/admin/community?*', async route => {
        const request = route.request();
        const {searchParams} = new URL(request.url());
        const channel = searchParams.get('channel');
        if (searchParams.get('view') === 'discovery-status') {
          assert.equal(channel, 'dtc');
          return route.fulfill({json:{syncStatus:null}});
        }
        assert.equal(searchParams.get('view'), 'live');
        reads.push(channel);
        if (request.method() === 'POST') {
          changes.push(request.postDataJSON());
          sync = request.postDataJSON().sync;
          await beforeSaveResponse;
          return route.fulfill({ json: { sync } });
        }
        return route.fulfill({ json: {
          channel, enabled: true, sync, mode: 'default', sources: [], tags: [], availableTags: [],
          discovery: channel === 'dtc' ? {revision:0,criteria:{platforms:[],keywords:[],hashtags:[],accounts:[]}} : null,
          posts: channel === 'amazon' ? [
            { id: '1', title: 'Great on a long day', author: 'A. Review', body: review, source: 'amazon_review', rating: 5,
              posted_at: '2026-12-02T12:00:00Z', product_title: 'Honey oat bars',
              product_url: 'https://www.amazon.com/dp/B000000001', source_url: 'https://www.amazon.com/gp/customer-reviews/R1' },
            { id: '2', title: 'Another good flavor', author: 'B. Review', body: 'Chocolate makes a good afternoon snack.',
              source: 'amazon_review', rating: 4, product_title: 'Chocolate bars', product_url: 'https://www.amazon.com/dp/B000000002' },
          ] : [{ id: '3', title: 'Out on a ride', author: 'B. Social', body: socialPost, source: 'instagram',
            product_title: 'Honey oat bars', product_url: 'https://shop.example.test/oats' }],
        } });
      });
      await page.route('**/api/reorder/amazon-setup?*', route => {
        assert.equal(new URL(route.request().url()).searchParams.get('view'), 'brand-hub');
        return route.fulfill({ json: {
          sellingAccounts: [{ id: 1, label: 'US shop', marketplace_code: 'US', marketplace_domain: 'amazon.com',
            storefront_url: storefront, status: 'active' }],
        } });
      });
      const main = page.locator('main');
      const nav = page.getByRole('navigation', { name: 'Community workspaces' });
      const storeField = main.getByText(storefront, { exact: true });
      const reviewField = main.getByText(review, { exact: true });
      const previewReview = main.frameLocator('iframe').getByText(review, { exact: true });
      const paintedPreview = async () => {
        await previewReview.waitFor();
        return visibleAt(main.locator('iframe[data-consumer-home]'));
      };
      const go = (channel, view) => page.goto(url(channel, view), { waitUntil: 'domcontentloaded' });

      await go('amazon');
      await main.getByRole('heading', { name: 'Community', exact: true }).waitFor();
      const storefrontDirect = await visibleAt(storeField);
      assert.deepEqual(await main.locator('[data-platform]').allTextContents(), ['Amazon✓']);
      await main.getByText('All products', { exact: true }).waitFor();
      await main.getByText('4–5 star reviews', { exact: true }).waitFor();
      const settings = new URL(await main.getByRole('link', { name: 'Storefront settings', exact: true }).getAttribute('href'), origin);
      assert.equal(settings.pathname, '/brand/settings/integrations/amazon');
      assert.equal(settings.searchParams.has('channel'), false);
      assert.equal(settings.searchParams.get('returnTo'), base);
      await main.getByRole('checkbox', { name: 'Sync incoming posts' }).uncheck();
      await page.getByText('Sync setting saved', { exact: true }).waitFor();
      assert.deepEqual(changes, [{ action: 'set-sync', sync: false }]);
      assert.doesNotMatch(await main.innerText(), /mockdata|Unified post feed|sample reviews/i);

      const libraryClick = await navigateWithin(page, nav.getByRole('link', { name: 'Content Library', exact: true }));
      const libraryClicked = await visibleAt(reviewField) - libraryClick;
      assert.equal(await main.locator('[data-review-rating="5"]').count(), 1);
      await main.getByRole('combobox', { name: 'Product', exact: true }).selectOption({ label: 'Chocolate bars' });
      await main.getByText('Chocolate makes a good afternoon snack.', { exact: true }).waitFor();
      assert.equal(await reviewField.count(), 0);
      await main.getByRole('button', { name: 'Read review', exact: true }).click();
      await page.getByRole('heading', { name: 'Original Review', exact: true }).waitFor();

      await go('amazon', '/library');
      const libraryDirect = await visibleAt(reviewField);
      assert.equal(await main.getByRole('button', { name: '不展示', exact: true }).count(), 0);
      const previewClick = await navigateWithin(page, nav.getByRole('link', { name: 'Consumer Preview', exact: true }));
      const previewClicked = await paintedPreview() - previewClick;
      await go('amazon', '/preview');
      const previewDirect = await paintedPreview();
      await main.getByRole('link', {name:'Back to editor',exact:true}).click();
      const discoveryClick = await navigateWithin(page, nav.getByRole('link', { name: 'Discovery', exact: true }));
      const storefrontClicked = await visibleAt(storeField) - discoveryClick;
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await main.getByRole('link', { name: 'Storefront settings', exact: true }).click();
      await main.getByRole('link', { name: /^(Back to Community|Back to previous page)$/ }).click();
      await storeField.waitFor();
      await page.goto(url('amazon') + '&detail=1');
      await page.getByRole('heading', { name: 'Original Review', exact: true }).waitFor();
      await page.getByRole('dialog').getByRole('button', { name: 'Back to Community', exact: true }).click();
      assert.equal(new URL(page.url()).searchParams.get('detail'), null);
      let finishSave;
      beforeSaveResponse = new Promise(resolve => { finishSave = resolve; });
      const saved = page.waitForResponse(response =>
        response.url().includes('/api/admin/community?') && response.request().method() === 'POST');
      await main.getByRole('checkbox', { name: 'Sync incoming posts' }).check();
      await nav.getByRole('link', { name: 'Content Library', exact: true }).click();
      finishSave();
      await saved;
      await nav.getByRole('link', { name: 'Discovery', exact: true }).click();
      assert.equal(await main.getByRole('checkbox', { name: 'Sync incoming posts' }).isChecked(), true);

      await go('dtc', '/library');
      const dtc = main.getByText(socialPost, { exact: true });
      const dtcDirect = await visibleAt(dtc);
      assert.equal(await reviewField.count(), 0);
      await main.getByRole('navigation', { name: 'Content platforms' }).getByRole('link', { name: /Instagram/ }).click();
      await dtc.waitFor();
      await go('dtc', '/library');
      await main.getByRole('link', { name: 'Discovery', exact: true }).click();
      await main.getByRole('button', { name: 'Select platforms', exact: true }).waitFor();
      assert.equal(await main.getByText('Collection settings', { exact: true }).count(), 0);
      const dtcClick = await navigateWithin(page, main.getByRole('link', { name: 'Content Library', exact: true }));
      const dtcClicked = await visibleAt(dtc) - dtcClick;
      assert.ok(reads.includes('amazon') && reads.includes('dtc'));
      for (const [label, direct, clicked] of [
        ['storefront', storefrontDirect, storefrontClicked], ['review library', libraryDirect, libraryClicked],
        ['preview', previewDirect, previewClicked], ['DTC post', dtcDirect, dtcClicked],
      ]) {
        assert.ok(direct < 1000 && clicked >= 0 && clicked < 1000, label + ' ' + direct + '/' + clicked + ' ms');
        console.log(width + 'px ' + label + ' ' + Math.round(direct) + '/' + Math.round(clicked) + ' ms');
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }
});

test('Hosted Community requires authentication before showing the workspace', async () => {
  const browser = await launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(3000);
    await page.goto(url('amazon', '/library'));
    await page.waitForURL(next => next.pathname === '/login');
    assert.equal(new URL(page.url()).searchParams.get('next'), base+'/library');
    assert.equal(await page.getByRole('navigation', { name: 'Community workspaces' }).count(),0);
  } finally {
    await browser.close();
  }
});

test('Hosted Amazon Community shows empty and awaiting-authorization states from the official read', async () => {
  const browser = await launch();
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(3000);
    await useSignedInWorkspace(page);
    let enabled = false;
    await page.route('**/api/admin/community?*', route => route.fulfill({ json: {
      enabled, channel: 'amazon', mode: null, sync: false, sources: [], tags: [], availableTags: [], posts: [],
    } }));
    await page.route('**/api/reorder/amazon-setup?view=brand-hub', route => route.fulfill({ json: { sellingAccounts: [] } }));
    await page.goto(url('amazon', '/library'));
    await page.getByRole('heading', { name: 'Bring your Community to life', exact: true }).waitFor();
    await checkAgreementButton(page.getByRole('button',{name:'Get started',exact:true}));
    enabled = true;
    await page.reload();
    await page.getByRole('heading', { name: 'No reviews to display.', exact: true }).waitFor();
    await page.getByRole('link', { name: 'Discovery', exact: true }).click();
    await page.getByText('No storefront configured', { exact: true }).waitFor();
    await page.goto(url('amazon', '/analytics'));
    await page.waitForURL(next => next.pathname === '/brand/analytics');
    assert.equal(new URL(page.url()).searchParams.get('section'), 'belonging');
    assert.equal(new URL(page.url()).searchParams.has('channel'), false);
    assert.equal(await page.getByRole('combobox',{name:'Sales channel'}).inputValue(), 'amazon');
  } finally {
    await browser.close();
  }
});

test('Hosted DTC Discovery keeps the platform choices and search fields of the standalone form', async () => {
  const browser = await launch();
  const previewUrl = pathToFileURL(join(__dirname, 'index.html')).href + '#' + base;
  const expectedPlatforms = ['Instagram', 'TikTok', 'YouTube', 'X', 'Facebook', 'Reddit'];
  const sampleKey = 'hommio.brand.v11.dtc.community-workspace';
  const sampleState = JSON.stringify({criteria:{platforms:['X'], keywords:['sample only']}});
  try {
    for (const width of [1194, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 886 } });
      const page = await context.newPage();
      page.setDefaultTimeout(3000);
      await useSignedInWorkspace(page);
      await page.addInitScript(({key,value})=>{
        if (location.protocol !== 'file:') localStorage.setItem(key,value);
      }, {key:sampleKey,value:sampleState});
      let discovery = {revision:1, criteria:{platforms:['YouTube'],keywords:['saved topic'],hashtags:[],accounts:[]},run:null};
      const updates = [];
      await page.route('**/api/admin/community?*', route => {
        if (new URL(route.request().url()).searchParams.get('view') === 'discovery-status') {
          return route.fulfill({json:{syncStatus:null}});
        }
        if (route.request().method() === 'POST') {
          const payload = route.request().postDataJSON();
          updates.push(payload);
          discovery = {...discovery,nextRules:{revision:discovery.revision+1,criteria:payload.criteria,effectiveOn:'2026-12-09'}};
          return route.fulfill({json:{discovery}});
        }
        return route.fulfill({json:{channel:'dtc',enabled:true,discovery,posts:[]}});
      });
      await page.goto(previewUrl);
      await page.getByRole('heading', { name:'Select Platforms', exact:true }).waitFor();
      const standalone = await page.locator('.community-surface').first().locator('button[data-platform]').evaluateAll(
        buttons => buttons.map(button => [button.dataset.platform,new URL(button.querySelector('img').src).pathname.split('/').pop()]),
      );
      assert.deepEqual(standalone.map(([name])=>name),expectedPlatforms);
      const previewFields = await page.locator('.community-field label').allTextContents();
      await page.getByRole('button',{name:'Instagram',exact:true}).click();
      await page.getByLabel('Keywords',{exact:true}).fill('oat bars');
      await page.getByLabel('Keywords',{exact:true}).press('Enter');
      assert.equal(await page.getByRole('button',{name:'Start Discovery',exact:true}).isEnabled(),true);

      await page.goto(url('dtc'), { waitUntil:'domcontentloaded' });
      const main = page.locator('main');
      const picker = main.getByRole('button',{name:'Select platforms',exact:true});
      const menu = main.getByRole('group',{name:'Platforms',exact:true});
      const edit = main.getByRole('button',{name:'Change Rules',exact:true});
      await edit.click();
      await picker.click();
      const options = menu.locator('label');
      assert.deepEqual(await options.evaluateAll(labels => labels.map(label => [label.querySelector('input').dataset.platform,
        new URL(label.querySelector('img').src).pathname.split('/').pop()]),
      ),standalone);
      assert.deepEqual(await main.locator('.community-field label').allTextContents(),previewFields);
      assert.ok(await options.locator('img').evaluateAll(async images=>{
        await Promise.all(images.map(image=>image.decode()));
        return images.every(image=>image.naturalWidth>0);
      }));
      assert.equal(await main.getByText('Collection settings',{exact:true}).count(),0);
      assert.equal(await main.getByRole('button',{name:'Start',exact:true}).count(),0);
      const next = main.getByRole('link',{name:'Content Library',exact:true});
      assert.equal(await next.isVisible(),true);
      assert.equal(await menu.getByRole('checkbox',{name:'X',exact:true}).isChecked(),false);
      const instagram = menu.getByRole('checkbox',{name:'Instagram',exact:true});
      await instagram.check();
      assert.ok(await instagram.isChecked());
      await page.keyboard.press('Escape');
      for (const [label,input,tag] of [['Keywords','oat bars','oat bars'],['Hashtags','#morning','#morning'],['Accounts','@example','@example']]) {
        const field = main.getByLabel(label,{exact:true});
        await field.fill(input);
        await field.press('Enter');
        await main.getByRole('button',{name:'Remove '+tag,exact:true}).waitFor();
      }
      await main.getByRole('button',{name:'Remove #morning',exact:true}).click();
      assert.deepEqual(updates,[]);
      assert.equal(await page.evaluate(key=>localStorage.getItem(key),sampleKey),sampleState);
      assert.doesNotMatch(await main.innerText(),/mockdata|sample workspace|sample only/i);

      await main.getByRole('button',{name:'Save changes',exact:true}).click();
      await page.getByText('Discovery rules updated.',{exact:true}).waitFor();
      await page.reload({waitUntil:'domcontentloaded'});
      const tag = main.getByRole('region',{name:'Upcoming changes'}).getByText('@example',{exact:false});
      const direct = await visibleAt(tag);
      const discoveryUrl = page.url();
      await next.click();
      assert.deepEqual(updates.map(update=>[update.action,update.revision]), [['save-next-discovery',1]]);
      assert.deepEqual(updates[0].criteria,{platforms:['YouTube','Instagram'],keywords:['saved topic','oat bars'],hashtags:[],accounts:['@example']});
      await main.getByRole('heading',{name:'No content yet.',exact:true}).waitFor({timeout:7500});
      const clicked = await navigateWithin(page,main.getByRole('link',{name:'Discovery',exact:true}));
      await page.waitForURL(discoveryUrl);
      const switched = await visibleAt(tag)-clicked;
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.ok(direct<1000 && switched>=0 && switched<1000,`${width}px DTC settings ${direct}/${switched} ms`);
      console.log(`${width}px DTC saved criteria visible ${Math.round(direct)}/${Math.round(switched)} ms (direct/Back)`);
      await context.close();
    }
  } finally {
    await browser.close();
  }
});

test('Community Agreement requires deliberate acceptance and provides the saved receipt', async () => {
  const browser = await launch();
  try {
    for (const [width,zoom] of [[809,1],[1280,1],[1920,1],[1152,1.5]]) {
      const page = await browser.newPage({viewport:{width,height:820}});
      page.setDefaultTimeout(3000);
      await useSignedInWorkspace(page);
      await page.addInitScript(z => document.addEventListener('DOMContentLoaded',()=>document.body.style.zoom=z),zoom);
      let receipt=null, writes=0, enabled=false, switches=0;
      const terms={brand:7,actor:'community-operator',brandName:'VOLTERRA',version:'1.0',sha256:'a'.repeat(64),
        available:true,text:await readFile(join(__dirname,'../../community/Community-Agreement-v1.0.txt'),'utf8')};
      await page.route('**/api/admin/community?*', async route => {
        const req=route.request();
        if(new URL(req.url()).searchParams.get('view')==='agreement'){
          if(req.method()==='POST'){
            const change=req.postDataJSON();
            if(change.action){
              assert.deepEqual(change,{action:enabled?'turn-off':'turn-on',confirmed:true,brand:7,actor:terms.actor});
              if(++switches===1)return route.fulfill({status:503,json:{error:'Retry'}});
              enabled=!enabled;
              return route.fulfill({json:{enabled}});
            }
            enabled=writes>0;
            assert.deepEqual(req.postDataJSON(),{accepted:true,brandName:terms.brandName,brand:7,actor:terms.actor,version:terms.version,sha256:terms.sha256});
            if(++writes===1) return route.fulfill({status:503,json:{error:'Please try again.'}});
            receipt={id:'receipt-123',agreement_text:terms.text,version:'1.0',accepted_at:'2026-12-21T12:00:00Z',brand_name:terms.brandName};
          }
          return route.fulfill({json:{...terms,receipt}});
        }
        return route.fulfill({json:{enabled,brandDisabled:!!receipt&&!enabled,channel:new URL(req.url()).searchParams.get('channel'),posts:[],syncStatus:{status:'idle'},
          discovery:{criteria:{platforms:[],keywords:[],hashtags:[],accounts:[]},revision:0}}});
      });
      const review=page.getByRole('button',{name:'Get started',exact:true});
      await page.goto(url('dtc'),{waitUntil:'domcontentloaded'});
      const direct=await visibleAt(review);
      await checkAgreementButton(review);
      await page.locator('main').getByRole('link',{name:'Content Library',exact:true}).click();
      const started=await navigateWithin(page,page.locator('main').getByRole('link',{name:'Discovery',exact:true}));
      const switched=await visibleAt(review)-started;
      console.log({width,zoom,direct,switched});
      assert.ok(direct<1000 && switched<1000);
      await checkAgreementButton(review);
      const opened=await page.evaluate(()=>performance.now());
      await review.click();
      const dialog=page.getByRole('dialog');
      const nameTime=await visibleAt(dialog.getByText(terms.brandName,{exact:true}))-opened;
      console.log('Agreement brand visible in',Math.round(nameTime),'ms');
      assert.ok(nameTime<1000);
      const agree=dialog.getByRole('button',{name:'Agree & enable'});
      await agree.waitFor();
      await dialog.getByRole('heading',{name:'Enable Community',exact:true}).waitFor();
      await dialog.getByText(/Existing eligible content may appear immediately/).waitFor();
      assert.equal(await dialog.getByText(/Community Terms|Version 1.0/).count(),0);
      assert.equal(await dialog.getByRole('link').count(),0);
      assert.equal(await dialog.getByRole('button',{name:/Download/}).count(),0);
      const layout=await dialog.evaluate(el=>{
        const body=el.querySelector('.overlay-body');
        const intro=body.querySelector('p');
        const notice=body.querySelector('.community-notice');
        const consent=el.querySelector('.community-consent');
        return {
          width:el.offsetWidth,bodyWithin:body.scrollWidth<=body.clientWidth+1,
          introGap:Math.round(intro.getBoundingClientRect().top-body.querySelector('strong').getBoundingClientRect().bottom),
          consentGap:Math.round(consent.getBoundingClientRect().top-notice.getBoundingClientRect().bottom),
          consentBackground:getComputedStyle(consent).backgroundColor,
          footerBorder:getComputedStyle(el.querySelector('.overlay-foot')).borderTopWidth,
        };
      });
      assert.ok(layout.width<=550 && layout.bodyWithin && layout.introGap<=18 && layout.consentGap<=42,JSON.stringify(layout));
      assert.equal(layout.consentBackground,'rgba(0, 0, 0, 0)');
      // At fractional zoom Chrome snaps a one-pixel border to the physical pixel grid.
      assert.ok(parseFloat(layout.footerBorder)>0 && parseFloat(layout.footerBorder)<=1);
      const rendered=await dialog.locator('.community-terms').evaluate(el=>[
        el.querySelector('p').innerText,
        Array.from(el.querySelectorAll('li'),row=>row.innerText).join('\n'),
        el.querySelector('.community-notice').innerText
      ].join('\n\n'));
      const checkboxText=await dialog.locator('.community-consent span').innerText();
      assert.equal(['Enable Community',rendered,checkboxText].join('\n\n')+'\n',terms.text);
      assert.equal(writes,0);
      assert.ok(await agree.isDisabled());
      const consent=dialog.getByRole('checkbox',{name:/I am authorized to enable Community for this brand/});
      assert.equal(await consent.isChecked(),false);
      const visibleControls=()=>dialog.evaluate(el=>[el.querySelector('input'),el.querySelector('.overlay-foot [data-do="shell-close"]'),el.querySelector('[data-accept]')].every(node=>{
        const r=node.getBoundingClientRect();
        return r.top>=0 && r.bottom<=innerHeight && node.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      }));
      assert.ok(await visibleControls(),'Consent and both actions must be visible before scrolling');
      const body=dialog.locator('.overlay-body');
      await body.evaluate(el=>{el.scrollTop=el.scrollHeight;});
      assert.ok(await visibleControls(),'Consent and both actions must remain visible after reading');
      await page.keyboard.press('Escape');
      assert.equal(writes,0);
      await review.click();
      await dialog.getByRole('checkbox').check();
      assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await agree.click();
      await dialog.getByRole('alert').waitFor();
      assert.equal(receipt,null);
      await agree.click();
      const off=page.getByRole('button',{name:'Turn off Community',exact:true});
      await off.waitFor();
      assert.equal(await page.getByRole('button',{name:/Community agreement|Get started/}).count(),0);
      assert.ok(await off.evaluate(el=>el.matches('.btn.danger') && document.documentElement.scrollWidth<=innerWidth+1));
      assert.equal(await off.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(195, 46, 38)');
      await page.reload({waitUntil:'domcontentloaded'});
      const activeDirect=await visibleAt(off);
      const navigated=await navigateWithin(page,page.locator('main').getByRole('link',{name:'Content Library',exact:true}));
      const activeSwitch=await visibleAt(off)-navigated;
      console.log({width,zoom,activeDirect,activeSwitch});
      assert.ok(activeDirect<1000 && activeSwitch<1000);
      await off.click();
      await dialog.getByRole('heading',{name:'Turn off Community?'}).waitFor();
      await dialog.getByText(/DTC and Amazon/).waitFor();
      await dialog.getByText(/shoppers.*existing posts/i).waitFor();
      await dialog.getByText(/new content discovery/i).waitFor();
      assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await dialog.getByRole('button',{name:'Cancel'}).click();
      assert.equal(switches,0);
      await off.click();
      await page.keyboard.press('Escape');
      assert.equal(switches,0);
      await off.click();
      assert.equal(await agree.count(),0);
      const download=page.waitForEvent('download');
      await dialog.getByRole('button',{name:'Download receipt'}).click();
      const file=await download;
      assert.deepEqual(JSON.parse(await readFile(await file.path(),'utf8')),receipt);
      const confirm=dialog.getByRole('button',{name:'Turn off Community',exact:true});
      await confirm.click();
      await dialog.getByRole('alert').waitFor();
      assert.equal(enabled,true);
      await confirm.click();
      const restore=page.getByRole('button',{name:'Turn on Community',exact:true});
      await restore.waitFor();
      assert.equal(enabled,false);
      assert.equal(await review.count(),0);
      await page.reload();
      await restore.waitFor();
      await page.route('**/api/reorder/amazon-setup?*',r=>r.fulfill({json:{sellingAccounts:[]}}));
      await page.goto(url('amazon','/library'),{waitUntil:'domcontentloaded'});
      await restore.waitFor();
      assert.equal(await page.getByRole('button',{name:'Get started'}).count(),0);
      await restore.click();
      await dialog.getByRole('button',{name:'Turn on Community',exact:true}).click();
      await off.waitFor();
      assert.equal(switches,3);
      assert.equal(writes,2);
      await page.close();
    }
  } finally { await browser.close(); }
});

test('Community Agreement explains when activation is unavailable',async t=>{
  const browser=await launch();
  t.after(()=>browser.close());
  const page=await browser.newPage();
  page.setDefaultTimeout(4000);
  await useSignedInWorkspace(page);
  const requests=[];
  await page.route('**/api/admin/community?*',route=>{
    const req=route.request();
    requests.push(req.method());
    return route.fulfill({json:new URL(req.url()).searchParams.get('view')==='agreement'
      ? {brand:7,actor:'community-operator',available:false,version:'1.0',sha256:'a'.repeat(64),text:'Current version',receipt:null}
      : {channel:'dtc',enabled:false,posts:[]}});
  });
  await page.goto(url('dtc'));
  await page.getByRole('button',{name:'Get started',exact:true}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByText(/activation is currently unavailable/i).waitFor();
  assert.match(await dialog.innerText(),/contact HOMMIO support/i);
  assert.equal(await dialog.getByRole('button',{name:/Download/}).count(),0);
  assert.equal(await dialog.locator('input,[data-accept]').count(),0);
  assert.ok(requests.every(method=>method==='GET'));
});

test('Community Agreement respects read-only access and existing activation without evidence', async () => {
  const browser = await launch();
  try {
    for (const [active,admin] of [[false,false],[true,true],[true,false]]) {
      const page=await browser.newPage({viewport:{width:1280,height:800}});
      page.setDefaultTimeout(3500);
      await useSignedInWorkspace(page,admin);
      const requests=[];
      await page.route('**/api/admin/community?*',route=>{
        const req=route.request();
        if(new URL(req.url()).searchParams.get('view')==='agreement'){
          requests.push(req.method());
          return route.fulfill({json:{brand:7,actor:'community-operator',brandName:'Community QA',
            available:true,version:'1.0',sha256:'a'.repeat(64),text:'Current version',receipt:null}});
        }
        return route.fulfill({json:{enabled:active,channel:'amazon',posts:[],sync:false}});
      });
      await page.route('**/api/reorder/amazon-setup?*',route=>route.fulfill({json:{sellingAccounts:[]}}));
      await page.goto(url('amazon','/library'));
      if(active && admin){
        await page.getByRole('button',{name:'Turn off Community',exact:true}).click();
        await page.getByRole('dialog').getByText(/DTC and Amazon/).waitFor();
        await page.getByRole('button',{name:'Cancel',exact:true}).click();
      } else if(active){
        await page.getByText('Loading Community…').waitFor({state:'hidden'});
        assert.equal(await page.getByRole('button',{name:'Turn off Community'}).count(),0);
      } else {
        await page.getByText(/Ask your brand administrator/).waitFor();
      }
      assert.equal(await page.getByRole('button',{name:/Get started|Agree & enable|Download receipt/}).count(),0);
      assert.deepEqual(requests,active&&admin?['GET']:[]);
      await page.close();
    }
  } finally { await browser.close(); }
});

test('Local agreement preview uses the real Community controls without contacting business APIs',async()=>{
  const browser=await launch();
  try {
    for(const width of [860,1280,1920]){
      const page=await browser.newPage({viewport:{width,height:850}});
      page.setDefaultTimeout(3200);
      const requests=[];
      await page.route('**/api/**',r=>{requests.push(new URL(r.request().url()).pathname);return r.abort();});
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      const entry='http://127.0.0.1:4180/preview/community-agreement';
      const response=await page.goto(entry,{waitUntil:'domcontentloaded'});
      assert.equal(response.status(),200);
      const review=page.getByRole('button',{name:'Get started',exact:true});
      const direct=await visibleAt(review);
      await review.click();
      const dialog=page.getByRole('dialog');
      await dialog.getByText(/Existing eligible content may appear immediately/).waitFor();
      assert.equal(await dialog.getByRole('link').count(),0);
      assert.equal(await dialog.getByRole('button',{name:/Download/}).count(),0);
      await dialog.getByRole('checkbox',{name:'I am authorized to enable Community for this brand and agree to the automatic content discovery and display described above.'}).waitFor();
      const agree=dialog.getByRole('button',{name:'Agree & enable'});
      assert.ok(await agree.isDisabled());
      await dialog.getByRole('checkbox').check();
      await agree.click();
      await page.getByRole('button',{name:'Turn off Community',exact:true}).click();
      await dialog.getByRole('button',{name:'Download receipt'}).waitFor();
      await dialog.getByRole('button',{name:'Turn off Community',exact:true}).click();
      await page.getByRole('button',{name:'Turn on Community',exact:true}).waitFor();
      const reset=page.getByRole('button',{name:'Reset preview'});
      const started=Date.now();
      await reset.click();
      await review.waitFor();
      const back=Date.now()-started;
      console.log({width,direct,back});
      assert.ok(direct<1000 && back<1000);
      assert.deepEqual(requests,[]);
      assert.deepEqual(errors,[]);
      await page.close();
    }
  }finally{await browser.close();}
});
