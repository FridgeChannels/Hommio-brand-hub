const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const origin='http://127.0.0.1:4180';
const account={customer:{nickname:'Account nickname',id:23},authUser:{id:'qa'},access:{role:'Member',canWriteConfig:false}};
const paint=locator=>locator.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));
async function workspace(t,channel='dtc'){
  const browser=await chromium.launch({channel:'chrome'});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1280,height:900},timezoneId:'Pacific/Honolulu'});
  page.setDefaultTimeout(3500);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  t.after(()=>assert.deepEqual(errors,[]));
  const html=readFileSync(join(__dirname,'index.html'),'utf8')
    .replace('<head>','<head><base href="/brand-ui-assets/"><script type="application/json" id="brand-account">'+JSON.stringify(account)+'</script>')
    .replace('<!-- first business read -->',()=>'<script>'+readFileSync(join(__dirname,'first-resource-read.js'),'utf8')+'</script>');
  await page.route(origin+'/brand/**',route=>route.fulfill({contentType:'text/html',body:html}));
  const state={calls:[],count:32};
  await page.route('**/api/**',async route=>{
    const url=new URL(route.request().url()),q=url.searchParams;
    const send=json=>route.fulfill({json});
    if(url.pathname==='/api/auth/me')return send(account);
    if(url.pathname==='/api/brand/identity')return send({brand:{brandName:'VOLTERRA'}});
    if(url.pathname!=='/api/admin/dashboard-metrics')return send({});
    const range=q.get('range')||'month';
    const selected=q.get('channel');
    const value=state.count+(range==='custom'?10:range==='7'?7:0);
    state.calls.push({range,scope:q.get('scope'),channel:selected,from:q.get('from'),to:q.get('to')});
    if(state.firstError&&q.get('scope'))return route.fulfill({status:503,json:{}});
    if(q.get('scope'))return send({channel:selected,activeHouseholds:value,totalCardOpens:70});
    if(state.hold===range)await state.gate.promise;
    if(state.fail)return route.fulfill({status:503,json:{}});
    const day=q.get('from')||'2026-11-01';
    return send({channel:selected,from:day+'T05:00:00Z',to:(q.get('to')||day)+'T23:00:00Z',
      readings:[{key:'active_household',display:String(value),series:[{date:day,value}]},
        {key:'points_issued',display:'15'},{key:'points_action_completion',items:[{label:'First tap',value:3}]}],
      reports:[],partialReports:1,products:[{label:'=2+2',clicks:10,visits:2,impressions:null},
        {label:'Tea, "A"',clicks:3,visits:0,impressions:20}],
      coupon:selected==='dtc'?{claims:5,storeVisits:3}:undefined,
      community:{enabled:true,total:6,productClicks:2,impressions:15,contentClicks:3,products:[],
        posts:[{title:'Community tea',source:'instagram',productClicks:2,impressions:15,contentClicks:3}]},
      ...state.extra
    });
  });
  const go=(query='')=>page.goto(origin+'/brand/analytics?channel='+channel+query,{waitUntil:'domcontentloaded'});
  const button=name=>page.getByRole('button',{name,exact:true});
  const active=n=>page.locator('[data-analyse-metric="active_household"] strong').filter({hasText:new RegExp('^'+n+'$')});
  const range=page.getByRole('combobox',{name:'Date range'});
  const download=async()=>{
    const [file]=await Promise.all([page.waitForEvent('download'),button('Export CSV').click()]);
    return {name:file.suggestedFilename(),text:readFileSync(await file.path(),'utf8')};
  };
  return {page,state,range,button,active,go,download};
}
test('Analytics range, ranking sort, refresh failure, retry and downloaded CSV use one snapshot',async t=>{
  const {page,state,range,button,active,go,download}=await workspace(t);
  await go('&range=custom&from=2026-11-01&to=2026-11-02');
  const direct=await paint(active(42));
  await page.getByText(/Last refreshed/).first().waitFor();
  assert.deepEqual(state.calls.map(x=>[x.range,x.from,x.to,x.scope]),['active-households',null].map(scope=>['custom','2026-11-01','2026-11-02',scope]));
  assert.match(await page.locator('.in-attribution').innerText(),/Nov 1, 2026.*Nov 2, 2026/);
  assert.doesNotMatch(await page.locator('.in-live-controls').innerText(),/New_York|Brand time|E[DS]T/);
  assert.match(await page.locator('.in-live-meta').innerText(),/Last refreshed .*HST/);
  await page.getByText(/partial report/i).first().waitFor();
  assert.doesNotMatch(await page.locator('#analytics-belonging').innerText(),/this month/i);
  const table=page.getByRole('table',{name:'Product ranking'});
  await table.getByRole('button',{name:'Click',exact:true}).click();
  const first=table.locator('tbody tr').first();
  assert.match(await first.innerText(),/Tea,/);
  state.fail=true;
  await button('Refresh').click();
  await page.getByRole('alert').filter({hasText:/refresh/i}).waitFor();
  await active(42).waitFor();
  state.fail=false;state.count=51;
  await button('Try again').first().click();
  await active(61).waitFor();
  await page.locator('#feedback.visible').getByText('Analytics refreshed.',{exact:true}).waitFor();
  assert.match(await first.innerText(),/Tea,/);
  const before=state.calls.length;
  const file=await download();
  assert.equal(state.calls.length,before);
  assert.doesNotMatch(file.text,/New_York|Brand time|E[DS]T/);
  assert.match(file.text,/HST/);
  assert.equal(file.name,'VOLTERRA_Analytics_DTC_2026-11-01_2026-11-02.csv');
  assert.match(file.text,/VOLTERRA/);
  assert.doesNotMatch(file.text,/Account nickname/);
  for(const term of ['Active Household','61','Daily trends','Product ranking','Rewards','First tap','Community tea','Tea, ""A""',"'=2+2"])assert.ok(file.text.includes(term),term);
  assert.ok(file.text.indexOf('Tea,')<file.text.indexOf("'=2+2"));
  for(const [width,zoom] of [[809,1],[1280,1],[1440,1],[1920,1],[1280,1.5]]){
    await page.setViewportSize({width,height:900});
    await page.evaluate(z=>document.documentElement.style.zoom=z,zoom);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),String(width));
    assert.ok(await button('Export CSV').isEnabled());
    if(process.env.HUB_QA_SHOTS)await page.screenshot({path:'.playwright-mcp/analytics-'+width+'-'+zoom+'.png'});
  }
  await page.evaluate(()=>document.documentElement.style.zoom=1);
  await range.selectOption('7');await active(58).waitFor();
  await page.getByRole('link',{name:'Products',exact:true}).first().click();
  const link=page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Analytics',exact:true});
  await page.evaluate(()=>document.addEventListener('click',e=>window.qaStart=e.timeStamp,{once:true,capture:true}));
  await link.click();
  const sidebar=await paint(active(51))-await page.evaluate(()=>window.qaStart);
  t.diagnostic('DTC direct/sidebar ms '+direct+'/'+sidebar);
  assert.ok(direct<1000&&sidebar<1000);
});
test('Amazon presets and custom validation, stale responses and refresh retain the selected report',async t=>{
  const {page,state,range,button,active,go,download}=await workspace(t,'amazon');
  await go();
  const direct=await paint(active(32));
  assert.equal(await range.inputValue(),'month');
  for(const preset of ['today','yesterday','30','90','last-month','month']){
    await range.selectOption(preset);
    await page.waitForFunction(()=>!document.querySelector('[data-do="in-export-csv"]')?.disabled);
    assert.equal(state.calls.at(-1).range,preset);
  }
  state.gate=Promise.withResolvers();state.hold='7';
  await range.selectOption('7');await active(39).waitFor();
  assert.ok(await button('Export CSV').isDisabled());
  await range.selectOption('custom');
  await page.getByLabel('Start date').fill('2026-11-02');
  await page.getByLabel('End date').fill('2026-11-01');
  await button('Apply').click();
  assert.equal(state.calls.at(-1).range,'7');
  await page.getByLabel('End date').fill('2026-11-05');
  await button('Apply').click();
  await active(42).waitFor();
  state.gate.resolve();
  await page.getByText(/Last refreshed/).first().waitFor();
  assert.equal(state.calls.at(-1).to,'2026-11-05');
  const file=await download();
  assert.match(file.name,/AMAZON_2026-11-02_2026-11-05/);
  assert.doesNotMatch(file.text,/Rewards|First tap/);
  await page.reload();await active(42).waitFor();
  state.gate=Promise.withResolvers();state.hold='custom';
  await button('Refresh').click();
  assert.ok(await button('Refreshing…').isDisabled());
  await active(42).waitFor();
  state.gate.resolve();
  await button('Refresh').waitFor();
  assert.ok(state.calls.every(call=>call.channel==='amazon'));
  const nav=page.getByRole('navigation',{name:'Main navigation'});
  await nav.getByRole('link',{name:'Products',exact:true}).click();
  await page.evaluate(()=>document.addEventListener('click',e=>window.qaStart=e.timeStamp,{once:true,capture:true}));
  await nav.getByRole('link',{name:'Analytics',exact:true}).click();
  const sidebar=await paint(active(32))-await page.evaluate(()=>window.qaStart);
  t.diagnostic('Amazon direct/sidebar ms '+direct+'/'+sidebar);
  assert.ok(direct<1000&&sidebar<1000);
});

