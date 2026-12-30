const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {readFileSync}=require('node:fs');
const origin='http://127.0.0.1:4180';
test('Sandbox uploads daily CSV, then replaces it from paginated Ads through PostgreSQL into Analytics',async t=>{
  const {createAttributionLab}=await import('../../docs/design/brand-hub-v1.1/attribution-lab.mjs');
  const lab=await createAttributionLab();
  const browser=await chromium.launch({channel:'chrome'});
  t.after(async()=>{await browser.close();await lab.close();});
  const page=await browser.newPage();
  page.setDefaultTimeout(4000);
  const account={customer:{id:836,status:1},authUser:{id:'test'},channels:['amazon'],access:{canWriteConfig:true,role:'Admin'}};
  const html=readFileSync('docs/design/brand-hub-v1.1/index.html','utf8')
    .replace('<head>','<head><base href="/brand-ui-assets/"><script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script>')
    .replace('<script defer src="./amazon-resources.js"></script>','<link rel="stylesheet" href="./sandbox-catalog.css"><script defer src="./amazon-resources.js"></script><script defer src="./sandbox-catalog.js"></script>');
  await page.addInitScript(()=>localStorage.setItem('amazon-env:836:test','batch'));
  await page.route('**/brand/**',r=>r.fulfill({contentType:'text/html',body:html}));
  await page.route('**/dev/amazon-sandbox/**',async r=>{
    if(!r.request().url().includes('attribution'))return r.fulfill({json:{batch:{rows:[]}}});
    const result=r.request().method()==='POST'?await lab.run('qa',r.request().postDataJSON()):{};
    return r.fulfill({json:{...result,sources:lab.sources('qa'),reports:await lab.reports('qa')}});
  });
  await page.route('**/api/**',r=>{
    const url=new URL(r.request().url());
    const json=url.pathname.endsWith('/me')?account:url.pathname.endsWith('dashboard-metrics')?
      {channel:'amazon',from:lab.today+'T05:00:00Z',to:lab.today+'T23:00:00Z',readings:[],reports:[{revenue:999,orders:99,currency:'USD'}]}:{};
    return r.fulfill({json});
  });
  const settings=origin+'/brand/settings/integrations/amazon?channel=amazon';
  const analytics=origin+'/brand/analytics?channel=amazon';
  const button=name=>page.getByRole('button',{name,exact:true});
  const measure=async(action,locator)=>{
    const start=Date.now();await action();await locator.waitFor();
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    return Date.now()-start;
  };
  const seller=page.getByLabel('Seller ID',{exact:true});
  const direct=await measure(()=>page.goto(settings,{waitUntil:'domcontentloaded'}),seller);
  const ads=page.getByRole('region',{name:'Amazon Ads',exact:true});
  const upload=ads.getByRole('button',{name:'Import report',exact:true});
  await ads.getByText('Not connected',{exact:true}).waitFor();
  assert.equal(await ads.locator('.sandbox-badge').count(),1);
  assert.equal(await ads.getByRole('button',{name:/Import CSV|Import Excel|Sync now|Disconnect/}).count(),0);
  await upload.click();
  const file=page.locator('[data-ads-file]');
  assert.equal(await file.getAttribute('accept'),'.csv,.xlsx');
  await file.setInputFiles({name:'report.xls',mimeType:'application/vnd.ms-excel',buffer:Buffer.from('Not XLSX')});
  await page.getByRole('dialog').getByRole('alert').filter({hasText:/CSV or XLSX/}).waitFor();
  await file.setInputFiles({name:'too-large.csv',mimeType:'text/csv',buffer:Buffer.alloc(2000001)});
  await page.getByRole('dialog').getByRole('alert').filter({hasText:/2 MB/}).waitFor();
  assert.equal((await lab.reports('qa')).length,0);
  await page.locator('[data-ads-file]').setInputFiles({name:'daily.csv',mimeType:'text/csv',
    buffer:Buffer.from('Date,Campaign ID,Ad Group ID,Currency,14-Day Product Sales,14-Day Purchases\n'+lab.today+',HOMMIO,Banner,USD,12.34,2')});
  await page.getByRole('dialog').getByRole('button',{name:'Import report'}).click();
  await page.getByText(/1 row.*1 day/).first().waitFor();
  const sales=page.locator('[data-analyse-metric=cumulative_revenue] strong');
  const orders=page.locator('[data-analyse-metric=amazon_orders] strong');
  const switchTime=await measure(()=>page.getByRole('link',{name:'Analytics',exact:true}).first().click(),sales.filter({hasText:'12.34'}).first());
  assert.equal(await orders.first().innerText(),'2');
  assert.equal(await page.getByRole('region',{name:'Business',exact:true}).count(),0);
  const overview=page.getByRole('region',{name:'Overview',exact:true});
  assert.equal(await overview.locator('[data-analyse-metric="cumulative_revenue"] + [data-analyse-metric="amazon_orders"] .sandbox-badge').count(),1);
  assert.equal(await page.locator('[data-analyse-metric] .sandbox-badge').count(),2);
  const settingsSwitch=await measure(()=>page.getByRole('link',{name:'Integrations',exact:true}).first().click().then(async()=>{
    await page.locator('.in-provider').getByRole('link',{name:'Settings',exact:true}).click();
  }),seller);
  for(const width of [820,1366,1920]){
    await page.setViewportSize({width,height:900});
    await page.evaluate(z=>document.body.style.zoom=z,width===1366?'125%':'100%');
    await upload.click();
    assert.ok(await page.getByRole('dialog').evaluate(el=>el.scrollWidth<=el.clientWidth && document.documentElement.scrollWidth<=innerWidth));
    await page.getByRole('dialog').getByRole('button',{name:'Cancel'}).click();
  }
  await button('Connect Amazon Ads').click();
  await page.getByLabel('Attribution campaign',{exact:true}).selectOption({label:'HOMMIO'});
  await button('Connect and sync').click();
  await page.getByText(/2 rows.*1 day/).first().waitFor();
  const cold=await measure(()=>page.goto(analytics,{waitUntil:'domcontentloaded'}),sales.filter({hasText:'89.97'}).first());
  assert.equal(await orders.first().innerText(),'3');
  const adsTiming=async action=>measure(action,ads.getByText(/Last synced/));
  const adsDirect=await adsTiming(()=>page.goto(settings,{waitUntil:'domcontentloaded'}));
  await ads.getByRole('link',{name:'View Analytics'}).click();
  await sales.filter({hasText:'89.97'}).first().waitFor();
  await page.getByRole('link',{name:'Integrations',exact:true}).first().click();
  const adsSwitch=await adsTiming(()=>page.locator('.in-provider').getByRole('link',{name:'Settings',exact:true}).click());
  assert.equal(await ads.getByLabel('Ads source').inputValue(),'campaign:HOMMIO');
  const saved=await lab.reports('qa');
  await ads.getByRole('button',{name:'Disconnect',exact:true}).click();
  await button('Confirm disconnect').click();
  await button('Reconnect').waitFor();
  assert.equal(await button('Sync now').count(),0);
  assert.deepEqual(await lab.reports('qa'),saved);
  await button('Reconnect').click();
  assert.equal(await page.getByLabel('Ads account',{exact:true}).inputValue(),'123');
  assert.equal(await page.getByLabel('Attribution campaign',{exact:true}).inputValue(),'manual');
  assert.equal(await page.getByLabel('Campaign ID',{exact:true}).inputValue(),'HOMMIO');
  await button('Connect and sync').click();
  await button('Sync now').waitFor();
  assert.equal(lab.sources('qa').length,1);
  assert.match(await ads.innerText(),/Every 6 hours.*Last synced/);
  await upload.click();
  await page.locator('[data-ads-file]').setInputFiles('outputs/amazon-attribution-am12/HOMMIO-Attribution-Sample.xlsx');
  await page.getByRole('dialog').getByRole('button',{name:'Import report'}).click();
  await page.getByText(/5 rows.*2 days/).first().waitFor();
  assert.equal((await lab.reports('qa')).find(r=>r.start==='2026-12-28').revenue,149.95);
  t.diagnostic(JSON.stringify({direct,settingsSwitch,switchTime,cold,adsDirect,adsSwitch}));
  for(const ms of [direct,settingsSwitch,switchTime,cold,adsDirect,adsSwitch])assert.ok(ms<1000);
});

