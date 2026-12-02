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
test('Sales channel preserves storage, URL and applicable navigation; setup shows original actionable checks',()=>check(async page=>{
  await page.goto(destination('setup-status'));
  const switcher=page.getByRole('combobox',{name:'Sales channel'});
  await switcher.waitFor();
  const list=page.locator('[data-setup-task]');
  assert.equal(await list.count(),7);
  await page.evaluate(()=>Hub.set('channel-isolation-marker','DTC draft'));
  await switcher.selectOption('amazon');
  await page.waitForURL(/channel=amazon/);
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
test('recipes save a free-text Mate, Quikr saves a subscription destination, surveys keep timing and card limits',()=>check(async page=>{
  await page.goto(destination('resources/recipes'));
  await page.getByRole('button',{name:'Add recipe'}).click();
  await page.getByLabel('Recipe title').fill('Breakfast pairing');
  await page.getByLabel('Mate product').fill('Daybreak blend');
  await page.getByRole('button',{name:'Save recipe'}).click();
  await page.getByText('Breakfast pairing',{exact:true}).waitFor();
  await page.reload();await page.getByText('Daybreak blend',{exact:true}).first().waitFor();
  await page.goto(destination('resources/quikr'));
  const subscription=page.getByRole('region',{name:'Manage subscription'});
  await subscription.getByRole('button',{name:'Edit'}).click();
  await subscription.getByLabel('Destination link').fill('https://fieldwork.example/manage');
  await subscription.getByRole('button',{name:'Save',exact:true}).click();
  assert.equal(await subscription.getByRole('link').getAttribute('href'),'https://fieldwork.example/manage');
  await page.goto(destination('resources/surveys/SUR-002'));
  await page.evaluate(()=>{
    const surveys=Hub.resources('surveys').map(row=>row.id==='SUR-002'?{...row,points:10,maxPoints:50}:row);
    Hub.set('resource-surveys',surveys);Hub.render();
  });
  await page.getByLabel('Days between submissions').fill('18');
  await page.getByRole('link',{name:'Manage in Points',exact:true}).waitFor();
  await page.getByRole('button',{name:'Save survey',exact:true}).click();await page.locator('#feedback.visible').filter({hasText:'Survey saved'}).waitFor();await page.reload();
  assert.equal(await page.getByLabel('Days between submissions').inputValue(),'18');
  const retained=await page.evaluate(()=>Hub.resources('surveys').find(row=>row.id==='SUR-002'));
  assert.equal(retained.points,10);assert.equal(retained.maxPoints,50);
}));
test('legacy Quikr matching still requires an eligible card and stays outside the five configuration rows',()=>check(async page=>{
  await page.goto(destination('resources/quikr'));
  assert.equal(await page.getByLabel('Card SN (optional)').count(),0);
  const matches=(term,sn)=>page.evaluate(([text,card])=>Hub.resourceOps.intentMatches(text,card),[term,sn]);
  const campaign=rows=>rows.some(row=>row.kind==='Campaign');
  assert.equal(campaign(await matches('morning ritual','')),false);
  assert.equal(campaign(await matches('morning ritual','SN-00001')),true);
  assert.equal(campaign(await matches('morning ritual','SN-unassigned')),false);
  assert.ok((await matches('roast','')).length>=2);
}));
test('Amazon onboarding can confirm the catalog and continue from the next dashboard step',()=>check(async page=>{
  await page.goto(destination('dashboard?channel=amazon'));
  await page.getByRole('link',{name:'Review Amazon catalog'}).click();
  await page.getByRole('button',{name:'Confirm catalog'}).click();
  await page.getByRole('link',{name:'Back to Dashboard'}).click();
  await page.getByText('1 of 3 complete').waitFor();
}));
test('First entry at the HTTP workspace root opens integrations once and honors the channel',()=>check(async page=>{
  const {spawn}=require('node:child_process');
  const {once}=require('node:events');
  const server=spawn(process.execPath,[resolve(__dirname,'serve.mjs'),'0'],{stdio:['ignore','pipe','inherit']});
  try{
    const [message]=await once(server.stdout,'data');
    const url=new URL(String(message).match(/http:\/\/\S+/)[0]);
    assert.ok(Number(url.port)>0);
    await page.goto(url.origin+'/?channel=amazon');
    await page.getByRole('heading',{name:'Integrations',exact:true}).waitFor();
    assert.equal(await page.getByLabel('Sales channel').inputValue(),'amazon');
    await page.goto(url.origin+'/');
    await page.getByRole('heading',{name:'Brand overview',exact:true}).waitFor();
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