test('An initial failure is visible, retry recovers and a channel change replaces the entire report',async t=>{
  const {page,state,button,active,go,download,range}=await workspace(t);
  state.firstError=true;
  await go();
  await page.getByRole('alert').filter({hasText:'Couldn’t load analytics. Try again.'}).waitFor();
  assert.ok(await button('Export CSV').isDisabled());
  assert.equal(await page.getByText(/Last refreshed/).count(),0);
  state.firstError=false;
  await button('Try again').click();
  await active(32).waitFor();
  await page.getByRole('region',{name:'Rewards',exact:true}).waitFor();
  await range.selectOption('custom');
  await page.getByLabel('Start date').fill('2024-01-01');
  await page.getByLabel('End date').fill('2025-01-01');
  await button('Apply').click();
  assert.ok(await button('Export CSV').isDisabled());
  assert.ok(await page.getByLabel('End date').evaluate(el=>el.validity.customError));
  state.count=45;
  await page.getByLabel('Sales channel',{exact:true}).selectOption('amazon');
  await active(45).waitFor();
  await page.getByText(/Last refreshed/).first().waitFor();
  assert.equal(await page.getByRole('region',{name:'Rewards',exact:true}).count(),0);
  const file=await download();
  assert.match(file.name,/AMAZON/);
  assert.doesNotMatch(file.text,/Rewards|First tap/);
});

