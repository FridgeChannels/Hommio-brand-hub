const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {pathToFileURL} = require('node:url');

const saved = new Map(), pages = new Map(), actions = new Map();
let channel = 'dtc';
const Hub = {
  page: (name, callback)=>pages.set(name,callback), action:(name, callback)=>actions.set(name,callback),
  channel:()=>channel, afterRender:()=>{}, mockTag:()=>'mockdata',
  get:(key,fallback)=>saved.get(channel+key)??fallback, set:(key,value)=>saved.set(channel+key,value),
  h:String, head:({title,actions,desc})=>[title,actions,desc].join(' '), badge:String,
  icon:()=>'',button:(name)=>name,link:(name,route)=>name+' '+route,classicLink:(name,route)=>name+' '+route,
  toast:()=>{},render:()=>{},go:()=>{},empty:(...args)=>args.join(' '),
  magnetSummary:()=>({batches:[{id:'BAT-024',name:'Roastery run'},{id:'BAT-021',name:'Early roast'}],campaigns:[{id:'CMP-012',name:'Morning ritual'}]}),
  resources:()=>[],colorField:()=>'',consumerFrame:()=>''
};
const sandbox={window:{Hub},URL,Intl,URLSearchParams,console};
const execute=name=>vm.runInNewContext(fs.readFileSync(path.join(__dirname,name),'utf8'),sandbox);
if(fs.existsSync(path.join(__dirname,'metric-library.js')))execute('metric-library.js');
execute('insights.js');
function view(relative,query=''){
  const uri='/brand/'+relative,prefix=[...pages.keys()].filter(x=>uri===x||uri.startsWith(x+'/')).sort((a,b)=>b.length-a.length)[0];
  assert.ok(prefix,uri);
  Hub.ctx={path:uri,query:new URLSearchParams(query)};
  return pages.get(prefix)(uri,Hub.ctx.query);
}
assert.match(view('analytics'),/Metric library/);
assert.match(view('analytics'),/data-analyse-metric="active_household"/);
assert.match(view('analytics'),/metrics for this month/);
assert.match(view('analytics'),/Load sample data/);
const shopifySettings=view('settings/integrations/shopify');
assert.match(shopifySettings,/UTM/);
assert.ok(shopifySettings.includes('utm_source=hommio'),'Shopify settings show the DTC tracking value');
assert.doesNotMatch(shopifySettings,/View live tracking/,'Shopify settings omits the live tracking action');
assert.doesNotMatch(view('settings/integrations'),/settings\/tracking/);
assert.match(view('settings/account'),/Log out/);
for(const [id,required] of [['shopify','Customer Account API'],['klaviyo','OAuth'],['toki','API key']]){
  assert.ok(view('settings/integrations/'+id).includes(required),id);
}
const first=Hub.insightTotals();
actions.get('in-refresh-sample')();
assert.notDeepEqual(first,Hub.insightTotals());
assert.match(view('analytics'),/Run scheduled update/);
channel='amazon';
assert.equal(Hub.insightTotals(7,3).active,0,'Amazon card activity starts with its first delivered batch on December 1.');
const amazonSettings=view('settings/integrations/amazon');
assert.match(amazonSettings,/Attribution tag/);
assert.match(amazonSettings,/tag=hommio-20/);
assert.doesNotMatch(amazonSettings,/View live tracking/,'Amazon Tracking omits the live tracking action');
assert.doesNotMatch(view('settings/integrations'),/settings\/tracking/);
assert.match(view('settings/integrations'),/Amazon/);
assert.doesNotMatch(view('settings/integrations'),/Shopify/);
assert.match(view('analytics'),/Amazon metrics for this month/);
assert.match(view('analytics'),/Load sample data/);
assert.notDeepEqual(first,Hub.insightTotals());
console.log('Two channel catalogs, platform reports, paired provider settings, tracking and account paths passed.');

