// Run with node --test docs/design/brand-hub-v1.1/magnets.check.cjs
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

function load() {
  const views = new Map(), events = new Map(), store = new Map();
  const Hub = {
    page: (key, fn) => views.set(key, fn), action: (key, fn) => events.set(key, fn),
    afterRender: () => {}, listFooter: () => '',
    h: s => String(s ?? ''), icon: () => '', badge: s => s, empty: (...args) => args.join(' '),
    button: (s,a,o={}) => '<button data-do="'+a+'" '+(o.attrs || '')+'>'+s+'</button>',
    link: (s,url) => '<a href="'+url+'">'+s+'</a>',
    backLink: (s,url) => Hub.link(s,url),
    goBack: () => false,
    actionMenu: (_label,...items) => items.join(''),
    consumerPreview: () => '',
    previewBrand: () => ({}),
    head: o => Object.values(o).join(' '), pageSearch: label => label, get: (k, d) => store.has(k) ? store.get(k) : d,
    set: (k, v) => store.set(k, JSON.parse(JSON.stringify(v))), toast: s => Hub.feedback=s,
    resources: t => [{id: t+'-1',name:'Sample '+t}], close: () => {},
    dialog: (a,b,c) => {Hub.modal = [a,b,c].join(' ')},
    render() { return Hub.go(Hub.url); },
    go(url) {
      Hub.url=url;
      const u = new URL(url,'https://example.org');
      Hub.ctx = {path:u.pathname,query:u.searchParams};
      const route = [...views.keys()].filter(p=>u.pathname.startsWith(p)).sort((a,b)=>b.length-a.length)[0];
      return Hub.html = views.get(route)(u.pathname,u.searchParams);
    }
  };
  const document = {baseURI:'file:///index.html',querySelector: () => null, getElementById:()=>null,addEventListener:()=>{}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'magnets.js'),'utf8'),
    {window:{Hub}, Hub, document, URL, URLSearchParams, console, Date, structuredClone, Intl});
  const act = (name, data={}, value='') => events.get(name)({dataset:data,value},{type:'click'});
  return {Hub,act};
}

test('order to batch preserves fulfillment identity; no brand creation', () => {
  const {Hub}=load();
  assert.match(Hub.go('/brand/orders/ORD-1048'), /2,400/);
  assert.match(Hub.html,/BATCH-1048-01/);
  assert.doesNotMatch(Hub.go('/brand/magnets/batches'),/New Batch|Create batch/i);
  assert.match(Hub.go('/brand/magnets/batches/BATCH-1048-01'),/Version History/i);
});

test('same-route wizard builds household audience, partial overrides and review before publishing', () => {
  const {Hub,act}=load();
  const url='/brand/magnets/campaigns/new';
  assert.match(Hub.go(url),/Basic Information/i);
  act('mx-input',{field:'name'},'Test morning');
  act('mx-step',{step:'1'});
  assert.equal(Hub.url,url);
  assert.match(Hub.html,/Matched households/i);
  assert.doesNotMatch(Hub.html,/Batch selector/i);
  act('mx-step',{step:'2'});
  assert.match(Hub.html,/Inherit/i);
  act('mx-toggle',{key:'screen'});
  act('mx-input',{field:'screen'},'A fresh start');
  act('mx-step',{step:'3'});
  assert.match(Hub.html,/Resource availability/i);
  act('mx-preview');
  assert.match(Hub.url,/\/brand\/magnets\/preview/);
  assert.match(Hub.html,/Winning campaign/i);
  assert.match(Hub.html,/Field sources/i);
  act('mx-preview-back');
  assert.match(Hub.html,/A fresh start/);
  act('mx-publish');
  assert.match(Hub.modal,/Confirm publish/i);
  act('mx-confirm');
  assert.match(Hub.url,/campaigns\/CMP-/);
  assert.match(Hub.html,/Test morning/);
  assert.ok(Hub.magnetSummary().campaigns.some(c=>c.name==='Test morning' && c.status==='Active'));
});

