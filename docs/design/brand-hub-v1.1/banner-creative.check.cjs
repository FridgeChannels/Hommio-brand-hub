const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const sharp = require('sharp');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const origin = 'http://127.0.0.1:4180';
const bannerList = '/brand/magnets/campaigns';
const campaignId = 'ee111aa9-af2f-4b22-9654-88fc181f673e';
const productId = 'b2cd16ec-793e-4784-bc71-893c57ffe1e6';
const oldProductId = '0cc0f42d-d095-44d5-a712-95bf59d6a5dd';
const png = (width, height, color) => sharp({create:{width,height,channels:3,background:color}}).png().toBuffer();
const dataUrl = image => 'data:image/png;base64,' + image.toString('base64');

test('Product Banner prepares a crop from the catalog image and discards a legacy audience coupon without loading offers',async t=>{
  const browser=await chromium.launch({channel:'chrome'});t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1280,height:900}});
  page.setDefaultTimeout(4000);
  const account={authUser:{id:'product-fixture'},customer:{id:824},channels:['dtc'],access:{canWriteConfig:true}};
  const html=readFileSync(join(__dirname,'index.html'),'utf8').replace('<head>',`<head><base href="/brand-ui-assets/"><script id="brand-account" type="application/json">${JSON.stringify(account)}</script>`);
  const asset=origin+'/product-image-fixture.png';
  const image=await png(640,640,'#bda1cd');
  const coupon={id:'c3eb0860-ed68-4d5d-8a81-80758e572087',title:'Welcome discount'};
  let couponReads=0;
  const group={id:'10000000-0000-4000-8000-000000000001',name:'Everyone',type:'custom',cardScope:'all',batchIds:[],filters:[],exclusions:[],experience:{destinationType:'product',couponId:coupon.id,couponTitle:coupon.title}};
  const draft={name:'Product restock',priority:3,startsAt:'2090-06-01T00:00:00Z',endsAt:'2090-07-01T00:00:00Z',audienceMode:'groups',audienceVersion:'sn-v1',audienceGroups:[group],audienceSummary:{unique:1,groups:[{id:group.id,matching:1,final:1}]},banner:{destinationType:'product'}};
  let submitted;
  await page.route('**/brand/**',route=>route.fulfill({contentType:'text/html',body:html}));
  await page.route(asset,route=>route.fulfill({contentType:'image/png',body:image}));
  await page.route('**/api/**',async route=>{
    const request=route.request(),path=new URL(request.url()).pathname;
    if(path==='/api/auth/me')return route.fulfill({json:account});
    if(path.endsWith('/banner-products'))return route.fulfill({json:{products:[{id:productId,title:'Product restock',image_url:asset}]}});
    if(path.endsWith('/audience/coupons')){couponReads++;return route.fulfill({json:[coupon]});}
    if(path.endsWith('/banner')){
      const body=request.postDataJSON();
      const meta=await sharp(Buffer.from(body.image.split(',')[1],'base64')).metadata();
      assert.deepEqual([meta.width,meta.height],[960,1280]);
      return route.fulfill({json:{imageUrl:'/api/consumer/banner-media/selected-image',alt:'Product restock'}});
    }
    if(path.endsWith('/campaigns')&&request.method()==='POST'){submitted=request.postDataJSON();return route.fulfill({json:{id:campaignId,status:'draft'}});}
    if(path.endsWith('/campaigns'))return route.fulfill({json:{campaigns:[{...draft,id:campaignId,revision:1,status:'draft',draft,blocks:[]}]}});
    return route.fulfill({json:{}});
  });
  await page.goto(origin+bannerList+'/'+campaignId+'?step=creative');
  await page.getByRole('combobox',{name:'Product',exact:true}).selectOption(productId);
  await page.locator('[data-creative-image][src^="data:image/"]').waitFor();
  const picker=page.getByRole('combobox',{name:'Coupon (optional)',exact:true});
  assert.equal(await picker.count(),0);
  assert.equal(await page.getByText(coupon.title).count(),0);
  await page.getByRole('button',{name:'Save draft',exact:true}).click();
  await page.getByText('Draft saved.',{exact:true}).waitFor();
  assert.equal(submitted.data.banner.imageUrl,'/api/consumer/banner-media/selected-image');
  const experience=submitted.data.audienceGroups[0].experience;
  assert.equal(experience.productId,productId);
  assert.ok(!('couponId' in experience || 'couponTitle' in experience));
  assert.equal(couponReads,0);
});

test('duplicate Audience Name links back to the conflicting field on Banner save or list publish', async t => {
  const browser = await chromium.launch({channel:'chrome'});
  t.after(()=>browser.close());
  const page = await browser.newPage({viewport:{width:1259,height:886}});
  page.setDefaultTimeout(4000);
  const account = {authUser:{id:'fixture'},customer:{id:824},access:{canWriteConfig:true}};
  const html = readFileSync(join(__dirname,'index.html'),'utf8').replace('<head>',
    `<head><base href="/brand-ui-assets/"><script id="brand-account" type="application/json">${JSON.stringify(account)}</script>`);
  const name = 'Winter launch';
  const group = {id:'audience-fixture',name:'Audience 1',type:'custom',cardScope:'all',batchIds:[],filters:[],exclusions:[],
    experience:{destinationType:'product',productId}};
  const audienceSummary = {unique:10,groups:[{id:group.id,matching:10,final:10}]};
  const config = {name,priority:3,startsAt:'2026-01-01T00:00:00Z',endsAt:'2099-01-01T00:00:00Z',
    audienceMode:'groups',audienceVersion:'sn-v1',audienceGroups:[group],audienceSummary,
    banner:{imageUrl:'/api/consumer/banner-media/banner.webp',destinationType:'product',productId}};
  const saved = {id:campaignId,name,status:'draft',revision:1,draft:config,blocks:[]};
  const duplicate = 'This audience name is already in use. Enter a different name.';
  const writes = [];
  await page.route('**/brand/**', route=>route.fulfill({contentType:'text/html',body:html}));
  await page.route('**/api/**', route=>{
    const request=route.request(), path=new URL(request.url()).pathname;
    if(path==='/api/admin/integration-status'&&new URL(route.request().url()).searchParams.get('view')==='publishing')return route.fulfill({json:{status:'connected'}});
    if(path==='/api/auth/me')return route.fulfill({json:account});
    if(path.endsWith('/audience/preview'))return route.fulfill({json:audienceSummary});
    if(path.endsWith('/audience'))return route.fulfill({json:{batches:[],filters:[]}});
    if(path!=='/api/admin/campaigns')return route.fulfill({json:{}});
    if(request.method()==='GET')return route.fulfill({json:{campaigns:[saved]}});
    const write=request.postDataJSON();
    writes.push(write);
    if(write.data.audienceGroups[0].name==='Audience 1')return route.fulfill({status:409,
      json:{error:duplicate,code:'banner_audience_name_taken',audienceGroupId:group.id}});
    saved.draft=write.data;
    return route.fulfill({json:{id:campaignId,status:'draft'}});
  });
  await page.goto(origin+bannerList);
  await page.getByRole('button',{name:`Publish ${name}`,exact:true}).click();
  await page.getByRole('button',{name:'Confirm publish',exact:true}).click();
  const issue = page.getByRole('dialog',{name:'Resolve before publishing'});
  await issue.getByText(duplicate,{exact:true}).waitFor({timeout:2000});
  await issue.getByRole('link',{name:'Edit Audience'}).click();
  const audienceName=page.getByRole('textbox',{name:'Audience Name',exact:true});
  await audienceName.waitFor();
  assert.equal(await audienceName.inputValue(),group.name);
  await page.getByRole('button',{name:'Save draft',exact:true}).click();
  await page.getByRole('alert').getByText(duplicate,{exact:true}).waitFor();
  assert.equal(await audienceName.getAttribute('aria-invalid'),'true');
  assert.equal(await audienceName.evaluate(el=>el===document.activeElement),true);
  await audienceName.fill('Winter launch audience');
  assert.equal(await audienceName.getAttribute('aria-invalid'),null);
  await page.getByRole('button',{name:'Save draft',exact:true}).click();
  await page.getByText('Draft saved.',{exact:true}).waitFor();
  assert.equal(saved.draft.audienceGroups[0].name,'Winter launch audience');
  assert.deepEqual(writes.map(write=>write.action),['publish','draft','draft']);

  await page.goto(origin+bannerList+'/new');
  await page.getByRole('textbox',{name:'Banner name',exact:true}).fill('Citrus launch');
  await page.getByRole('button',{name:'Next',exact:true}).click();
  await audienceName.waitFor();
  assert.equal(await audienceName.inputValue(),'Citrus launch audience');
});

