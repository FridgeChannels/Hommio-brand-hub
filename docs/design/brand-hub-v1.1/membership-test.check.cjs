const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { chromium } = require('playwright');

const origin = process.env.HUB_LIVE_ORIGIN || 'http://127.0.0.1:4180';
const membership = '/brand/resources/membership';
const demoUrl = origin + membership + '?channel=dtc&mode=test';
const businessRequests = /\/api\/(admin\/(connections|integration-status)|consumer\/cards)(?:[/?]|$)/;
const shell = readFileSync(join(__dirname,'index.html'),'utf8')
  .replace('<head>','<head><base href="/brand-ui-assets/">');

async function routeMembership(page, integrationStatus) {
  await page.route(url=>url.origin===origin && url.pathname.startsWith('/brand/'), route=>
    route.request().resourceType()==='document' ? route.fulfill({contentType:'text/html',body:shell}) : route.continue());
  await page.route('**/api/auth/me?*', route=>route.fulfill({json:{customer:{nickname:'Membership fixture'}}}));
  await page.route('**/api/admin/integration-status?**', route=>route.fulfill({json:integrationStatus}));
}

async function painted(locator) {
  await locator.waitFor({ state: 'visible' });
  return locator.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())))));
}

test('connected Membership switches between levels and connections without refetching', async t=>{
  const browser = await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL || 'chrome'});
  try {
    for(const [width,height,zoom] of [[1024,768,1],[1440,900,1],[1920,1080,1],[1150,900,1.5]]) {
      const page = await browser.newPage({viewport:{width,height}});
      page.setDefaultTimeout(3500);
      await page.addInitScript(zoom=>document.addEventListener('DOMContentLoaded',()=>{
        document.documentElement.style.zoom=zoom;
      }),zoom);
      await routeMembership(page,{
        providers:{shopify:{status:'connected'},toki:{status:'connected'}},
        membershipLevels:[{name:'Club Gold',benefits:['Early access']}],
      });
      const main=page.getByRole('main');
      const level=main.getByText('Club Gold',{exact:true});
      const entry=main.getByRole('link',{name:'Test Membership',exact:true});
      const connections=main.getByRole('button',{name:'Connections',exact:true});
      const levels=main.getByRole('button',{name:'Membership levels',exact:true});
      const shopifySettings=main.getByRole('link',{name:'Shopify settings',exact:true});
      let reads=0;
      page.on('request',request=>{
        if(new URL(request.url()).pathname==='/api/admin/integration-status')reads++;
      });
      await page.goto(origin+membership+'?channel=dtc',{waitUntil:'domcontentloaded'});
      const direct=await painted(level);
      assert.equal(await entry.count(),0);
      assert.ok(await main.getByText('Early access',{exact:true}).isVisible());
      assert.equal(await shopifySettings.count(),0,'the default levels view should only show the directory');
      assert.equal(await main.getByText('Connected',{exact:true}).count(),0);
      const initialReads=reads;
      await connections.click();
      assert.equal(await connections.getAttribute('aria-pressed'),'true');
      assert.equal(await level.count(),0);
      assert.equal(await main.getByText('Connected',{exact:true}).count(),2);
      await levels.evaluate(el=>el.addEventListener('click',()=>performance.mark('membership-levels-click'),{once:true}));
      await levels.press('Enter');
      const viewSwitch=await painted(level)-await page.evaluate(()=>performance.getEntriesByName('membership-levels-click')[0].startTime);
      assert.equal(await levels.getAttribute('aria-pressed'),'true');
      assert.ok(await levels.evaluate(el=>el===document.activeElement),'focus stays on the selected control');
      assert.equal(reads,initialReads);
      assert.equal(await shopifySettings.count(),0);
      for(const [label,provider] of [['Shopify settings','shopify'],['Loyalty settings','toki']]) {
        await connections.click();
        const link=main.getByRole('link',{name:label,exact:true});
        assert.equal(await link.getAttribute('href'),'/brand/settings/integrations/'+provider);
        assert.ok(await link.isVisible());
        if(width===1440) {
          await link.click();
          await page.waitForURL('**/brand/settings/integrations/'+provider);
          await page.goBack();
          await link.waitFor();
          await levels.click();
          await level.waitFor();
        }
      }
      await page.goto(origin+'/brand/settings/account?channel=dtc');
      const nav=page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Membership',exact:true});
      await nav.evaluate(el=>el.addEventListener('click',()=>performance.mark('membership-click'),{once:true}));
      await nav.click();
      const switched=await painted(level)-await page.evaluate(()=>performance.getEntriesByName('membership-click')[0].startTime);
      assert.ok(direct<1000 && switched<1000 && viewSwitch<1000);
      assert.equal(await entry.count(),0);
      const bounds=await level.evaluate(el=>{
        const rect=el.getBoundingClientRect();
        return {top:rect.top,bottom:rect.bottom,height:innerHeight,
          scrollWidth:document.documentElement.scrollWidth,viewportWidth:document.documentElement.clientWidth};
      });
      assert.ok(bounds.top>=0 && bounds.bottom<=bounds.height && bounds.scrollWidth<=bounds.viewportWidth,
        width+'×'+height+' at '+zoom*100+'% '+JSON.stringify(bounds));
      t.diagnostic(width+'×'+height+' at '+zoom*100+'%: '+[direct,switched,viewSwitch].map(Math.round).join(' / ')+' ms (direct/sidebar/levels switch).');
      if(zoom>1) {
        await page.setViewportSize({width:890,height});
        await level.evaluate(el=>el.scrollIntoView({block:'center'}));
        const narrow=await level.evaluate(el=>({
          bottom:el.getBoundingClientRect().bottom,height:innerHeight,scrollY,
          scrollWidth:document.documentElement.scrollWidth,viewportWidth:document.documentElement.clientWidth,
        }));
        assert.ok(narrow.bottom<=narrow.height && narrow.scrollWidth<=narrow.viewportWidth,JSON.stringify(narrow));
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
});

test('Membership guides Shopify and Toki setup and distinguishes missing levels from read failures', async ()=>{
  const browser=await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL || 'chrome'});
  try {
    const page=await browser.newPage({viewport:{width:890,height:900}});
    page.setDefaultTimeout(3500);
    await page.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{document.documentElement.style.zoom=1.5;}));
    const result={providers:{shopify:{status:'disconnected'},toki:{status:'disconnected'}}};
    await routeMembership(page,result);
    await page.route('**/api/admin/integration-status?provider=shopify&channel=dtc',route=>
      route.fulfill({json:{providers:{shopify:{status:'connected'}}}}));
    const main=page.getByRole('main');
    const levels=main.getByRole('heading',{name:'Membership levels',exact:true});
    const open=()=>page.goto(origin+membership+'?channel=dtc',{waitUntil:'domcontentloaded'});

    await open();
    const connect=main.getByRole('link',{name:'Connect Shopify',exact:true});
    await connect.waitFor();
    assert.equal(await levels.count(),0);
    assert.equal(await main.getByRole('link',{name:'Connect Toki',exact:true}).count(),0);
    await connect.click();
    await page.waitForURL('**/brand/settings/integrations/shopify');

    result.providers.shopify={status:'unknown',shop:'club.myshopify.com'};
    await open();
    const connectToki=main.getByRole('link',{name:'Connect Toki',exact:true});
    await connectToki.waitFor();
    assert.equal(await main.getByText('Connected',{exact:true}).count(),1);
    await connectToki.click();
    await page.waitForURL('**/brand/settings/integrations/toki');

    result.providers.toki={status:'refresh_required'};
    await open();
    const reconnect=main.getByRole('link',{name:'Reconnect Toki',exact:true});
    await reconnect.waitFor();
    assert.equal(await levels.count(),0);
    await reconnect.click();
    await page.waitForURL('**/brand/settings/integrations/toki');

    result.providers.toki={status:'unknown'};
    await open();
    const retry=main.getByRole('button',{name:'Check again',exact:true});
    await retry.waitFor();
    assert.equal(await main.getByText('Could not verify',{exact:true}).count(),1);
    result.providers.toki={status:'connected'};
    result.membershipLevels=[];
    await retry.click();
    await main.getByText('No membership levels have been synced yet.',{exact:true}).waitFor();
    const sync=main.getByRole('link',{name:'Open Loyalty settings',exact:true});
    await sync.click();
    await page.waitForURL('**/brand/settings/integrations/toki');

    result.membershipLevels=null;
    await open();
    await main.getByRole('alert').getByText('Could not load membership levels.',{exact:true}).waitFor();
    assert.equal(await sync.count(),0);
    result.membershipLevels=[{name:'Club Silver',benefits:['Free shipping']}];
    await main.getByRole('button',{name:'Try again',exact:true}).click();
    await main.getByText('Club Silver',{exact:true}).waitFor();
  } finally {
    await browser.close();
  }
});

