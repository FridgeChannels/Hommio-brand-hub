const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { revealAction } = require('./action-menu-test.cjs');

const origin = process.env.HUB_LIVE_ORIGIN || 'http://127.0.0.1:8081';
const settings = '/brand/settings/integrations';
const oldLinks='main a[href*="/brand-config"], main a[href*="/reorder/settings"]';
async function verifyReturnPosition(page,label){
  const header=page.locator('main > .page-head');
  const back=header.getByRole('link',{name:label,exact:true});
  const title=header.getByRole('heading',{level:1});
  const linkBox=await back.boundingBox(), titleBox=await title.boundingBox();
  assert.ok(linkBox&&titleBox&&linkBox.x+linkBox.width<titleBox.x&&
    linkBox.y<titleBox.y+titleBox.height&&titleBox.y<linkBox.y+linkBox.height,
  `${label} belongs on the same row to the left of the title`);
  assert.ok(await header.evaluate(el=>Math.abs(el.clientWidth-el.querySelector(':scope > p').getBoundingClientRect().width/(el.currentCSSZoom||1))<2));
  return back;
}
const result = {
  dtc: {
    shopify: { status: 'connected', shop: 'tracking-test.myshopify.com' },
    klaviyo: { status: 'refresh_required', account: 'Acceptance list' },
    toki: { status: 'disconnected' },
  },
  amazon: { amazon: { status: 'unknown', configured: true } },
};

