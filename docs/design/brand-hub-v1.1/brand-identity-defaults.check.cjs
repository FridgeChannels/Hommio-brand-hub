const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {chromium}=require('playwright');

(async()=>{
  const origin='http://127.0.0.1:4180';
  const browser=await chromium.launch({channel:'chrome'});
  try {
    const context=await browser.newContext({viewport:{width:1280,height:900}});
    const page=await context.newPage();
    page.setDefaultTimeout(5000);
    // A routed test document has no IP address. Allow its actual loopback consumer iframe.
    await page.context().grantPermissions(['local-network-access'],{origin});
    const account={customer:{id:826,nickname:'Tuft Fixture'},authUser:{id:'fixture',email:'qa@example.test'},
      access:{canWriteConfig:true,canWriteBrandInfo:true},channels:['dtc','amazon']};
    const shell=readFileSync(join(__dirname,'index.html'),'utf8').replace('<head>','<head><base href="/brand-ui-assets/"><meta name="hommio-consumer-origin" content="http://127.0.0.1:5173">'+
      '<script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script>');
    await context.route(url=>url.origin===origin && url.pathname.startsWith('/brand/'),r=>r.request().resourceType()==='document'?r.fulfill({contentType:'text/html',body:shell}):r.continue());
    const savedWordmark='https://brand.example/wordmark.png';
    let brand={brandWordmarkUrl:savedWordmark,website:'https://old.example/'};
    let uploadedLogo;
    let logoReadCount=0;
    let logoVersion=0;
    const logoImage=await require('sharp')({create:{width:24,height:24,channels:3,background:'#202020'}}).png().toBuffer();
    await page.route('https://brand.example/logo-*.png',r=>r.fulfill({
      contentType:'image/png',headers:{'Access-Control-Allow-Origin':'https://elsewhere.example'},body:logoImage,
    }));
    let sampleReads=0;
    let sampleGate;
    await page.route('**/api/brand/identity?view=logo-sample',async r=>{
      sampleReads++;
      await sampleGate;
      return r.fulfill({contentType:'image/png',body:logoImage});
    });
    await context.route('**/api/auth/me?*',r=>r.fulfill({json:account}));
    await context.route('**/api/brand/identity',r=>{
      if(r.request().method()==='GET'){logoReadCount++;return r.fulfill({json:{brand}});}
      const b=r.request().postDataJSON();
      assert.equal(Object.hasOwn(b,'brandWebsite'),false);
      uploadedLogo=b.brandLogo;
      const brandLogo=b.brandLogo.startsWith('data:')?'https://brand.example/logo-'+(++logoVersion)+'.png':b.brandLogo||null;
      brand={brandName:b.brandName,brandLogo,brandWordmarkUrl:b.brandWordmarkUrl,primaryColor:b.primaryColor,secondaryColor:b.secondaryColor};
      return r.fulfill({json:{saved:true}});
    });
    const batchId='10147058-f20d-499a-8ee7-1a5cbc28f81d';
    await page.route('**/api/admin/orders?*',r=>r.fulfill({json:{orders:[{id:'156',stage:'ready_to_ship'}]}}));
    await page.route('**/api/admin/batches?*',r=>r.fulfill({json:{defaultCapacity:1000,orders:[{id:'156',boxes:[{id:batchId,sns:['QA-CARD']}]}]}}));
    // Default Preview now opens a registered, non-shipped test card.
    const previewSn='BRAND-NAME-QA';
    await page.route('**/api/admin/component-preview/quikr-card?*',r=>r.fulfill({json:{sn:previewSn}}));
    await context.route('http://127.0.0.1:5173/api/consumer/cards/'+previewSn+'**',r=>{
      const path=new URL(r.request().url()).pathname;
      if(path.endsWith('/events'))return r.fulfill({status:204,body:''});
      if(path.endsWith('/me'))return r.fulfill({json:{connected:false,canConnect:false}});
      const identity={sn:previewSn,brand:brand.brandName,appearance:{name:brand.brandName},channel:'dtc',communityAvailable:true};
      if(path.endsWith('/records'))return r.fulfill({json:{...identity,points:0,coupons:[],offers:[]}});
      return r.fulfill({json:{...identity,banners:[],products:[]}});
    });
    await page.route('**/api/admin/profile-preview**',r=>{
      if(new URL(r.request().url()).pathname.endsWith('/options'))return r.fulfill({json:{batches:[],drafts:[],filters:[]}});
      return r.fulfill({json:{session:'PREVIEW-HUB-00000000-0000-4000-8000-000000000001',at:new Date().toISOString(),expiresAt:Date.now()+60_000,
        published:{home:{brand:brand.brandName,appearance:{name:brand.brandName},channel:'dtc',banners:[],products:[]},placements:[]}}});
    });
    let walletRequests=0, websiteColorRequests=0;
    page.on('request',r=>{
      if(r.url().includes('/api/admin/coupons/wallet-settings'))walletRequests++;
      if(new URL(r.url()).pathname==='/api/brand-colors')websiteColorRequests++;
    });
    const go=channel=>page.goto(origin+'/brand/settings/identity?channel='+channel,{waitUntil:'commit'});
    const name=page.getByRole('textbox',{name:'Brand name',exact:true});
    const website=page.getByRole('textbox',{name:'Official Website',exact:true});
    const nav=page.getByRole('navigation',{name:'Main navigation'});
    const sidebarLink=page.getByRole('link',{name:'Hommio Brand Hub Analytics',exact:true});
    const sidebarLogo=sidebarLink.locator('img');
    const fallback='/brand-ui-assets/hommio.png';
    const checkSidebarLogo=async source=>{
      await page.waitForFunction(({source})=>{
        const img=document.querySelector('#sidebar .wordmark img');
        return img?.currentSrc===new URL(source,location.href).href&&img.complete&&img.naturalWidth>0;
      },{source},{timeout:2200});
      assert.ok(await sidebarLogo.isVisible());
    };
    async function assertHiddenSettings(){
      assert.equal(await website.count(),0);
      assert.equal(await page.getByText('Brand wordmark',{exact:true}).count(),0);
      assert.equal(await page.getByLabel('Upload brand wordmark',{exact:true}).count(),0);
      assert.equal(await page.getByText('Wallet settings',{exact:true}).count(),0);
      assert.equal(await page.getByRole('button',{name:'Extract website colors',exact:true}).count(),0);
      assert.equal(await page.getByRole('button',{name:'Open preview',exact:true}).count(),0);
    }
    await go('dtc');
    await name.waitFor();
    await checkSidebarLogo(fallback);
    assert.equal(logoReadCount,1,'the shell and Brand identity share one read');
    await assertHiddenSettings();
    assert.equal(await name.inputValue(),'','an account nickname does not prefill an unset brand name');
    const logoRow=page.getByRole('group',{name:'Brand logo',exact:true});
    const uploadLogo=page.getByRole('button',{name:'Upload logo',exact:true});
    const replaceLogo=page.getByRole('button',{name:'Replace logo',exact:true});
    const useInitials=page.getByRole('button',{name:'Use initials',exact:true});
    assert.ok(await uploadLogo.isVisible(),'Upload logo should be directly visible');
    assert.equal(await page.locator('.in-logo-upload').getByRole('button',{name:/^Actions/}).count(),0);
    assert.equal(await useInitials.count(),0);
    const save=page.getByRole('button',{name:'Save brand identity'});
    assert.ok(await save.isEnabled());
    const buttonFill=()=>save.evaluate(button=>getComputedStyle(button).backgroundColor);
    const defaultFill='rgb(16, 16, 16)';
    assert.equal(await buttonFill(),defaultFill);
    await name.fill('Shared QA identity');
    const picker=page.getByRole('button',{name:'Pick primary color',exact:true});
    await picker.click();
    await page.locator('hex-color-picker').getByRole('slider').first().waitFor();
    await picker.click();
    await page.getByRole('textbox',{name:'Primary color',exact:true}).fill('#4FE9EB');
    await page.getByRole('textbox',{name:'Secondary color',exact:true}).fill('#F5F4F5');
    assert.equal(await buttonFill(),defaultFill,'unsaved colors do not change the workspace');
    const texture={name:'brand.png',mimeType:'image/png',buffer:logoImage};
    const pickImage=async(button,file)=>{
      const [chooser]=await Promise.all([page.waitForEvent('filechooser'),button.press('Enter')]);
      await chooser.setFiles(file);
    };
    await pickImage(uploadLogo,texture);
    await replaceLogo.waitFor();
    assert.equal(await useInitials.count(),0);
    const logoBeforeInvalidFile=await logoRow.locator('img').getAttribute('src');
    await pickImage(replaceLogo,{name:'brand.txt',mimeType:'text/plain',buffer:Buffer.from('text')});
    await page.getByText('Choose a PNG, JPEG or WebP file under 800 KB.',{exact:true}).waitFor();
    assert.ok(await replaceLogo.isVisible());
    assert.equal(await logoRow.locator('img').getAttribute('src'),logoBeforeInvalidFile);
    await checkSidebarLogo(fallback);
    await save.click();
    await page.getByText('Brand identity saved.',{exact:true}).waitFor();
    assert.match(uploadedLogo,/^data:image\/png/);
    assert.equal(brand.brandLogo,'https://brand.example/logo-1.png');
    await checkSidebarLogo(brand.brandLogo);
    assert.equal(logoReadCount,2,'successful save refreshes the shared identity once');
    assert.equal(brand.primaryColor,'#4FE9EB');
    assert.equal(brand.brandWordmarkUrl,savedWordmark);
    assert.equal(brand.secondaryColor,'#F5F4F5');
    const expectTheme=async()=>{
      await page.mouse.move(0,0);
      await page.waitForFunction(()=>{
        const button=document.querySelector('[data-do="in-save-identity"]');
        return button&&getComputedStyle(button).backgroundColor==='rgb(79, 233, 235)';
      });
      assert.deepEqual(await save.evaluate(button=>{
        const style=getComputedStyle(button), root=getComputedStyle(document.documentElement);
        return [style.backgroundColor,style.color,root.getPropertyValue('--surface-secondary').trim().toUpperCase()];
      }),['rgb(79, 233, 235)','rgb(0, 0, 0)','#F5F4F5']);
    };
    await expectTheme();
    assert.ok(await page.evaluate(()=>{
      const selected=document.querySelector('#sidebar [aria-current="page"]');
      const root=getComputedStyle(document.documentElement), style=getComputedStyle(selected);
      function light(color){
        const [r,g,b]=color.match(/\d+/g).map(value=>{
          const s=Number(value)/255;
          return s<=.04045?s/12.92:((s+.055)/1.055)**2.4;
        });
        return .2126*r+.7152*g+.0722*b;
      }
      const contrast=(light(style.backgroundColor)+.05)/(light(style.color)+.05);
      return contrast>=4.5&&style.backgroundColor!=='rgb(244, 231, 223)'&&root.getPropertyValue('--success').trim()==='#31634b'&&root.getPropertyValue('--error').trim()==='#a32820';
    }),'selection follows the theme with readable text and semantic colors stay in force');
    const pickSecondary=page.getByRole('button',{name:'Pick secondary color',exact:true});
    const recommendedSecondary=page.getByTitle('Derived from the main logo color',{exact:true});
    assert.equal(await page.locator('.identity-color-recommendation').count(),0);
    await pickSecondary.click();
    await recommendedSecondary.waitFor();
    assert.equal(sampleReads,1,'the CORS fallback reads a small sample of the saved logo');
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
    await name.fill('Unsaved preview name');
    await nav.getByRole('link',{name:'Preview',exact:true}).click();
    const preview=page.frameLocator('iframe[title="Consumer For You"]');
    await preview.getByText('More Shared QA identity',{exact:true}).waitFor();
    assert.equal(await preview.getByText('More Unsaved preview name',{exact:true}).count(),0);
    assert.equal(await preview.locator('.registered-brand-logo').count(),0);
    assert.equal(brand.brandName,'Shared QA identity');
    for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
      await page.setViewportSize({width,height:900});
      await go('amazon');
      await name.waitFor();
      await page.evaluate(z=>document.body.style.zoom=z,zoom);
      assert.equal(await name.inputValue(),'Shared QA identity');
      await checkSidebarLogo(brand.brandLogo);
      await expectTheme();
      await assertHiddenSettings();
      const [logoButton,logoPreview]=await Promise.all(
        [replaceLogo,logoRow.locator('img')].map(locator=>locator.boundingBox())
      );
      assert.ok(logoPreview.x+logoPreview.width<logoButton.x);
      assert.ok(logoButton.y<logoPreview.y+logoPreview.height);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    const primaryField=page.getByRole('textbox',{name:'Primary color',exact:true});
    const secondaryField=page.getByRole('textbox',{name:'Secondary color',exact:true});
    await pickSecondary.click();
    const proposedSecondary=await recommendedSecondary.getAttribute('data-hex');
    await recommendedSecondary.click();
    assert.equal(await secondaryField.inputValue(),'#F5F4F5');
    await page.getByRole('button',{name:'Apply color',exact:true}).click();
    assert.equal(await secondaryField.inputValue(),proposedSecondary);
    const sameBrandTab=await context.newPage();
    try {
      await sameBrandTab.goto(origin+'/brand/settings/account');
      const waitForColor=(target,color)=>target.waitForFunction(expected=>
        getComputedStyle(document.documentElement).getPropertyValue('--cta').trim().toUpperCase()===expected,color,{timeout:5000});
      await waitForColor(sameBrandTab,'#4FE9EB');
      await primaryField.fill('#123456');
      await save.click();
      await page.getByText('Brand identity saved.',{exact:true}).waitFor();
      await waitForColor(sameBrandTab,'#123456');
      await page.mouse.move(0,0);
      await page.waitForFunction(()=>{
        const button=document.querySelector('[data-do="in-save-identity"]');
        return button&&getComputedStyle(button).backgroundColor==='rgb(18, 52, 86)';
      });
      assert.equal(await buttonFill(),'rgb(18, 52, 86)');
      assert.equal(await save.evaluate(button=>getComputedStyle(button).color),'rgb(255, 255, 255)');
    } finally {await sameBrandTab.close();}
    assert.equal(brand.brandWordmarkUrl,savedWordmark);
    assert.equal(brand.secondaryColor,proposedSecondary);
    assert.ok(brand.brandLogo);
    await go('dtc');
    await name.waitFor();
    assert.equal(await secondaryField.inputValue(),proposedSecondary);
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
    await pickImage(replaceLogo,texture);
    await logoRow.locator('img[src^="data:"]').waitFor();
    await checkSidebarLogo('https://brand.example/logo-1.png');
    await save.click();
    await page.getByText('Brand identity saved.',{exact:true}).waitFor();
    await checkSidebarLogo('https://brand.example/logo-2.png');

    await page.goto(origin+'/brand/magnets/batches/'+batchId,{waitUntil:'commit'});
    await checkSidebarLogo(brand.brandLogo);
    const paint=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.timeOrigin+performance.now())))));
    const directLogo=Math.round(await paint()-await page.evaluate(()=>performance.timeOrigin));
    await page.getByRole('heading',{name:'Batch overview',exact:true}).waitFor();
    await sidebarLink.click();
    await page.waitForURL(origin+'/brand/analytics');
    await page.evaluate(()=>document.addEventListener('click',event=>{window.batchLogoClick=performance.timeOrigin+event.timeStamp;},{capture:true,once:true}));
    await nav.getByRole('link',{name:'Batches',exact:true}).click();
    await checkSidebarLogo(brand.brandLogo);
    const switchedLogo=Math.round(await paint()-await page.evaluate(()=>window.batchLogoClick));
    assert.ok(directLogo<=1000&&switchedLogo<=1000,`Sidebar logo direct ${directLogo} ms, navigation ${switchedLogo} ms`);

    await nav.getByRole('link',{name:'Brand identity',exact:true}).click();
    await replaceLogo.waitFor();
    assert.equal(await useInitials.count(),0);
    const savedLogo=brand.brandLogo;
    await checkSidebarLogo(savedLogo);
    await save.click();
    await page.getByText('Brand identity saved.',{exact:true}).waitFor();
    await checkSidebarLogo(savedLogo);
    assert.equal(brand.brandLogo,savedLogo);

    brand={...brand,brandLogo:'https://brand.example/broken.png'};
    await page.route(brand.brandLogo,r=>r.fulfill({status:404}));
    const broken=page.waitForResponse(brand.brandLogo);
    await go('dtc');
    await broken;
    await checkSidebarLogo(fallback);
    brand={...brand,brandLogo:'https://brand.example/logo-without-colors.png',primaryColor:null,secondaryColor:null};
    let releaseSampling;
    sampleGate=new Promise(resolve=>{releaseSampling=resolve;});
    try {
      const sampling=page.waitForRequest('**/api/brand/identity?view=logo-sample');
      await go('dtc');
      await sampling;
      await primaryField.fill('#456789');
      await save.click();
    } finally {
      releaseSampling();
      sampleGate=undefined;
    }
    await page.getByText('Brand identity saved.',{exact:true}).waitFor();
    assert.equal(brand.primaryColor,'#456789','a late sample must preserve a manual edit');
    assert.equal(brand.secondaryColor,proposedSecondary,'saving waits for the default of an unset field');
    await go('amazon');
    await secondaryField.waitFor();
    assert.equal(await primaryField.inputValue(),'#456789');
    assert.equal(await secondaryField.inputValue(),proposedSecondary);
    assert.equal(websiteColorRequests,0);
    assert.equal(walletRequests,0);
    console.log(`Controlled 4180 Brand saved value direct ${cold} ms / navigation ${switched} ms; logo and preserved wordmark checked across both channels.`);
    console.log(`Controlled 4180 sidebar logo direct ${directLogo} ms / navigation ${switchedLogo} ms; saved upload, replacement and fallback checked.`);
  } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
