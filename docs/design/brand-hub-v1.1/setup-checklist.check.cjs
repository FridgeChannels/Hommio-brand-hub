const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { chromium } = require('playwright');
const { revealAction } = require('./action-menu-test.cjs');
const origin = 'http://127.0.0.1:4180';
const path = '/brand/setup-status?channel=dtc';

async function fixturePage(browser, options) {
  const page = await browser.newPage(options);
  page.setDefaultTimeout(6500);
  const shell = readFileSync(join(__dirname, 'index.html'), 'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
  await page.route(url => url.origin === origin && url.pathname.startsWith('/brand/'), route =>
    route.request().resourceType() === 'document' ? route.fulfill({ contentType: 'text/html', body: shell }) : route.continue());
  await page.route('**/api/auth/me?*', route => route.fulfill({ json: {
    customer: { nickname: 'Acceptance brand' }, authUser: { id: 'setup-fixture' }, access: { canWriteConfig: true },
  } }));
  return page;
}

test('Brand Hub Setup displays live tasks, saves each applicability choice and follows the guided next step', async () => {
  const browser = await chromium.launch();
  try {
    const page = await fixturePage(browser, { viewport: { width: 809, height: 749 } });
    const statuses = [
      ['shopify', 'Connected'], ['products', 'Synced'], ['coupons', 'Imported'],
      ['subscription', 'Not Configured'], ['loyalty', 'Not Connected'], ['batch', 'Not Started'], ['publish', 'Not Ready'],
    ];
    const choices = {};
    let reads = 0;
    await page.route('**/api/admin/setup-status?**', async route => {
      if (route.request().method() === 'POST') {
        const body = route.request().postDataJSON();
        if (body.action === 'choose') choices[body.task_id] = body.applicable;
        return route.fulfill({ json: body.action === 'start' ? { token: 'ff8fc94d-bc8a-4de1-94d6-f66c0f92a120' } : {} });
      }
      reads++;
      const reviewed = choices.subscription === false && choices.loyalty === false;
      const tasks = statuses.map(([id, status], index) => ({ id, status: choices[id] === false ? 'Not Applicable' : status,
        complete: index < 3, applicable: choices[id] ?? (index === 3 || index === 4 ? null : true),
        destination: id === 'publish' ? '/brand/magnets/campaigns/new' : '/brand/settings/integrations' }));
      return route.fulfill({ json: { tasks, channel: 'dtc', canWrite: true, launch: 'Not Ready',
        core: { completed: 3, total: 3, complete: reviewed }, additional: { completed: 0, total: 0, reviewed },
        next: reviewed ? { id: 'publish', label: 'Create Banner', action: 'Configure', destination: '/brand/magnets/campaigns/new' }
          : { id: 'additional', label: 'Confirm Additional Integrations', action: 'Review' },
      } });
    });
    await page.goto(origin + path);
    await page.getByRole('heading', { name: 'Brand Hub Setup', exact: true }).waitFor({ timeout: 5000 });
    await page.getByText('3 / 3', { exact: true }).waitFor();
    assert.equal(await page.locator('[data-setup-task]').count(), 7);
    assert.equal(await page.locator('.setup-table thead th .column-help').count(), 12);
    const readBadges = () => page.locator('.setup-group-head > .badge').evaluateAll(nodes => nodes.map(el => ({
      label: el.textContent.trim(), foreground: getComputedStyle(el).color, background: getComputedStyle(el).backgroundColor,
    })));
    const badges = await readBadges();
    assert.deepEqual(badges.map(badge => badge.label), ['Required', 'Conditional', 'Launch']);
    assert.equal(new Set(badges.map(badge => badge.background)).size, 3, 'each setup group has its own badge color');
    assert.equal(new Set(badges.map(badge => badge.foreground)).size, 3);
    for (const [width, zoom] of [[1280, 1], [1920, 1], [1150, 1.5]]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(value => { document.body.style.zoom = value; }, zoom);
      assert.deepEqual(await readBadges(), badges);
      assert.deepEqual(await page.locator('.setup-task-status .badge-label').evaluateAll(labels=>labels.filter(label=>{
        const badge=label.closest('.badge');
        const cell=badge.closest('td').getBoundingClientRect();
        const rect=badge.getBoundingClientRect();
        return label.getBoundingClientRect().height>parseFloat(getComputedStyle(label).lineHeight)*badge.currentCSSZoom+1 ||
          rect.right>cell.right+1;
      }).map(label=>label.textContent)),[],`${width}px at ${zoom*100}%`);
    }
    await page.setViewportSize({ width: 809, height: 749 });
    await page.evaluate(() => document.body.style.removeProperty('zoom'));
    await page.getByRole('button', { name: 'No for subscriptions' }).click();
    await page.getByRole('button', { name: 'No for subscriptions' }).waitFor({state:'hidden'});
    await page.getByRole('button', { name: 'No for loyalty' }).click();
    await page.getByText('Core Setup Complete', { exact: true }).waitFor();
    assert.deepEqual(choices, { subscription: false, loyalty: false });
    const before = reads;
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await page.getByText('Core Setup Complete', { exact: true }).waitFor();
    assert.ok(reads > before);
    await page.getByRole('link', { name: 'Create Banner', exact: true }).click();
    await page.waitForURL(/\/brand\/magnets\/campaigns\/new\?.*setup_context=ff8fc94d/);
  } finally {
    await browser.close();
  }
});

const token = 'ff8fc94d-bc8a-4de1-94d6-f66c0f92a120';
function viewFor({ subscription = 'Not Configured', products = 'Synced', coupons = 'Imported',
  feedback, complete = false, canWrite = true, channel = 'dtc' } = {}) {
  const statuses = {
    shopify: 'Connected', products, coupons, subscription, loyalty: 'Not Applicable',
    batch: 'Not Started', publish: complete ? 'Published' : 'Not Ready',
  };
  const destinations = {
    shopify: '/brand/settings/integrations/'+(channel === 'dtc'?'shopify':'amazon'), products: '/brand/resources/products',
    coupons: '/brand/resources/rewards/import', subscription: '/brand/resources/quikr?edit=subscription',
    loyalty: '/brand/settings/integrations/toki', batch: '/brand/magnets/batches', publish: '/brand/magnets/campaigns/new',
  };
  const finished = ['Connected','Configured','Imported','Synced','Published'];
  const tasks = Object.entries(statuses).filter(([id]) => channel === 'dtc' || !['subscription','loyalty'].includes(id))
    .map(([id, status]) => ({ id, status, complete: finished.includes(status), destination: destinations[id], applicable: status !== 'Not Applicable',
      action: finished.includes(status) ? 'View' : 'Configure', waiting: status === 'Syncing' }));
  return { tasks, channel, canWrite, feedback, complete, launch: statuses.publish,
    core: { completed: tasks.slice(0,3).filter(task => task.complete).length, total: 3, complete },
    additional: { completed: 0, total: 1, reviewed: complete },
    next: complete ? { id: 'complete', label: 'Setup Complete' } : { ...tasks[1], label: 'Product Sync' },
  };
}

test('Analytics lists unfinished core resources and hides setup when the core reaches 3 of 3', async () => {
  const browser = await chromium.launch();
  try {
    const page = await fixturePage(browser, { viewport: { width: 809, height: 900 } });
    let current;
    await page.route('**/api/admin/setup-status?**', route => route.fulfill({ json: current }));
    await page.route('**/api/admin/dashboard-metrics?*', route => route.fulfill({ json: {
      readings: [{ key: 'active_household', display: '6' }],
    } }));
    const panel = page.getByRole('region', { name: 'Brand setup', exact: true });
    const sidebar = page.getByRole('link', { name: 'Setup Status', exact: true });
    const open = async view => {
      current = view;
      const response = page.waitForResponse(resp => resp.url().includes('scope=dashboard'));
      await page.goto(origin + '/brand/analytics?channel=' + view.channel);
      await response;
      await page.locator('[data-analyse-metric="active_household"]').getByText('6', { exact: true }).waitFor();
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    };

    const optionalPending = viewFor();
    Object.assign(optionalPending, { launch: 'Published', needsAttention: true });
    Object.assign(optionalPending.tasks.find(task => task.id === 'subscription'), { pending: true });
    await open(optionalPending);
    assert.equal(await panel.count(), 0, 'A pending subscription does not show a notice after all core items are complete');
    assert.equal(await sidebar.count(), 0, 'The sidebar entry stays hidden after setup is complete');

    await open(viewFor({ complete: true }));
    assert.equal(await panel.count(), 0);

    await open({ ...viewFor({ products: 'Failed', coupons: 'Not Started' }), needsAttention: true });
    await panel.getByText('Needs Attention', { exact: true }).waitFor();
    assert.match(await panel.innerText(), /Product Sync.*Failed/);
    assert.match(await panel.innerText(), /Coupons Import.*Not Started/);
    assert.doesNotMatch(await panel.innerText(), /Shopify Connection|Subscription Portal Link|Loyalty Integration|Batch Configuration|Preview & Publish/);
    for (const [width, zoom] of [[809, 1], [1440, 1], [1920, 1], [1150, 1.5]]) {
      await page.setViewportSize({ width, height: 900 });
      await page.evaluate(scale => { document.documentElement.style.zoom = scale; }, zoom);
      assert.ok(await panel.getByRole('link', { name: 'Open Checklist' }).isVisible());
      assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth));
    }
    await panel.getByRole('link', { name: 'Open Checklist' }).click();
    await page.getByRole('heading', { name: 'Brand Hub Setup', exact: true }).waitFor();
    await page.getByRole('row').filter({ hasText: 'Product Sync' }).getByText('Failed', { exact: true }).waitFor();

    const initialAmazon = viewFor({ channel: 'amazon' });
    Object.assign(initialAmazon.tasks.find(task => task.id === 'shopify'), { status: 'Not Connected', complete: false });
    initialAmazon.core.completed = 2;
    await open(initialAmazon);
    await panel.getByText('Brand Hub Setup', { exact: true }).waitFor();
    assert.match(await panel.innerText(), /Amazon Connection.*Not Connected/);
    assert.equal(await sidebar.count(), 0, 'The sidebar entry stays hidden in Amazon');
  } finally {
    await browser.close();
  }
});

