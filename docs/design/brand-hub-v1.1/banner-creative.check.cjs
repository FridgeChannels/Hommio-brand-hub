const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const sharp = require('sharp');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const origin = 'http://127.0.0.1:4180';
const campaignId = 'ee111aa9-af2f-4b22-9654-88fc181f673e';
const productId = 'b2cd16ec-793e-4784-bc71-893c57ffe1e6';
const oldProductId = '0cc0f42d-d095-44d5-a712-95bf59d6a5dd';
const png = (width, height, color) => sharp({create:{width,height,channels:3,background:color}}).png().toBuffer();
const dataUrl = image => 'data:image/png;base64,' + image.toString('base64');

test('Creative lets an imported product without a purchase URL into the draft', async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1259, height: 886 } });
  page.setDefaultTimeout(3500);
  const html = readFileSync(join(__dirname,'index.html'),'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
  const draft = { name:'Imported product fixture', priority:3, startsAt:'2026-12-01T00:00:00Z',
    endsAt:'2031-12-31T00:00:00Z', audienceMode:'all' };
  const row = { ...draft, id:campaignId, status:'draft', revision:1, draft, blocks:[] };
  const image = await png(1200,675,'#ccb394');
  const product = { id:productId, title:'Imported Granola', image_url:dataUrl(image), hasPurchaseUrl:false };
  const creativeUrl = origin+'/brand/magnets/campaigns/'+campaignId+'?step=creative&channel=dtc';
  let products = [product];
  let saved;
  try {
    await page.route('**/brand/magnets/campaigns/**', route=>route.fulfill({contentType:'text/html',body:html}));
    await page.route('**/api/**', route=>{
      const request=route.request();
      const path=new URL(request.url()).pathname;
      if(path==='/api/auth/me')return route.fulfill({json:{customer:{id:824},access:{canWriteConfig:true}}});
      if(path.endsWith('/banner-products'))return route.fulfill({json:{products}});
      if(path.endsWith('/banner'))return route.fulfill({json:{imageUrl:dataUrl(image),alt:product.title}});
      if(path.endsWith('/campaigns')&&request.method()==='POST'){
        saved=request.postDataJSON();
        row.draft=saved.data;
        return route.fulfill({json:{id:campaignId}});
      }
      if(path.endsWith('/campaigns'))return route.fulfill({json:{campaigns:[row]}});
      if(path.endsWith('/editor'))return route.fulfill({json:{products:[],surveys:[],rewardCoupons:[]}});
      return route.fulfill({json:{}});
    });
    await page.goto(creativeUrl);
    const picker=page.getByRole('combobox',{name:'Product',exact:true});
    const next=page.getByRole('button',{name:'Next',exact:true});
    const warning=page.getByText('Add an HTTPS purchase URL in Products to continue.',{exact:true});
    await picker.selectOption({label:product.title});
    await warning.waitFor();
    assert.equal(await picker.inputValue(),productId);
    for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
      await page.setViewportSize({width,height:886});
      await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
      assert.ok(await warning.isVisible());
      assert.ok(await picker.evaluate(el=>el.getBoundingClientRect().right<=innerWidth+1));
    }
    await page.setViewportSize({width:1259,height:886});
    await page.evaluate(()=>{document.documentElement.style.zoom=1;});
    await page.getByLabel('Upload Image',{exact:true}).setInputFiles({name:'banner.png',mimeType:'image/png',buffer:image});
    await page.getByRole('button',{name:'Use This Image',exact:true}).click();
    await page.getByText('Banner image selected.',{exact:true}).waitFor();
    assert.equal(await next.isDisabled(),true);
    await Promise.all([
      page.waitForResponse(response=>response.request().method()==='POST'&&response.url().includes('/api/admin/campaigns?')),
      page.getByRole('button',{name:'Save draft',exact:true}).click(),
    ]);
    assert.equal(saved.action,'draft');
    assert.equal(saved.data.banner.productId,productId);
    await page.getByText('Draft saved.',{exact:true}).waitFor();
    await page.goto(creativeUrl);
    await warning.waitFor();
    await warning.getByRole('link',{name:'Products'}).click();
    await page.waitForURL('**/brand/resources/products');
    products=[{...product,hasPurchaseUrl:true}];
    await page.goBack();
    await picker.waitFor();
    assert.equal(await picker.inputValue(),productId);
    assert.equal(await next.isEnabled(),true);
    assert.equal(await warning.count(),0);
    products=[];
    await page.reload();
    await page.getByText('No imported products are available in this channel.',{exact:true}).waitFor();
    assert.equal(await page.getByRole('link',{name:'View Products',exact:true}).getAttribute('href'),'/brand/resources/products');
    assert.equal(await picker.count(),0);
  } finally {
    await browser.close();
  }
});