test('Amazon Overview pairs attributed sales and purchases without a Business section',async t=>{
  const {page,state,go,download}=await workspace(t,'amazon');
  state.extra={partialReports:0,reports:[{source:'amazon_attribution',start:'2026-11-01',end:'2026-11-01',currency:'USD',revenue:89.97,orders:3}]};
  await page.setViewportSize({width:987,height:882});
  await go();
  const overview=page.getByRole('region',{name:'Overview',exact:true});
  const purchases=page.locator('[data-analyse-metric="amazon_orders"] strong').getByText('3',{exact:true});
  const direct=await paint(purchases);
  assert.equal(await page.getByRole('region',{name:'Business',exact:true}).count(),0);
  assert.equal(await overview.locator('[data-analyse-metric="cumulative_revenue"] + [data-analyse-metric="amazon_orders"]').count(),1);
  assert.equal(await page.locator('[data-analyse-metric="amazon_orders"]').count(),1);
  assert.match(await overview.innerText(),/89\.97/);
  assert.match(await overview.innerText(),/Amazon Attribution · reported days only/);
  const {text}=await download();
  assert.match(text,/"Overview","","","Attributed purchases","3"/);
  const nav=page.getByRole('navigation',{name:'Main navigation'});
  await nav.getByRole('link',{name:'Products',exact:true}).click();
  await page.getByRole('heading',{name:'Products',exact:true}).waitFor();
  await page.evaluate(()=>document.addEventListener('click',event=>{window.qaStart=event.timeStamp;},{once:true,capture:true}));
  await nav.getByRole('link',{name:'Analytics',exact:true}).click();
  const sidebar=await paint(purchases)-await page.evaluate(()=>window.qaStart);
  t.diagnostic('Amazon purchases direct/sidebar ms '+direct+'/'+sidebar);
  assert.ok(direct<1000&&sidebar>=0&&sidebar<1000);
  for(const [width,zoom] of [[987,1],[820,1],[1366,1.25],[1440,1],[1920,1]]){
    await page.setViewportSize({width,height:882});
    await page.evaluate(z=>document.body.style.zoom=z,zoom);
    assert.ok(await overview.evaluate(el=>{
      const sales=el.querySelector('[data-analyse-metric="cumulative_revenue"]').getBoundingClientRect();
      const orders=el.querySelector('[data-analyse-metric="amazon_orders"]').getBoundingClientRect();
      return sales.top===orders.top && sales.right<orders.left && Math.abs(el.getBoundingClientRect().right-orders.right)<1;
    }),'Sales and purchases should share a row at '+width+'px');
    assert.ok(await purchases.evaluate(el=>{
      const r=el.getBoundingClientRect();
      return r.top>=0 && r.bottom<=innerHeight && r.width>0 && document.documentElement.scrollWidth<=innerWidth;
    }),width+'px at '+zoom);
  }
});