test('guided subscription returns only after the link save, while a direct visit stays in Quikr', async () => {
  const browser = await chromium.launch();
  try {
    const page = await fixturePage(browser);
    let saved = null, returned = false, writes = 0;
    await page.route('**/api/auth/me?*', route => route.fulfill({json:{customer:{id:824,nickname:'Test brand'},access:{canWriteConfig:true}}}));
    await page.route('**/api/admin/products?*', route => route.fulfill({json:{products:[]}}));
    await page.route('**/api/admin/setup-status?**', route => {
      if (route.request().method() === 'GET') {
        return route.fulfill({ json: viewFor({ subscription: saved ? 'Configured' : 'Not Configured',
          feedback: returned && saved ? 'subscription' : undefined }) });
      }
      const body=route.request().postDataJSON();
      if(body.action==='return'){assert.equal(body.token,token);returned=true;}
      if(body.action==='seen')returned=false;
      return route.fulfill({json:body.action==='start'?{token}:{}});
    });
    await page.route('**/api/admin/quikr?*', route => {
      if(route.request().method()==='POST'){
        const payload=route.request().postDataJSON();
        if(payload.action==='validate-link')return route.fulfill({json:{cardUrl:payload.url,linkIssue:null}});
        writes++;
        saved=payload.url;
      }
      return route.fulfill({json:{shortcuts:[{id:'subscription',label:'My subscription',url:saved,cardUrl:saved}]}});
    });
    await page.goto(origin + path);
    await page.getByRole('link',{name:'Subscription Portal Link',exact:true}).click();
    const modal = page.getByRole('dialog',{name:'Edit request configuration'});
    await modal.getByRole('textbox',{name:'Destination URL'}).fill('https://shop.example/subscribe');
    await modal.getByRole('button',{name:'Save',exact:true}).click();
    const success=page.getByRole('dialog',{name:'Subscription link configured!'});
    await success.waitFor();
    await success.getByText('Completed',{exact:true}).waitFor();
    assert.equal(writes,1);
    await page.goto(origin+'/brand/resources/quikr?channel=dtc&edit=subscription');
    await modal.getByRole('textbox',{name:'Destination URL'}).fill('https://shop.example/subscription');
    await modal.getByRole('button',{name:'Save',exact:true}).click();
    await modal.waitFor({state:'hidden'});
    assert.equal(new URL(page.url()).pathname,'/brand/resources/quikr');
    assert.equal(writes,2);
  } finally { await browser.close(); }
});