test('Creative accepts crop or generated candidate and only publishes the confirmed image', async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1259, height: 886 } });
  page.setDefaultTimeout(3500);
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  const html = readFileSync(join(__dirname,'index.html'),'utf8').replace('<head>', '<head><base href="/brand-ui-assets/">');
  const image = dataUrl(await png(1200,675,'#adaff0'));
  const oldImage = dataUrl(await png(960,1280,'#d687a3'));
  const stored = origin + '/creative-test-asset.png';
  const savedDraft = {
    name:'Creative fixture', description:'December launch details', priority:3, startsAt:'2026-12-01T00:00:00Z', endsAt:'2031-12-31T00:00:00Z', audienceMode:'all',
    banner:{imageUrl:oldImage,alt:'Saved banner',destinationType:'activity',url:'https://example.com/legacy'},
  };
  const row = {id:campaignId,name:savedDraft.name,status:'draft',revision:1,startsAt:savedDraft.startsAt,
    endsAt:savedDraft.endsAt,priority:3,audienceMode:'all',draft:savedDraft,blocks:[]};
  const writes=[];
  let calls=0;
  try {
    await page.route('**/brand/magnets/campaigns/**', route=>route.fulfill({contentType:'text/html',body:html}));
    await page.route('**/creative-test-asset.png',route=>route.fulfill({contentType:'image/png',body:Buffer.from(image.split(',')[1],'base64')}));
    await page.route('**/api/**', async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/auth/me')return route.fulfill({json:{customer:{id:824},access:{canWriteConfig:true}}});
      if(path.endsWith('/experience-preview')){
        assert.equal(route.request().postDataJSON().banner.imageUrl,stored);
        return route.fulfill({json:{path:'/p/PREVIEW-CREATIVE'}});
      }
      if(path.endsWith('/banner-page'))return route.fulfill({json:{page:{title:'Vanilla Bar',url:'https://example.com/vanilla'}}});
      if(path.endsWith('/banner-products'))return route.fulfill({json:{products:[{id:productId,title:'Vanilla Bar',image_url:image},{id:oldProductId,title:'Existing Bar',image_url:oldImage}]}});
      if(path.endsWith('/banner')){
        const body=route.request().postDataJSON();
        if(body.source==='creative-ai'){
          assert.equal(body.productId,productId);
          calls++;
          await new Promise(resolve=>setTimeout(resolve,180));
          if(calls===2)return route.fulfill({status:502,json:{error:'provider failure'}});
          return route.fulfill({json:{imageUrl:image,alt:'Vanilla Bar'}});
        }
        const meta=await sharp(Buffer.from(body.image.split(',')[1],'base64')).metadata();
        assert.deepEqual([meta.width,meta.height],[1200,675]);
        writes.push(body);
        return route.fulfill({json:{imageUrl:stored,alt:body.alt}});
      }
      if(path.endsWith('/campaigns')&&route.request().method()==='POST'){
        writes.push(route.request().postDataJSON());
        return route.fulfill({json:{id:campaignId}});
      }
      if(path.endsWith('/campaigns'))return route.fulfill({json:{campaigns:[row]}});
      if(path.endsWith('/editor'))return route.fulfill({json:{products:[{id:productId,title:'Vanilla Bar'}],surveys:[],rewardCoupons:[]}});
      return route.fulfill({json:{}});
    });
    await page.route('http://127.0.0.1:5173/p/PREVIEW-CREATIVE',route=>route.fulfill({contentType:'text/html',body:'<h1>Creative fixture</h1>'}));
    const picker=page.getByRole('combobox',{name:'Product',exact:true});
    const start=performance.now();
    await page.goto(origin+'/brand/magnets/campaigns/'+campaignId+'?step=creative&channel=dtc');
    await page.getByRole('button',{name:'03 Creative',exact:true}).waitFor();
    await picker.waitFor();
    const direct=Math.round(performance.now()-start);
    const productHeading=page.getByRole('heading',{name:'选择要展示的商品',exact:true});
    assert.equal(await productHeading.count(),1);
    assert.equal(await page.locator('.mx-creative-frame').count(),0);
    assert.equal(await page.locator('iframe').count(),0);

    assert.equal(await page.locator('[aria-current="step"]').innerText(),'03\nCreative');
    assert.deepEqual(await page.getByRole('navigation',{name:'Campaign steps'}).getByRole('button').allTextContents(),['01Basic Information','02Audience','03Creative','04Review & Publish']);
    const next=page.getByRole('button',{name:'Next',exact:true});
    assert.equal(await next.isEnabled(),false);
    assert.equal(await page.getByRole('button',{name:'Generate Banner',exact:true}).count(),0);
    assert.equal(await page.getByLabel('Upload Image',{exact:true}).count(),0);
    await picker.selectOption(productId);
    assert.equal(await page.getByRole('button',{name:'Generate with AI',exact:true}).count(),0);
    assert.equal(await page.getByLabel('Upload Image',{exact:true}).count(),1);
    await page.getByRole('button',{name:'Generate Banner',exact:true}).click();
    await page.getByText('Creating your banner...',{exact:true}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Generate Banner',exact:true}).isDisabled(),true);
    await page.getByRole('button',{name:'Use This Image',exact:true}).waitFor();
    assert.equal(await next.isDisabled(),true);
    assert.equal(writes.length,0);
    await page.getByRole('button',{name:'Regenerate',exact:true}).click();
    await page.getByRole('alert').filter({hasText:'Unable to generate banner'}).waitFor();
    await page.getByRole('button',{name:'Keep Selected Image',exact:true}).click();
    await page.getByText('Banner image selected.',{exact:true}).waitFor();
    assert.equal(await page.getByRole('img',{name:'Saved banner'}).count(),0);
    assert.equal(await next.isEnabled(),true);

    await page.getByRole('button',{name:'01 Basic Information',exact:true}).click();
    const change=performance.now();
    await page.getByRole('button',{name:'03 Creative',exact:true}).click();
    await page.getByText('Vanilla Bar',{exact:true}).filter({visible:true}).waitFor();
    const switched=Math.round(performance.now()-change);
    assert.ok(direct<1000&&switched<1000,`Creative paint ${direct}/${switched} ms`);
    console.log(`Creative with saved fixture and product ${direct}/${switched} ms (direct/step)`);

    await page.getByRole('button',{name:'Regenerate',exact:true}).click();
    await page.getByRole('button',{name:'Use This Image',exact:true}).click();
    await page.getByText('Banner image selected.',{exact:true}).waitFor();
    assert.equal(writes[0].source,'creative-upload');
    assert.equal(writes[0].image,image);
    await page.getByRole('button',{name:'Remove Image',exact:true}).click();
    assert.equal(await next.isDisabled(),true);
    const [chooser]=await Promise.all([
      page.waitForEvent('filechooser'),
      page.getByLabel('Upload Image',{exact:true}).click(),
    ]);
    assert.equal(await page.getByRole('combobox',{name:'Product',exact:true}).inputValue(),productId);
    await chooser.setFiles({
      name:'portrait.png',mimeType:'image/png',buffer:await png(400,600,'#e24212'),
    });
    const crop=page.getByRole('slider',{name:'Crop position top to bottom'});
    await crop.waitFor();
    await crop.fill('76');
    assert.match(await page.locator('[data-creative-image]').getAttribute('style'),/76%/);
    assert.equal(await next.isDisabled(),true);
    await page.getByRole('button',{name:'Use This Image',exact:true}).click();
    await page.getByText('Banner image selected.',{exact:true}).waitFor();
    assert.equal(writes[1].source,'creative-upload');
    for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
      await page.setViewportSize({width,height:850});
      await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
      assert.ok(await page.locator('.mx-creative-layout').evaluate(el=>el.getBoundingClientRect().right<=innerWidth+1));
      assert.ok(await productHeading.isVisible());
      assert.equal(await page.locator('.mx-creative-frame, iframe').count(),0);

    }
    await next.click();
    const overview=page.getByRole('region',{name:'Campaign review'});
    await overview.getByRole('heading',{name:'Basic information',exact:true}).waitFor();
    assert.equal(await overview.getByText('December launch details',{exact:true}).count(),1);
    assert.equal(await overview.getByText('Priority',{exact:true}).count(),1);
    assert.equal(await overview.getByText('All cards in this channel',{exact:true}).count(),1);
    assert.equal(await overview.getByRole('heading',{name:'Creative',exact:true}).count(),1);
    await overview.locator('img[src="'+stored+'"]').waitFor();
    assert.equal(await page.getByRole('heading',{name:'Consumer experience preview',exact:true}).count(),0);
    assert.equal(await page.getByRole('textbox',{name:'Registered card SN',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Preview by SN',exact:true}).count(),0);
    await overview.getByRole('link',{name:'Vanilla Bar',exact:true}).waitFor();
    const basicBox=overview.getByRole('heading',{name:'Basic information',exact:true});
    const creativeBox=overview.getByRole('heading',{name:'Creative',exact:true});
    for(const width of [809,1259,1920]){
      await page.setViewportSize({width,height:886});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      const [basicBounds,creativeBounds]=await Promise.all([basicBox.boundingBox(),creativeBox.boundingBox()]);
      if(width===809)assert.ok(creativeBounds.y>basicBounds.y);
      else assert.ok(creativeBounds.x>basicBounds.x);
    }
    const actions=page.locator('.page-head .heading-actions');
    assert.deepEqual(await actions.getByRole('button').allTextContents(),['Open preview','Save draft','Publish']);
    assert.equal(await page.locator('.mx-wizard-foot').getByRole('button',{name:'Publish',exact:true}).count(),0);
    await actions.getByRole('button',{name:'Open preview',exact:true}).click();
    await page.waitForURL('**/brand/settings/preview');
    await page.getByRole('heading',{name:'Cardholder profile',exact:true}).waitFor();
    assert.equal(await page.getByRole('combobox',{name:'Campaign draft',exact:true}).inputValue(),'editor');
    await page.goBack();
    await overview.locator('img[src="'+stored+'"]').waitFor();
    await actions.getByRole('button',{name:'Publish',exact:true}).click();
    await Promise.all([
      page.waitForResponse(response=>response.request().method()==='POST'&&response.url().includes('/api/admin/campaigns?')),
      page.getByRole('button',{name:'Confirm publish',exact:true}).click(),
    ]).catch(async error=>{throw new Error(error.message+'\n'+pageErrors.join('\n')+'\n'+await page.locator('#feedback, [role="alert"]').allTextContents());});
    assert.equal(writes[2].action,'publish');
    assert.equal(writes[2].data.banner.imageUrl,stored);
    assert.equal(writes[2].data.banner.productId,productId);
    assert.equal(writes[2].data.banner.destinationType,'product');
  } finally {
    await browser.close();
  }
});
