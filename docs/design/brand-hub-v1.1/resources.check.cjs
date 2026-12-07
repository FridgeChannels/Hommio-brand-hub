const assert = require('node:assert/strict');
const path = require('node:path');
const pages = new Map();
const actions = new Map();
const store = new Map();
const Hub = {
  page: (key, fn) => pages.set(key, fn),
  action: (key, fn) => actions.set(key, fn),
  afterRender: () => {},
  get: (key, value) => store.has(key) ? store.get(key) : value,
  set: (key, value) => store.set(key, value),
  h: str => String(str ?? ''),
  head: ({title,desc,actions,search}) => [title,desc,search,actions].join(' '),
  pageSearch: label => label,
  icon: name => name,
  badge: value => value,
  mockTag: () => '',
  empty: (...v) => v.join(' '),
  button: (label,action,options) => [label,action,JSON.stringify(options)].join(' '),
  link: (label,url) => label+' '+url,
  connected: provider => provider === 'shopify',
  ctx: {path:'',query:new URLSearchParams()}
};
global.window = {Hub};
require(path.join(__dirname,'resources.js'));
require(path.join(__dirname,'quikr-destinations.js'));
Hub.pointsCoupons=()=>Hub.resources('rewards');
Hub.pointsCouponAvailability=()=>'Available';
require(path.join(__dirname,'points.js'));
Hub.consumerUrl=path=>new URL(path,'https://consumer.example').href;
function view(suffix) {
  const route = '/brand/resources/'+suffix;
  const key = [...pages.keys()].filter(key => route === key || route.startsWith(key+'/')).sort((a,b)=>b.length-a.length)[0];
  assert.ok(key, route);
  Hub.ctx.path = route;
  return pages.get(key)(route,new URLSearchParams());
}
for (const [section,names] of Object.entries({
  products:['Daybreak blend','SKU','Price','Sync'],
  rewards:['Morning ritual','Inventory','Validity'],
  quikr:['Find products','Find offers','Manage subscription','Track an order','Order support','Destination link'],
  surveys:['Find your morning brew','Questions'],
  'surveys/SUR-002':['Question builder','Answer options','Completion','Preview'],
  community:['Official account','Collection rules','First pour of the day'],
  points:['Points Program','Points Earning Rules','Coupon Unlock Rules'],
  membership:['Integration status','Membership levels']
})) {
  const html = view(section);
  names.forEach(name=>assert.ok(html.toLowerCase().includes(name.toLowerCase()), section+' missing '+name));
}
for (const type of ['products','rewards','quikr','surveys','points','community']) {
  const [row] = Hub.resources(type);
  assert.ok(row.id && row.name, type);
}
assert.equal(typeof Hub.pickResource, 'function');
console.log('8 resource views, 6 reusable resource types, shared picker passed');

