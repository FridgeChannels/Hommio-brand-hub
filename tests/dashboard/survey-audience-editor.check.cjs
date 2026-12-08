const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {chromium}=require('playwright');
const {revealAction}=require('../../docs/design/brand-hub-v1.1/action-menu-test.cjs');
const origin='http://127.0.0.1:4180';
const surveyId='734edd8d-5529-4c44-bb8b-12dd464851de';
const batchId='daa751b5-650e-45e9-9280-97e98b82d514';

test('merchant opens Survey from its list, adds a named batch/tier group, saves and reopens',async t=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const shell=readFileSync(join(__dirname,'../../docs/design/brand-hub-v1.1/index.html'),'utf8').replace('<head>','<head><base href="/brand-ui-assets/">');
    for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
      const context=await browser.newContext({viewport:{width,height:950}});
      await context.addInitScript(zoom=>{document.addEventListener('DOMContentLoaded',()=>{document.documentElement.style.zoom=zoom;});},zoom);
      const page=await context.newPage();
      page.setDefaultTimeout(4000);
      const errors=[];page.on('pageerror',err=>errors.push(err.message));
      const row={id:surveyId,title:'Coffee routines',lifecycleState:'draft',revision:3,startsAt:'2026-12-01T00:00:00Z',endsAt:'2028-12-31T00:00:00Z',
        hasHistory:false,repeatDays:3,points:0,audience:[],summary:{filled:0,questions:[]},
        questions:[{id:surveyId,prompt:'Coffee?',options:['Yes','No'],required:true}]};
      await page.route(u=>u.origin===origin&&u.pathname.startsWith('/brand/'),r=>r.request().resourceType()==='document'?r.fulfill({body:shell,contentType:'text/html'}):r.continue());
      await page.route('**/api/auth/me?*',r=>r.fulfill({json:{customer:{id:826,nickname:'QA'},access:{canWriteConfig:true},authUser:{email:'test@example.test'}}}));
      await page.route('**/api/admin/surveys?*',r=>{
        const q=new URL(r.request().url()).searchParams;
        if(q.get('view')==='options')return r.fulfill({json:{dimensions:[
          {key:'batch',label:'Batch',options:[{value:batchId,label:'Kitchen cards'}]},
          {key:'toki_tier',label:'TOKI membership tier',source:'Current customer',multiple:false,options:[{value:'tier-gold',label:'Gold'}]},
        ]}});
        if(r.request().method()==='POST'){
          const {data}=r.request().postDataJSON();
          row.audienceGroups=data.audienceGroups;row.points=data.points;row.maxPoints=data.maxPoints;
          row.revision++;return r.fulfill({json:{id:surveyId,revision:row.revision}});
        }
        return r.fulfill({json:{surveys:[row]}});
      });
      const url=origin+'/brand/resources/surveys/';
      let start=Date.now();
      await page.goto(url+surveyId,{waitUntil:'commit'});
      const title=page.getByRole('textbox',{name:'Survey name',exact:true});
      await title.waitFor();assert.equal(await title.inputValue(),'Coffee routines');
      await page.locator('#ops-survey-points[value="0"]').waitFor();
      const cold=Date.now()-start;
      await page.getByRole('button',{name:'Add Another Audience'}).click();
      const group=page.locator('[data-audience-card]').nth(1);
      await group.getByLabel('Audience Name').fill('Gold households');
      await group.getByLabel('Card range').selectOption('batches');
      await group.getByLabel('Kitchen cards').check();
      await group.getByRole('button',{name:'Add Filter'}).click();
      await group.locator('[data-key="filter"]').selectOption('toki_tier');
      await group.locator('[data-key="operator"]').selectOption('is');
      await group.locator('[data-key="value"]').selectOption('tier-gold');
      await page.getByLabel('Points per submission',{exact:true}).fill('10');
      await page.getByLabel('Maximum points per card (optional)',{exact:true}).fill('10');
      await (await revealAction(page,'button','Save survey')).click();
      await page.waitForFunction(()=>document.querySelector('#feedback')?.textContent.includes('Survey saved'));
      assert.deepEqual(row.audienceGroups[1].batchIds,[batchId]);
      assert.deepEqual(row.audienceGroups[1].filters,[[{filter:'toki_tier',operator:'is',values:['tier-gold']}]]);
      await page.goto(url,{waitUntil:'domcontentloaded'});
      const link=page.getByRole('button',{name:'Coffee routines',exact:true});
      await link.waitFor();start=Date.now();await link.click();
      await page.locator('[data-audience-card] input[value="Gold households"]').waitFor();
      await page.locator('#ops-survey-points[value="10"]').waitFor();
      assert.equal(await page.getByLabel('Maximum points per card (optional)',{exact:true}).inputValue(),'10');
      const nav=Date.now()-start;
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth+1),false,'page width at '+width+' zoom '+zoom);
      assert.deepEqual(errors,[]);
      t.diagnostic(width+'px '+zoom+'x fixture points cold '+cold+' ms; saved points and group from list '+nav+' ms');
      await context.close();
    }
  }finally{await browser.close();}
});

