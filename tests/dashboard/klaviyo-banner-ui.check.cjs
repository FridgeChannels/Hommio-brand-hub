const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {resolve} = require('node:path');
const {chromium} = require('playwright');

test('Banner operator can select the source, reopen its draft without a separate results button', async t=>{
  const browser=await chromium.launch({channel:'chrome'});t.after(()=>browser.close());
  const root=resolve('docs/design/brand-hub-v1.1');
  const account={authUser:{id:'fixture'},customer:{id:826},access:{canWriteConfig:true}};
  const html=readFileSync(resolve(root,'index.html'),'utf8').replace('<head>','<head><base href="/brand-ui-assets/"><script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script>');
  const banner='261c5d7e-75d4-429e-85b4-c7786acc1aa1';
  const page=await browser.newPage();
  let writes=0,reads=0;
  await page.route('http://127.0.0.1:4180/**',async route=>{
    const url=new URL(route.request().url()), p=url.pathname;
    if(p.startsWith('/brand/'))return route.fulfill({contentType:'text/html',body:html});
    if(p.startsWith('/brand-ui-assets/')&&!p.includes('..')){
      try{return await route.fulfill({path:resolve(root,'.'+p.slice('/brand-ui-assets'.length))});}catch{return route.fulfill({status:404,body:''});}
    }
    if(p==='/api/auth/me')return route.fulfill({json:account});
    if(p==='/api/admin/integration-status')return route.fulfill({json:{channel:'dtc',providers:{klaviyo:{status:'connected'},shopify:{status:'connected'}}}});
    if(p.endsWith('/klaviyo-results'))return route.fulfill({json:{versions:[
      {source_id:'sourceA',banner_id:banner,version_id:'version-1',impressions:17,clicks:3},
      {source_id:'otherCampaign',banner_id:'else',version_id:'version-2',impressions:100,clicks:100}]}});
    if(p.endsWith('/klaviyo')){
      if(route.request().method()==='GET')reads++;
      if(route.request().method()==='GET') return route.fulfill({json:{campaigns:[
        {id:'sourceA',name:'Cozy Home QA',status:'draft',subject:'Winter <special>',included:['Cozy Home'],excluded:[],updatedAt:'2026-12-20T12:12:00Z'},
        {id:'sourceB',name:'Repeat customers',status:'scheduled',subject:'New collection',included:['Routine'],excluded:['Cozy Home'],updatedAt:null},
        {id:'sourceC',name:'No metadata'}]}});
      assert.deepEqual(route.request().postDataJSON(),{id:'sourceA'});writes++;
      return route.fulfill({json:{id:banner}});
    }
    if(p==='/api/admin/campaigns')return route.fulfill({json:{klaviyoImport:true,campaigns:writes?[{id:banner,name:'Cozy Home QA',revision:1,status:'draft',blocks:[],
      draft:{name:'Cozy Home QA',audienceMode:'groups',audienceVersion:'sn-v1',audienceGroups:[{id:'qa-group',type:'custom',name:'Cozy guests',cardScope:'all',pilotSn:'PILOT-989F6',batchIds:[],filters:[],exclusions:[],experience:{destinationType:'activity',url:'https://shop.hommio.ai/'}}],audienceSummary:{unique:25,groups:[{id:'qa-group',matching:25,final:25}]},priority:3,startsAt:'2026-12-20T01:00:00Z',endsAt:'2026-12-27T01:00:00Z',
      banner:{imageUrl:'https://shop.hommio.ai/test-banner.webp',destinationType:'activity',url:'https://shop.hommio.ai/',ctaLabel:'Explore the shop'}}}]:[]}});
    return route.fulfill({json:{}});
  });
  for(const width of [820,909,1024,1440,1920]){
    await page.setViewportSize({width,height:900});
    await page.goto('http://127.0.0.1:4180/brand/magnets/campaigns?channel=dtc');
    await page.evaluate(zoom=>document.body.style.zoom=zoom,width===1024?1.5:1);
    await page.getByRole('button',{name:'Create Banner',exact:true}).first().click();
    await page.getByRole('button',{name:'Import from Klaviyo'}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Klaviyo Banner results'}).count(),0);
    await page.getByRole('button',{name:'Import from Klaviyo'}).click();
    const dialog=page.getByRole('dialog');
    await dialog.getByRole('button',{name:'Cozy Home QA',exact:true}).waitFor({timeout:3500});
    assert.deepEqual(await dialog.getByRole('columnheader').allTextContents(),['Campaign Name','Email Subject','Status','Included Audience','Excluded Audience','Last Updated']);
    const row=dialog.getByRole('row').filter({hasText:'Cozy Home QA'});
    assert.deepEqual((await row.getByRole('cell').allTextContents()).map(s=>s.trim()).slice(0,5),['Cozy Home QA','Winter <special>','Draft','Cozy Home','None']);
    assert.match(await row.innerText(),/Dec 20, 2026/);
    assert.match(await dialog.getByRole('row').filter({hasText:'Repeat customers'}).innerText(),/Scheduled.*Routine.*Cozy Home/s);
    assert.match(await dialog.getByRole('row').filter({hasText:'No metadata'}).innerText(),/Unknown/);
    assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1));
    if(width===820){
      assert.equal(reads,1);
      await page.keyboard.press('Escape');
      await page.getByRole('button',{name:'Create Banner',exact:true}).first().click();
      await page.getByRole('button',{name:'Import from Klaviyo'}).click();
      await dialog.getByRole('table').waitFor();
      assert.equal(reads,1);
      await dialog.getByRole('button',{name:'Refresh',exact:true}).click();
      await dialog.getByRole('table').waitFor();
      assert.equal(reads,2);
    }
    await page.getByRole('button',{name:'Cozy Home QA',exact:true}).click();
    await page.waitForURL('**/campaigns/'+banner+'*',{timeout:5000});
  }
  assert.equal(writes,5);
  await page.goto('http://127.0.0.1:4180/brand/magnets/campaigns/'+banner+'?step=review');
  const audience=page.getByRole('region',{name:'Audience Summary'});
  await audience.getByText('Test card only · PILOT-989F6',{exact:false}).first().waitFor({timeout:5000}).catch(async err=>{t.diagnostic(await page.locator('main').innerText());throw err;});
  const result=page.getByRole('region',{name:'Klaviyo delivery'});
  await result.waitFor({timeout:2500});
  assert.match(await result.innerText(),/sourceA[\s\S]*version-1[\s\S]*17[\s\S]*3/);
  assert.doesNotMatch(await result.innerText(),/otherCampaign/);
  assert.doesNotMatch(await audience.innerText(),/All registered cards|Matched magnets/);
});