test('Shopify confirmation and asynchronous product completion show separate feedback', async () => {
  const browser=await chromium.launch();
  try{
    const page=await fixturePage(browser);
    let synced=false;
    await page.route('**/api/admin/quikr?*',route=>route.fulfill({json:{shortcuts:[
      {id:'subscription',url:null},{id:'tracking',url:null},{id:'support',url:null},
    ]}}));
    const seen=new Set();
    await page.route('**/api/admin/setup-status?**',route=>{
      if(route.request().method()==='POST'){
        const body=route.request().postDataJSON();
        if(body.action==='seen')seen.add(body.task_id);
        return route.fulfill({json:{}});
      }
      const feedback=!seen.has('shopify')?'shopify':synced&&!seen.has('products')?'products':undefined;
      return route.fulfill({json:viewFor({products:synced?'Synced':'Syncing',feedback})});
    });
    await page.goto(origin+path+'&setup_context='+token);
    const shop=page.getByRole('dialog',{name:'Shopify connected!'});
    await shop.waitFor();
    await shop.getByRole('link',{name:'Open Quikr'}).waitFor();
    assert.match(await shop.innerText(),/Add subscription management, order tracking, and order support manually/i);
    await page.locator('[data-setup-task="products"]').getByText('Syncing',{exact:true}).waitFor();
    assert.equal(await page.getByRole('dialog',{name:'Products synced!'}).count(),0);
    await shop.getByRole('button',{name:'Close',exact:true}).last().click();
    synced=true;
    await page.getByRole('dialog',{name:'Products synced!'}).waitFor();
    assert.deepEqual([...seen],['shopify']);
  }finally{await browser.close();}
});

