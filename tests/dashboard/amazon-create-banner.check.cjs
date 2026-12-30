const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {readFileSync}=require('node:fs');
const origin='http://127.0.0.1:4180';
const path='/brand/magnets/campaigns/new?fresh=1';
test('manual Create Banner includes isolated Amazon samples and never posts a sample creative',async t=>{
  const browser=await chromium.launch({channel:'chrome'});
  t.after(()=>browser.close());
  for(const [channel,sandbox] of [['amazon',true],['amazon',false],['dtc',false]]){
    const p=await browser.newPage({timezoneId:'Asia/Shanghai'});
    p.setDefaultTimeout(4500);
    const account={customer:{id:836},authUser:{id:'test'},channels:[channel],access:{canWriteConfig:true}};
    const html=readFileSync('docs/design/brand-hub-v1.1/index.html','utf8')
      .replace('<head>','<head><base href="/brand-ui-assets/"><script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script>')
      .replace('<script defer src="./amazon-resources.js"></script>','<link rel="stylesheet" href="./sandbox-catalog.css"><script defer src="./amazon-resources.js"></script><script defer src="./sandbox-catalog.js"></script>');
    const writes=[];
    let reads=0;
    await p.route('**/brand/**',r=>r.fulfill({contentType:'text/html',body:html}));
    await p.route('**/dev/amazon-sandbox/catalog',r=>{
      reads++;
      return r.fulfill({json:{batch:{rows:[{id:'one',title:'Sample bar',status:'active',image_url:'https://sandbox.invalid/brand-ui-assets/community-samples/blueberry-bar.webp'},
        {id:'two',title:'Unavailable',status:'archived'},{id:'three',title:'No image',status:'active'}]}}});
    });
    await p.route('**/api/**',r=>{
      const req=r.request(),url=new URL(req.url()),path=url.pathname;
      if(path.endsWith('/audience/preview')){
        if(req.postData().includes('sandbox:'))writes.push('sandbox destination in audience request');
        const groups=req.postDataJSON().groups;
        return r.fulfill({json:{unique:2,groups:groups.map(g=>({id:g.id,matching:2,final:2}))}});
      }
      if(req.method()==='POST'||url.search.includes('sandbox%3A'))writes.push(path);
      const json=path.endsWith('/me')?account:path.endsWith('/banner-products')?{products:[{id:'real',title:'Existing product'}]}:
        path.endsWith('/audience')?{batches:[],filters:[]}:{campaigns:[],audiences:[]};
      return r.fulfill({json});
    });
    const button=name=>p.getByRole('button',{name,exact:true});
    if(sandbox||channel==='dtc')await p.addInitScript(()=>localStorage.getItem('amazon-env:836:test')||localStorage.setItem('amazon-env:836:test','batch'));
    await p.goto(origin+path);
    assert.equal(await p.locator('#topbar .sandbox-badge').count(),0);
    assert.equal(await p.locator('#amazon-sandbox').count(),0);
    await p.getByLabel('Banner name',{exact:true}).fill('Test banner');
    await button('Next').click();
    await button('Next').click();
    const product=p.getByRole('combobox',{name:'Product',exact:true});
    await product.waitFor();
    assert.equal(await p.locator('[data-sandbox-product]').count(),Number(sandbox));
    const labels=await product.locator('option').allTextContents();
    assert.equal(labels.includes('Existing product'),!sandbox);
    assert.equal(labels.some(x=>x.includes('Unavailable')),false);
    assert.equal(labels.includes('Sample bar'),sandbox,String(labels));
    if(sandbox){
      await product.selectOption({label:'No image'});
      await p.getByText('No product image. Upload an image to continue.',{exact:true}).waitFor();
      assert.equal(await button('Next').isDisabled(),true);
      assert.equal(await product.locator('option[value=real]').count(),0);
      assert.equal(await button('Save draft').count(),0);
      await button('Save local draft').click();
      await product.selectOption({label:'Sample bar'});
      await button('Next').click();
      await button('Save local draft').click();
      await p.setViewportSize({width:987,height:882});
      await button('Simulate publish').click();
      await p.getByRole('dialog').getByRole('button',{name:'Cancel'}).click();
      await button('Simulate publish').click();
      const list=origin+'/brand/magnets/campaigns';
      const row=p.getByRole('row').filter({hasText:'Test banner'});
      const status=name=>row.getByText(name,{exact:true});
      const visibleTime=async()=>{
        await row.locator('.sandbox-badge').waitFor({timeout:1000});
        await status('Active').waitFor({timeout:1000});
        return row.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
          const name=el.querySelector('a').getBoundingClientRect();
          resolve(name.top>=0&&name.bottom<=innerHeight&&name.width>0?performance.now():Infinity);
        }))));
      };
      await p.evaluate(()=>document.addEventListener('click',e=>window.confirmAt=e.timeStamp,{once:true,capture:true}));
      await button('Confirm simulation').click();
      await p.waitForURL(list,{timeout:1000});
      const returned=await visibleTime()-await p.evaluate(()=>window.confirmAt);
      assert.equal(await p.getByRole('dialog').count(),0);
      assert.equal(await p.getByText('Simulation complete',{exact:true}).count(),0);
      assert.deepEqual(writes,[]);
      await p.goto(list,{waitUntil:'domcontentloaded'});
      const direct=await visibleTime();
      t.diagnostic(JSON.stringify({direct,returned}));
      assert.ok(direct<1000&&returned>=0&&returned<1000);
      await p.getByRole('columnheader',{name:/Audience Name/}).waitFor();
      for(const [width,zoom] of [[820,1],[1366,1.25],[1920,1]]){
        await p.setViewportSize({width,height:900});
        await p.evaluate(z=>document.body.style.zoom=z,zoom);
        assert.ok(await row.isVisible());
        assert.ok(await status('Active').isVisible());
        assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      }
      await row.getByRole('link',{name:'Edit'}).click();
      await p.getByLabel('Starts',{exact:true}).fill('2030-12-01T09:00');
      await p.getByLabel('Ends',{exact:true}).fill('2030-12-01T10:00');
      await button('Save local draft').click();
      await p.getByRole('link',{name:'Back to banners',exact:true}).click();
      await status('Active').waitFor();
      await row.getByRole('link',{name:'Edit'}).click();
      for(let step=0;step<3;step++)await button('Next').click();
      // Keep performance.now() on the browser's real navigation clock for the timing checks above.
      await p.clock.install({time:new Date('2030-12-01T00:00:00Z')});
      await button('Simulate publish').click();
      await button('Confirm simulation').click();
      await status('Scheduled').waitFor();
      await p.reload();
      await status('Scheduled').waitFor();
      const filter=p.getByLabel('Filter by status',{exact:true});
      await filter.selectOption({label:'Active'});
      assert.equal(await row.count(),0);
      await p.clock.fastForward(3600000);
      await status('Active').waitFor();
      await filter.selectOption({label:'All'});
      await p.clock.fastForward(3600000);
      await status('Ended').waitFor();
      await p.reload();
      await status('Ended').waitFor();
      await p.getByRole('link',{name:'Create Banner',exact:true}).click();
      await p.getByLabel('Banner name',{exact:true}).fill('Unpublished sample');
      await button('Save local draft').click();
      await p.getByRole('link',{name:'Back to banners',exact:true}).click();
      await p.getByRole('row').filter({hasText:'Unpublished sample'}).getByText('Draft',{exact:true}).waitFor();
      assert.deepEqual(writes,[]);
      await p.goto(origin+'/brand/magnets/campaigns/default');
      await p.getByRole('link',{name:'Create Banner'}).waitFor({timeout:1200});
      assert.equal(await p.getByRole('heading',{name:'Default Banner'}).count(),0);
      await p.goto(origin+'/brand/settings/integrations/amazon');
      await p.locator('[data-environment] summary').click();
      const env=p.getByRole('combobox',{name:'Environment'});
      assert.equal(await env.inputValue(),'batch');
      for(const [width,zoom] of [[820,1],[1366,1.25],[1920,1]]){
        await p.setViewportSize({width,height:900});
        await p.evaluate(factor=>{document.body.style.zoom=factor;},zoom);
        assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        for(const field of ['Environment','Product source','Import scenario']){
          const box=await p.getByRole('combobox',{name:field}).boundingBox();
          assert.ok(box.x>=0&&box.x+box.width<=width);
        }
      }
      await env.selectOption('production');
      await p.locator('[data-environment] summary').getByText('Production',{exact:true}).waitFor();
      await p.locator('[data-environment] summary').click();
      assert.equal(await env.inputValue(),'production');
      await p.goto(origin+'/brand/magnets/campaigns/new');
      assert.equal(await p.getByLabel('Banner name',{exact:true}).inputValue(),'');
      assert.deepEqual(writes,[]);
    }else assert.equal(reads,0);
    await p.close();
  }
});

