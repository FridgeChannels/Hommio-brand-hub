const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFile}=require('node:fs/promises');
const {join}=require('node:path');
const {chromium}=require('playwright');
const origin=process.env.HUB_PREVIEW_ORIGIN||'http://127.0.0.1:4180';
const root='/brand/resources/community';
const url=(view='')=>origin+root+(view?'/'+view:'')+'?channel=amazon';
async function openDemo(page){
  const demoAssets = '/community-demo-assets/';
  const shell = (await readFile(join(__dirname,'index.html'),'utf8')).replace('<head>', '<head><base href="' + demoAssets + '">');
  await page.route(origin + '/brand/**', route => route.request().resourceType() === 'document'
    ? route.fulfill({contentType:'text/html',body:shell}) : route.continue());
  await page.route(origin + demoAssets + '**', route => {
    const source = route.request().url().replace(demoAssets,'/brand-ui-assets/');
    return route.continue({url:source});
  });
}
const allCards=page=>page.locator('[data-community-card]');
async function finished(page){await page.getByRole('heading',{name:'Sample reviews are ready.',exact:true}).waitFor();}
async function showAll(page){while(await page.getByRole('button',{name:'Load more reviews',exact:true}).count())await page.getByRole('button',{name:'Load more reviews',exact:true}).click();}

test('Amazon storefront reviews flow uses one platform, all products and four/five stars',async()=>{
 const browser=await chromium.launch();
 try{for(const width of [1161,390]){
  const context=await browser.newContext({viewport:{width,height:960}}),page=await context.newPage();page.setDefaultTimeout(5000);
  await openDemo(page);
  await page.goto(origin+root);
  await page.evaluate(()=>Hub.set('community-workspace',{criteria:{platforms:['Instagram'],keywords:['keep'],hashtags:[],accounts:[]},posts:[{id:'DTC-KEEP',name:'DTC story',author:'@dtc',platform:'Instagram'}],states:{}}));
  await page.goto(url());
  assert.equal(await page.locator('[data-platform]').count(),1);
  const amazon=page.getByRole('button',{name:'Amazon',exact:true});
  assert.equal(await amazon.getAttribute('aria-pressed'),'true');assert.equal(await amazon.isDisabled(),true);
  assert.equal(await page.getByLabel('Keywords',{exact:true}).count(),0);assert.equal(await page.getByLabel('Hashtags',{exact:true}).count(),0);assert.equal(await page.getByLabel('Accounts',{exact:true}).count(),0);
  await finished(page);
  assert.equal(await page.locator('[data-amazon-total]').innerText(),'8');
  await page.getByRole('link',{name:'View Content Library',exact:true}).click();
  assert.equal(await allCards(page).count(),6);await showAll(page);assert.equal(await allCards(page).count(),8);
  assert.equal(await page.locator('.community-filters').count(),0);
  assert.equal(await page.getByRole('button',{name:/Edit related products/}).count(),0);
  assert.ok(await page.locator('[data-review-rating]').evaluateAll(els=>els.every(el=>['4','5'].includes(el.dataset.reviewRating))));
  assert.ok(await page.locator('[data-review-media]').count()>0);assert.ok(await page.locator('[data-review-media]').count()<8);
  const first=allCards(page).first();const firstId=await first.getAttribute('data-community-card');
  const firstTitle=await first.getByRole('heading').innerText();
  await first.getByRole('button',{name:'Read review',exact:true}).click();
  const detail=page.getByRole('dialog');await detail.getByRole('heading',{name:'Original Review',exact:true}).waitFor();
  assert.equal(await detail.getByRole('heading',{name:'AI Analysis',exact:true}).count(),0);assert.equal(await detail.locator('input,select,textarea').count(),0);
  await detail.getByRole('button',{name:'Close',exact:true}).click();
  await first.getByRole('button',{name:'不展示',exact:true}).click();await page.getByRole('button',{name:'Undo',exact:true}).click();
  assert.equal(await page.locator('[data-community-card="'+firstId+'"]').count(),1);
  await page.locator('[data-community-card="'+firstId+'"]').getByRole('button',{name:'不展示',exact:true}).click();await page.getByRole('button',{name:'Undo',exact:true}).waitFor();
  await page.reload();await showAll(page);assert.equal(await allCards(page).count(),7);assert.equal(await page.locator('[data-community-card="'+firstId+'"]').count(),0);
  await page.getByRole('link',{name:'Discovery',exact:true}).click();await page.getByRole('button',{name:'Refresh reviews',exact:true}).click();await finished(page);
  await page.getByRole('link',{name:'Consumer Preview',exact:true}).click();
  const preview=page.frameLocator('iframe');
  await preview.getByRole('heading',{name:'Community',exact:true}).waitFor();
  assert.equal(await preview.locator('article').count(),7);
  assert.equal(await preview.getByRole('heading',{name:firstTitle,exact:true}).count(),0);
  assert.equal(await preview.getByRole('button',{name:'Save review',exact:true}).count(),0);
  await page.goto(url('library'));
  await page.getByRole('searchbox',{name:'Search products',exact:true}).fill('B0MOCK0002');
  const select=page.getByLabel('Product',{exact:true});assert.equal(await select.locator('option').count(),2);
  await select.selectOption('AMAZON-MOCK-BROWNIE');assert.ok(await allCards(page).count()>0);
  assert.ok(await allCards(page).evaluateAll(els=>els.every(el=>el.dataset.product==='AMAZON-MOCK-BROWNIE')));
  await page.reload();assert.equal(await select.inputValue(),'AMAZON-MOCK-BROWNIE');
  await page.goto(origin+root+'/library?channel=dtc');
  assert.equal(await allCards(page).getByRole('button',{name:'Edit related products for DTC story',exact:true}).count(),1);
  assert.deepEqual(await page.evaluate(()=>Hub.get('community-workspace').criteria.keywords),['keep']);
  assert.equal(await page.evaluate(()=>Hub.get('community-workspace').posts[0].id),'DTC-KEEP');
  await context.close();
 }}finally{await browser.close();}
});