test('a legacy Excel importer honors the guided context and does not request Shopify', async () => {
  const ExcelJS=require('exceljs');
  const workbook=new ExcelJS.Workbook();
  const sheet=workbook.addWorksheet('Coupons');
  sheet.addRow(['Name','Code','Inventory','Validity']);
  sheet.addRow(['Workbook reward','EXCEL-REAL-20',20,'2099-01-30']);
  const browser=await chromium.launch();
  try{
    const page=await fixturePage(browser);
    let imported=false, returned=false;
    await page.route('**/api/admin/setup-status?**',route=>{
      if(route.request().method()==='POST'){
        const body=route.request().postDataJSON();
        if(body.action==='return')returned=true;
        return route.fulfill({json:body.action==='start'?{token}:{}});
      }
      return route.fulfill({json:viewFor({coupons:imported?'Imported':'Not Started',feedback:imported&&returned?'coupons':undefined})});
    });
    await page.route('**/api/admin/coupons/imports**',route=>{
      assert.equal(new URL(route.request().url()).pathname,'/api/admin/coupons/imports/excel');
      assert.equal(route.request().headers()['x-setup-context'],token);
      assert.deepEqual(route.request().postDataJSON(),{rows:[{name:'Workbook reward',code:'EXCEL-REAL-20',inventory:20,expires:'2099-01-30'}]});
      imported=true;
      return route.fulfill({json:{imported:1}});
    });
    await page.goto(origin+path);
    await page.getByRole('link',{name:'Coupons Import',exact:true}).click();
    await page.getByRole('link',{name:'Import from Shopify',exact:true}).waitFor();
    const legacyImport=new URL(page.url());
    legacyImport.pathname+='/excel';
    await page.goto(legacyImport.href);
    await page.getByLabel('Excel workbook').setInputFiles({name:'coupons.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer:Buffer.from(await workbook.xlsx.writeBuffer())});
    await page.getByRole('checkbox',{name:'Select Workbook reward'}).check();
    await page.getByRole('button',{name:'Confirm import'}).click();
    await page.getByRole('dialog',{name:'Coupons imported!'}).waitFor();
  }finally{await browser.close();}
});

test('saved checklist status paints within one second from a cold document and Analytics across desktop widths', async t => {
  const browser=await chromium.launch();
  try{
    for(const [width,zoom] of [[809,1],[1440,1],[1920,1],[1150,1.5]]){
      const page=await fixturePage(browser, {viewport:{width,height:900}});
      await page.addInitScript(zoom=>document.addEventListener('DOMContentLoaded',()=>{document.body.style.zoom=zoom;}),zoom);
      await page.route('**/api/admin/setup-status?**',route=>route.fulfill({json:viewFor({coupons:'Not Started'})}));
      await page.route('**/api/admin/dashboard-metrics?**',route=>route.fulfill({json:{readings:[]}}));
      const field=page.locator('[data-setup-task="shopify"]').getByText('Connected',{exact:true});
      const paint=()=>field.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));
      await page.goto(origin+path,{waitUntil:'domcontentloaded'});
      await field.waitFor();
      const direct=await paint();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= window.innerWidth));
      await page.goto(origin+'/brand/analytics?channel=dtc');
      await page.evaluate(()=>document.addEventListener('click',event=>{window.setupClick=event.timeStamp;},{capture:true,once:true}));
      await page.getByRole('link',{name:'Open Checklist',exact:true}).click();
      await field.waitFor();
      const analytics=await paint()-await page.evaluate(()=>window.setupClick);
      assert.equal(await page.locator('#sidebar a[href^="/brand/setup-status"]').count(),0);
      assert.ok(direct<1000&&analytics>=0&&analytics<1000,JSON.stringify({width,zoom,direct,analytics}));
      t.diagnostic(width+'px '+Math.round(zoom*100)+'% Shopify Connected direct '+Math.round(direct)+'ms / Analytics '+Math.round(analytics)+'ms');
      await page.close();
    }
  }finally{await browser.close();}
});