test('production settings verify Ads, retry and disconnect with a controlled admin endpoint',async t=>{
  const browser=await chromium.launch({channel:'chrome'});
  t.after(()=>browser.close());
  const p=await browser.newPage({viewport:{width:820,height:900}});
  p.setDefaultTimeout(3500);
  const account={customer:{id:836,status:1},authUser:{id:'mock'},channels:['amazon'],access:{canWriteConfig:true,role:'Admin'}};
  const html=readFileSync('docs/design/brand-hub-v1.1/index.html','utf8').replace('<head>','<head><base href="/brand-ui-assets/"><script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script>');
  await p.route('**/brand/**',r=>r.fulfill({contentType:'text/html',body:html}));
  let sources=[];
  const actions=[];
  await p.route('**/api/**',r=>{
    const req=r.request(),path=new URL(req.url()).pathname;
    if(path.endsWith('/amazon-attribution')){
      if(req.method()==='GET')return r.fulfill({json:{sources}});
      const body=req.postDataJSON();
      actions.push(body.action);
      if(body.action==='connect'){
        assert.equal(body.profile,'123');
        sources=[{id:'abc',profile:body.profile,campaign:body.campaign,market:body.market,next_poll:'scheduled'}];
      }else assert.equal(body.id,'abc');
      if(body.action==='stop')sources=[];
      return r.fulfill({json:{days:1,rows:2,stopped:body.action==='stop'}});
    }
    return r.fulfill({json:path.endsWith('/me')?account:{}});
  });
  const button=name=>p.getByRole('button',{name,exact:true});
  await p.goto(origin+'/brand/settings/integrations/amazon?channel=amazon');
  await button('Connect Amazon Ads').click();
  for(const [key,value] of Object.entries({profile:'123',clientId:'fixture',clientSecret:'fake',refreshToken:'token'}))
    await p.locator('[data-ads-form] [name='+key+']').fill(value);
  await button('Verify and sync').click();
  await button('Sync now').click();
  await p.waitForFunction(()=>!document.querySelector('[data-do="ads-sync"]')?.disabled);
  const panel=p.getByRole('region',{name:'Amazon Ads',exact:true});
  await panel.getByText('Connected',{exact:true}).waitFor();
  assert.equal(await button('Connect Amazon Ads').count(),0);
  await button('Disconnect').click();
  await panel.getByText(/Disconnect campaign HOMMIO/).waitFor();
  await panel.getByRole('button',{name:'Cancel'}).click();
  assert.deepEqual(actions,['connect','sync']);
  await button('Disconnect').click();
  await panel.getByRole('button',{name:'Confirm disconnect'}).click();
  await p.getByText(/Previous reports are retained/).waitFor();
  await button('Connect Amazon Ads').waitFor();
  assert.equal(await button('Sync now').count(),0);
  assert.deepEqual(actions,['connect','sync','stop']);
});

