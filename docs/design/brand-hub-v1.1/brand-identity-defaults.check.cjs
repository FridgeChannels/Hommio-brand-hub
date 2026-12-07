const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {chromium}=require('playwright');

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
    const colorRequests=[];
    await page.route('**/api/brand-colors',r=>{
      colorRequests.push(r.request().postDataJSON());
      return r.fulfill({json:{colors:{primary:'#123456',secondary:'#EEDDAA'}}});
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
    const website=page.getByRole('textbox',{name:'Website URL',exact:true});
    const extract=page.getByRole('button',{name:'Extract website colors',exact:true});
    const openPreview=page.getByRole('button',{name:'Open preview',exact:true});
    const nav=page.getByRole('navigation',{name:'Main navigation'});
    async function assertWebsiteControls(){
      const [field,button]=await Promise.all([website.boundingBox(),extract.boundingBox()]);
      const filled=await extract.evaluate(el=>{
        const color=getComputedStyle(el).backgroundColor;
        return color!=='rgba(0, 0, 0, 0)'&&color!==getComputedStyle(document.getElementById('in-site')).backgroundColor;
      });
      assert.deepEqual({
        openPreview:await openPreview.count(),
        inline:field.x+field.width<=button.x&&Math.abs(field.y+field.height/2-button.y-button.height/2)<2,
        filled,
      },{openPreview:0,inline:true,filled:true});
    }
    await go('dtc');
    await name.waitFor();
    assert.equal(await name.inputValue(),'Tuft Fixture');
    await assertWebsiteControls();
    const wordmarkLabel=page.getByText('Brand wordmark',{exact:true});
    assert.equal(await wordmarkLabel.count(),0,'The Wordmark row is removed from brand appearance');
    const wordmarkInput=page.locator('#in-wordmark-file');
    assert.equal(await wordmarkInput.count(),0);
    const logoRow=page.getByRole('group',{name:'Brand logo',exact:true});
    const uploadLogo=page.getByRole('button',{name:'Upload logo',exact:true});
    const replaceLogo=page.getByRole('button',{name:'Replace logo',exact:true});
    const useInitials=page.getByRole('button',{name:'Use initials',exact:true});
    assert.ok(await uploadLogo.isVisible(),'Upload logo should be directly visible');
    assert.equal(await page.locator('.in-logo-upload').getByRole('button',{name:/^Actions/}).count(),0);
    assert.equal(await useInitials.count(),0);
    const save=page.getByRole('button',{name:'Save brand identity'});
    assert.ok(await save.isEnabled());
    await name.fill('Shared QA identity');
    await website.fill('not a URL');
    await extract.click();
    assert.equal(await website.evaluate(el=>el.validity.valid),false);
    assert.equal(colorRequests.length,0);
    await website.fill('https://brand.example/our-story');
    await extract.press('Enter');
    await page.getByText('Website colors applied.',{exact:true}).waitFor();
    assert.deepEqual(colorRequests,[{url:'https://brand.example/our-story'}]);
    assert.equal(await page.getByRole('textbox',{name:'Primary color',exact:true}).inputValue(),'#123456');
    assert.equal(await page.getByRole('textbox',{name:'Secondary color',exact:true}).inputValue(),'#EEDDAA');
    const texture={name:'brand.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAOiTXhwAAAAASUVORK5CYII=','base64')};
    const pickImage=async(button,file)=>{
      const [chooser]=await Promise.all([page.waitForEvent('filechooser'),button.press('Enter')]);
      await chooser.setFiles(file);
    };
    await pickImage(uploadLogo,texture);
    await replaceLogo.waitFor();
    assert.ok(await useInitials.isVisible());
    await pickImage(replaceLogo,{name:'brand.txt',mimeType:'text/plain',buffer:Buffer.from('text')});
    await page.getByText('Choose a PNG, JPEG or WebP file under 800 KB.',{exact:true}).waitFor();
    assert.ok(await replaceLogo.isVisible());
    await useInitials.press('Enter');
    await uploadLogo.waitFor();
    assert.ok(await uploadLogo.evaluate(el=>document.activeElement===el));
    assert.equal(await logoRow.locator('img').count(),0);
    await pickImage(uploadLogo,texture);
    await replaceLogo.waitFor();
    await save.click();
    await page.getByText('Brand identity saved.',{exact:true}).waitFor();
    assert.match(brand.brandLogo,/^data:image\/png/);
    assert.equal(brand.primaryColor,'#123456');
    const savedWordmark='https://brand.example/existing-wordmark.png';
    brand.brandWordmarkUrl=savedWordmark;
    assert.equal(walletReads,0,'Wallet overrides are deferred until expanded');
    await page.getByText('Wallet settings',{exact:true}).click();
    await page.getByRole('textbox',{name:'Points card artwork URL'}).fill('https://brand.example/points.png');
    await page.getByRole('textbox',{name:'Coupon Shop Now URL'}).fill('https://brand.example/shop');
    await page.getByRole('button',{name:'Save wallet settings'}).click();
    await page.getByText('Wallet settings saved.',{exact:true}).waitFor();
    assert.equal(wallet.logoUrl,'https://brand.example/points.png');
    await page.getByText('Wallet settings',{exact:true}).click();
    await name.fill('Unsaved preview name');
    await nav.getByRole('link',{name:'Preview',exact:true}).click();
    const preview=page.frameLocator('iframe[title="Consumer For You"]');
    await preview.getByText('More Published brand',{exact:true}).waitFor();
    assert.equal(await preview.getByText('More Unsaved preview name',{exact:true}).count(),0);
    assert.equal(await preview.locator('.registered-brand-logo').count(),0);
    assert.equal(brand.brandName,'Shared QA identity');
    for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
      await page.setViewportSize({width,height:900});
      await go('amazon');
      await name.waitFor();
      await page.evaluate(z=>document.body.style.zoom=z,zoom);
      assert.equal(await name.inputValue(),'Shared QA identity');
      await assertWebsiteControls();
      assert.equal(await wordmarkLabel.count(),0);
      assert.equal(await wordmarkInput.count(),0);
      const [logoButton,logoPreview]=await Promise.all(
        [replaceLogo,logoRow.locator('img')].map(locator=>locator.boundingBox())
      );
      assert.ok(logoPreview.x+logoPreview.width<logoButton.x);
      assert.ok(logoButton.y<logoPreview.y+logoPreview.height);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    await page.getByLabel('Website URL',{exact:true}).fill('https://brand.example/updated');
    await save.click();
    await page.getByText('Brand identity saved.',{exact:true}).waitFor();
    assert.equal(brand.brandWordmarkUrl,savedWordmark);
    assert.ok(brand.brandLogo);
    await go('dtc');
    await name.waitFor();
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const cold=await page.evaluate(()=>Math.round(performance.now()));
    await nav.getByRole('link',{name:'Analytics',exact:true}).click();
    const link=nav.getByRole('link',{name:'Brand identity',exact:true});
    await page.evaluate(()=>document.addEventListener('click',()=>sessionStorage.setItem('brand-navigation',String(performance.timeOrigin+performance.now())),{capture:true,once:true}));
    await link.click();
    await name.waitFor();
    assert.equal(await name.inputValue(),'Shared QA identity');
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const switched=await page.evaluate(()=>Math.round(performance.timeOrigin+performance.now()-Number(sessionStorage.getItem('brand-navigation'))));
    assert.ok(cold<=1000 && switched<=1000,`Direct ${cold} ms, navigation ${switched} ms`);
    console.log(`Controlled 4180 Brand saved value direct ${cold} ms / navigation ${switched} ms; logo and preserved wordmark checked across both channels.`);
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