test('a saved all-card Campaign can publish and return without a batch, including retry', async () => {
  const browser=await chromium.launch();
  try{
    const page=await fixturePage(browser);
    const id='0db96ae6-b6cc-446d-aea7-a976da6211ed';
    let writes=0,published=false,returned=false,seen=false;
    const destination='/brand/magnets/campaigns/'+id+'?step=review';
    const draft={name:'Guided launch', priority:3, startsAt:'2099-01-01T00:00:00Z', endsAt:'2099-02-01T00:00:00Z',
      audienceMode:'all',audience:[],banner:{imageUrl:origin+'/brand-ui-assets/community-samples/brownie-hero.webp',alt:'Ready',destinationType:'activity',url:'https://shop.example/activity'}};
    await page.route('**/api/**',route=>{
      const req=route.request();
      switch(new URL(req.url()).pathname){
        case '/api/auth/me': return route.fallback();
        case '/api/admin/setup-status':
          if(req.method()==='POST'){
            const body=req.postDataJSON();
            if(body.action==='return'){assert.equal(body.subject,id);returned=true;}
            if(body.action==='seen')seen=true;
            return route.fulfill({json:body.action==='start'?{token}:{}});
          }
          return route.fulfill({json:{...viewFor({complete:published,feedback:published&&returned&&!seen?'publish':undefined}),
            feedbackScheduled:published,
            ...(published?{}:{next:{id:'publish',label:'Preview & Publish',action:'Review',destination}})}});
        case '/api/admin/campaigns':
          if(req.method()==='GET')return route.fulfill({json:{campaigns:[{...draft,id,status:'draft',revision:1,draft,blocks:[]}]}});
          assert.equal(req.postDataJSON().data.audienceMode,'all');
          assert.deepEqual(req.postDataJSON().data.audience,[]);
          assert.equal(req.headers()['x-setup-context'],token);
          if(++writes===1)return route.fulfill({status:409,json:{error:'This campaign changed. Refresh and try again.'}});
          published=true;
          return route.fulfill({json:{id,status:'published',revision:2}});
        case '/api/admin/campaigns/counts':
          return route.fulfill({json:{counts:{}}});
        case '/api/admin/campaigns/editor':
          return route.fulfill({json:{batches:[],dimensions:[],products:[],surveys:[],rewardCoupons:[]}});
        case '/api/admin/dashboard-metrics':
          return route.fulfill({json:{readings:[]}});
        default: return route.fulfill({status:401,json:{error:'Sign in'}});
      }
    });
    await page.goto(origin+path);
    await page.locator('.setup-next').getByRole('link',{name:'Preview & Publish',exact:true}).click();
    const publish=page.getByRole('button',{name:'Publish',exact:true});
    const confirm=async()=>{
      await publish.click();
      await page.getByRole('button',{name:'Confirm publish',exact:true}).click();
    };
    await confirm();
    await page.getByRole('alert').getByText('This banner changed. Refresh and try again.',{exact:true}).waitFor();
    assert.ok(page.url().includes('/campaigns/'+id));
    assert.equal(await page.getByRole('dialog',{name:'Your banner is live!'}).count(),0);
    await confirm();
    const success=page.getByRole('dialog',{name:'Banner scheduled',exact:true});
    await success.waitFor();
    await success.getByText('Your banner will be available to matching households when its scheduled window begins.',{exact:true}).waitFor();
    assert.equal(await page.locator('.setup-checklist').evaluate(el=>el.open),false);
    await success.getByRole('button',{name:'Go to Dashboard'}).click();
    await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();
    assert.equal(await page.getByRole('region',{name:'Brand setup',exact:true}).count(),0);
    await page.goto(origin+path);
    await page.getByRole('heading',{name:"You're all set!"}).waitFor();
    assert.equal(writes,2);
  } finally {await browser.close();}
});