test('Amazon login needs no pasted credentials and confirms only the chosen campaign',async t=>{
  const browser=await chromium.launch({channel:'chrome'});
  t.after(()=>browser.close());
  const p=await browser.newPage({viewport:{width:820,height:900}});
  p.setDefaultTimeout(3500);
  const account={customer:{id:836,status:1},authUser:{id:'qa'},channels:['amazon'],access:{canWriteConfig:true,role:'Admin'}};
  const html=readFileSync('docs/design/brand-hub-v1.1/index.html','utf8').replace('<head>','<head><base href="/brand-ui-assets/"><script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script>');
  await p.route('**/brand/**',r=>r.fulfill({contentType:'text/html',body:html}));
  const url=origin+'/brand/settings/integrations/amazon?channel=amazon';
  let confirmed=null;
  await p.route('https://www.amazon.com/ap/oa**',r=>r.fulfill({contentType:'text/html',body:'<script>location.replace('+JSON.stringify(url+'&ads=choose')+')</script>'}));
  await p.route('**/api/**',r=>{
    const req=r.request(),path=new URL(req.url()).pathname;
    if(!path.endsWith('/amazon-attribution'))return r.fulfill({json:path.endsWith('/me')?account:{}});
    if(req.method()==='GET')return r.fulfill({json:{sources:[],oauth:true}});
    const body=req.postDataJSON();
    if(body.action==='authorize')return r.fulfill({json:{authorizeUrl:'https://www.amazon.com/ap/oa?state=mock'}});
    if(body.action==='profiles'||body.action==='discover')return r.fulfill({json:{profiles:[{id:'123',market:'US',name:'VOLTERRA'}]}});
    if(body.action==='campaigns')return r.fulfill({json:{campaigns:['Spring','HOMMIO']}});
    if(body.action==='confirm')confirmed=body;
    return r.fulfill({json:{rows:3,days:2}});
  });
  const button=name=>p.getByRole('button',{name,exact:true});
  await p.goto(url);
  await button('Connect Amazon Ads').click();
  await button('Sign in with Amazon').click();
  await p.getByRole('option',{name:'Spring'}).waitFor({state:'attached'});
  assert.equal(await p.locator('[role=dialog] input[type=password]').count(),0);
  assert.match(await p.getByLabel('Ads account',{exact:true}).innerText(),/VOLTERRA/);
  await p.getByLabel('Attribution campaign',{exact:true}).selectOption({label:'Spring'});
  assert.equal(confirmed,null);
  await button('Connect and sync').click();
  await p.getByText(/3 rows saved/).first().waitFor();
  assert.deepEqual(confirmed,{action:'confirm',profile:'123',campaign:'Spring'});
  await button('Connect Amazon Ads').click();
  await button('Use my own credentials').click();
  for(const key of ['clientId','clientSecret','refreshToken'])
    await p.locator('[data-ads-form] [name='+key+']').fill('fake');
  await button('Find accounts').click();
  await p.getByRole('option',{name:'Spring'}).waitFor({state:'attached'});
  for(const width of [820,987,1366,1920]){
    await p.setViewportSize({width,height:900});
    await p.evaluate(z=>document.body.style.zoom=z,width===1366?'125%':'100%');
    assert.ok(await p.getByRole('dialog').evaluate(el=>el.scrollWidth<=el.clientWidth && document.documentElement.scrollWidth<=innerWidth));
  }
});