test('Manage publishes a saved Banner draft from its list after confirmation', async () => {
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const page = await browser.newPage({viewport:{width:1259,height:886}});
    page.setDefaultTimeout(5000);
    const html = readFileSync(join(__dirname,'index.html'),'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
    const config = {name:'Ready to publish',description:'Saved campaign copy',priority:3,
      startsAt:'2025-01-01T00:00:00Z',endsAt:'2099-01-01T00:00:00Z',audienceMode:'groups',audienceVersion:'sn-v1',
      audienceGroups:[{id:'a1',name:'All registered',cardScope:'all',type:'custom',filters:[],exclusions:[],experience:{destinationType:'product',productId}}],
      audienceSummary:{unique:3000,groups:[{id:'a1',matching:3000,final:3000}]},
      banner:{destinationType:'product',productId,imageUrl:'/api/consumer/banner-media/banner.webp',ctaLabel:'View product'}};
    const saved = {id:campaignId,name:config.name,status:'draft',revision:4,startsAt:config.startsAt,endsAt:config.endsAt,draft:structuredClone(config),blocks:[]};
    Object.assign(saved.draft.audienceGroups[0].experience,{couponId:'expired',couponTitle:'Old discount'});
    const incompleteConfig = {...config,name:'Needs an image',banner:{...config.banner,imageUrl:''}};
    const incomplete = {...saved,id:'a5891058-5aac-4ac9-8ad8-fb2a516962e1',name:incompleteConfig.name,draft:incompleteConfig};
    const published = {...saved,id:'9e57e66a-438c-464b-be62-9ec62bfaf24f',name:'Published campaign',status:'published',draft:null};
    const writes = [];
    const statusByChannel = {dtc:'draft',amazon:'draft'};
    let canWriteConfig = true;
    const account = () => ({authUser:{id:'fixture'},customer:{id:824},access:{canWriteConfig}});
    await page.route('**/brand/**', route=>route.fulfill({contentType:'text/html',body:html.replace(
      '<script src="./workspace-context.js"></script>',`<script id="brand-account" type="application/json">${JSON.stringify(account())}</script>$&`)}));
    await page.route('**/api/**', route=>{
      const request=route.request(), url=new URL(request.url());
      if(url.pathname==='/api/admin/integration-status'&&new URL(route.request().url()).searchParams.get('view')==='publishing')return route.fulfill({json:{status:'connected'}});
      if(url.pathname==='/api/auth/me')return route.fulfill({json:account()});
      if(url.pathname!=='/api/admin/campaigns')return route.fulfill({json:{}});
      const channel=url.searchParams.get('channel');
      if(request.method()==='GET')return route.fulfill({json:{campaigns:[{...saved,status:statusByChannel[channel]},incomplete,published],
        defaultBanner:{imageUrl:'/api/consumer/banner-media/default-banner.webp'}}});
      writes.push({channel,...request.postDataJSON()});
      if(writes.length===1)return route.fulfill({status:503,json:{error:'Publishing failed. Try again.'}});
      statusByChannel[channel]='published';
      return route.fulfill({json:{id:campaignId,status:'published'}});
    });
    const row = name => page.getByRole('row').filter({has:page.getByRole('link',{name,exact:true})});
    const publish = name => row(name).getByRole('cell').last().getByRole('button',{name:/^Publish/});
    const draftRow = row(config.name);
    const draftButton = publish(config.name);
    const confirmation = page.getByRole('dialog',{name:'Publish this banner?'});
    const confirm = confirmation.getByRole('button',{name:'Confirm publish'});
    const directStart = performance.now();
    await page.goto(origin+bannerList+'?channel=dtc',{waitUntil:'commit'});
    await draftRow.getByText('Draft',{exact:true}).waitFor();
    const direct = Math.round(performance.now()-directStart);
    assert.equal(await draftButton.isVisible(),true,'Publish is visible in Manage for a saved draft');
    assert.equal(await publish(published.name).count(),0);
    assert.equal(await page.getByRole('row',{name:/Default Banner/}).getByRole('button',{name:/^Publish/}).count(),0);
    await publish(incomplete.name).click();
    const issues = page.getByRole('dialog',{name:'Resolve before publishing'});
    await issues.getByText('Upload a Banner image before continuing.',{exact:true}).waitFor();
    assert.match(await issues.getByRole('link',{name:'Edit draft'}).getAttribute('href'),new RegExp(incomplete.id));
    await page.keyboard.press('Escape');
    assert.equal(writes.length,0);

    for(const [width,zoom] of [[809,1],[1259,1],[1920,1],[1150,1.5]]){
      await page.setViewportSize({width,height:886});
      await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
      await draftButton.click();
      await confirmation.getByText(config.name,{exact:true}).waitFor();
      await confirmation.getByRole('button',{name:'Cancel',exact:true}).click();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.equal(await draftButton.evaluate(el=>el===document.activeElement),true);
    }
    assert.equal(writes.length,0);
    await draftButton.click();
    await confirm.click();
    await page.getByRole('alert').getByText('Publishing failed. Try again.',{exact:true}).waitFor();
    assert.equal(await draftRow.getByText('Draft',{exact:true}).isVisible(),true);
    await draftButton.click();
    await confirm.click();
    await draftRow.getByText('Active',{exact:true}).waitFor();
    const viewSaved=page.locator('main .hub-guidance').getByRole('link',{name:'View Banner'});
    assert.equal(await viewSaved.getAttribute('href'),bannerList+'/'+campaignId);
    assert.equal(await draftButton.count(),0);
    assert.equal(new URL(page.url()).pathname,bannerList);
    const dtcWrite = {channel:'dtc',action:'publish',id:campaignId,revision:4,data:config};
    assert.deepEqual(writes,[dtcWrite,dtcWrite]);

    await page.goto(origin+'/brand/analytics?channel=amazon');
    const switchStart = performance.now();
    await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Banner',exact:true}).click();
    await draftRow.getByText('Draft',{exact:true}).waitFor();
    console.log(`Saved Banner name and state painted in ${direct}/${Math.round(performance.now()-switchStart)} ms (direct/side navigation)`);
    await draftButton.click();
    await confirm.click();
    await draftRow.getByText('Active',{exact:true}).waitFor();
    assert.deepEqual(writes[2],{...dtcWrite,channel:'amazon'});

    canWriteConfig=false;
    await page.reload();
    await row(incomplete.name).getByText('Draft',{exact:true}).waitFor();
    assert.equal(await publish(incomplete.name).count(),0);
  } finally {
    await browser.close();
  }
});