test('batch default drafts publish through shared preview and retain a previous version', () => {
  const {Hub,act}=load();
  Hub.go(Hub.batchConfigurationPath('BATCH-1048-01'));
  act('mx-input',{field:'screen'},'Hand-brewed favourites');
  act('mx-preview');
  assert.match(Hub.html,/Hand-brewed favourites/);
  act('mx-preview-back');
  act('mx-publish');
  assert.match(Hub.modal,/1,000/);
  act('mx-confirm');
  act('mx-tab',{tab:'Version History'});
  assert.match(Hub.html,/v3/i);
  assert.match(Hub.html,/v2/i);
});

test('equal priorities still require resolution before publishing a brand module', () => {
  const {Hub,act}=load();
  Hub.go('/brand/magnets/campaigns/new');
  act('mx-input',{field:'name'},'Priority test');act('mx-input',{field:'priority'},'2');
  act('mx-toggle',{key:'belonging'});act('mx-step',{step:'3'});
  assert.match(Hub.html,/Equal priority with Morning ritual/);
  assert.doesNotMatch(Hub.html,/Entitlement compatibility|affected cards across/);
  act('mx-publish');assert.match(Hub.modal,/Resolve before publishing/);
  act('mx-preview');assert.match(Hub.html,/Priority decision pending/);
});

test('all six brand modules can be configured on both previously limited batches', () => {
  const {Hub,act}=load();
  for (const id of ['BATCH-1047-01','BATCH-1045-01']) {
    const overview=Hub.go('/brand/magnets/batches/'+id);
    assert.doesNotMatch(overview,/Purchased modules/);
    Hub.go(Hub.batchConfigurationPath(id));
    for (const field of ['product','utility','belonging','points','rewards']) {
      assert.ok(Hub.html.includes('data-key="'+field+'"'), id+' must let the brand choose '+field);
    }
    assert.match(Hub.html,/aria-label="Headline"/);
    act('mx-preview');
    assert.match(Hub.html,/Sample community/);
    assert.match(Hub.html,/Sample points/);
    assert.doesNotMatch(Hub.html,/not purchased/i);
  }
});

test('a saved sparse batch and draft expose new modules and preserve actual selections and history', () => {
  const {Hub,act}=load();
  const original={screen:'Original welcome',product:'products-1',rewards:'rewards-1'};
  const history={v:1,date:'2026-11-24',title:'Original choices',values:original};
  Hub.set('mx.batch.BAT-022',{v:1,values:original,history:[history],updated:history.date});
  Hub.set('mx.batchdraft.BAT-022',{...original,screen:'My edited welcome'});
  Hub.go(Hub.batchConfigurationPath('BATCH-1045-01'));
  assert.match(Hub.html,/My edited welcome/);
  assert.match(Hub.html,/No resource selected/);
  assert.ok(Hub.html.includes('data-key="belonging"'));
  Hub.pickResource=(type,choose)=>choose(Hub.resources(type)[0]);
  act('mx-pick',{key:'belonging'});
  act('mx-preview');
  assert.match(Hub.html,/My edited welcome/);
  assert.match(Hub.html,/Sample community/);
  act('mx-preview-back');
  act('mx-publish');
  assert.match(Hub.modal,/Confirm publish/);
  act('mx-confirm');
  const batch=Hub.get('mx.batch.BATCH-1045-01');
  assert.deepEqual(batch.values,{...original,screen:'My edited welcome',belonging:'community-1'});
  assert.deepEqual(batch.history[1],history);
});