test('DTC Integrations keeps loyalty choices and leaves the subscription link in Setup Status', async () => {
  const browser=await chromium.launch();
  try{
    const page=await fixturePage(browser);
    const selected={subscription:null,loyalty:false};
    let unavailable=true, rejectChoice=true, loyaltyConnected=false;
    await page.route('**/api/admin/setup-status?**',route=>{
      if(route.request().method()==='POST'){
        const body=route.request().postDataJSON();
        assert.equal(body.action,'choose');
        assert.equal(body.task_id,'loyalty');
        if(rejectChoice)return route.fulfill({status:503,json:{error:'Could not save setup preferences.'}});
        selected[body.task_id]=body.applicable;
        return route.fulfill({json:{}});
      }
      const request=new URL(route.request().url());
      if(request.searchParams.get('scope')==='preferences')
        return unavailable?route.fulfill({status:503,json:{error:'Could not read setup preferences.'}}):
          route.fulfill({json:{channel:'dtc',providers:{shopify:{status:'connected'},klaviyo:{status:'disconnected'}},canWrite:true,choices:selected,store:'connected',tasks:{
            subscription:{applicable:null,status:'Not Configured',configured:false,complete:false},
            loyalty:{applicable:selected.loyalty,status:loyaltyConnected?'Connected':selected.loyalty?'Not Connected':'Not Applicable',
              configured:loyaltyConnected,complete:loyaltyConnected},
          }}});
      const view=viewFor();
      Object.assign(view.tasks.find(task=>task.id==='loyalty'),{applicable:selected.loyalty,status:selected.loyalty?'Not Connected':'Not Applicable',pending:selected.loyalty});
      return route.fulfill({json:view});
    });
    await page.route('**/api/admin/integration-status?**',route=>route.fulfill({json:{channel:'dtc',providers:{shopify:{status:'connected'},klaviyo:{status:'disconnected'}}}}));
    await page.goto(origin+'/brand/settings/integrations?channel=dtc');
    const cards=page.locator('main [data-provider-card]');
    assert.equal(await cards.count(),3);
    assert.equal(await page.locator('[data-setup-preferences]').count(),0,'there is no separate preferences area');
    const loyalty=cards.filter({has:page.getByRole('heading',{name:'Loyalty Integration',exact:true})});
    assert.equal(await cards.filter({hasText:'Subscription Portal Link'}).count(),0);
    for (const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]) {
      await page.setViewportSize({width,height:900});
      assert.ok(await page.evaluate(factor=>{
        document.documentElement.style.zoom=factor;
        return document.documentElement.scrollWidth<=document.documentElement.clientWidth;
      },zoom),width+' px at '+zoom*100+'%');
    }
    await page.setViewportSize({width:1280,height:900});
    await page.evaluate(()=>{document.documentElement.style.zoom=1;});
    await loyalty.locator('.res-error[role="alert"]').getByText('Couldn’t load integration settings. Try again.',{exact:true}).waitFor({timeout:3000});
    unavailable=false;
    await loyalty.getByRole('button',{name:'Try again',exact:true}).click();
    assert.match(await loyalty.getByRole('heading').getByRole('link').getAttribute('href'),/\/brand\/settings\/integrations\/toki/);
    await (await revealAction(loyalty,'button','Resume setup Loyalty Integration')).click();
    await loyalty.locator('.res-error[role="alert"]').getByText('Could not save setup preferences.').waitFor();
    await loyalty.getByText('Not connected',{exact:true}).waitFor();
    await loyalty.getByText('Skipped in setup.',{exact:true}).waitFor();
    rejectChoice=false;
    loyaltyConnected=true;
    await (await revealAction(loyalty,'button','Resume setup Loyalty Integration')).click();
    await loyalty.getByText('Skipped in setup.',{exact:true}).waitFor({state:'hidden'});
    assert.deepEqual(selected,{subscription:null,loyalty:true});
    const status=loyalty.locator('.in-provider-status');
    await status.getByText('Connected',{exact:true}).waitFor();
    const menu=status.getByRole('button',{name:'Actions for Loyalty Integration',exact:true});
    assert.equal(await menu.innerText(),'');
    await page.setViewportSize({width:1150,height:900});
    await page.evaluate(()=>{document.documentElement.style.zoom=1.5;});
    await menu.press('ArrowDown');
    const settings=status.getByRole('link',{name:'Loyalty settings',exact:true});
    await settings.waitFor();
    assert.ok(await settings.evaluate(link=>{
      const {left,right,top,bottom}=link.getBoundingClientRect();
      return document.activeElement===link&&left>=0&&right<=innerWidth&&top>=0&&bottom<=innerHeight;
    }));
    await page.keyboard.press('Escape');
    assert.ok(await menu.evaluate(button=>document.activeElement===button));
    await page.evaluate(()=>{document.documentElement.style.zoom=1;});
    await page.goto(origin+path);
    await page.locator('[data-setup-task="loyalty"]').getByText('Pending',{exact:true}).waitFor();
    await page.getByRole('link',{name:'Subscription Portal Link',exact:true}).waitFor();
    await page.reload();
    await page.locator('[data-setup-task="loyalty"]').getByText('Not Connected',{exact:true}).waitFor();
  }finally{await browser.close();}
});

