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
