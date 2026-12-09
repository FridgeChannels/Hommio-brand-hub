const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');
const start=pathToFileURL(resolve(__dirname,'index.html')).href;
const destination=route=>start+'#/brand/'+route;
async function check(run,viewport={width:1440,height:980}){
  const browser=await chromium.launch();
  try{
    const page=await browser.newPage({viewport});
    page.setDefaultTimeout(3000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await run(page);
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
}
for (const [channel,width] of [['amazon',1161],['dtc',390]]) {
  test(`Preview & publish tabs show the selected ${channel} list and open its records`,()=>check(async page=>{
    const origin=process.env.HUB_PREVIEW_ORIGIN || start+'#';
    const route=origin+'/brand/magnets/publications?channel='+channel;
    const batchId=(channel==='amazon'?'AMZ-':'')+'BATCH-1048-01';
    const tabs=page.getByRole('tablist',{name:'Preview & publish'});
    const campaigns=tabs.getByRole('tab',{name:'Banners',exact:true});
    const batches=tabs.getByRole('tab',{name:'Batch experiences',exact:true});
    const panel=page.getByRole('tabpanel');
    async function markClick() {
      await page.evaluate(()=>document.addEventListener('click',()=>performance.mark('publication-click'),{once:true,capture:true}));
    }
    async function verifyPaint(field,via) {
      const value=panel.getByText(field,{exact:true});
      const elapsed=await value.evaluate((el,clicked)=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
        const rect=el.getBoundingClientRect();
        const start=clicked?performance.getEntriesByName('publication-click').at(-1).startTime:0;
        done(rect.width>0 && rect.top>=0 && rect.bottom<=innerHeight?performance.now()-start:Infinity);
      }))),via!=='direct');
      assert.ok(elapsed<1000,`${field} must be painted within 1s (${elapsed} ms)`);
      console.log(`${channel} ${width}px ${via}: ${field} in ${Math.round(elapsed)} ms`);
    }
    const directBatch=width===390;
    await page.goto(route+(directBatch?'&tab=batches':''),{waitUntil:'domcontentloaded'});
    assert.equal(await tabs.getByRole('tab').count(),2);
    assert.equal(await page.locator('#topbar .bread span').last().innerText(),'Preview & publish');
    assert.equal(await (directBatch?batches:campaigns).getAttribute('aria-selected'),'true');
    await verifyPaint(directBatch?batchId:'Morning ritual','direct');
    if(directBatch) await campaigns.click();
    assert.equal(await page.getByRole('link',{name:new RegExp(batchId)}).count(),0);
    await panel.getByRole('link',{name:/Morning ritual.*CMP-012.*Active/}).click();
    await page.getByRole('heading',{name:'Morning ritual',exact:true}).waitFor();
    if(width===390) await page.getByRole('button',{name:'Open navigation'}).click();
    const operationLinks=page.locator('#nav-magnets').getByRole('link');
    await operationLinks.first().waitFor();
    assert.deepEqual(await operationLinks.allTextContents(),['Banner','Survey']);
    await page.goto(origin+'/brand/setup-status?channel='+channel);
    await markClick();
    await page.getByRole('row').getByRole('link',{name:'Preview & Publish',exact:true}).click();
    await verifyPaint('Morning ritual','setup task');
    await markClick();
    await batches.click();
    await verifyPaint(batchId,'tab');
    assert.equal(await panel.count(),1);
    assert.equal(await panel.getAttribute('aria-labelledby'),await batches.getAttribute('id'));
    assert.equal(await page.getByRole('link',{name:/Morning ritual.*CMP-012/}).count(),0);
    await panel.getByRole('link',{name:new RegExp(batchId+'.*Published')}).click();
    await page.waitForURL(new RegExp('/batches/'+batchId+'\\?tab=Experience&edit=1'));
    await page.getByRole('heading',{name:'Batch configuration',exact:true}).waitFor();
    assert.equal(await page.getByLabel('Sales channel').inputValue(),channel);
    await page.goBack();
    await panel.getByText(batchId,{exact:true}).waitFor();
    await page.reload();
    assert.equal(await batches.getAttribute('aria-selected'),'true');
    await batches.press('ArrowLeft');
    await panel.getByText('Morning ritual',{exact:true}).waitFor();
    assert.equal(await campaigns.evaluate(el=>el===document.activeElement),true);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  },{width,height:width===390?844:960}));
}
test('Sales channel preserves storage, URL and applicable navigation; setup shows original actionable checks',()=>check(async page=>{
  await page.goto(destination('setup-status'));
  const switcher=page.getByRole('combobox',{name:'Sales channel'});
  await switcher.waitFor();
  const list=page.locator('[data-setup-task]');
  assert.equal(await list.count(),7);
  await page.evaluate(()=>Hub.set('channel-isolation-marker','DTC draft'));
  await switcher.selectOption('amazon');
  await page.waitForFunction(()=>window.Hub?.channel()==='amazon');
  await page.locator('[data-setup-task]').first().waitFor();
  assert.equal(await list.count(),5);
  assert.equal(await page.evaluate(()=>Hub.get('channel-isolation-marker','none')),'none');
  assert.equal(await page.getByRole('navigation').getByRole('link',{name:'Membership',exact:true}).count(),0);
  await list.filter({hasText:'Coupons Import'}).getByRole('link').click();
  await page.waitForURL(/resources\/rewards/);
  assert.equal(await switcher.inputValue(),'amazon');
  await page.reload();
  assert.equal(await switcher.inputValue(),'amazon');
  await switcher.selectOption('dtc');
  await page.waitForFunction(()=>window.Hub?.channel()==='dtc');
  assert.equal(await page.evaluate(()=>Hub.get('channel-isolation-marker','none')),'DTC draft');
}));
test('the offline design directs recipe maintenance to the signed-in Brand Hub',()=>check(async page=>{
  await page.goto(destination('resources/recipes'));
  await page.getByText('Open the signed-in Brand Hub to manage recipes.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Add recipe'}).count(),0);
}));
test('Quikr saves a subscription destination and surveys keep timing and card limits',()=>check(async page=>{
  await page.goto(destination('resources/quikr'));
  const subscription=page.getByRole('rowgroup',{name:'Manage subscription'});
  await subscription.getByRole('button',{name:'Edit'}).click();
  const editor=page.getByRole('dialog',{name:'Edit request configuration'});
  await editor.getByRole('button',{name:'Override',exact:true}).click();
  await editor.getByLabel('Destination URL').fill('https://fieldwork.example/manage');
  await editor.getByRole('button',{name:'Save',exact:true}).click();
  assert.equal(await subscription.getByRole('link').getAttribute('href'),'https://fieldwork.example/manage');
  await page.goto(destination('resources/surveys/SUR-002'));
  await page.evaluate(()=>{
    const surveys=Hub.resources('surveys').map(row=>row.id==='SUR-002'?{...row,points:10,maxPoints:50}:row);
    Hub.set('resource-surveys',surveys);Hub.render();
  });
  await page.getByLabel('Days between submissions').fill('18');
  await page.getByRole('link',{name:'Manage in Points',exact:true}).waitFor();
  await page.locator('.page-head').getByRole('button',{name:/^Actions for /}).click();
  await page.getByRole('button',{name:'Save survey',exact:true}).click();await page.locator('#feedback.visible').filter({hasText:'Survey saved'}).waitFor();await page.reload();
  assert.equal(await page.getByLabel('Days between submissions').inputValue(),'18');
  const retained=await page.evaluate(()=>Hub.resources('surveys').find(row=>row.id==='SUR-002'));
  assert.equal(retained.points,10);assert.equal(retained.maxPoints,50);
}));
test('legacy Quikr matching still requires an eligible card and stays outside the five configuration rows',()=>check(async page=>{
  await page.goto(destination('resources/quikr'));
  assert.equal(await page.getByLabel('Card SN (optional)').count(),0);
  const matches=(term,sn)=>page.evaluate(([text,card])=>Hub.resourceOps.intentMatches(text,card),[term,sn]);
  const campaign=rows=>rows.some(row=>row.kind==='Banner');
  assert.equal(campaign(await matches('morning ritual','')),false);
  assert.equal(campaign(await matches('morning ritual','SN-00001')),true);
  assert.equal(campaign(await matches('morning ritual','SN-unassigned')),false);
  assert.ok((await matches('roast','')).length>=2);
}));
test('Amazon onboarding confirms the catalog and returns to Analytics',()=>check(async page=>{
  await page.goto(destination('resources/products?setup=1&channel=amazon'));
  await page.getByRole('button',{name:'Confirm catalog'}).click();
  await page.locator('.heading-title').getByRole('link',{name:'Back to Analytics'}).click();
  await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>Hub.get('setup-products',false)),true);
}));
test('First entry at the HTTP workspace root opens Analytics and honors the channel',()=>check(async page=>{
  const {spawn}=require('node:child_process');
  const {once}=require('node:events');
  const server=spawn(process.execPath,[resolve(__dirname,'serve.mjs'),'0'],{stdio:['ignore','pipe','inherit']});
  try{
    const [message]=await once(server.stdout,'data');
    const url=new URL(String(message).match(/http:\/\/\S+/)[0]);
    assert.ok(Number(url.port)>0);
    await page.goto(url.origin+'/?channel=amazon');
    await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();
    assert.equal(await page.getByLabel('Sales channel').inputValue(),'amazon');
    await page.goto(url.origin+'/');
    await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();
    await page.goto(url.origin+'/brand/orders?channel=dtc');
    await page.getByRole('heading',{name:'Orders',exact:true}).waitFor();
  }finally{server.kill();}
}));
test('Setup status recognizes a locally imported Seller Central workbook in the current account',()=>check(async page=>{
  await page.goto(destination('setup-status?channel=amazon'));
  const row=page.locator('[data-setup-task]').filter({hasText:'Coupons Import'});
  await row.getByText('Sample data',{exact:true}).waitFor();
  await page.evaluate(()=>{
    Hub.set('coupon-library-Amazon',[{id:'imported-row',name:'Workbook reward',source:'Amazon',sourceFile:'seller-central.xlsx',rowNumber:1,accountId:'US',mockFields:[]}]);
  });
  await page.getByRole('button',{name:'Refresh',exact:true}).click();
  await row.getByText('Catalog available',{exact:true}).waitFor();
}));