test('Default Banner stays first and saves the full Creative only after Save succeeds', async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 1259, height: 886 } });
    page.setDefaultTimeout(3200);
    const html = readFileSync(join(__dirname,'index.html'),'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
    const list = '/brand/magnets/campaigns';
    const initial = {imageUrl:'/api/consumer/banner-media/default-banner.webp',alt:'Platform default',ctaLabel:'Welcome'};
    const replacement = {imageUrl:dataUrl(await png(240,320,'#6986a0')),alt:'Default Banner',updatedAt:'2026-12-09T12:00:00Z'};
    const campaign = {id:campaignId,name:'Existing campaign',status:'published',startsAt:'2025-01-01T00:00:00Z',endsAt:'2031-01-01T00:00:00Z',blocks:[]};
    let saved = initial;
    let canReplace = true;
    let attempts = 0;
    let uploads = 0;
    const forChannel=channel=>channel==='amazon'&&saved!==initial ? {...saved,destinationType:undefined,productId:undefined} : saved;
    await page.route('**/brand/**', r=>r.request().resourceType()==='document' ? r.fulfill({contentType:'text/html',
      body:html.replace('<script src="./workspace-context.js"></script>',`<script id="brand-account" type="application/json">${JSON.stringify({authUser:{id:'fixture'},customer:{id:824},access:{canWriteConfig:canReplace}})}</script>$&`)}) : r.continue());
    await page.route('**/api/auth/me?*', r=>r.fulfill({json:{authUser:{id:'fixture'},customer:{id:824},access:{canWriteConfig:canReplace}}}));
    await page.route('**/api/admin/campaigns?*', r=>{
      const query=new URL(r.request().url()).searchParams;
      assert.equal(query.get('scope'),'banner-list');
      return r.fulfill({json:{campaigns:query.get('channel')==='amazon'?[campaign]:[],defaultBanner:forChannel(query.get('channel'))}});
    });
    await page.route('**/api/admin/campaigns/banner-products?*', r=>r.fulfill({json:{products:[{
      id:productId,title:'Vanilla Bar',image_url:replacement.imageUrl,
    }]}}));
    await page.route('**/api/admin/campaigns/banner?*', async r=>{
      const {image}=r.request().postDataJSON();
      const cropped=await sharp(Buffer.from(image.split(',')[1],'base64')).metadata();
      assert.equal(cropped.width * 4, cropped.height * 3);
      uploads++;
      return r.fulfill({json:replacement});
    });
    await page.route('**/api/admin/campaigns/default-banner?*', r=>{
      const channel=new URL(r.request().url()).searchParams.get('channel');
      if(r.request().method()==='GET')return r.fulfill({json:{defaultBanner:forChannel(channel)}});
      const {imageUrl,ctaLabel,destinationType,productId:target,updatedAt}=r.request().postDataJSON();
      assert.deepEqual({imageUrl,ctaLabel,destinationType,target,updatedAt},{
        imageUrl:replacement.imageUrl,ctaLabel:'Find your favorite',destinationType:'product',target:productId,updatedAt:null,
      });
      if(++attempts===1) return r.fulfill({status:503,json:{error:'Image could not be saved.'}});
      saved={...replacement,ctaLabel,destinationType,productId:target};
      return r.fulfill({json:{defaultBanner:saved}});
    });
    await page.route('**/api/admin/campaigns/experience-preview?*', r=>{
      assert.equal(r.request().postDataJSON().banner.ctaLabel,'Find your favorite');
      return r.fulfill({json:{path:'/p/PREVIEW-DEFAULT',origin}});
    });
    await page.route('**/p/PREVIEW-DEFAULT', r=>r.fulfill({contentType:'text/html',body:'<h1>Default creative preview</h1>'}));
    await page.route('**/api/admin/campaigns/counts?*', r=>r.fulfill({json:{counts:{}}}));
    const directStart=Date.now();
    await page.goto(origin+list+'?channel=dtc');
    const row = page.locator('tbody tr').first();
    await row.getByText('Default Banner',{exact:true}).waitFor().catch(async error=>{
      error.message+='\n'+await page.locator('main').innerText();
      throw error;
    });
    await row.getByText('Default',{exact:true}).waitFor();
    await row.getByText('Active',{exact:true}).waitFor();
    const explanation=row.getByText('Shown only when no other banner matches.',{exact:true});
    await explanation.waitFor({timeout:1500});
    const directMs=Date.now()-directStart;
    assert.equal(await page.locator('tbody tr').count(),1);
    assert.equal(await page.locator('.list-footer').innerText(),'1 banner');
    const menuButton=row.getByRole('button',{name:'Actions for Default Banner',exact:true});
    const replace=row.getByRole('button',{name:'Replace',exact:true});
    assert.equal(await menuButton.isVisible(),true);
    assert.equal(await replace.isVisible(),false);
    const listUrl=page.url();
    await menuButton.press('ArrowDown');
    assert.equal(await menuButton.getAttribute('aria-expanded'),'true');
    assert.equal(page.url(),listUrl);
    assert.equal(await replace.evaluate(el=>el===document.activeElement),true);
    await replace.press('Escape');
    assert.equal(await menuButton.getAttribute('aria-expanded'),'false');
    assert.equal(await menuButton.evaluate(el=>el===document.activeElement),true);
    const openReplace=async()=>{
      await menuButton.click();
      assert.equal(new URL(page.url()).pathname,list);
      await replace.click();
      assert.equal(new URL(page.url()).pathname,list+'/default');
    };
    const creativeStart=Date.now();
    await openReplace();
    await page.getByRole('heading',{name:'Default Banner',exact:true,level:1}).waitFor();
    const destination=page.getByRole('combobox',{name:'Banner type'});
    await destination.waitFor();
    assert.equal(await page.getByRole('heading',{name:'Creative',exact:true}).count(),0);
    assert.equal(await page.locator('main > section.panel > .panel-head').count(),0);
    assert.deepEqual(await destination.locator('option').allTextContents(),['No link','Product banner','Link banner']);
    const cta=page.getByRole('textbox',{name:'Button text'});
    const save=page.getByRole('button',{name:'Save',exact:true});
    const current=page.locator('.mx-creative-frame img');
    assert.equal(await current.getAttribute('src'),initial.imageUrl);
    assert.equal(await cta.inputValue(),initial.ctaLabel);
    const creativeSwitchMs=Date.now()-creativeStart;
    await destination.selectOption('activity');
    assert.equal(await save.isDisabled(),true);
    await page.getByRole('textbox',{name:'Banner link'}).fill('https://example.com/welcome');
    assert.equal(await save.isEnabled(),true);
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
    await openReplace();
    assert.equal(await destination.inputValue(),'none');
    await destination.selectOption('product');
    await page.getByRole('combobox',{name:'Product',exact:true}).selectOption(productId);
    assert.ok(await page.locator('.mx-creative-product').getByText('Vanilla Bar').isVisible());
    await cta.fill('Find your favorite');
    const file={name:'new.png',mimeType:'image/png',buffer:await png(320,240,'#ccc3b7')};
    const input=page.getByLabel('Replace Image',{exact:true});
    await input.setInputFiles(file);
    await checkCreativeFrame(page.locator('[data-creative-image]'));
    assert.equal(await save.isDisabled(),true);
    await page.getByRole('button',{name:'Keep Selected Image',exact:true}).click();
    assert.equal(await current.getAttribute('src'),initial.imageUrl);
    assert.equal(uploads,0);
    await input.setInputFiles(file);
    await page.getByRole('button',{name:'Use This Image',exact:true}).click();
    await page.locator('.mx-creative-frame img[src="'+replacement.imageUrl+'"]').waitFor();
    assert.equal(uploads,1);
    assert.equal(attempts,0);
    await page.locator('main > .page-head .heading-actions').getByRole('button',{name:'Preview',exact:true}).click();
    await page.frameLocator('iframe').getByRole('heading',{name:'Default creative preview'}).waitFor();
    await page.getByRole('link',{name:'Back to editor',exact:true}).click();
    assert.equal(await cta.inputValue(),'Find your favorite');
    await save.click();
    await page.getByRole('alert').getByText('Image could not be saved.',{exact:true}).waitFor();
    assert.equal(saved,initial);
    await save.click();
    await menuButton.waitFor();
    assert.equal(await menuButton.evaluate(el=>el===document.activeElement),true);
    assert.equal(attempts,2);
    await openReplace();
    assert.equal(await current.getAttribute('src'),replacement.imageUrl);
    assert.equal(await destination.inputValue(),'product');
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
    await page.goto(origin+list+'?channel=amazon');
    await page.getByRole('link',{name:campaign.name,exact:true}).waitFor();
    await page.getByRole('searchbox',{name:'Search banners',exact:true}).fill('none found');
    await page.getByRole('combobox',{name:'Filter by status'}).selectOption('Draft');
    await row.getByText('Default Banner',{exact:true}).waitFor();
    assert.equal(await page.getByRole('link',{name:campaign.name,exact:true}).count(),0);
    await page.getByText('Date filter',{exact:true}).click();
    await page.getByLabel('From date',{exact:true}).fill('2033/01/01');
    await page.getByLabel('From date',{exact:true}).press('Tab');
    await row.getByText('Active',{exact:true}).waitFor();
    for(const [width,zoom] of [[809,1],[1920,1],[1150,1.5]]){
      await page.setViewportSize({width,height:886});
      await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
      assert.ok(await menuButton.isVisible());
      assert.ok(await explanation.isVisible());
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    await openReplace();
    assert.equal(await current.getAttribute('src'),replacement.imageUrl);
    assert.equal(await destination.inputValue(),'none');
    assert.equal(await cta.inputValue(),'Find your favorite');
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
    const creativeDirectStart=Date.now();
    await page.goto(origin+list+'/default?channel=amazon');
    await cta.waitFor();
    assert.equal(await cta.inputValue(),'Find your favorite');
    const creativeDirectMs=Date.now()-creativeDirectStart;
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
    canReplace=false;
    await page.reload();
    await row.getByText('Default Banner',{exact:true}).waitFor();
    assert.equal(await menuButton.count(),0);
    assert.equal(await replace.count(),0);
    const sidebar=page.locator('aside nav');
    await sidebar.getByRole('link',{name:'Integrations',exact:true}).click();
    const switchStart=Date.now();
    await sidebar.getByRole('link',{name:'Banner',exact:true}).click();
    await row.getByText('Default Banner',{exact:true}).waitFor();
    console.log('Default Banner row on a test account — direct %d ms, sidebar %d ms',directMs,Date.now()-switchStart);
    console.log('Saved Default Banner creative — direct %d ms, Replace %d ms',creativeDirectMs,creativeSwitchMs);
  } finally { await browser.close(); }
});
async function checkCreativeFrame(image) {
  await image.waitFor();
  const {width,height,fit} = await image.evaluate(el=>{
    const {width,height}=el.getBoundingClientRect();
    return {width,height,fit:getComputedStyle(el).objectFit};
  });
  assert.ok(Math.abs(height-width*4/3)<1.5,`Creative image should fill a 3:4 frame, got ${width}×${height}`);
  assert.equal(fit,'cover');
}