test('Amazon mock scenarios preserve previous results, retry, paginate beyond 100 and isolate settings',async()=>{
 const browser=await chromium.launch();
 try{for(const width of [1161,390]){
  const context=await browser.newContext({viewport:{width,height:960}}),page=await context.newPage();page.setDefaultTimeout(5000);
  await openDemo(page);
  await page.goto(url());await finished(page);
  const scenario=page.getByLabel('Mockdata scenario',{exact:true});
  await scenario.selectOption('partial');await page.getByRole('heading',{name:'Some products need a retry.',exact:true}).waitFor();
  await page.getByText('2 of 3 products refreshed',{exact:true}).waitFor();assert.equal(await page.locator('[data-amazon-total]').innerText(),'8');
  await scenario.selectOption('failed');await page.getByRole('heading',{name:'Sample refresh failed.',exact:true}).waitFor();assert.equal(await page.locator('[data-amazon-total]').innerText(),'8');
  await scenario.selectOption('success');await finished(page);
  await page.getByLabel('Sync new reviews',{exact:true}).uncheck();await page.reload();
  assert.equal(await page.getByLabel('Sync new reviews',{exact:true}).isChecked(),false);assert.equal(await page.getByRole('button',{name:'Refresh reviews',exact:true}).isDisabled(),true);
  await page.getByLabel('Sync new reviews',{exact:true}).check();await finished(page);
  await scenario.selectOption('empty');await page.getByRole('heading',{name:'No eligible reviews found.',exact:true}).waitFor();
  await page.getByRole('link',{name:'View Content Library',exact:true}).click();await page.getByRole('heading',{name:'No reviews to display.',exact:true}).waitFor();
  await page.getByRole('link',{name:'Discovery',exact:true}).click();await scenario.selectOption('missing');await page.getByRole('heading',{name:'Add your Amazon storefront',exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Refresh reviews',exact:true}).isDisabled(),true);
  await scenario.selectOption('unconnected');await page.getByRole('heading',{name:'Review source is not connected',exact:true}).waitFor();
  await scenario.selectOption('success');await finished(page);
  await page.getByRole('link',{name:'Storefront settings',exact:true}).click();
  const source=page.getByLabel('Community storefront URL',{exact:true});await source.fill('https://example.com/store');
  await page.getByRole('button',{name:'Save storefront',exact:true}).click();await page.getByRole('alert').filter({hasText:'Amazon storefront'}).waitFor();
  await source.fill('https://www.amazon.com/stores/page/DEMO-SECOND-STORE');await page.getByRole('button',{name:'Save storefront',exact:true}).click();
  await page.locator('.amazon-storefront-settings').getByRole('link',{name:/^(Back to Community|Back to previous page)$/}).click();await finished(page);
  assert.match(await page.locator('[data-amazon-storefront]').innerText(),/DEMO-SECOND-STORE/);
  await scenario.selectOption('large');await finished(page);assert.equal(await page.locator('[data-amazon-total]').innerText(),'126');
  await page.getByRole('link',{name:'View Content Library',exact:true}).click();await showAll(page);assert.equal(await allCards(page).count(),126);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await context.close();
 }}finally{await browser.close();}
});

test('Amazon saved storefront changes reload the right scope and storage failures keep prior reviews',async()=>{
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage();page.setDefaultTimeout(4000);
  await openDemo(page);
  await page.goto(url());await finished(page);
  const original=await page.locator('[data-amazon-storefront]').innerText();
  const originalIds=await page.evaluate(()=>Hub.amazonCommunity.rows().map(row=>row.id));
  for(const storefront of ['https://www.amazon.com/stores/page/DEMO-OTHER',original]){
   await page.getByRole('link',{name:'Storefront settings',exact:true}).click();
   await page.getByLabel('Community storefront URL',{exact:true}).fill(storefront);
   await page.getByRole('button',{name:'Save storefront',exact:true}).click();
   await page.getByRole('link',{name:'Back to Community',exact:true}).click();
   await page.waitForFunction(()=>Hub.amazonCommunity.rows().length===8);
   const ids=await page.evaluate(()=>Hub.amazonCommunity.rows().map(row=>row.id));
   if(storefront!==original)assert.ok(ids.every(id=>!originalIds.includes(id)));
   else assert.deepEqual(ids,originalIds);
  }
  await page.getByRole('link',{name:'View Content Library',exact:true}).click();
  const first=allCards(page).first(),id=await first.getAttribute('data-community-card');
  await page.evaluate(()=>{window.amazonStorage=Storage.prototype.setItem;Storage.prototype.setItem=()=>{throw Error('storage unavailable');};});
  await first.getByRole('button',{name:'不展示',exact:true}).click();
  await page.getByRole('alert').filter({hasText:'Could not save changes'}).waitFor();
  assert.equal(await page.locator('[data-community-card="'+id+'"]').count(),1);
  await page.evaluate(()=>Storage.prototype.setItem=window.amazonStorage);
  await first.getByRole('button',{name:'不展示',exact:true}).click();await page.getByRole('button',{name:'Undo',exact:true}).click();
  assert.equal(await page.locator('[data-community-card="'+id+'"]').count(),1);
 }finally{await browser.close();}
});

test('Amazon business fields render within one second on direct navigation and clicked entries',async()=>{
 const browser=await chromium.launch();
 try{for(const width of [1161,390]){
  const context=await browser.newContext({viewport:{width,height:960}}),page=await context.newPage();page.setDefaultTimeout(4000);
  await openDemo(page);
  await page.goto(url());await finished(page);
  const paint=async field=>{
   return field.evaluate(el=>{
    el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
    return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
     const box=el.getBoundingClientRect();
     resolve(box.width>0&&box.top>=0&&box.bottom<=innerHeight?performance.timeOrigin+performance.now():Infinity);
    })));
   });
  };
  const cases=[
   ['Discovery',url(),'[data-amazon-storefront]','DEMO-MOSH-STORE'],
   ['Content Library',url('library'),'.amazon-review-text','peanut butter flavor'],
   ['Consumer Preview',url('preview'),'article h2','A great afternoon snack'],
   ['Storefront settings',origin+'/brand/settings/integrations/amazon?channel=amazon','#amazon-community-url','DEMO-MOSH-STORE'],
   ['Analytics',origin+'/brand/analytics?section=belonging&channel=amazon','[data-community-metric] strong','8']
  ];
  for(const [label,href,selector,value] of cases){
   await page.goto(href,{waitUntil:'domcontentloaded'});
   const field=(label==='Consumer Preview'?page.frameLocator('iframe'):page).locator(selector).first();
   const paintField=async()=>{
    await field.waitFor();
    return paint(label==='Consumer Preview'?page.locator('iframe'):field);
   };
   const direct=await paintField()-await page.evaluate(()=>performance.timeOrigin);
   assert.ok((selector.includes('url')?await field.inputValue():await field.innerText()).includes(value));
   await page.goto(label==='Discovery'?url('library'):url());
   if(label==='Analytics'&&width===390)await page.getByRole('button',{name:'Open navigation',exact:true}).click();
   await page.evaluate(()=>document.addEventListener('click',e=>window.amazonEntryStart=performance.timeOrigin+e.timeStamp,{capture:true,once:true}));
   const link=label==='Analytics'?page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:label,exact:true}):page.getByRole('link',{name:label,exact:true});
   await link.click();
   const clicked=await paintField()-await page.evaluate(()=>window.amazonEntryStart);
   assert.ok(direct<1000&&clicked>=0&&clicked<1000,`${label} ${direct}/${clicked}ms`);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   console.log(`${width}px Amazon ${label} direct ${Math.round(direct)}ms / click ${Math.round(clicked)}ms`);
  }
  await context.close();
 }}finally{await browser.close();}
});