test('Both channel catalogs retain missing data, distinguish report errors and export a true zero',async t=>{
  const {page,state,go,button,active,download}=await workspace(t);
  const {catalogFor,layoutBoards}=await import('../../../src/dashboard/lib/metric-library.js');
  const row={source:'amazon_attribution',start:'2026-11-01',end:'2026-11-02',currency:'USD',revenue:15};
  state.extra={readings:[{key:'active_household',state:'no_activity',display:null}],
    products:null,community:{enabled:false},reports:[row,{...row}],partialReports:0,
    search:{searches:0,hits:0,misses:0,terms:[],series:[]}};
  state.count=0;
  for(const channel of ['dtc','amazon']){
    if(channel==='dtc')await go();
    else await page.getByLabel('Sales channel',{exact:true}).selectOption(channel);
    await page.getByText('Community is off.',{exact:true}).waitFor();
    await page.getByText(/Last refreshed/).first().waitFor();
    await active(0).waitFor();
    const catalog=catalogFor(channel).filter(m=>!['Belonging','Business'].includes(m.board));
    const expected=layoutBoards(catalog.map(m=>m.key),catalog).flatMap(b=>[...b.numbers,...b.panels].map(m=>m.key));
    assert.deepEqual(await page.locator('[data-analyse-metric]').evaluateAll(nodes=>nodes.map(node=>node.dataset.analyseMetric)),expected);
    await page.getByText('Overlapping report periods',{exact:true}).waitFor();
    const file=await download();
    if(channel==='amazon'){
      assert.ok(file.text.includes('"Overview","","","Active cards","0"'));
      assert.ok(!file.text.includes('"Active Household"'));
      assert.ok(file.text.includes('"Overview","","","Attributed purchases","","No purchase report"'));
    }else{
      assert.ok(file.text.includes('"Active Household","0"'));
      assert.ok(!file.text.includes('"Attributed purchases"'));
    }
    assert.ok(file.text.includes('Overlapping report periods'));
    assert.ok(file.text.includes('Community is off'));
    state.extra.products=[];
    state.extra.reports[1].currency='CAD';
    await button('Retry product ranking').click();
    await page.getByText('No products in this channel.').waitFor();
    await page.getByText('Multiple report currencies').waitFor();
    state.extra.products=null;
    state.extra.reports[1].currency='USD';
  }
});

test('Recipe engagement separates reads, additions, confirmed awards and unavailable coverage',async t=>{
  const {page,state,go,button}=await workspace(t);
  state.extra={readings:[{key:'points_issued',display:'25',note:'2 verified · 1 awaiting reconciliation'}],
    recipeEngagement:{tracking:true,rows:[{title:'Citrus Orbit Sunset Cooler',views:3,reads:2,adds:1,rewards:1,points:20,missing:0}]}};
  await go();
  const panel=page.getByRole('region',{name:'Recipe engagement',exact:true}).first();
  const row=panel.getByRole('row').filter({hasText:'Citrus Orbit'});
  await row.waitFor();
  const direct=await paint(row);
  assert.match(await row.innerText(),/3\s+2\s+66\.7%\s+1\s+1\s+20/);
  await page.getByText('2 verified · 1 awaiting reconciliation').waitFor();
  for(const [width,zoom] of [[809,1],[1280,1],[1440,1],[1920,1],[1280,1.5]]){
    await page.setViewportSize({width,height:850});
    await page.evaluate(z=>document.body.style.zoom=z,zoom);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  }
  await page.evaluate(()=>document.body.style.zoom=1);
  state.extra.recipeEngagement.tracking=false;
  await button('Refresh').click();
  await panel.locator('.in-metric-value strong').first().filter({hasText:'—'}).waitFor();
  assert.doesNotMatch(await panel.innerText(),/tracking|administrator|support/i);
  assert.equal(await page.getByRole('link',{name:'Tracking',exact:true}).count(),0);
  assert.doesNotMatch(await row.innerText(),/66\.7%/);
  console.log('Direct recipe row paint',direct);
});

test('DTC shows verified points and recipe activity on direct and sidebar entry within one second',async t=>{
  const {page,state,go}=await workspace(t);
  state.extra={readings:[{key:'points_issued',display:'125',note:'Verified by Toki'}],
    recipeEngagement:{tracking:false,rows:[{title:'Citrus Orbit Sunset Cooler',views:0,reads:0,adds:1,rewards:0,points:0,missing:0}]}};
  const row=page.getByRole('region',{name:'Recipe engagement',exact:true}).getByRole('row').filter({hasText:'Citrus Orbit'});
  const points=page.getByText('125',{exact:true});
  async function visibleReport(){
    await Promise.all([points.waitFor(),row.waitFor(),page.getByText('Verified by Toki',{exact:true}).waitFor()]);
    return paint(row);
  }
  await go();
  const direct=await visibleReport();
  await page.getByRole('link',{name:'Products',exact:true}).first().click();
  await row.waitFor({state:'hidden'});
  state.extra.readings[0].display='145';
  const nav=page.getByRole('navigation',{name:'Main navigation'});
  await page.evaluate(()=>document.addEventListener('click',e=>window.qaStart=e.timeStamp,{once:true,capture:true}));
  await nav.getByRole('link',{name:'Analytics',exact:true}).click();
  await page.getByText('145',{exact:true}).waitFor();
  const sidebar=await paint(row)-await page.evaluate(()=>window.qaStart);
  t.diagnostic('Verified points and recipe row direct/sidebar ms '+direct+'/'+sidebar);
  assert.ok(direct<1000 && sidebar<1000);
});