test('Creative lets an imported product without a purchase URL reach Review', async () => {
  const browser = await chromium.launch({executablePath:process.env.BRAND_TEST_CHROME});
  const page = await browser.newPage({ viewport: { width: 1259, height: 886 } });
  page.setDefaultTimeout(3500);
  const html = readFileSync(join(__dirname,'index.html'),'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
  const draft = { name:'Imported product fixture', priority:3, startsAt:'2026-12-01T00:00:00Z',
    endsAt:'2031-12-31T00:00:00Z', audienceMode:'all',
    banner:{destinationType:'product',productId,detail:'$44.99',detailCaption:'Box of 12'} };
  const row = { ...draft, id:campaignId, status:'draft', revision:1, draft, blocks:[] };
  const image = await png(960,1280,'#ccb394');
  const product = { id:productId, title:'Imported Granola', image_url:dataUrl(image), hasPurchaseUrl:false, packSize:12 };
  const creativeUrl = origin+'/brand/magnets/campaigns/'+campaignId+'?step=creative&channel=dtc';
  let products = [product];
  let saved;
  let draftWrites = 0;
  const draftResponse = Promise.withResolvers();
  try {
    await page.route('**/brand/magnets/campaigns/**', route=>route.fulfill({contentType:'text/html',body:html}));
    await page.route('**/api/**', async route=>{
      const request=route.request();
      const path=new URL(request.url()).pathname;
      if(path==='/api/admin/integration-status'&&new URL(route.request().url()).searchParams.get('view')==='publishing')return route.fulfill({json:{status:'connected'}});
      if(path==='/api/auth/me')return route.fulfill({json:{customer:{id:824},access:{canWriteConfig:true}}});
      if(path.endsWith('/banner-products'))return route.fulfill({json:{products}});
      if(path.endsWith('/banner-page'))return route.fulfill({json:{page:{title:product.title,url:null}}});
      if(path.endsWith('/banner'))return route.fulfill({json:{imageUrl:dataUrl(image),alt:product.title}});
      if(path.endsWith('/campaigns')&&request.method()==='POST'){
        saved=request.postDataJSON();
        if(++draftWrites===1)await draftResponse.promise;
        row.draft=saved.data;
        return route.fulfill({json:{id:campaignId}});
      }
      if(path.endsWith('/campaigns'))return route.fulfill({json:{campaigns:[row]}});
      if(path.endsWith('/editor'))return route.fulfill({json:{products:[],surveys:[],rewardCoupons:[]}});
      return route.fulfill({json:{}});
    });
    const start=performance.now();
    await page.goto(creativeUrl);
    const picker=page.getByRole('combobox',{name:'Product',exact:true});
    const next=page.getByRole('button',{name:'Next',exact:true});
    const save=page.getByRole('button',{name:'Save draft',exact:true});
    const warning=page.getByText('Add an HTTPS purchase URL in Products to continue.',{exact:true});
    const buttonText=page.getByRole('textbox',{name:'Button text',exact:true});
    await picker.selectOption({label:product.title});
    await buttonText.waitFor();
    assert.equal(await buttonText.inputValue(),'Shop now');
    await buttonText.fill('  Buy it now  ');
    assert.equal(await picker.inputValue(),productId);
    const importedPack=page.getByText('Box of 12',{exact:true});
    await importedPack.waitFor();
    const directMs=Math.round(performance.now()-start);
    await page.getByRole('button',{name:'01 Basic Information',exact:true}).click();
    const name=page.getByRole('textbox',{name:'Banner name',exact:true});
    await name.clear();
    await save.click();
    await page.getByRole('alert').getByText('Give your draft a name before saving.',{exact:true}).waitFor();
    assert.equal(draftWrites,0);
    await name.fill(draft.name);
    const switched=performance.now();
    await page.getByRole('button',{name:'03 Creative',exact:true}).click();
    await importedPack.waitFor();
    console.log(`Creative synced pack size painted in ${directMs}/${Math.round(performance.now()-switched)} ms (direct/step)`);
    for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
      await page.setViewportSize({width,height:886});
      await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
      assert.equal(await warning.count(),0);
      assert.ok(await picker.evaluate(el=>el.getBoundingClientRect().right<=innerWidth+1));
      assert.ok(await save.isEnabled());
      assert.ok(await save.evaluate(el=>el.getBoundingClientRect().right<=innerWidth+1));
    }
    await page.setViewportSize({width:1259,height:886});
    await page.evaluate(()=>{document.documentElement.style.zoom=1;});
    await page.evaluate(()=>{
      const decode=window.createImageBitmap;
      window.createImageBitmap=(...args)=>{
        window.createImageBitmap=decode;
        return new Promise(resolve=>{window.finishBannerDecode=()=>resolve(decode(...args));});
      };
    });
    await page.getByLabel('Upload Image',{exact:true}).setInputFiles({name:'banner.png',mimeType:'image/png',buffer:image});
    await page.getByText('Preparing image…',{exact:true}).waitFor();
    assert.ok(await save.isEnabled(),'Save draft remains enabled while the image is preparing');
    await save.click();
    await page.getByText('Saving draft after the image is ready…',{exact:true}).waitFor();
    assert.equal(draftWrites,0);
    const draftRequest=page.waitForRequest(request=>request.method()==='POST'&&request.url().includes('/api/admin/campaigns?'));
    await page.evaluate(()=>window.finishBannerDecode());
    await draftRequest;
    assert.ok(await save.isEnabled(),'Save draft remains enabled during the save request');
    await save.click();
    await page.getByText('Saving draft…',{exact:true}).waitFor();
    draftResponse.resolve();
    await page.getByText('Draft saved.',{exact:true}).waitFor();
    assert.equal(draftWrites,1);
    assert.equal(saved.action,'draft');
    assert.equal(saved.data.banner.productId,productId);
    assert.ok(saved.data.banner.imageUrl);
    assert.equal(saved.data.banner.ctaLabel,'Buy it now');
    assert.equal(saved.data.banner.detail,'$44.99');
    assert.equal(saved.data.banner.detailCaption,'Box of 12');
    await page.goto(creativeUrl);
    await picker.waitFor();
    assert.equal(await picker.inputValue(),productId);
    assert.equal(await buttonText.inputValue(),'Buy it now');
    await checkCreativeFrame(page.getByRole('region',{name:'Banner image preview'}).getByRole('img'));
    assert.equal(await page.getByRole('slider',{name:/Crop position/}).count(),0);
    assert.equal(await next.isEnabled(),true);
    await next.click();
    await page.waitForURL('**?step=review*');
    await page.getByText(product.title,{exact:true}).first().waitFor();
    await page.getByRole('region',{name:'Banner review'}).getByText('Buy it now',{exact:true}).waitFor();
    await page.getByRole('button',{name:'03 Creative',exact:true}).click();
    await buttonText.clear();
    await Promise.all([
      page.waitForResponse(response=>response.request().method()==='POST'&&response.url().includes('/api/admin/campaigns?')),
      page.getByRole('button',{name:'Save draft',exact:true}).click(),
    ]);
    assert.equal(saved.data.banner.ctaLabel,'Shop now');
    await page.goto(creativeUrl);
    products=[];
    await page.reload();
    await page.getByText('No imported products are available in this channel.',{exact:true}).waitFor();
    assert.equal(await page.getByRole('link',{name:'View Products',exact:true}).getAttribute('href'),'/brand/resources/products');
    assert.equal(await picker.count(),0);
  } finally {
    draftResponse.resolve();
    await browser.close();
  }
});