test('registered batch distribution is saved against the selected batch before its feedback', async () => {
  const browser=await chromium.launch();
  try{
    const page=await fixturePage(browser);
    const batchId='b8e3cfb1-83ff-4566-b4e6-1222ebea0646';
    let saved=false, returned=false, attempts=0;
    await page.route('**/api/admin/setup-status?**',route=>{
      if(route.request().method()==='POST'){
        const body=route.request().postDataJSON();
        if(body.action==='start')return route.fulfill({json:{token}});
        if(body.action==='confirm-batch'){
          assert.equal(body.batchId,batchId);
          if(++attempts===1)return route.fulfill({status:503,json:{error:'Could not confirm this batch.'}});
          saved=true;
        }
        if(body.action==='return'){assert.ok(saved);assert.equal(body.subject,batchId);returned=true;}
        return route.fulfill({json:{}});
      }
      const view=viewFor({feedback:saved&&returned?'batch':undefined});
      Object.assign(view.tasks.find(task=>task.id==='batch'),{destination:'/brand/magnets/batches/'+batchId,status:saved?'Configured':'Draft'});
      return route.fulfill({json:view});
    });
    await page.route('**/api/admin/orders?**',route=>route.fulfill({json:{orders:[{id:'15',channel:'dtc',quantity:20,
      template:'Registered batch test',orderNumber:'15',modules:[],designs:[],stage:'Delivered'}]}}));
    await page.route('**/api/admin/batches?**',route=>route.fulfill({json:{defaultCapacity:1000,
      orders:[{id:'15',boxes:[{id:batchId,capacity:100,sns:['QA-12345']}]}]}}));
    await page.goto(origin+path);
    await page.getByRole('link',{name:'Batch Configuration',exact:true}).click();
    const overview=page.getByRole('heading',{name:'Batch overview',exact:true}).locator('xpath=ancestor::section');
    await overview.waitFor();
    assert.equal(await page.getByRole('heading',{name:'Card distribution',exact:true}).count(),0);
    const confirm=overview.getByRole('button',{name:'Confirm distribution',exact:true});
    await confirm.click();
    await overview.getByRole('alert').getByText('Could not confirm this batch.',{exact:true}).waitFor();
    assert.equal(returned,false);
    await confirm.click();
    await page.getByRole('dialog',{name:'Batch configured!'}).waitFor();
  }finally{await browser.close();}
});