test('Banner requests stay idle on load, rerender and timers, and verify bindings on import',async t=>{
  const browser=await chromium.launch({channel:'chrome'});t.after(()=>browser.close());
  const root=resolve('docs/design/brand-hub-v1.1');
  const account={authUser:{id:'operator'},customer:{id:832},access:{canWriteConfig:true}};
  const html=readFileSync(resolve(root,'index.html'),'utf8').replace('<head>','<head><base href="/brand-ui-assets/"><script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script>');
  const page=await browser.newPage({viewport:{width:1280,height:900}});
  page.setDefaultTimeout(3500);
  const calls=[],checks=[];
  let klaviyo='disconnected',shopify='connected';
  await page.clock.install();
  await page.route('http://127.0.0.1:4180/**',async r=>{
    const url=new URL(r.request().url()),p=url.pathname;
    if(p.startsWith('/brand/'))return r.fulfill({contentType:'text/html',body:html});
    if(p.startsWith('/brand-ui-assets/'))return r.fulfill({path:resolve(root,'.'+p.slice('/brand-ui-assets'.length))}).catch(()=>r.abort());
    if(p==='/api/auth/me')return r.fulfill({json:account});
    if(p==='/api/admin/campaigns')return r.fulfill({json:{klaviyoImport:true,campaigns:[],defaultBanner:{imageUrl:'/test.webp'}}});
    if(p==='/api/admin/integration-status'){
      const id=url.searchParams.get('provider');
      if(['klaviyo','shopify'].includes(id))checks.push(id);
      return r.fulfill({json:{channel:'dtc',providers:{[id]:{status:id==='klaviyo'?klaviyo:id==='shopify'?shopify:'disconnected'}}}});
    }
    if(p.endsWith('/ai')||p.endsWith('/klaviyo')){
      calls.push(p);
      return r.fulfill({status:p.endsWith('/ai')?503:200,json:{campaigns:[{id:'source',name:'Test source'}]}});
    }
    return r.fulfill({json:{}});
  });
  const open=async()=>{
    await page.getByRole('button',{name:'Create Banner',exact:true}).first().click();
    await page.getByRole('button',{name:'Import from Klaviyo'}).click();
  };
  const dialog=page.getByRole('dialog');
  await page.goto('http://127.0.0.1:4180/brand/magnets/campaigns');
  await page.getByText('Default Banner',{exact:true}).first().waitFor();
  await page.clock.runFor(33000);
  await page.reload();
  await page.getByText('Default Banner',{exact:true}).first().waitFor();
  await page.clock.runFor(2000);
  assert.deepEqual(calls,[]);
  assert.deepEqual(checks,[]);
  for(const [k,s,expected] of [['disconnected','connected','Connect Klaviyo'],['unknown','connected','Try again'],['connected','disconnected','Connect Shopify']]){
    klaviyo=k;shopify=s;
    await open();
    await dialog.getByText(expected,{exact:true}).waitFor();
    await page.keyboard.press('Escape');
    assert.deepEqual(calls,[]);
  }
  shopify='connected';
  await open();
  await dialog.getByText('Test source',{exact:true}).waitFor();
  assert.deepEqual(calls,['/api/admin/campaigns/klaviyo']);
  klaviyo='disconnected';
  await dialog.getByText('Test source',{exact:true}).click();
  await dialog.getByText('Connect Klaviyo',{exact:true}).waitFor();
  assert.deepEqual(calls,['/api/admin/campaigns/klaviyo']);
});