async function checkProductEdit(browser) {
  const file = require('node:url').pathToFileURL(path.join(__dirname,'index.html')).href;
  const origin = process.env.HUB_RESOURCE_ORIGIN || file+'#';
  const products = origin+'/brand/resources/products?channel=dtc';
  const updatedUrl = 'https://fieldwork.example/products/daybreak-blend?variant=250';
  async function painted(field,expected) {
    return field.evaluate((el,value) => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
      const rect = el.getBoundingClientRect();
      resolve((el.value ?? el.textContent)===value && rect.width>0 && rect.top>=0 && rect.bottom<=innerHeight);
    }))),expected);
  }
  async function checkList(viewport, direct) {
    const context = await browser.newContext({viewport});
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(3000);
      const button = label => page.getByRole('button',{name:label,exact:true});
      if (!direct) {
        await page.goto(origin+'/brand/dashboard?channel=dtc');
        if (viewport.width===390) await button('Open navigation').click();
      }
      const start = Date.now();
      if (direct) await page.goto(products,{waitUntil:'domcontentloaded'});
      else await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Products',exact:true}).click();
      const catalog = page.getByRole('table');
      const first = catalog.getByText('Daybreak blend',{exact:true});
      const visible = await painted(first,'Daybreak blend');
      const ms = Date.now()-start;
      assert.ok(visible && ms < 1000, `First catalog product was visible in ${ms} ms`);
      assert.equal(await catalog.locator('.res-forward').count(),0,'Product rows should have no detail buttons');
      assert.deepEqual(await catalog.getByRole('columnheader').allTextContents(),
        ['Product','SKU','Price','Tags','Sync status','Last updated']);
      assert.equal(await catalog.locator('tbody tr').first().getByRole('cell').count(),6);
      await first.click();
      assert.equal(await page.getByRole('dialog').count(),0,'Clicking a catalog row should leave the list open');
      const search=page.getByRole('searchbox',{name:'Search Product catalog'});
      await search.fill('FW-LM-250');
      assert.equal(await first.isVisible(),false);
      await catalog.getByText('La Mesa single origin',{exact:true}).waitFor();
      await search.clear();
      await first.waitFor();
      if (!direct && viewport.width===1161) {
        await button('Sync products').click();
        await button('Review import').click();
        await button('Confirm import').click();
        await catalog.getByText('Northbank filter',{exact:true}).waitFor();
        await page.goto(origin+'/brand/resources/community?channel=dtc');
        await button('Open First pour of the day').click();
        await page.getByRole('dialog').getByRole('heading',{name:'First pour of the day',exact:true}).waitFor();
        await page.goto(origin+'/brand/resources/products?channel=amazon');
        await page.getByRole('table').getByRole('button').first().click();
        await page.getByRole('dialog').getByText('Attribution tag').waitFor();
      }
      return ms;
    } finally {
      await context.close();
    }
  }
  async function checkDetail(viewport) {
    const context = await browser.newContext({viewport});
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(3000);
      const drawer = page.getByRole('dialog');
      const name = drawer.getByLabel('Product name',{exact:true});
      const button = label => page.getByRole('button',{name:label,exact:true});
      const detail = products+'&detail=PRD-001';
      const start = Date.now();
      await page.goto(detail,{waitUntil:'domcontentloaded'});
      const visible = await painted(name,'Daybreak blend');
      const ms = Date.now()-start;
      assert.ok(visible && ms < 1000, `Saved product name was visible in ${ms} ms`);
      assert.equal(await drawer.getByLabel('UTM campaign',{exact:true}).count(),0,'The Shopify product editor should not expose a UTM input');
      await drawer.getByText('Shopify product information',{exact:true}).click();
      assert.doesNotMatch(await drawer.innerText(),/\bUTM\b/i);
      if (viewport.width===1161) {
        await page.evaluate(() => Hub.set('resource-products',Hub.resources('products').map(row =>
          row.id==='PRD-001'?{...row,utm:'legacy-magnet'}:row)));
        await name.fill('Daybreak blend QA');
        await drawer.getByLabel('Product tags',{exact:true}).fill('Blend, QA');
        await drawer.getByLabel('Purchase URL',{exact:true}).fill(updatedUrl);
        await button('Save changes').click();
        await page.goto(detail);
        await page.reload();
        assert.equal(await name.inputValue(),'Daybreak blend QA');
        assert.equal(await drawer.getByLabel('Product tags',{exact:true}).inputValue(),'Blend, QA');
        assert.equal(await drawer.getByLabel('Purchase URL',{exact:true}).inputValue(),updatedUrl);
        await drawer.getByText('Shopify product information',{exact:true}).click();
        const target = new URL(await drawer.getByRole('link',{name:'Open product'}).getAttribute('href'));
        assert.equal(target.searchParams.get('variant'),'250');
        assert.equal(target.searchParams.get('utm_source'),'hommio');
        assert.equal(target.searchParams.get('utm_campaign'),'legacy-magnet');
        await page.goto(origin+'/brand/settings/integrations/shopify?channel=dtc');
        assert.equal(await page.locator('[data-tracking-value]').innerText(),'utm_source=hommio');
        assert.equal(await page.getByText('Read only',{exact:true}).count(),1);
      }
      return ms;
    } finally {
      await context.close();
    }
  }
  for (const viewport of [{width:1161,height:960},{width:390,height:844}]) {
    const direct = await checkList(viewport,true);
    const sidebar = await checkList(viewport,false);
    const detail = await checkDetail(viewport);
    console.log(`DTC ${viewport.width}×${viewport.height} Daybreak blend: ${direct} ms list direct / ${sidebar} ms sidebar / ${detail} ms detail deep link`);
  }
  console.log('Product fields save and survive refresh, with tracking preserved in the product jump and Shopify settings.');
}