test('confirming only the Ads account activates tags and shows the five-placement sandbox report',async t=>{
  const {createAttributionLab}=await import('../../docs/design/brand-hub-v1.1/attribution-lab.mjs');
  const lab=await createAttributionLab();
  const browser=await chromium.launch({channel:'chrome'});
  t.after(async()=>{await browser.close();await lab.close();});
  const p=await browser.newPage();
  p.setDefaultTimeout(4000);
  const account={customer:{id:836,status:1},authUser:{id:'qa'},channels:['amazon'],access:{canWriteConfig:true,role:'Admin'}};
  const html=readFileSync('docs/design/brand-hub-v1.1/index.html','utf8')
    .replace('<head>','<head><base href="/brand-ui-assets/"><script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script>')
    .replace('<script defer src="./amazon-resources.js"></script>','<link rel="stylesheet" href="./sandbox-catalog.css"><script defer src="./amazon-resources.js"></script><script defer src="./sandbox-catalog.js"></script>');
  await p.route('**/brand/**',r=>r.fulfill({contentType:'text/html',body:html}));
  const settings=origin+'/brand/settings/integrations/amazon?channel=amazon';
  await p.route('https://www.amazon.com/ap/oa**',r=>r.fulfill({contentType:'text/html',body:'<script>location.replace('+JSON.stringify(settings+'&ads=choose')+')</script>'}));
  let confirmed;
  await p.route('**/api/**',async r=>{
    const req=r.request(),path=new URL(req.url()).pathname;
    if(path.endsWith('/me'))return r.fulfill({json:account});
    if(path.endsWith('dashboard-metrics'))return r.fulfill({json:{channel:'amazon',from:lab.today+'T05:00:00Z',to:lab.today+'T23:00:00Z',readings:[],reports:await lab.reports('qa')}});
    if(!path.endsWith('/amazon-attribution'))return r.fulfill({json:{}});
    if(req.method()==='GET')return r.fulfill({json:{sources:[],oauth:true}});
    const body=req.postDataJSON();
    if(body.action==='authorize')return r.fulfill({json:{authorizeUrl:'https://www.amazon.com/ap/oa?state=test'}});
    if(body.action==='profiles')return r.fulfill({json:{profiles:[{id:'123',market:'US',name:'Demo'}]}});
    if(body.action==='campaigns')return r.fulfill({json:{campaigns:[]}});
    confirmed=body;
    return r.fulfill({json:{automatic:true,matched:true,...await lab.run('qa',{action:'journey'})}});
  });
  const button=name=>p.getByRole('button',{name,exact:true});
  await p.goto(settings);
  await button('Connect Amazon Ads').click();
  await button('Sign in with Amazon').click();
  await button('Connect and sync').click();
  await p.getByText(/Automatic tagging is on/).first().waitFor();
  assert.deepEqual(confirmed,{action:'confirm',profile:'123'});
  await p.getByRole('link',{name:'View Analytics',exact:true}).first().click();
  await p.locator('[data-analyse-metric=cumulative_revenue] strong').filter({hasText:'89.97'}).first().waitFor();
  assert.equal(await p.locator('[data-analyse-metric=amazon_orders] strong').first().innerText(),'3');
  await p.addInitScript(()=>localStorage.setItem('amazon-env:836:qa','batch'));
  await p.route('**/dev/amazon-sandbox/**',async r=>{
    const req=r.request();
    if(!req.url().includes('attribution'))return r.fulfill({json:{batch:{rows:[]}}});
    const result=req.method()==='POST'?await lab.run('sandbox',req.postDataJSON()):{};
    return r.fulfill({json:{...result,sources:lab.sources('sandbox'),reports:await lab.reports('sandbox')}});
  });
  for(const width of [820,1366,1920]){
    await p.setViewportSize({width,height:900});
    await p.goto(settings);
    await p.evaluate(z=>document.body.style.zoom=z,width===1366?'125%':'100%');
    if(width===820){
      await button('Connect Amazon Ads').click();
      await button('Connect and sync').click();
    }else await button('Sync now').click();
    await p.getByText(/5 simulated clicks/).first().waitFor();
    const panel=p.getByRole('region',{name:'Amazon Ads',exact:true});
    await panel.getByText('Connected',{exact:true}).waitFor();
    assert.equal(await panel.getByRole('button',{name:'Connect Amazon Ads'}).count(),0);
    assert.ok(await panel.getByRole('button',{name:'Disconnect'}).isVisible());
    assert.ok(await panel.getByRole('button',{name:'Import report'}).isVisible());
    assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth));
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await p.getByRole('link',{name:'View Analytics',exact:true}).first().click();
  await p.locator('[data-analyse-metric=cumulative_revenue] strong').filter({hasText:'89.97'}).first().waitFor();
});

