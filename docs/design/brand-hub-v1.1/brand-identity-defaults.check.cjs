const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {chromium}=require('playwright');
const {revealAction}=require('./action-menu-test.cjs');

(async()=>{
  const origin='http://127.0.0.1:4180';
  const browser=await chromium.launch({channel:'chrome'});
  try {
    const page=await browser.newPage({viewport:{width:1280,height:900}});
    page.setDefaultTimeout(5000);
    // A routed test document has no IP address. Allow its actual loopback consumer iframe.
    await page.context().grantPermissions(['local-network-access'],{origin});
    const shell=readFileSync(join(__dirname,'index.html'),'utf8').replace('<head>','<head><base href="/brand-ui-assets/"><meta name="hommio-consumer-origin" content="http://127.0.0.1:5173">');
    await page.route(url=>url.origin===origin && url.pathname.startsWith('/brand/'),r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:shell}):r.continue());
    let brand=null;
    await page.route('**/api/auth/me?*',r=>r.fulfill({json:{customer:{id:826,nickname:'Tuft Fixture'},authUser:{email:'qa@example.test'},access:{canWriteConfig:true,canWriteBrandInfo:true}}}));
    await page.route('**/api/brand/identity',r=>{
      if(r.request().method()==='GET')return r.fulfill({json:{brand}});
      const b=r.request().postDataJSON();
      brand={brandName:b.brandName,website:b.brandWebsite,brandLogo:b.brandLogo,brandWordmarkUrl:b.brandWordmarkUrl,primaryColor:b.primaryColor,secondaryColor:b.secondaryColor};
      return r.fulfill({json:{saved:true}});
    });
    await page.route('**/api/admin/profile-preview**',r=>{
      if(new URL(r.request().url()).pathname.endsWith('/options'))return r.fulfill({json:{batches:[],drafts:[],filters:[]}});
      return r.fulfill({json:{session:'identity-check',at:new Date().toISOString(),expiresAt:Date.now()+60_000,
        published:{home:{brand:'Published brand',channel:'dtc',banners:[],products:[]},placements:[]}}});
    });
    let wallet={logoUrl:null,shopUrl:null,canEdit:true},walletReads=0;
    await page.route('**/api/admin/coupons/wallet-settings',r=>{
      if(r.request().method()==='GET')walletReads++;
      else wallet={...wallet,...r.request().postDataJSON()};
      return r.fulfill({json:wallet});
    });
    const go=channel=>page.goto(origin+'/brand/settings/identity?channel='+channel,{waitUntil:'commit'});
    const name=page.getByRole('textbox',{name:'Brand name',exact:true});
    await go('dtc');
    const wordmark=page.getByLabel('Upload brand wordmark',{exact:true});
    await wordmark.waitFor({state:'attached'});
    assert.equal(await name.inputValue(),'Tuft Fixture');
    const save=page.getByRole('button',{name:'Save brand identity'});
    assert.ok(await save.isEnabled());
    await name.fill('Shared QA identity');
    await page.getByLabel('Website URL',{exact:true}).fill('https://brand.example/our-story');
    await page.getByRole('textbox',{name:'Primary color',exact:true}).fill('#123456');
    await page.getByRole('textbox',{name:'Secondary color',exact:true}).fill('#EEDDAA');
    const texture={name:'brand.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAOiTXhwAAAAASUVORK5CYII=','base64')};
    await page.getByLabel('Upload brand logo',{exact:true}).setInputFiles(texture);
    await wordmark.setInputFiles(texture);
    await page.locator('#in-current-wordmark img').waitFor();
    await save.click();
    await page.getByText('Brand identity saved.',{exact:true}).waitFor();
    assert.match(brand.brandWordmarkUrl,/^data:image\/png/);
    assert.equal(brand.primaryColor,'#123456');
    assert.equal(walletReads,0,'Wallet overrides are deferred until expanded');
    await page.getByText('Wallet settings',{exact:true}).click();
    await page.getByRole('textbox',{name:'Points card artwork URL'}).fill('https://brand.example/points.png');
    await page.getByRole('textbox',{name:'Coupon Shop Now URL'}).fill('https://brand.example/shop');
    await page.getByRole('button',{name:'Save wallet settings'}).click();
    await page.getByText('Wallet settings saved.',{exact:true}).waitFor();
    assert.equal(wallet.logoUrl,'https://brand.example/points.png');
    await page.getByText('Wallet settings',{exact:true}).click();
    await name.fill('Unsaved preview name');
    await page.getByRole('button',{name:'Open preview',exact:true}).click();
    const preview=page.frameLocator('iframe[title="Consumer For You"]');
    await preview.getByText('More Unsaved preview name',{exact:true}).waitFor();
    assert.match(await preview.locator('.registered-brand-logo').getAttribute('src'),/^data:image\/png/);
    assert.equal(await preview.getByText('Brand website',{exact:true}).getAttribute('aria-disabled'),'true');
    assert.equal(await preview.locator('a[href="https://brand.example/our-story"]').count(),0);
    assert.equal(await preview.locator('.registered-shell').evaluate(el=>el.style.getPropertyValue('--accent')),'#123456');
    await page.getByRole('button',{name:'Published',exact:true}).click();
    await preview.getByText('More Published brand',{exact:true}).waitFor();
    assert.equal(await preview.locator('.registered-brand-logo').count(),0);
    assert.equal(brand.brandName,'Shared QA identity');
    for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
      await page.setViewportSize({width,height:900});
      await go('amazon');
      await name.waitFor();
      await page.evaluate(z=>document.body.style.zoom=z,zoom);
      assert.equal(await name.inputValue(),'Shared QA identity');
      await page.locator('#in-current-wordmark img').waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    await revealAction(page,'button','Remove wordmark');
    await page.getByRole('button',{name:'Remove wordmark',exact:true}).click();
    await save.click();
    await page.getByText('Brand identity saved.',{exact:true}).waitFor();
    assert.equal(brand.brandWordmarkUrl,'');
    assert.ok(brand.brandLogo);
    await go('dtc');
    await name.waitFor();
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const cold=await page.evaluate(()=>Math.round(performance.now()));
    const nav=page.getByRole('navigation',{name:'Main navigation'});
    await nav.getByRole('link',{name:'Analytics',exact:true}).click();
    const link=nav.getByRole('link',{name:'Brand identity',exact:true});
    await page.evaluate(()=>document.addEventListener('click',()=>sessionStorage.setItem('brand-navigation',String(performance.timeOrigin+performance.now())),{capture:true,once:true}));
    await link.click();
    await name.waitFor();
    assert.equal(await name.inputValue(),'Shared QA identity');
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const switched=await page.evaluate(()=>Math.round(performance.timeOrigin+performance.now()-Number(sessionStorage.getItem('brand-navigation'))));
    assert.ok(cold<=1000 && switched<=1000,`Direct ${cold} ms, navigation ${switched} ms`);
    console.log(`Controlled 4180 Brand saved value direct ${cold} ms / navigation ${switched} ms; both channels, image upload and removal passed.`);
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