test('Creative previews saved and cropped covers and publishes only the confirmed product banner', async () => {
  const browser = await chromium.launch({executablePath:process.env.BRAND_TEST_CHROME});
  const page = await browser.newPage({ viewport: { width: 1259, height: 886 } });
  page.setDefaultTimeout(5000);
  const html = readFileSync(join(__dirname,'index.html'),'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
  const image = dataUrl(await png(960,1280,'#adaff0'));
  const oldImage = dataUrl(await png(1200,675,'#d687a3'));
  const stored = origin + '/creative-test-asset.png';
  const savedDraft = {
    name:'Creative fixture', description:'December launch details', priority:3, startsAt:'2025-12-01T00:00:00Z', endsAt:'2099-12-31T00:00:00Z', audienceMode:'all',
    surveyReward:{surveyId:'',couponId:''},
    banner:{imageUrl:oldImage,alt:'Saved banner',destinationType:'activity',url:'https://example.com/legacy',background:'#d687a3',ctaLabel:'Shop the launch',detail:'$39.99',detailCaption:'Box of 6'},
  };
  const row = {id:campaignId,name:savedDraft.name,status:'draft',revision:1,startsAt:savedDraft.startsAt,
    endsAt:savedDraft.endsAt,priority:3,audienceMode:'all',draft:savedDraft,blocks:[]};
  const writes=[];
  let failNextUpload=false;
  try {
    await page.route(url=>url.origin===origin&&url.pathname.startsWith('/brand/'), route=>route.fulfill({contentType:'text/html',body:html}));
    await page.route('**/creative-test-asset.png',route=>route.fulfill({contentType:'image/png',body:Buffer.from(image.split(',')[1],'base64')}));
    await page.route('**/api/**', async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/admin/integration-status'&&new URL(route.request().url()).searchParams.get('view')==='publishing')return route.fulfill({json:{status:'connected'}});
      if(path==='/api/auth/me')return route.fulfill({json:{customer:{id:824},access:{canWriteConfig:true}}});
      if(path.endsWith('/banner-page'))return route.fulfill({json:{page:{title:'Vanilla Bar',url:'https://example.com/vanilla'}}});
      if(path.endsWith('/banner-products'))return route.fulfill({json:{products:[{id:productId,title:'Vanilla Bar',image_url:image},{id:oldProductId,title:'Existing Bar',image_url:oldImage}]}});
      if(path.endsWith('/banner')){
        const body=route.request().postDataJSON();
        assert.equal(body.source,'creative-upload');
        if(failNextUpload){
          failNextUpload=false;
          return route.fulfill({status:503,json:{error:'Image could not be saved.'}});
        }
        const upload=sharp(Buffer.from(body.image.split(',')[1],'base64'));
        const meta=await upload.metadata();
        assert.deepEqual([meta.width,meta.height],[960,1280]);
        assert.deepEqual([...await upload.clone().extract({left:480,top:10,width:1,height:1}).removeAlpha().raw().toBuffer()],[226,66,18]);
        assert.deepEqual([...await upload.clone().extract({left:480,top:1270,width:1,height:1}).removeAlpha().raw().toBuffer()],[36,115,104]);
        writes.push(body);
        return route.fulfill({json:{imageUrl:stored,alt:body.alt,background:'#e24212'}});
      }
      if(path.endsWith('/campaigns')&&route.request().method()==='POST'){
        const body=route.request().postDataJSON();
        writes.push(body);
        row.status=body.action==='publish'?'published':'draft';
        return route.fulfill({json:{id:campaignId,status:row.status}});
      }
      if(path.endsWith('/campaigns'))return route.fulfill({json:{campaigns:[row]}});
      if(path.endsWith('/editor'))return route.fulfill({json:{products:[{id:productId,title:'Vanilla Bar'}],surveys:[],rewardCoupons:[]}});
      return route.fulfill({json:{}});
    });
    const picker=page.getByRole('combobox',{name:'Product',exact:true});
    const start=performance.now();
    await page.goto(origin+'/brand/magnets/campaigns/'+campaignId+'?step=creative&channel=dtc',{waitUntil:'commit'});
    await page.getByRole('button',{name:'03 Creative',exact:true}).waitFor();
    const oldCover=page.getByRole('img',{name:'Saved banner'});
    await checkCreativeFrame(oldCover);
    assert.equal(await page.getByRole('button',{name:'Remove Image',exact:true}).count(),0);
    const buttonText=page.getByRole('textbox',{name:'Button text',exact:true});
    assert.equal(await buttonText.inputValue(),'Shop the launch');
    const direct=Math.round(performance.now()-start);
    assert.equal(await page.getByRole('textbox',{name:'Banner link'}).inputValue(),savedDraft.banner.url);
    assert.equal(await page.locator('iframe').count(),0);
    assert.equal(await page.locator('[aria-current="step"]').innerText(),'03\nCreative');
    assert.deepEqual(await page.getByRole('navigation',{name:'Banner steps'}).getByRole('button').allTextContents(),['01Basic Information','02Audience','03Creative','04Review & Publish']);
    const next=page.getByRole('button',{name:'Next',exact:true});
    assert.equal(await next.isEnabled(),true);
    await next.click();
    const oldReviewCover=page.getByRole('region',{name:'Banner review'}).getByRole('img',{name:'Saved banner'});
    await oldReviewCover.evaluate(image=>image.decode());
    const reviewPixels=sharp(await oldReviewCover.screenshot({scale:'css'}));
    const {width:reviewWidth,height:reviewHeight}=await reviewPixels.metadata();
    assert.ok(Math.abs(reviewHeight-reviewWidth*16/9)<1.5,'Saved landscape artwork uses a 9:16 Review frame');
    const topPixel=await reviewPixels.extract({left:Math.floor(reviewWidth/2),top:4,width:1,height:1}).removeAlpha().raw().toBuffer();
    assert.deepEqual([...topPixel],[214,135,163],'Saved landscape artwork fills the top of the Review frame');
    await page.getByRole('button',{name:'03 Creative',exact:true}).click();
    const type=page.getByRole('combobox',{name:'Banner type'});
    assert.deepEqual(await type.locator('option').allTextContents(),['Product banner','Link banner']);
    await type.selectOption({label:'Product banner'});
    assert.equal(await next.isEnabled(),false);
    await picker.selectOption(productId);
    await buttonText.fill('Discover Vanilla');
    assert.equal(await page.getByRole('button',{name:'Generate Banner',exact:true}).count(),0);
    assert.equal(await page.getByText('Survey reward',{exact:true}).count(),0);
    assert.equal(await page.getByLabel('Replace Image',{exact:true}).count(),1);
    await page.getByLabel('Replace Image',{exact:true}).setInputFiles({name:'unused.png',mimeType:'image/png',buffer:Buffer.from(image.split(',')[1],'base64')});
    await page.locator('[data-creative-image]').waitFor();
    assert.equal(await next.isEnabled(),true);
    assert.equal(await page.getByRole('button',{name:'Use This Image',exact:true}).count(),0);
    assert.equal(writes.length,0);
    await page.getByRole('button',{name:'Keep Selected Image',exact:true}).click();
    await oldCover.waitFor();
    assert.equal(await next.isEnabled(),true);

    await page.getByRole('button',{name:'01 Basic Information',exact:true}).click();
    const change=performance.now();
    await page.getByRole('button',{name:'03 Creative',exact:true}).click();
    await page.getByText('Vanilla Bar',{exact:true}).filter({visible:true}).waitFor();
    const switched=Math.round(performance.now()-change);
    assert.ok(direct<1000&&switched<1000,`Creative paint ${direct}/${switched} ms`);
    console.log(`Creative with saved fixture and product ${direct}/${switched} ms (direct/step)`);

    assert.equal(await next.isEnabled(),true);
    await buttonText.fill('Discover Vanilla');
    const [chooser]=await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByLabel('Replace Image',{exact:true}).click(),
    ]);
    assert.equal(await page.getByRole('combobox',{name:'Product',exact:true}).inputValue(),productId);
    const portrait=await sharp(await png(400,600,'#e24212')).composite([
      {input:await png(400,40,'#adaff0'),left:0,top:0},
      {input:await png(400,60,'#247368'),left:0,top:540},
    ]).png().toBuffer();
    await chooser.setFiles({name:'portrait.png',mimeType:'image/png',buffer:portrait});
    const crop=page.getByRole('slider',{name:'Crop position top to bottom'});
    await crop.waitFor();
    await crop.fill('76');
    await checkCreativeFrame(page.locator('[data-creative-image]'));
    assert.match(await page.locator('[data-creative-image]').getAttribute('style'),/76%/);
    assert.equal(await next.isEnabled(),true);
    assert.equal(writes.length,0);
    assert.equal(await page.getByText('#e24212',{exact:true}).count(),0);
    assert.notEqual(await page.locator('.mx-creative-frame').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(226, 66, 18)');
    for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
      await page.setViewportSize({width,height:850});
      await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
      assert.ok(await page.locator('.mx-creative-layout').evaluate(el=>el.getBoundingClientRect().right<=innerWidth+1));
      assert.ok(await type.isVisible());
      await checkCreativeFrame(page.locator('[data-creative-image]'));

    }
    failNextUpload=true;
    await next.click();
    await page.getByRole('alert').getByText('Image could not be saved.',{exact:true}).waitFor();
    assert.equal(await crop.inputValue(),'76');
    assert.equal(writes.length,0);
    assert.equal(await next.isEnabled(),true);
    await next.click();
    const overview=page.getByRole('region',{name:'Banner review'});
    await overview.getByText('December launch details',{exact:true}).waitFor();
    assert.equal(writes[0].source,'creative-upload');
    assert.deepEqual(await overview.locator(':scope > section').getByRole('heading',{level:2}).allTextContents(),
      ['Basic information','Audience Summary','Creative']);
    assert.equal(await overview.getByText('December launch details',{exact:true}).count(),1);
    assert.equal(await overview.getByText('Priority',{exact:true}).count(),1);
    assert.equal(await overview.getByText('All cards in this channel',{exact:true}).count(),1);
    const reviewImage=overview.locator('img[src="'+stored+'"]');
    await reviewImage.evaluate(image=>image.decode());
    assert.equal(await page.getByRole('heading',{name:'Consumer experience preview',exact:true}).count(),0);
    assert.equal(await page.getByRole('textbox',{name:'Registered card SN',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Preview by SN',exact:true}).count(),0);
    await overview.getByRole('link',{name:'Vanilla Bar',exact:true}).waitFor();
    await overview.getByText('Discover Vanilla',{exact:true}).waitFor();
    const basicBox=overview.getByRole('region',{name:'Basic information',exact:true});
    const audienceBox=overview.getByRole('region',{name:'Audience Summary',exact:true});
    const creativeBox=overview.getByRole('region',{name:'Creative',exact:true});
    const cards=overview.locator(':scope > section');
    assert.ok(await cards.evaluateAll(elements=>elements.every(el=>{
      const border=getComputedStyle(el);
      return border.borderTopStyle==='solid'&&parseFloat(border.borderTopWidth)>0;
    })));
    assert.equal(await audienceBox.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(233, 240, 242)');
    for(const [width,zoom] of [[809,1],[1259,1],[1920,1],[1150,1.5]]){
      await page.setViewportSize({width,height:886});
      await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      assert.ok(await cards.evaluateAll(elements=>elements.every(el=>el.scrollWidth<=el.clientWidth+1)));
      const imageBounds=await reviewImage.boundingBox();
      assert.ok(Math.abs(imageBounds.height-imageBounds.width*16/9)<1,
        `Review image should be 9:16 at ${width}px and ${zoom*100}% zoom, got ${imageBounds.width}×${imageBounds.height}`);
      const imageStyle=await reviewImage.evaluate(image=>({width:parseFloat(getComputedStyle(image).width),fit:getComputedStyle(image).objectFit}));
      assert.ok(imageStyle.width<=320);
      assert.equal(imageStyle.fit,'cover');
      const [basicBounds,audienceBounds,creativeBounds]=await Promise.all([basicBox.boundingBox(),audienceBox.boundingBox(),creativeBox.boundingBox()]);
      const contentWidth=await overview.evaluate(el=>el.clientWidth);
      assert.ok(creativeBounds.height>audienceBounds.height,'cards size to their own content');
      const mediaLayout=await creativeBox.locator('.mx-review-creative-body').evaluate(el=>{
        const details=el.firstElementChild.getBoundingClientRect(), image=el.lastElementChild.getBoundingClientRect();
        return {width:el.clientWidth,beside:image.left>=details.right&&Math.abs(image.top-details.top)<1,below:image.top>=details.bottom};
      });
      assert.ok(mediaLayout.width>=300?mediaLayout.beside:mediaLayout.below,'artwork follows the available card width');
      if(contentWidth>=960){
        assert.ok(Math.abs(basicBounds.y-audienceBounds.y)<1&&Math.abs(audienceBounds.y-creativeBounds.y)<1);
        assert.ok(basicBounds.x<audienceBounds.x&&audienceBounds.x<creativeBounds.x);
      }else if(contentWidth>=560){
        assert.ok(Math.abs(basicBounds.x-audienceBounds.x)<1&&creativeBounds.x>basicBounds.x);
        assert.ok(Math.abs(basicBounds.y-creativeBounds.y)<1);
        assert.ok(audienceBounds.y>=basicBounds.y+basicBounds.height);
      }else{
        assert.ok(basicBounds.y<audienceBounds.y&&audienceBounds.y<creativeBounds.y);
        assert.ok(Math.abs(basicBounds.x-audienceBounds.x)<1&&Math.abs(audienceBounds.x-creativeBounds.x)<1);
      }
    }
    await page.evaluate(()=>{document.documentElement.style.zoom=1;});
    const actions=page.locator('.page-head .heading-actions');
    assert.deepEqual(await actions.getByRole('button').allTextContents(),['Save draft','Publish']);
    assert.equal(await page.locator('.mx-wizard-foot').getByRole('button',{name:'Publish',exact:true}).count(),0);
    const publish=actions.getByRole('button',{name:'Publish',exact:true});
    await publish.click();
    const confirmation=page.getByRole('dialog');
    assert.equal(await confirmation.getByRole('heading').innerText(),'Publish this banner?');
    assert.equal(await confirmation.locator('.overlay-body').innerText(),
      'Once published, this banner will appear on matching magnets during the scheduled dates.');
    assert.equal(writes.length,1);
    await confirmation.getByRole('button',{name:'Back to edit',exact:true}).click();
    await confirmation.waitFor({state:'hidden'});
    assert.equal(writes.length,1);
    await publish.click();
    const confirmedAt=performance.now();
    await confirmation.getByRole('button',{name:'Confirm publish',exact:true}).click();
    await page.getByText('Banner published.',{exact:true}).waitFor();
    assert.equal(new URL(page.url()).pathname,bannerList);
    const active=page.getByRole('row',{name:/Creative fixture/}).getByText('Active',{exact:true});
    await active.waitFor();
    const publishedFromReview=Math.round(performance.now()-confirmedAt);
    assert.equal(writes[1].action,'publish');
    assert.equal(writes[1].data.surveyReward,null);
    assert.equal(writes[1].data.banner.imageUrl,stored);
    assert.equal(writes[1].data.banner.productId,productId);
    assert.equal(writes[1].data.banner.destinationType,'product');
    assert.equal(writes[1].data.banner.background,'#e24212');
    assert.equal(writes[1].data.banner.ctaLabel,'Discover Vanilla');
    assert.equal(writes[1].data.banner.detail,undefined);
    assert.equal(writes[1].data.banner.detailCaption,undefined);
    const listStart=performance.now();
    await page.goto(origin+bannerList,{waitUntil:'commit'});
    await active.waitFor();
    const listDirect=Math.round(performance.now()-listStart);
    assert.ok(listDirect<1000&&publishedFromReview<1000);
    console.log('Published banner row paint ms',{listDirect,publishedFromReview});
  } finally {
    await browser.close();
  }
});

test('activity banner carries the uploaded cover and link through grouped drafts, review and publish', async () => {
  const browser=await chromium.launch({executablePath:process.env.BRAND_TEST_CHROME});
  const page=await browser.newPage({viewport:{width:1280,height:886},timezoneId:'America/Los_Angeles'});
  page.setDefaultTimeout(3500);
  const html=readFileSync(join(__dirname,'index.html'),'utf8').replace('<head>','<head><base href="/brand-ui-assets/">');
  const bytes=await sharp(await png(1200,640,'#247368')).composite([
    {input:await png(400,640,'#e24212'),left:0,top:0},
    {input:await png(400,640,'#adaff0'),left:800,top:0},
  ]).png().toBuffer();
  const asset=origin+'/confirmed-activity.png';
  const thumbnail='data:image/webp;base64,'+(await sharp(bytes).resize(240,320).webp().toBuffer()).toString('base64');
  const target='https://brand.example/events/summer?from=banner';
  const groups=[1,2].map(n=>({id:'10000000-0000-4000-8000-00000000000'+n,name:'Group '+n,type:'custom',cardScope:'all',
    batchIds:[],filters:[],exclusions:[],experience:{destinationType:'product',productId}}));
  const draft={name:'Summer activity',priority:3,startsAt:'2090-06-01T00:00:00Z',endsAt:'2090-09-01T00:00:00Z',
    audienceMode:'groups',audienceVersion:'sn-v1',audienceGroups:groups,audienceSummary:{unique:2,matching:2,overlapping:0,
      lastUpdated:'2026-12-07T01:44:00Z',groups:groups.map(g=>({id:g.id,final:1,matching:1}))},
    banner:{destinationType:'product',productId}};
  const row={...draft,id:campaignId,status:'draft',revision:1,blocks:[],draft};
  const writes=[];
  let uploads=0;
  let rejectPublish=true;
  const publishedReads=[];
  const address=origin+'/brand/magnets/campaigns/'+campaignId+'?channel=dtc&step=';
  try {
    await page.route('**/brand/magnets/campaigns/**',route=>route.fulfill({contentType:'text/html',body:html}));
    await page.route(asset,route=>route.fulfill({contentType:'image/png',body:bytes}));
    await page.route('**/api/**',async route=>{
      const req=route.request(), path=new URL(req.url()).pathname;
      if(path==='/api/admin/integration-status'&&new URL(route.request().url()).searchParams.get('view')==='publishing')return route.fulfill({json:{status:'connected'}});
      if(path==='/api/auth/me')return route.fulfill({json:{customer:{id:824},access:{canWriteConfig:true}}});
      if(path.endsWith('/banner-products'))return route.fulfill({json:{products:[]}});
      if(path.endsWith('/audience'))return route.fulfill({json:{filters:[],batches:[]}});
      if(path.endsWith('/banner')){
        const body=req.postDataJSON();
        assert.equal(body.source,'creative-upload');
        const input=sharp(Buffer.from(body.image.split(',')[1],'base64'));
        const meta=await input.metadata();
        assert.deepEqual([meta.width,meta.height],[960,1280]);
        const alpha=await input.clone().extract({left:0,top:0,width:1,height:1}).ensureAlpha().raw().toBuffer();
        assert.equal(alpha[3],uploads===1?0:255);
        if(uploads===0){
          assert.deepEqual([...alpha],[36,115,104,255]);
          assert.deepEqual([...await input.clone().extract({left:959,top:0,width:1,height:1}).ensureAlpha().raw().toBuffer()],[173,175,240,255]);
        }
        uploads++;
        row.bannerThumbnails={[asset]:thumbnail};
        return route.fulfill({json:{imageUrl:asset,thumbnail,alt:body.alt,background:uploads===2?null:'#247368'}});
      }
      if(path.endsWith('/campaigns')&&req.method()==='POST'){
        const body=req.postDataJSON();
        if(body.action==='publish'&&rejectPublish){
          rejectPublish=false;
          return route.fulfill({status:409,json:{error:'This banner changed. Try again.'}});
        }
        writes.push(body);
        row.draft=body.data;
        row.status=body.action==='publish'?'published':'draft';
        return route.fulfill({json:{id:campaignId,status:row.status}});
      }
      if(path.endsWith('/campaigns')){
        if(row.status==='published')publishedReads.push(new URL(req.url()).searchParams.get('scope'));
        return route.fulfill({json:{campaigns:[row]}});
      }
      return route.fulfill({json:{}});
    });
    await page.goto(address+'creative');
    await page.getByRole('combobox',{name:'Banner type'}).selectOption('activity');
    const url=page.getByRole('textbox',{name:'Banner link'});
    const next=page.getByRole('button',{name:'Next',exact:true});
    await url.fill(target);
    const file={name:'cover.png',mimeType:'image/png',buffer:bytes};
    await page.getByLabel('Upload Image',{exact:true}).setInputFiles(file);
    await page.getByRole('button',{name:'Discard Preview',exact:true}).click();
    assert.equal(await next.isDisabled(),true);
    await url.fill('http://brand.example');
    await page.getByLabel('Upload Image',{exact:true}).setInputFiles(file);
    await page.getByRole('slider',{name:'Crop position left to right'}).fill('75');
    await checkCreativeFrame(page.locator('[data-creative-image]'));
    assert.match(await page.locator('[data-creative-image]').getAttribute('style'),/75% 50%/);
    const cover=page.locator('.mx-creative-frame img[src="'+thumbnail+'"]');
    assert.equal(await next.isDisabled(),true);
    await url.fill('https://user:pass@brand.example/event');
    assert.equal(await next.isDisabled(),true);
    await url.fill('https://brand.example:8443/event');
    assert.equal(await next.isDisabled(),true);
    assert.equal(uploads,0);
    await url.fill(target);
    const buttonText=page.getByRole('textbox',{name:'Button text',exact:true});
    assert.equal(await buttonText.inputValue(),'Shop now');
    await buttonText.fill('See summer events');
    assert.equal(await next.isEnabled(),true);
    assert.equal(await page.getByRole('button',{name:'Generate Banner'}).count(),0);
    assert.equal(await page.getByText('Survey reward',{exact:true}).count(),0);
    const switchStart=performance.now();
    await next.click();
    const review=page.getByRole('region',{name:'Banner review'});
    const destination=review.getByRole('link',{name:target,exact:true});
    await destination.waitFor();
    const reviewSwitch=Math.round(performance.now()-switchStart);
    assert.equal(await review.getByText(/audiences previewed/i).count(),0);
    const reach=review.locator('.ab-review-reach');
    assert.deepEqual(await reach.locator('dd').allTextContents(),['2']);
    assert.deepEqual(await reach.locator('dt').allTextContents(),['Matched magnets']);
    await reach.getByText(/Last checked.*Dec 6, 2026.*PST/).waitFor();
    await review.getByRole('heading',{name:'Targeting rules',exact:true}).waitFor();
    assert.equal(await destination.getAttribute('href'),target);
    await review.locator('img[src="'+thumbnail+'"]').waitFor();
    await page.getByRole('button',{name:'Save draft'}).click();
    await page.getByText('Draft saved.',{exact:true}).waitFor();
    const direct=performance.now();
    await page.goto(address+'review');
    await destination.waitFor();
    const reviewDirect=Math.round(performance.now()-direct);
    const creativeStart=performance.now();
    await page.getByRole('button',{name:'03 Creative'}).click();
    await cover.waitFor();
    assert.equal(await url.inputValue(),target);
    assert.equal(await buttonText.inputValue(),'See summer events');
    const creativeSwitch=Math.round(performance.now()-creativeStart);
    const coldStart=performance.now();
    await page.goto(address+'creative');
    await cover.waitFor();
    assert.equal(await url.inputValue(),target);
    assert.equal(await buttonText.inputValue(),'See summer events');
    const creativeDirect=Math.round(performance.now()-coldStart);
    console.log('Activity fixture paint ms',{creativeDirect,creativeSwitch,reviewDirect,reviewSwitch});
    assert.ok(Math.max(creativeDirect,creativeSwitch,reviewDirect,reviewSwitch)<1000);
    const transparent=await sharp({create:{width:960,height:1280,channels:4,background:'transparent'}}).png().toBuffer();
    await page.getByLabel('Replace Image',{exact:true}).setInputFiles({name:'transparent.png',mimeType:'image/png',buffer:transparent});
    await page.locator('[data-creative-image]').waitFor();
    await page.getByRole('button',{name:'Save draft'}).click();
    await page.getByText('Draft saved.',{exact:true}).waitFor();
    assert.equal(writes[1].data.banner.background,undefined);
    await page.goto(address+'creative');
    await cover.waitFor();
    await page.getByLabel('Replace Image',{exact:true}).setInputFiles({name:'discarded.png',mimeType:'image/png',buffer:transparent});
    await page.locator('[data-creative-image]').waitFor();
    await page.getByLabel('Replace Image',{exact:true}).setInputFiles(file);
    await page.getByRole('slider',{name:'Crop position left to right'}).waitFor();
    await page.getByRole('button',{name:'04 Review',exact:true}).click();
    const confirmPublish=async()=>{
      await page.getByRole('button',{name:'Publish',exact:true}).click();
      await page.getByRole('button',{name:'Confirm publish',exact:true}).click();
    };
    await confirmPublish();
    await page.getByRole('alert').getByText('This banner changed. Try again.',{exact:true}).waitFor();
    assert.equal(new URL(page.url()).pathname,bannerList+'/'+campaignId);
    assert.deepEqual(writes.map(w=>w.action),['draft','draft']);
    await confirmPublish();
    await page.getByText('Banner published.',{exact:true}).waitFor();
    assert.equal(new URL(page.url()).pathname,bannerList);
    await page.getByRole('row',{name:/Summer activity/}).getByText('Scheduled',{exact:true}).waitFor();
    const scheduledGuide=page.locator('main .hub-guidance');
    assert.match(await scheduledGuide.innerText(),/Summer activity.*is scheduled/);
    assert.equal(await scheduledGuide.getByRole('link',{name:'View Banner'}).getAttribute('href'),bannerList+'/'+campaignId);
    assert.deepEqual(publishedReads,['banner-list']);
    assert.deepEqual(writes.map(w=>w.action),['draft','draft','publish']);
    for(const [index,{data}] of writes.entries()){
      const background=index===1?{}:{background:'#247368'};
      assert.deepEqual(data.banner,{imageUrl:asset,alt:draft.name,destinationType:'activity',productId:null,url:target,ctaLabel:'See summer events',...background});
      assert.deepEqual(data.audienceGroups.map(g=>g.experience),groups.map(()=>({destinationType:'activity',url:target})));
    }
    assert.equal(uploads,3);
  } finally {await browser.close();}
});