test('Membership test binds a sample key and previews a Shopify customer independently of live data', async () => {
  const browser = await chromium.launch({ channel: process.env.HUB_CHROME_CHANNEL || 'chrome' });
  try {
    for (const width of [1161, 390]) {
      const page = await browser.newPage({ viewport: { width, height: 960 } });
      page.setDefaultTimeout(3500);
      const requests = [];
      await routeMembership(page,{
        providers: { shopify: { status: 'disconnected' }, toki: { status: 'disconnected' } },
      });
      page.on('request', request => {
        if (businessRequests.test(request.url())) requests.push(request.method() + ' ' + request.url());
      });
      const main = page.getByRole('main');
      await page.goto(origin + membership + '?channel=dtc');
      await main.getByText('Not connected', { exact: true }).first().waitFor();
      assert.equal(await main.getByRole('link',{name:'Test Membership',exact:true}).count(),0);
      await page.goto(demoUrl);
      assert.equal(new URL(page.url()).searchParams.get('mode'), 'test');
      await main.getByText('Local test mode', { exact: true }).waitFor();
      const requestCount = requests.length;

      const key = main.getByLabel('Toki API key', { exact: true });
      await key.fill('invalid-test-key');
      await key.press('Enter');
      await main.getByRole('alert').getByText('Use the test key shown above.').waitFor();
      const levels = main.getByRole('region', { name: 'Membership levels', exact: true });
      assert.equal(await levels.getByText('VIP', { exact: true }).count(), 0);

      await main.getByRole('button', { name: 'Use test key', exact: true }).click();
      await main.getByRole('button', { name: 'Check connection', exact: true }).click();
      await levels.getByText('VIP', { exact: true }).waitFor();
      await levels.getByText('Free shipping', { exact: true }).waitFor();
      const preview = main.getByRole('region', { name: 'Test card membership', exact: true });
      await preview.getByRole('strong').getByText('Guest', { exact: true }).waitFor();
      const customer = preview.getByLabel('Test Shopify customer');
      await customer.selectOption('alex');
      await preview.getByText('VIP', { exact: true }).waitFor();
      await preview.getByText('Free shipping', { exact: true }).waitFor();

      await preview.getByText('120 pts', {exact:true}).waitFor();
      await preview.getByRole('button',{name:'Complete sample survey (+10 pts)'}).click();
      await preview.getByText('130 pts', {exact:true}).waitFor();
      assert.equal(await preview.getByRole('button',{name:'Complete sample survey (+10 pts)'}).count(),0);
      await page.reload({ waitUntil: 'domcontentloaded' });
      const direct = await painted(levels.getByText('VIP', { exact: true }));
      assert.equal(await customer.inputValue(), 'alex');
      await preview.getByText('VIP', { exact: true }).waitFor();
      assert.equal(requests.length, requestCount, 'test actions and refresh must not use live membership or consumer APIs');

      await main.locator('.heading-title').getByRole('link', { name: 'Back to Membership', exact: true }).click();
      await main.getByText('Not connected', { exact: true }).first().waitFor();
      assert.equal(await main.getByText('VIP', { exact: true }).count(), 0);
      await page.goto(demoUrl,{waitUntil:'domcontentloaded'});
      const reopened = await painted(levels.getByText('VIP', { exact: true }));
      assert.ok(direct < 1000 && reopened < 1000, `${direct}/${reopened} ms`);

      await customer.selectOption('sam');
      await preview.getByText('No membership level', { exact: true }).waitFor();
      await preview.getByText('20 pts',{exact:true}).waitFor();
      await customer.selectOption('guest');
      await preview.getByRole('strong').getByText('Guest', { exact: true }).waitFor();
      await main.getByRole('button', { name: 'Disconnect Toki', exact: true }).click();
      await key.waitFor();
      await page.reload();
      await key.waitFor();
      assert.equal(await levels.getByText('VIP', { exact: true }).count(), 0);
      await page.getByLabel('Sales channel').selectOption('amazon');
      await page.waitForURL('**/brand/analytics');
      await page.goto(demoUrl.replace('channel=dtc', 'channel=amazon'));
      assert.equal(new URL(page.url()).pathname, '/brand/analytics');
      assert.equal(await main.getByText('Local test mode', { exact: true }).count(), 0);
      assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes('hommio-toki-test')), false);
      console.log(`${width}px sample VIP visible at ${Math.round(direct)}/${Math.round(reopened)} ms (reload / direct return)`);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});