test('read-only Preview applies a personal segment and a simulated household submission',async t=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const ctx=await browser.newContext({viewport:{width:1280,height:900}}),page=await ctx.newPage();
    page.setDefaultTimeout(5000);
    await ctx.grantPermissions(['local-network-access'],{origin});
    const shell=readFileSync(join(__dirname,'../../docs/design/brand-hub-v1.1/index.html'),'utf8').replace('<head>',
      '<head><base href="/brand-ui-assets/"><meta name="hommio-consumer-origin" content="http://127.0.0.1:5173">');
    await page.route(u=>u.origin===origin&&u.pathname.startsWith('/brand/'),r=>r.request().resourceType()==='document'?r.fulfill({body:shell,contentType:'text/html'}):r.continue());
    await page.route('**/api/auth/me?*',r=>r.fulfill({json:{customer:{id:826,nickname:'QA'},access:{canWriteConfig:true},authUser:{email:'test@example.test'}}}));
    const writes=[],requests=[],errors=[];
    page.on('request',req=>{if(req.url().includes('/api/consumer/cards/'))writes.push(req.url());});
    page.on('pageerror',err=>errors.push(err.message));
    await page.route('**/api/admin/profile-preview/options?*',r=>r.fulfill({json:{filters:[
      {key:'klaviyo_segment',label:'Klaviyo segment',multiple:true,options:[{label:'VIP customers',value:'vip'}]}],batches:[],drafts:[],
      publishedGroups:{'vip-campaign':[{id:'vip-audience',name:'VIP customers',type:'custom',cardScope:'all',filters:[
        [{filter:'klaviyo_segment',operator:'any',values:['vip']}]],exclusions:[]}]}}}));
    await page.route(/\/api\/admin\/profile-preview(?:\?|$)/,r=>{
      const body=r.request().method()==='POST'?r.request().postDataJSON():{};
      requests.push(body);
      const reason=body.previous?'Already submitted on this card':body.facts?.klaviyo_segment?.includes('vip')?null:'Audience conditions do not match';
      return r.fulfill({json:{session:'PREVIEW-HUB-'+crypto.randomUUID().toUpperCase(),at:new Date().toISOString(),expiresAt:Date.now()+300000,
        published:{home:{brand:'Member preview',channel:'dtc',banners:[],products:[]},placements:[]},surveys:[{id:surveyId,title:'VIP coffee survey',repeatDays:0,reason}]}});
    });
    const start=Date.now();
    await page.goto(origin+'/brand/settings/preview',{waitUntil:'commit'});
    const delivery=page.locator('[data-pp-delivery]');
    await delivery.getByText('No eligible surveys.').waitFor();
    await delivery.getByText('Surveys not shown (1)').click();
    await delivery.getByText('VIP coffee survey · Audience conditions do not match').waitFor();
    const cold=Date.now()-start;
    await page.getByLabel('Audience',{exact:true}).selectOption({label:'VIP customers'});
    await delivery.getByText('VIP coffee survey',{exact:true}).first().waitFor();
    await delivery.getByText('Simulate a previous card submission').click();
    await delivery.getByLabel('Previously submitted at').fill('2026-12-01T09:00');
    await delivery.getByRole('button',{name:'Apply submission time'}).click();
    await delivery.getByText('Surveys not shown (1)').click();
    await delivery.getByText('VIP coffee survey · Already submitted on this card').waitFor();
    await delivery.getByText('Simulate a previous card submission').click();
    await delivery.getByRole('button',{name:'Clear submission'}).click();
    await delivery.getByText('VIP coffee survey',{exact:true}).first().waitFor();
    assert.ok(requests.some(b=>b.previous?.surveyId===surveyId));
    assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
    t.diagnostic('1280px controlled Preview survey/title and initial exclusion visible in '+cold+' ms');
  }finally{await browser.close();}
});