test('Banner list paints the saved banner directly and from the sidebar without AI or source reads',async t=>{
  const browser=await chromium.launch({channel:'chrome'});t.after(()=>browser.close());
  const account={authUser:{id:'fixture'},customer:{id:832},access:{canWriteConfig:true}};
  const html=readFileSync('docs/design/brand-hub-v1.1/index.html','utf8').replace('<head>','<head><base href="/brand-ui-assets/"><script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script>');
  const origin='http://127.0.0.1:4180/brand/';
  for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1152,1.5]]){
    const page=await browser.newPage({viewport:{width,height:920}});
    page.setDefaultTimeout(3500);
    const requests=[];
    await page.route('**/brand/**',r=>r.fulfill({contentType:'text/html',body:html.replace('<body','<body style="zoom:'+zoom+'"')}));
    await page.route('**/api/**',r=>{
      const p=new URL(r.request().url()).pathname;
      if(p==='/api/auth/me')return r.fulfill({json:account});
      if(p==='/api/admin/campaigns')return r.fulfill({json:{klaviyoImport:true,campaigns:[{id:'ee111aa9-af2f-4b22-9654-88fc181f6731',name:'Saved winter offer',status:'draft',revision:1,priority:1,audience:[],audienceMode:'all',blocks:[]}]}});
      if(p.endsWith('/ai')||p.endsWith('/klaviyo'))requests.push(p);
      return r.fulfill({json:{}});
    });
    const painted=async()=>page.getByText('Saved winter offer',{exact:true}).first().evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
      const b=el.getBoundingClientRect();resolve(b.width&&b.height&&b.top<innerHeight?performance.now():Infinity);
    }))));
    await page.goto(origin+'magnets/campaigns',{waitUntil:'commit'});
    const direct=await painted();
    await page.goto(origin+'settings/integrations?channel=dtc');
    const link=page.getByRole('link',{name:'Banner',exact:true});
    await link.waitFor();
    const start=await page.evaluate(()=>performance.now());
    await link.click();
    const viaNav=await painted()-start;
    t.diagnostic(width+'px '+zoom+'x '+Math.round(direct)+' / '+Math.round(viaNav)+' ms');
    assert.ok(direct<1000&&viaNav<1000);
    assert.deepEqual(requests,[]);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.close();
  }
});