test('a campaign override reaches cards in previously limited batches and still checks its audience', () => {
  const {Hub,act}=load();
  Hub.go('/brand/magnets/campaigns/new');
  act('mx-input',{field:'name'},'Community morning');
  act('mx-input',{field:'priority'},'1');
  act('mx-toggle',{key:'belonging'});
  act('mx-step',{step:'3'});
  act('mx-preview');
  act('mx-household',{},'HH-03602');
  assert.match(Hub.html,/BATCH-1045-01/);
  assert.match(Hub.html,/Belonging<\/small><b>Sample community/);
  assert.match(Hub.html,/Belonging<\/strong><small class="mx-campaign-source">Campaign/);
  act('mx-preview-back');
  act('mx-publish');
  assert.match(Hub.modal,/Confirm publish/);
  act('mx-rule-add');
  act('mx-rule',{index:'1',key:'attr'},'ritual');
  act('mx-rule',{index:'1',key:'val'},'Weekend brewer');
  act('mx-publish');
  assert.match(Hub.modal,/Resolve before publishing/);
  assert.match(Hub.modal,/0 households/);
});

test('draft surveys cannot be published onto a batch, while the editable selection is kept', () => {
  const {Hub,act}=load();
  Hub.resources=t=>[{id:t+'-1',name:'Sample '+t,status:t==='surveys'?'Draft':undefined}];
  Hub.go(Hub.batchConfigurationPath('BATCH-1048-01'));
  act('mx-publish');
  assert.match(Hub.modal,/Resolve before publishing/);
  assert.match(Hub.modal,/Utility/);
});

const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright');
const {revealAction}=require('./action-menu-test.cjs');
const url=pathToFileURL(path.join(__dirname,'index.html')).href;
test('brand operator edits a batch and publishes a household campaign from the desktop and mobile shell', async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:960}});
    const errs=[];page.on('pageerror',e=>errs.push(e.message));
    page.setDefaultTimeout(5000);
    const main=page.locator('main'),modal=page.locator('dialog[open]');
    const button=(label,scope=main)=>scope.getByRole('button',{name:label,exact:true});
    const link=(label,scope=main)=>scope.getByRole('link',{name:label,exact:true});
    await page.goto(url+'#/brand/orders');
    await link('ORD-1048').waitFor();await link('ORD-1048').click();
    const item=main.locator('.order-items-table').getByRole('row').filter({hasText:'Daily ritual magnet'});
    assert.equal(await item.getByRole('cell',{name:'2,400',exact:true}).count(),1);
    await link('BATCH-1048-01').click();await button('Cards').click();
    await main.getByRole('textbox',{name:'Search cards or households'}).fill('HH-00003');
    await button('CARD-00003').click();assert.match(await modal.innerText(),/HH-00003/);await button('Close',modal).last().click();
    await page.goto(url+'#/brand/magnets/batches?order=ORD-1048');
    await (await revealAction(main.locator('[data-box-id="BATCH-1048-01"]'),'link','Configure')).click();
    await main.getByRole('textbox',{name:'Headline'}).fill('A gentler start');
    await button('Choose resource').first().click();await modal.getByRole('button',{name:/La Mesa/}).click();
    await button('Preview').click();assert.match(await main.innerText(),/A gentler start/);
    await button('Back to batch').click();await button('Publish').click();
    assert.match(await modal.innerText(),/1,000 cards/);await button('Confirm publish',modal).click();
    await button('Version History').click();await button('Compare versions').first().click();
    assert.match(await modal.innerText(),/A gentler start/);await button('Close',modal).last().click();
    await button('Cards').click();
    const nav=page.getByRole('navigation',{name:'Main navigation'});
    await nav.getByRole('link',{name:'Products',exact:true}).click();
    await button('Open La Mesa single origin').click();
    await button('BATCH-1048-01',modal).click();
    assert.match(await main.innerText(),/These fields apply to cards in this batch/);
    await nav.getByRole('link',{name:'Banner',exact:true}).click();
    await link('Create Banner').click();
    await button('Next').click();
    assert.match(await main.getByRole('alert').innerText(),/Enter a banner name/);
    await main.getByRole('textbox',{name:'Banner name'}).fill('Decaf after dark');await main.getByRole('combobox',{name:'Priority'}).selectOption('1');
    await button('Save draft').click();
    const route=page.url();
    await page.reload();
    assert.equal(await main.getByRole('textbox',{name:'Banner name'}).inputValue(),'Decaf after dark');
    await button('Next').click();await button('Add condition').click();
    await main.getByLabel('Match conditions').selectOption('OR');
    await button('Next').click();
    await main.locator('[data-change=mx-toggle][data-key=screen]').check();
    await main.getByRole('textbox',{name:'Headline'}).fill('A quiet evening cup');
    await main.locator('[data-change=mx-toggle][data-key=product]').check();
    await button('Choose resource').click();await modal.getByRole('button',{name:/Evening decaf/}).click();
    await button('Next').click();assert.equal(page.url(),route);
    await button('Preview experience').click();assert.equal(await main.getByLabel('Batch',{exact:true}).count(),0);
    assert.match(await main.innerText(),/A quiet evening cup/);
    await main.getByLabel('Coffee ritual',{exact:true}).selectOption('Weekend brewer');
    await main.getByLabel('Tap activity',{exact:true}).selectOption('First tap');assert.match(await main.innerText(),/A gentler start/);
    await button('Back to banner').click();
    await button('Publish').click();await button('Confirm publish',modal).click();assert.match(page.url(),/CMP-/);
    assert.match(await main.innerText(),/Decaf after dark/);
    await button('Pause').click();assert.match(await main.innerText(),/Paused/);await button('Resume').click();
    await button('End').click();await button('End Banner',modal).click();assert.match(await main.innerText(),/Ended/);
    await page.reload();await main.getByRole('heading',{name:'Decaf after dark'}).waitFor();
    assert.equal(await main.getByRole('button',{name:'Edit',exact:true}).count(),0);
    await page.setViewportSize({width:390,height:844});
    await page.goto(url+'#/brand/magnets/campaigns/CMP-012');
    await main.getByRole('heading',{name:'Morning ritual'}).waitFor();
    await button('Preview experience').click();
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
    assert.deepEqual(errs,[]);
  } finally{await browser.close();}
});