if(process.argv.includes('--browser')) runBrowser().catch(e=>{console.error(e);process.exitCode=1;});
async function runBrowser(){
  const {chromium}=require('playwright'),browser=await chromium.launch();
  const entry=process.env.HUB_PREVIEW_ORIGIN || pathToFileURL(path.join(__dirname,'index.html')).href+'#', ctx=await browser.newContext({viewport:{width:1280,height:900}});
  const checkTracking=async(page,value)=>{
    const panel=page.locator('section.panel').filter({has:page.locator('[data-tracking-value]')});
    assert.equal(await panel.locator('[data-tracking-value]').innerText(),value);
    assert.match(await panel.innerText(),/Read only/);
    assert.match(await panel.innerText(),/mockdata/);
    assert.equal(await panel.getByRole('link',{name:'View live tracking',exact:true}).count(),0);
  };
  try{
    const page=await ctx.newPage(),direct=route=>page.goto(entry+'/brand/'+route);
    page.setDefaultTimeout(4500);
    await direct('analytics');
    const metricButton=page.getByRole('button',{name:'Metric library',exact:true});
    await metricButton.click();
    const dialog=page.getByRole('dialog');
    await dialog.getByRole('checkbox',{name:'Search volume',exact:true}).check();
    await dialog.getByRole('checkbox',{name:'Cumulative revenue',exact:true}).uncheck();
    await dialog.getByRole('button',{name:'Move Revenue Household earlier',exact:true}).click();
    await dialog.getByRole('button',{name:'Save metrics',exact:true}).click();
    const selected=page.locator('[data-analyse-metric]');
    assert.deepEqual(await selected.evaluateAll(els=>els.map(e=>e.dataset.analyseMetric)),['revenue_household','active_household','search_volume']);
    await page.reload();
    assert.equal(await selected.count(),3);
    const channelPick=page.getByRole('combobox',{name:'Sales channel',exact:true});
    const changeChannel=async value=>{
      const previous=await page.evaluate(()=>performance.timeOrigin);
      await channelPick.selectOption(value);
      await page.waitForFunction(origin=>performance.timeOrigin!==origin && document.readyState==='complete',previous);
    };
    await changeChannel('amazon');
    await page.locator('[data-analyse-metric]').first().waitFor();
    assert.deepEqual(await selected.evaluateAll(els=>els.map(e=>e.dataset.analyseMetric)),['active_household','revenue_household','cumulative_revenue']);
    await metricButton.click();
    assert.equal(await dialog.getByRole('checkbox',{name:'Points issued',exact:true}).count(),0);
    await dialog.getByRole('checkbox',{name:'Amazon jump',exact:true}).check();
    await dialog.getByRole('button',{name:'Save metrics',exact:true}).click();
    await direct('settings/integrations?channel=amazon');
    const providers=page.locator('main .in-provider h2');
    assert.deepEqual(await providers.allTextContents(),['Amazon']);
    for(const width of [1161,390]){
      await page.setViewportSize({width,height:width===390?844:960});
      const cardWidth=async()=>page.locator('.in-provider').first().evaluate(card=>{
        const rect=card.getBoundingClientRect(), heading=card.querySelector('h2').getBoundingClientRect();
        return {width:rect.width,gridWidth:card.parentElement.getBoundingClientRect().width,
          inset:heading.left-rect.left,overflows:document.documentElement.scrollWidth>innerWidth};
      });
      await direct('settings/integrations?channel=dtc');
      const shopify=await cardWidth();
      await direct('settings/integrations?channel=amazon');
      const amazon=await cardWidth();
      assert.ok(amazon.inset>=12,'Provider title has breathing room inside the card');
      assert.equal(amazon.width,shopify.width,'Amazon and Shopify use the same card width');
      assert.ok(width===390?amazon.width===amazon.gridWidth:amazon.width<amazon.gridWidth*.75);
      assert.equal(amazon.overflows,false);
    }
    await page.setViewportSize({width:1280,height:900});
    assert.equal(await page.getByRole('link',{name:'Tracking',exact:true}).count(),0);
    const amazonCard=page.locator('main article').filter({has:page.getByRole('heading',{name:'Amazon',exact:true})});
    for(const operation of ['Disconnect','Connect']){
      await amazonCard.getByRole('button',{name:operation,exact:true}).click();
      await page.getByRole('dialog').getByRole('button',{name:operation,exact:true}).click();
      await amazonCard.getByText(operation==='Connect'?'Connected':'Disconnected',{exact:true}).waitFor();
    }
    await page.getByRole('link',{name:'Amazon settings',exact:true}).click();
    assert.match(await page.getByRole('link',{name:'Open Amazon setup'}).getAttribute('href'),/reorder\/settings\/amazon/);
    await checkTracking(page,'tag=hommio-20');
    await page.getByText('Open original workspace',{exact:true}).click();
    assert.equal(await page.getByRole('link',{name:'Channel tracking',exact:true}).getAttribute('href'),'http://localhost:8080/tracking');
    await direct('settings/account?channel=amazon');
    await direct('settings/tracking?channel=amazon&returnTo=%2Fbrand%2Fdashboard');
    await checkTracking(page,'tag=hommio-20');
    assert.match(page.url(),/\/settings\/integrations\/amazon\?/);
    assert.ok(page.url().includes('returnTo=%2Fbrand%2Fdashboard'));
    await page.goBack();
    await page.getByRole('heading',{name:'Account',exact:true}).waitFor();
    await changeChannel('dtc');
    await direct('analytics');
    assert.deepEqual(await selected.evaluateAll(els=>els.map(e=>e.dataset.analyseMetric)),['revenue_household','active_household','search_volume']);
    const before=await page.locator('[data-analyse-metric="active_household"] strong').innerText();
    await page.getByRole('button',{name:'Load sample data',exact:true}).click();
    assert.notEqual(await page.locator('[data-analyse-metric="active_household"] strong').innerText(),before);
    await page.getByRole('button',{name:'Run scheduled update',exact:true}).click();
    await direct('settings/integrations');
    assert.equal(await page.getByRole('link',{name:'Tracking',exact:true}).count(),0);
    await page.getByRole('link',{name:'Shopify settings',exact:true}).click();
    await checkTracking(page,'utm_source=hommio');
    const merchantLink=page.getByRole('link',{name:'Manage merchant authorization',exact:true});
    assert.match(await merchantLink.getAttribute('href'),/brand-config\?section=shopify$/);
    await page.getByRole('heading',{name:'Customer Account API',exact:true}).waitFor();
    const realLink=page.getByRole('link',{name:'Configure consumer sign-in',exact:true});
    assert.match(await realLink.getAttribute('href'),/brand-config.*shopify/);
    assert.equal(await page.locator('input[type="password"]').count(),0);
    await direct('settings/account');
    assert.match(await page.locator('main').innerText(),/@/);
    assert.match(await page.getByRole('link',{name:'Log out',exact:true}).getAttribute('href'),/section=account/);
    await direct('settings/tracking?channel=dtc&returnTo=%2Fbrand%2Fdashboard');
    await checkTracking(page,'utm_source=hommio');
    assert.match(page.url(),/\/settings\/integrations\/shopify\?/);
    assert.ok(page.url().includes('returnTo=%2Fbrand%2Fdashboard'));
    await page.goBack();
    await page.getByRole('heading',{name:'Account',exact:true}).waitFor();
    await page.setViewportSize({width:390,height:844});
    for(const route of ['analytics','settings/account','settings/tracking','settings/integrations/shopify']){
      await direct(route);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),route);
    }
    const timed=[
      ['settings/integrations','.in-provider:has(.in-logo-image) .badge','settings/integrations/shopify','Integrations'],
      ['settings/integrations?channel=amazon','.in-provider-top .badge','settings/integrations/amazon?channel=amazon','Integrations'],
      ['settings/integrations?channel=amazon','.in-provider-top .badge','settings/integrations/amazon?channel=amazon','Integrations',390],
      ['settings/integrations/amazon?channel=amazon','[data-tracking-value]','settings/integrations?channel=amazon','Amazon settings'],
      ['settings/integrations/amazon?channel=amazon','[data-tracking-value]','settings/integrations?channel=amazon','Amazon settings',390],
      ['settings/account','.in-facts dd','settings/integrations','Account'],
      ['settings/integrations/shopify?channel=dtc','[data-tracking-value]','settings/integrations?channel=dtc','Shopify settings'],
      ['settings/integrations/shopify?channel=dtc','[data-tracking-value]','settings/integrations?channel=dtc','Shopify settings',390],
      ['settings/integrations/klaviyo','.in-facts dd','settings/integrations','Klaviyo settings'],
      ['settings/integrations/toki','.in-facts dd','settings/integrations','Toki / Loyalty settings'],
      ['settings/integrations/amazon?channel=amazon','.in-facts dd','settings/integrations?channel=amazon','Amazon settings']
    ];
    for(const [path,field,source,label,width=1280] of timed){
      const c=await browser.newContext({viewport:{width,height:width===390?844:900}});
      try{
        const fresh=await c.newPage(),amazonTracking=path==='settings/integrations/amazon?channel=amazon';
        const checkTimedTracking=async()=>{
          if(field!=='[data-tracking-value]')return;
          await checkTracking(fresh,amazonTracking?'tag=hommio-20':'utm_source=hommio');
          if(amazonTracking)assert.equal(await fresh.getByText('Open original workspace',{exact:true}).isVisible(),true);
        };
        const paint=()=>fresh.locator(field).first().evaluate(el=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
          const rect=el.getBoundingClientRect();
          r(rect.top>=0 && rect.bottom<=innerHeight ? performance.now() : Infinity);
        }))));
        await fresh.goto(entry+'/brand/'+path,{waitUntil:'domcontentloaded'});await fresh.locator(field).first().waitFor();
        const first=Math.round(await paint());
        await checkTimedTracking();
        await fresh.goto(entry+'/brand/'+source);
        if(path==='settings/integrations/toki')await fresh.evaluate(()=>{Hub.setConnection('toki',true);Hub.render();});
        await fresh.evaluate(()=>document.addEventListener('click',()=>{window.metricNavAt=performance.now();},{once:true,capture:true}));
        const navigation=path==='settings/account'?'#nav-settings':'main';
        await fresh.locator(navigation).getByRole('link',{name:label,exact:true}).first().click();await fresh.locator(field).first().waitFor();
        const switched=Math.round(await paint()-await fresh.evaluate(()=>window.metricNavAt));
        await checkTimedTracking();
        console.log(path,width+'px',first+' ms direct / '+switched+' ms navigation');
        assert.ok(first<1000&&switched<1000,path+' sample data within 1s');
      }finally{await c.close();}
    }
    console.log('Browser completed DTC and Amazon metric preferences and authorization routes, sample sync, account and mobile.');
  }finally{await browser.close();}
}