test('Amazon mock module stays inactive on the hosted production asset entry',()=>{
 const fs=require('node:fs'),vm=require('node:vm');
 const Hub={};
 vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname,'community-amazon.js'),'utf8'),{
  URL,document:{baseURI:'https://brand.example/brand-ui-assets/'},window:{Hub}
 });
 assert.equal(Hub.amazonCommunity,undefined);
});

test('Amazon does not begin collection without authorization or when saved sync is off',async()=>{
 const browser=await chromium.launch();
 try{
  for(const [key,value,heading] of [
   ['community-authorized',false,'Written authorization'],
   ['community-collection',{sync:false},'Review sync is paused']
  ]){
   const context=await browser.newContext();
   await context.addInitScript(({key,value})=>localStorage.setItem('hommio.brand.v11.amazon.'+key,JSON.stringify(value)),{key,value});
   const page=await context.newPage();await openDemo(page);await page.goto(url());
   await page.getByRole('heading',{name:heading,exact:true}).waitFor();
   // Wait for the bounded demo collection window to finish before checking that no task wrote reviews.
   await page.waitForTimeout(800);
   assert.equal(await page.evaluate(()=>Hub.get('community-amazon-workspace',{}).posts?.length||0),0);
   await context.close();
  }
 }finally{await browser.close();}
});