test('a legacy batch Experience link opens Overview and the configuration URL still opens configuration', () => {
  const {Hub,act}=load();
  Hub.go('/brand/magnets/batches/BATCH-1048-01');
  act('mx-tab',{tab:'Cards'});
  assert.match(Hub.html,/Search cards or households/);
  Hub.go('/brand/orders');
  Hub.go('/brand/magnets/batches/BATCH-1048-01?tab=Experience');
  assert.match(Hub.html,/Batch overview/);
  assert.doesNotMatch(Hub.html,/>Experience<\/button>|Default experience|Edit experience/);
  Hub.go(Hub.batchConfigurationPath('BATCH-1048-01'));
  assert.match(Hub.html,/Batch configuration/);
  assert.doesNotMatch(Hub.html,/>Experience<\/button>/);
});

test('each box has its own configuration, preview, publication and card membership', () => {
  const {Hub,act} = load();
  const directory = '/brand/magnets/batches';
  const ids = ['BATCH-1048-01','BATCH-1048-02','BATCH-1048-03'];
  const batches = Hub.magnetSummary().batches.filter(b => ids.includes(b.id));
  assert.deepEqual(Array.from(batches,b=>b.quantity),[1000,800,600]);
  for (const id of ids) assert.match(Hub.go(directory),new RegExp(id));
  Hub.go(Hub.batchConfigurationPath(ids[1]));
  act('mx-input',{field:'screen'},'Second batch only');
  act('mx-preview');
  assert.match(Hub.html,/Second batch only/);
  act('mx-preview-back');
  act('mx-publish');
  assert.match(Hub.modal,/800/);
  act('mx-confirm');
  assert.match(Hub.html,/Batch overview/);
  assert.equal(Hub.get('mx.batch.'+ids[1]).values.screen,'Second batch only');
  for (const id of [ids[0],ids[2]]) {
    assert.doesNotMatch(Hub.go(directory+'/'+id+'?tab=Experience&edit=1'),/Second batch only/);
    assert.equal(Hub.get('mx.batch.'+id,null),null);
  }
  assert.match(Hub.go(directory+'/'+ids[1]+'?tab=Cards'),/SN-01001/);
  assert.doesNotMatch(Hub.html,/SN-00001/);
});