test('Ads settings keep actions scoped to the selected source, handle retry and expired credentials, and stay out of DTC',async t=>{
  const browser=await chromium.launch({channel:'chrome'});
  t.after(()=>browser.close());
  const p=await browser.newPage({viewport:{width:987,height:882}});
  p.setDefaultTimeout(3000);
  const account={customer:{id:836,status:1},authUser:{id:'qa'},channels:['dtc','amazon'],access:{canWriteConfig:true,role:'Admin'}};
  const html=readFileSync('docs/design/brand-hub-v1.1/index.html','utf8').replace('<head>','<head><base href="/brand-ui-assets/"><script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script>');
  const url=origin+'/brand/settings/integrations/amazon?channel=amazon';
  const source={id:'a',profile:'123',market:'US',campaign:'auto',seller_id:'SBTEST01',matched:true,next_poll:'scheduled',last_success:'2026-12-30T01:02:00Z'};
  const sources=[source,
    {...source,id:'b',campaign:'Winter',seller_id:null,market:'CA',profile:'457',last_error:'Amazon Ads authorization expired. Reconnect Amazon Ads.'},
    {...source,id:'c',campaign:'Spring',seller_id:null,last_error:'Amazon Ads request failed (401). Check Ads permissions or retry later.'}];
  const writes=[];
  let reads=0,failRead=false,failSync=true,release;
  const blocked=new Promise(r=>{release=r});
  await p.route('**/brand/**',r=>r.fulfill({contentType:'text/html',body:html}));
  await p.route('**/api/**',async r=>{
    const req=r.request(),path=new URL(req.url()).pathname;
    if(path.endsWith('/amazon-attribution')){
      if(req.method()==='GET'){
        reads++;
        return failRead?r.fulfill({status:502,json:{error:'Server unavailable'}}):r.fulfill({json:{sources,oauth:true}});
      }
      const body=req.postDataJSON();writes.push(body);
      if(body.action==='sync'){
        if(failSync){
          await blocked;
          failSync=false;
          return r.fulfill({status:502,json:{error:'Amazon did not respond.'}});
        }
        return r.fulfill({json:{rows:7,days:1}});
      }
      return r.fulfill({status:400,json:{error:'unexpected write'}});
    }
    if(path.endsWith('/me'))return r.fulfill({json:account});
    if(path.endsWith('/integration-status'))return r.fulfill({json:{channel:'amazon',providers:{amazon:{status:'connected',configured:true}}}});
    return r.fulfill({json:{}});
  });
  const panel=p.getByRole('region',{name:'Amazon Ads',exact:true});
  const button=name=>panel.getByRole('button',{name,exact:true});
  const picker=panel.getByRole('combobox',{name:'Ads source'});
  const timing=async action=>{
    const now=Date.now();await action();
    await panel.getByText(/Last synced.*2026/).waitFor();
    assert.match(await picker.locator('option:checked').innerText(),/SBTEST01/);
    await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    return Date.now()-now;
  };
  const direct=await timing(()=>p.goto(url,{waitUntil:'domcontentloaded'}));
  assert.equal(await panel.locator('.sandbox-badge').count(),0);
  assert.equal(await panel.locator('header').getByRole('link',{name:'View Analytics'}).count(),1);
  await button('Sync now').click();
  await button('Syncing…').waitFor();
  assert.ok(await button('Syncing…').isDisabled());
  assert.ok(await picker.isDisabled());
  release();
  await panel.getByRole('alert').filter({hasText:'Amazon did not respond.'}).waitFor();
  await button('Retry sync').click();
  await panel.getByText(/7 rows saved/).waitFor();
  await button('Sync now').waitFor();
  await picker.selectOption('c');
  assert.equal(await button('Retry sync').count(),1);
  assert.equal(await button('Reconnect').count(),0);
  await picker.selectOption('b');
  await button('Reconnect').waitFor();
  assert.equal(await button('Disconnect').count(),0);
  assert.equal(await button('Sync now').count(),0);
  assert.equal(await panel.getByText(/7 rows saved/).count(),0);
  await button('Reconnect').click();
  const drawer=p.getByRole('dialog');
  await drawer.getByRole('button',{name:'Sign in with Amazon'}).waitFor();
  await drawer.getByRole('button',{name:'Cancel'}).click();
  await picker.selectOption('a');
  await button('Disconnect').click();
  await panel.getByText(/Disconnect seller SBTEST01/i).waitFor();
  await p.keyboard.press('Escape');
  assert.equal(await button('Confirm disconnect').count(),0);
  await picker.selectOption({label:'Add another source'});
  await drawer.getByRole('button',{name:'Sign in with Amazon'}).waitFor();
  await drawer.getByRole('button',{name:'Cancel'}).click();
  assert.equal(await picker.inputValue(),'a');
  assert.deepEqual(writes,[{action:'sync',id:'a'},{action:'sync',id:'a'}]);
  await p.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Integrations'}).click();
  const {revealAction}=require('../../docs/design/brand-hub-v1.1/action-menu-test.cjs');
  const settings=await revealAction(p,'link','Amazon settings');
  const switchMs=await timing(()=>settings.click());
  t.diagnostic(JSON.stringify({direct,switchMs}));
  assert.ok(direct<1000&&switchMs<1000);
  failRead=true;
  await p.reload();
  await button('Retry').waitFor();
  assert.equal(await button('Connect Amazon Ads').count(),0);
  assert.equal(await button('Import report').count(),1);
  failRead=false;
  await button('Retry').click();
  await button('Sync now').waitFor();
  const before=reads;
  await p.goto(origin+'/brand/settings/integrations/shopify?channel=dtc');
  await p.getByRole('heading',{name:'Shopify settings'}).waitFor();
  assert.equal(await panel.count(),0);
  assert.equal(reads,before);
  assert.equal(writes.length,2);
});