test('Sandbox uses the Amazon settings and authorization forms without live account writes',async t=>{
  const browser=await chromium.launch({channel:'chrome'});
  t.after(()=>browser.close());
  const p=await browser.newPage();
  p.setDefaultTimeout(2000);
  const account={customer:{id:836},authUser:{id:'test'},channels:['amazon'],access:{canWriteConfig:true}};
  const html=readFileSync('docs/design/brand-hub-v1.1/index.html','utf8')
    .replace('<head>','<head><base href="/brand-ui-assets/"><script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script>')
    .replace('<script defer src="./amazon-resources.js"></script>','$&<script defer src="./sandbox-catalog.js"></script>');
  const writes=[];
  await p.route('**/brand/**',r=>r.fulfill({contentType:'text/html',body:html}));
  await p.route('**/dev/amazon-sandbox/catalog',r=>{
    if(r.request().method()!=='GET'){
      writes.push(r.request().postDataJSON().action);
      return r.fulfill({json:{batch:{rows:[],stats:{count:0}}}});
    }
    return r.fulfill({json:{batch:{rows:[]},connected:false}});
  });
  await p.route('**/api/**',r=>{
    if(r.request().method()!=='GET'||r.request().url().includes('amazon-setup'))writes.push(r.request().url());
    return r.fulfill({json:account});
  });
  await p.addInitScript(()=>localStorage.getItem('amazon-env:836:test')||localStorage.setItem('amazon-env:836:test','batch'));
  await p.goto(origin+'/brand/settings/integrations/amazon');
  const input=name=>p.locator('input[name="'+name+'"]'),click=name=>p.getByRole('button',{name,exact:true}).click();
  assert.equal(await input('sellerId').inputValue(),'SBTEST01');
  assert.equal(await input('marketplaceId').inputValue(),'ATVPDKIKX0DER');
  await p.setViewportSize({width:1366,height:900});
  await p.evaluate(()=>{document.body.style.zoom=1.25;});
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.ok(await input('sellerId').evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
  await input('label').fill('US demo');
  await click('Save Amazon setup');
  await p.reload();
  assert.equal(await input('label').inputValue(),'US demo');
  await click('Connect Amazon');
  assert.equal(await input('brand').inputValue(),'VOLTERRA');
  for(const name of ['clientId','clientSecret','refreshToken'])assert.match(await input(name).inputValue(),/^demo-/);
  await click('Verify and save');
  await p.getByRole('button',{name:'Replace SP-API credentials'}).waitFor();
  assert.equal(await p.locator('[data-selling-account] [role=status]').innerText(),'Connected');
  await click('Replace SP-API credentials');
  await click('Verify and save');
  await p.getByRole('dialog').waitFor({state:'hidden'});
  assert.equal(await p.getByRole('link',{name:'Go to Products'}).count(),0);
  assert.equal(await p.getByRole('button',{name:'Sync products'}).count(),0);
  await p.locator('[data-environment] summary').click();
  await p.getByRole('combobox',{name:'Product source'}).selectOption('official');
  await p.getByRole('button',{name:'Connect Amazon',exact:true}).waitFor();
  assert.notEqual(await input('label').inputValue(),'US demo');
  await click('Connect Amazon');
  for(const name of ['clientId','clientSecret','refreshToken'])assert.equal(await input(name).inputValue(),'');
  assert.deepEqual(writes,[]);
});

test('Fresh test starts disconnected, requires authorization, imports 45 and restores the previous catalog',async t=>{
  const {DatabaseSync}=require('node:sqlite');
  const {tsImport}=require('tsx/esm/api');
  const {createBatch}=await tsImport('../../docs/design/brand-hub-v1.1/sandbox-batch.mjs',__filename);
  const batch=createBatch(new DatabaseSync(':memory:'));
  const imports=[];
  const browser=await chromium.launch({channel:'chrome'});
  t.after(()=>browser.close());
  const p=await browser.newPage();
  p.setDefaultTimeout(2500);
  const account={customer:{id:836},authUser:{id:'test'},channels:['amazon'],access:{canWriteConfig:true}};
  const html=readFileSync('docs/design/brand-hub-v1.1/index.html','utf8')
    .replace('<head>','<head><base href="/brand-ui-assets/"><script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script>')
    .replace('<script defer src="./amazon-resources.js"></script>','$&<script defer src="./sandbox-catalog.js"></script>');
  await p.addInitScript(()=>localStorage.setItem('amazon-env:836:test','batch'));
  await p.route('**/brand/**',r=>r.fulfill({contentType:'text/html',body:html}));
  const writes=[];
  await p.route('**/api/**',r=>{
    if(r.request().method()!=='GET')writes.push(r.request().url());
    return r.fulfill({json:account});
  });
  await p.route('**/dev/amazon-sandbox/catalog',async r=>{
    const req=r.request(),fresh=req.headers()['x-sandbox-session']==='replay';
    if(req.method()==='POST'){
      const body=req.postDataJSON();
      if(!fresh)writes.push(body.action);
      else if(body.action==='reset-batch')batch.reset('replay');
      else if(body.action==='pick')batch.pick('replay',body.target,body.id);
      else if(body.action==='batch'){
        imports.push([new URL(p.url()).pathname,body.mode]);
        if(body.mode==='timeout')return r.fulfill({status:502,json:{error:'Listing timeout.'}});
        await batch.run('replay',body.mode);
      }
    }
    return r.fulfill({json:{batch:fresh?batch.status('replay'):{rows:[{title:'Previous',status:'active'}]}}});
  });
  const settings=origin+'/brand/settings/integrations/amazon';
  const button=name=>p.getByRole('button',{name,exact:true}),click=name=>button(name).click();
  const visible=text=>p.getByText(text,{exact:false}).first().waitFor();
  const start=async()=>{
    await p.locator('[data-environment] summary').click();
    assert.equal(await p.locator('[data-environment]').getByRole('link').count(),0);
    assert.equal(await p.locator('[data-environment]').getByRole('button',{name:/Sync|Connect Amazon|Run test import/}).count(),0);
    await click('Start fresh test');
    await click('Start from zero');
    await visible('0 active products');
    await button('Connect Amazon').waitFor();
    assert.equal(await button('Run test import').count(),0);
  };
  const begin=Date.now();
  await p.goto(settings);
  await visible('1 active product');
  console.log('direct ms',Date.now()-begin);
  await start();
  await p.goto(origin+'/brand/resources/products');
  await p.locator('#sb-catalog .sandbox-badge').waitFor({timeout:1700});
  await visible('Connect your Amazon seller account to sync products.');
  assert.equal(await button('Sync products').count(),0);
  const switchAt=Date.now();
  await p.getByRole('link',{name:'Connect Amazon',exact:true}).click();
  await button('Connect Amazon').waitFor();
  console.log('settings switch ms',Date.now()-switchAt);
  await p.locator('[data-environment] summary').click();
  await p.getByLabel('Import scenario').selectOption('timeout');
  await click('Connect Amazon');
  await click('Verify and save');
  const seller=p.locator('[data-selling-account]');
  const productsLink=p.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Products',exact:true});
  const replace=seller.getByRole('button',{name:'Replace SP-API credentials'});
  await replace.waitFor();
  assert.equal(await seller.getByRole('link',{name:'Go to Products'}).count(),0);
  await visible('0 active products');
  assert.equal(await button('Sync products').count(),0);
  assert.equal(await button('Connect Amazon').count(),0);
  assert.deepEqual(imports,[]);
  await productsLink.click();
  await button('Sync products').waitFor();
  assert.deepEqual(imports,[]);
  await click('Sync products');
  await visible('Listing timeout.');
  assert.deepEqual(imports,[['/brand/resources/products','timeout']]);
  await button('Sync products').waitFor();
  await p.getByRole('link',{name:'Integrations',exact:true}).click();
  await p.getByRole('link',{name:'Settings',exact:true}).click();
  await replace.waitFor();
  assert.equal(await button('Connect Amazon').count(),0);
  await p.locator('[data-environment] summary').click();
  await p.getByLabel('Import scenario').selectOption('initial');
  await productsLink.click();
  await click('Sync products');
  await p.getByRole('cell',{name:'B0SB000001',exact:true}).waitFor({timeout:6500});
  assert.deepEqual(imports,[['/brand/resources/products','timeout'],['/brand/resources/products','initial']]);
  await p.goto(settings);
  const result=seller.getByText('45 active products',{exact:true});
  await result.waitFor();
  assert.equal(await seller.getByRole('link',{name:'Go to Products'}).count(),0);
  assert.equal(await p.locator('[data-selling-account] .sandbox-badge').count(),1);
  assert.equal(await p.getByRole('link',{name:'View products'}).count(),0);
  assert.equal(await button('Sync products').count(),0);
  for(const [width,zoom] of [[820,1],[987,1],[1366,1.25],[1920,1]]){
    await p.setViewportSize({width,height:900});
    await p.evaluate(z=>{document.body.style.zoom=z;},zoom);
    assert.ok(await replace.evaluate(el=>el.getBoundingClientRect().right<=innerWidth && document.documentElement.scrollWidth<=innerWidth));
    assert.ok(await productsLink.isVisible());
  }
  await p.reload();
  await result.waitFor();
  await productsLink.click();
  await p.locator('#sb-catalog .sandbox-badge').waitFor();
  await visible('45 products');
  assert.equal(imports.length,2);
  for(const [width,zoom] of [[820,1],[1366,1.25],[1920,1]]){
    await p.setViewportSize({width,height:900});
    await p.evaluate(z=>{document.body.style.zoom=z;},zoom);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  }
  await p.reload();
  await visible('45 products');
  await p.getByRole('link',{name:'Quikr',exact:true}).click();
  const table=p.getByRole('table',{name:'Request configurations'});
  await table.locator('.sandbox-badge').waitFor();
  await table.getByRole('button',{name:'Edit'}).click();
  await p.getByRole('combobox',{name:'Product',exact:true}).selectOption({index:1});
  await click('Save preview');
  await table.getByText(/Brownie energy bar/).waitFor();
  await p.goto(settings);
  await start();
  await p.locator('[data-environment] summary').click();
  await click('End test');
  await visible('1 active product');
  assert.deepEqual(writes,[]);
});