test('guided Review publishes a server-saved audience group and keeps its existing rules', async () => {
  const browser=await chromium.launch();
  try{
    const page=await fixturePage(browser);
    const id='0db96ae6-b6cc-446d-aea7-a976da6211ed';
    const draft={name:'Saved group launch',priority:3,startsAt:'2025-01-01T00:00:00Z',endsAt:'2099-02-01T00:00:00Z',
      audienceMode:'groups',audience:[],banner:{imageUrl:origin+'/brand-ui-assets/community-samples/brownie-hero.webp',alt:'Ready'},audienceGroups:[
        {id:'4dbe330d-b2be-4ea0-a724-bfd1b323d9fc',name:'Households',type:'custom',
          filters:[[{filter:'purchase_intent',operator:'is',values:['High']}]],exclusions:[],
          experience:{destinationType:'activity',url:'https://shop.example/activity'}},
      ]};
    let published=false;
    await page.route('**/api/**',route=>{
      const request=route.request();
      switch(new URL(request.url()).pathname){
        case '/api/auth/me': return route.fallback();
        case '/api/admin/setup-status':
          if(request.method()==='POST')return route.fulfill({json:{}});
          return route.fulfill({json:{...viewFor({complete:published,feedback:published?'publish':undefined}),feedbackScheduled:false}});
        case '/api/admin/campaigns':
          if(request.method()==='GET')return route.fulfill({json:{campaigns:[{...draft,id,status:'draft',revision:1,draft,blocks:[]}]}});
          assert.deepEqual(request.postDataJSON().data,draft);
          published=true;
          return route.fulfill({json:{id,status:'published',revision:2}});
        case '/api/admin/campaigns/counts':return route.fulfill({json:{counts:{}}});
        case '/api/admin/campaigns/editor':return route.fulfill({json:{batches:[],dimensions:[],products:[],surveys:[],rewardCoupons:[]}});
        default: return route.fulfill({status:401,json:{error:'Sign in'}});
      }
    });
    await page.goto(origin+'/brand/magnets/campaigns/'+id+'?step=review&source=setup_checklist&task_id=publish&setup_context='+token);
    await page.getByRole('button',{name:'Publish',exact:true}).click();
    await page.getByRole('button',{name:'Confirm publish',exact:true}).click();
    await page.getByRole('dialog',{name:'Your banner is live!'}).waitFor();
    assert.equal(published,true);
  }finally{await browser.close();}
});