async function run() {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const [channel, width, zoom] of ['dtc','amazon'].flatMap(channel =>
      [[809,1],[1280,1],[1920,1],[1150,1.5]].map(([width,zoom])=>[channel,width,zoom]))) {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(5000);
        await page.addInitScript(value=>document.addEventListener('DOMContentLoaded',()=>{document.body.style.zoom=value;}),zoom);
        const requests = [];
        let status = 200;
        await page.route('**/api/admin/integration-status?*', route => {
          const url = new URL(route.request().url());
          requests.push([route.request().method(), url.searchParams.get('channel'), url.searchParams.get('view')]);
          const provider = url.searchParams.get('provider');
          const providers = provider ? { [provider]: result[channel][provider] } : result[channel];
          return route.fulfill({ status, json: { channel, providers } });
        });
        await page.route('**/api/admin/setup-status?*', route => route.fulfill({json:{
          channel,providers:result[channel],canWrite:true,store:'connected',tasks:{
            subscription:{applicable:true,complete:true,status:'Configured'},
            loyalty:{applicable:true,complete:false,status:'Not Connected'},
          },
        }}));
        const id = channel === 'dtc' ? 'shopify' : 'amazon';
        const field = page.locator('[data-integration-config="' + id + '"]');
        const value = channel === 'dtc' ? 'tracking-test.myshopify.com' : 'Configured';
        const direct = settings + '/' + id + '?channel=' + channel;
        await page.goto(origin + direct, { waitUntil: 'domcontentloaded' });
        assert.doesNotMatch(await page.locator('main').innerText(), /fieldwork-coffee|Sample workspace connection|mockdata/i);
        await field.getByText(value, { exact: true }).waitFor({ timeout: 5000 });
        assert.equal(requests.length,1,'each first screen uses a single scoped status request');
        if(channel==='dtc')assert.equal(requests[0][2],'shop');
        const paintTime = target => target.evaluate(el => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
          const bounds = el.getBoundingClientRect();
          resolve(bounds.top >= 0 && bounds.bottom <= innerHeight ? performance.now() : Infinity);
        }))));
        const directMs = await paintTime(field);
        assert.equal(await page.locator(oldLinks).count(), 0);
        await verifyReturnPosition(page,'Integrations');
        const overviewCard=page.locator('[data-provider-card="'+id+'"] [data-integration-status]');
        const overviewStatus=overviewCard.getByText(channel==='dtc'?'Connected':'Unknown',{exact:true});
        await page.goto(origin+settings+'?channel='+channel,{waitUntil:'domcontentloaded'});
        await overviewStatus.waitFor();
        const overviewRead=await paintTime(overviewStatus);
        assert.ok(overviewRead<1000,`${channel} overview direct ${overviewRead} ms`);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));

        for (const [provider, label] of Object.entries(channel === 'dtc'
          ? { shopify: 'Connected', klaviyo: 'Token refresh required' }
          : { amazon: 'Unknown' })) {
          const card = page.locator('[data-provider-card="' + provider + '"]');
          await card.locator('[data-integration-status]').getByText(label, { exact: true }).waitFor();
          assert.equal(await card.locator('[data-integration-sync]').innerText(), '—');
        }
        if (channel === 'dtc') {
          const subscriptions = page.locator('[data-provider-card="recharge"]');
          const loyalty = page.locator('[data-provider-card="toki"]');
          const configured=subscriptions.getByText('Configured',{exact:true});
          const disconnected=loyalty.getByText('Not connected',{exact:true});
          await configured.waitFor();
          await disconnected.waitFor();
          assert.equal(await page.locator('[data-provider-card]').count(),4);
          assert.equal(await page.getByRole('heading',{name:'Setup preferences',exact:true}).count(),0);
          assert.equal(await subscriptions.getByRole('heading').getByRole('link').getAttribute('href'),'/brand/resources/quikr?edit=subscription');
          const conditionalRead=await paintTime(configured);
          assert.ok(conditionalRead<1000);
          console.log(`DTC ${width}px / ${zoom*100}%: configured subscription visible after direct entry in ${Math.round(conditionalRead)} ms`);
          const actionAlignment=await subscriptions.evaluate(el=>{
            const top=el.getBoundingClientRect().top;
            const adjacent=[...el.parentElement.children].find(card=>card!==el&&card.getBoundingClientRect().top===top);
            const actionBottom=card=>card.querySelector('.in-provider-buttons .btn').getBoundingClientRect().bottom;
            return !adjacent||Math.abs(actionBottom(el)-actionBottom(adjacent))<=1;
          });
          assert.ok(actionAlignment,'the portal configuration action sits on the same baseline as the adjacent service action');
        }
        assert.equal(await page.locator('[data-do="in-authorize"],[data-do="in-disconnect"]').count(), 0);
        assert.equal(await page.locator('[data-provider-card="' + (channel === 'dtc' ? 'amazon' : 'shopify') + '"]').count(), 0);
        assert.equal(await page.locator('[data-provider-card="instagram"]').count(), 0);

        const openSettings=await revealAction(page, 'link', (channel === 'dtc' ? 'Shopify' : 'Amazon') + ' settings');
        const mark=(target,label)=>target.evaluate((el,name)=>el.addEventListener('click',()=>performance.mark(name),{once:true}),label);
        const elapsed=async(target,label)=>(await paintTime(target))-await page.evaluate(name=>performance.getEntriesByName(name).at(-1).startTime,label);
        await mark(openSettings,'integrations-detail');
        await openSettings.click();
        await field.getByText(value, { exact: true }).waitFor();
        const switchMs = await elapsed(field,'integrations-detail');
        await verifyReturnPosition(page,'Integrations');
        assert.ok(directMs < 1000 && switchMs < 1000, channel + ' integrations times: ' + directMs + '/' + switchMs);
        const overviewEntry=page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Integrations',exact:true});
        await mark(overviewEntry,'integrations-overview');
        await overviewEntry.click();
        await overviewStatus.waitFor();
        const overviewSwitch=await elapsed(overviewStatus,'integrations-overview');
        assert.ok(overviewSwitch<1000,`${channel} overview switch ${overviewSwitch} ms`);
        if(channel==='dtc'){
          const configured=page.locator('[data-provider-card="recharge"]').getByText('Configured',{exact:true});
          await configured.waitFor();
          const conditionalSwitch=await elapsed(configured,'integrations-overview');
          assert.ok(conditionalSwitch<1000,`conditional cards switch ${conditionalSwitch} ms`);
          console.log(`DTC ${width}px / ${zoom*100}%: configured subscription visible after sidebar click in ${Math.round(conditionalSwitch)} ms`);
        }
        assert.ok(requests.every(([method, scope]) => method === 'GET' && scope === channel));
        console.log(`${channel} ${width}px / ${zoom*100}%: fixture overview ${Math.round(overviewRead)}/${Math.round(overviewSwitch)} ms, ${id} detail ${Math.round(directMs)}/${Math.round(switchMs)} ms`);

        if (channel === 'dtc') {
          for (const [provider, action, expected] of [['klaviyo', 'Klaviyo settings','Acceptance list'], ['toki', 'Loyalty Integration','Not connected']]) {
            const fact=page.locator(`[data-integration-detail][data-integration-id=${provider}]`).getByText(expected,{exact:true});
            await page.goto(origin+settings+'/'+provider+'?channel=dtc',{waitUntil:'domcontentloaded'});
            await fact.waitFor();
            const directRead=await paintTime(fact);
            await (await verifyReturnPosition(page,'Integrations')).click();
            const card = page.locator('[data-provider-card="' + provider + '"]');
            const entry=await revealAction(card,'link',action);
            await mark(entry,provider);
            await entry.click();
            await fact.waitFor();
            const switchRead=await elapsed(fact,provider);
            assert.ok(directRead<1000&&switchRead<1000,`${provider} ${directRead}/${switchRead} ms`);
            assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
            console.log(`${provider} ${width}px / ${zoom*100}%: fixture ${Math.round(directRead)}/${Math.round(switchRead)} ms`);
            assert.equal(new URL(page.url()).pathname, settings + '/' + provider);
            assert.equal(await page.locator(oldLinks).count(), 0);
          }
        }
        if(channel==='amazon'){
          await page.goto(origin+direct+'&returnTo=%2Fbrand%2Fresources%2Fcommunity');
          await (await verifyReturnPosition(page,'Back to Community')).click();
          assert.equal(new URL(page.url()).pathname,'/brand/resources/community');
          assert.equal(await page.getByRole('combobox',{name:'Sales channel'}).inputValue(),'amazon');
        }else{
          await page.goto(origin+settings+'?channel=dtc&provider=klaviyo&return=%2Fbrand%2Fresources%2Fsegments');
          await (await verifyReturnPosition(page,'Back to resource')).click();
          assert.equal(new URL(page.url()).pathname,'/brand/resources/segments');
        }
        await page.goto(origin + direct);

        status = 503;
        await page.reload();
        await page.locator('[data-integration-status]').getByText('Unknown', { exact: true }).waitFor();
        await page.locator('[data-integration-status] .res-error[role="alert"]').getByText('Couldn’t load connection status. Try again.').waitFor();
        status = 200;
        await page.locator('[data-integration-status]').getByRole('button',{name:'Try again',exact:true}).click();
        await field.getByText(value, { exact: true }).waitFor();
        assert.equal(await page.locator('[data-integration-status]').getByRole('button',{name:'Try again',exact:true}).count(),0);
        assert.equal(await page.locator(oldLinks).count(), 0);
        if (channel === 'dtc') {
          status = 401;
          await page.reload();
          await page.locator('[data-integration-status]').getByRole('link', { name: 'Sign in', exact: true }).waitFor();
        }
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