async function checkBrowser() {
  const {chromium}=require('playwright');
  const browser=await chromium.launch();
  try {
    if(process.argv.includes('--product-browser')) return await checkProductEdit(browser);
    await checkProductEdit(browser);
    const Excel=require('exceljs');
    const page=await browser.newPage({viewport:{width:1440,height:1000}});
    const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(5000);
    const start=require('url').pathToFileURL(path.join(__dirname,'index.html')).href;
    const url=(slug)=>start+'#/brand/resources/'+slug;
    const b=n=>page.getByRole('button',{name:n,exact:true});
    const g=(label)=>page.getByLabel(label,{exact:true});
    const q=s=>page.locator(s);
    const nav=async slug=>{await page.goto(url(slug));await q('main h1').waitFor();};
    const product=async name=>q('.data-table strong').filter({hasText:name}).first().click();
    const scene=n=>console.log('Passed',n);
    await nav('products?setup=1');
    await b('Sync products').click();await b('Review import').click();await b('Confirm import').click();
    await q('main').getByText('Northbank filter',{exact:true}).waitFor();
    await page.getByRole('link',{name:'Back to Analytics'}).waitFor();
    scene('Shopify import → return to Dashboard');
    await nav('rewards?setup=1');
    await b('Import coupons').click();await page.getByRole('link',{name:'Excel',exact:true}).click();
    const workbook=new Excel.Workbook();const sheet=workbook.addWorksheet('Coupons');
    sheet.addRows([['Name','Code','Inventory','Validity'],['Browser reward','BROWSER15',74,'2027-06-30']]);
    const xlsx=await workbook.xlsx.writeBuffer();
    await q('#res-workbook').setInputFiles({name:'coupons.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(xlsx)});
    await page.getByRole('checkbox',{name:'Select Browser reward',exact:true}).check();
    await b('Confirm import').click();await product('Browser reward');await g('Unlock conditions').fill('First tap');await b('Save changes').click();
    await q('main').getByText('First tap',{exact:true}).waitFor();scene('Excel upload → review → import → non-points unlock condition');
    await nav('quikr?term=iced%20coffee');
    await q('.qk-query').getByText('iced coffee').waitFor();
    const products=page.getByRole('region',{name:'Find products'});
    await products.getByRole('button',{name:'Edit'}).click();
    await g('Product').selectOption('PRD-002');
    await b('Add “iced coffee”').click();await b('Save').click();
    await products.getByRole('button',{name:'Edit'}).click();await g('Product').selectOption('PRD-002');
    assert.match(await g('Keywords').inputValue(),/iced coffee/);
    await b('Cancel').click();scene('Quikr analytics term → selected product keywords → saved destination');
    await nav('surveys');await q('tr[data-id="SUR-001"]').getByRole('button',{name:'Duplicate survey'}).click();await b('Add question').click();
    await page.getByRole('dialog',{name:'Add question'}).getByRole('button',{name:'Write your own question',exact:true}).click();
    await q('.res-question').last().getByLabel('Question text').fill('Which size?');
    await q('.res-question').last().getByLabel('Answer options').fill('Small\nLarge');
    await b('Preview').click();await b('Complete preview').click();assert.match(await q('#res-survey-preview-status').innerText(),/Answer 3/);
    const groups=q('[data-survey-preview] fieldset');for(let i=0;i<await groups.count();i++)await groups.nth(i).getByRole('radio').first().check();
    await b('Complete preview').click();assert.match(await q('#res-survey-preview-status').innerText(),/Survey complete/);
    await b('Back to editor').click();await b('Save survey').click();await page.locator('#feedback.visible').filter({hasText:'Survey saved'}).waitFor();await page.reload();assert.equal(await q('.res-question').count(),3);scene('Survey editor → add options → completion preview → save');
    await nav('community');await b('Configure').click();await g('Non-official content').selectOption('Approved tagged posts');await b('Save rules').click();
    await product('A new weekend ritual');await b('Select product').click();await b(/Evening decaf/).click();await g('Display status').selectOption('Visible');await b('Save changes').click();
    assert.match(await q('tr').filter({hasText:'A new weekend ritual'}).innerText(),/Evening decaf/);scene('Community collection rule → correct product match');
    await nav('points');await g('Points for Tap a card').fill('51');await b('Save Changes').click();await q('#res-points-error').waitFor();
    await g('Points for Tap a card').fill('8');
    await b('Add Coupon Reward').click();await page.getByRole('radio',{name:'Browser reward',exact:true}).check();
    await g('Required Points').fill('75');await b('Add Reward').click();
    await b('Save Changes').click();await b('Publish changes').click();
    const mapped=q('[data-coupon-rule]').filter({hasText:'Browser reward'});
    await mapped.getByText('75 pts',{exact:true}).waitFor();
    scene('Points limit validation → shared coupon mapping');
    await nav('membership');await page.getByRole('link',{name:'Connect loyalty',exact:true}).click();

    await q('article').filter({hasText:'Toki / Loyalty'}).getByRole('button',{name:'Connect',exact:true}).click();
    await q('dialog[open]').getByRole('button',{name:'Connect',exact:true}).click();
    assert.ok(page.url().includes('/resources/membership'));
    await b('Sync membership levels').click();await g('Regular display name').fill('Brew regular');await b('Preview').click();await q('dialog[open]').getByText('Brew regular').waitFor();await b('Back to mapping').click();await b('Save mapping').click();scene('Membership gate → integration → sync levels → preview → save');
    await nav('products?detail=PRD-002');
    await q('dialog[open]').getByRole('heading',{name:'La Mesa single origin',exact:true}).waitFor();
    assert.equal(await q('dialog[open]').getByText('Used in references',{exact:true}).count(),0);
    scene('analytics link → product drawer');
    await page.setViewportSize({width:390,height:844});
    for(const slug of ['products','rewards','quikr','surveys','surveys/SUR-001','community','points','membership']) {
      await nav(slug);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'mobile width '+slug);
    }
    assert.deepEqual(errors,[]);scene('8 mobile views without document overflow or page errors');
  }finally{await browser.close();}
}
if(process.argv.includes('--browser') || process.argv.includes('--product-browser')) checkBrowser().catch(err=>{console.error(err);process.exitCode=1;});
