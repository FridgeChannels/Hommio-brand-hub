const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {chromium}=require('playwright');
const origin='http://127.0.0.1:4180';
const surveyId='734edd8d-5529-4c44-bb8b-12dd464851de';
const batchId='daa751b5-650e-45e9-9280-97e98b82d514';

test('Survey uses the Banner audience editor to preview, save and reopen named rules',async t=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const shell=readFileSync(join(__dirname,'../../docs/design/brand-hub-v1.1/index.html'),'utf8').replace('<head>','<head><base href="/brand-ui-assets/"><script type="application/json" id="brand-account">{"authUser":{"id":"survey-qa","email":"qa@example.test"},"customer":{"id":826,"nickname":"QA"},"access":{"canWriteConfig":true},"channels":["dtc","amazon"]}</script>');
    for(const [width,zoom,channel] of [[809,1,'dtc'],[1280,1,'dtc'],[1920,1,'amazon'],[1150,1.5,'dtc']]){
      const context=await browser.newContext({viewport:{width,height:950}});
      await context.addInitScript(zoom=>{document.addEventListener('DOMContentLoaded',()=>{document.documentElement.style.zoom=zoom;});},zoom);
      const page=await context.newPage();
      page.setDefaultTimeout(4000);
      const errors=[];page.on('pageerror',err=>errors.push(err.stack||err.message));
      const groups=['All cards','Audience 2'].map((name,index)=>({id:`9718dd8d-5529-4c44-bb8b-12dd464851d${index}`,
        name,type:'custom',cardScope:'all',batchIds:[],filters:[],exclusions:[]}));
      const row={id:surveyId,title:'Coffee routines',lifecycleState:'draft',revision:3,startsAt:'2026-12-01T00:00:00Z',endsAt:'2028-12-31T00:00:00Z',
        hasHistory:false,repeatDays:3,points:channel==='dtc'?10:null,maxPoints:channel==='dtc'?10:null,
        audience:[],audienceGroups:groups,summary:{filled:0,questions:[]},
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
      const previews=[];
      let personalZero=false;
      await page.route('**/api/admin/campaigns/audience/preview?*',r=>{
        const requested=r.request().postDataJSON().groups;
        previews.push({channel:new URL(r.request().url()).searchParams.get('channel'),groups:requested});
        if(personalZero)return r.fulfill({json:{unique:0,matching:0,verifiedPersonal:true,
          groups:requested.map(group=>({id:group.id,matching:0,final:0}))}});
        return r.fulfill({json:{unique:6,matching:8,overlapping:2,lastUpdated:'2026-12-08T01:00:00Z',
          groups:requested.map((group,index)=>({id:group.id,matching:index?2:6,final:index?2:6}))}});
      });
      const url=origin+'/brand/resources/surveys/';
      let start=Date.now();
      await page.goto(url+surveyId+'?channel='+channel,{waitUntil:'commit'});
      const title=page.getByRole('textbox',{name:'Survey name',exact:true});
      await title.waitFor();assert.equal(await title.inputValue(),'Coffee routines');
      const editor=page.locator('[data-survey-group-editor]');
      const first=editor.locator('[data-audience-card]').first();
      await first.locator('input[value="All cards"]').waitFor();
      const range=first.getByLabel('Targeting method');
      assert.deepEqual(await range.locator('option').allTextContents(),['All','By batch']);
      assert.equal(await range.getAttribute('aria-label'),'Targeting method');
      assert.equal(await editor.locator('.ab-combined').count(),1);
      assert.equal(await editor.locator('.ab-build > .ab-or').textContent(),'OR');
      assert.equal(await editor.getByRole('heading',{name:'Audience Selection',exact:true}).count(),0);
      assert.equal(await editor.getByRole('button',{name:/Add Another Audience|Remove Audience/i}).count(),0);
      assert.equal(await editor.getByText(/^Matching cards$|audiences previewed/i).count(),0);
      const group=editor.locator('[data-audience-card]').nth(1);
      const summary=editor.getByRole('complementary',{name:'Audience Summary',exact:true});
      assert.equal(await summary.locator('dt').textContent(),'Matched magnets');
      const matched=summary.locator('dd');
      assert.equal(await editor.getByRole('button',{name:'Check audience size',exact:true}).count(),0);
      await matched.getByText('6',{exact:true}).waitFor();
      const cold=Date.now()-start;
      await group.getByLabel('Audience Name').fill('Gold households');
      await group.getByLabel('Targeting method').selectOption({label:'By batch'});
      await summary.getByText('Select at least one batch.',{exact:true}).waitFor();
      assert.equal(await matched.textContent(),'—');
      await group.getByLabel('Kitchen cards').check();
      await group.getByRole('button',{name:'Add Filter'}).click();
      for(const field of ['Condition','Value']){
        const selection=group.getByRole('combobox',{name:field,exact:true});
        assert.equal(await selection.isDisabled(),true);
        assert.equal(await selection.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
      }
      await group.locator('[data-key="filter"]').first().selectOption('toki_tier');
      await group.locator('[data-key="value"]').first().selectOption('tier-gold');
      const choose=group.getByRole('button',{name:'Add condition',exact:true});
      await choose.click();
      await group.getByRole('button',{name:'Add AND condition',exact:true}).click();
      await group.getByText('AND',{exact:true}).waitFor();
      await group.getByRole('button',{name:'Remove filter 2',exact:true}).press('Enter');
      await choose.click();
      await group.getByRole('button',{name:'Add OR condition',exact:true}).click();
      await group.getByText('OR',{exact:true}).waitFor();
      await group.getByRole('button',{name:'Remove filter 1',exact:true}).last().click();
      await matched.getByText('6',{exact:true}).waitFor();
      assert.deepEqual([previews.at(-1).channel,previews.at(-1).groups.map(g=>g.name)],[channel,['All cards','Gold households']]);
      const save=page.locator('#res-survey > footer').getByRole('button',{name:'Save draft',exact:true});
      const saveBounds=await save.boundingBox();
      assert.ok(saveBounds && saveBounds.x>=0 && saveBounds.x+saveBounds.width<=width+1);
      await save.click();
      await page.waitForFunction(()=>document.querySelector('#feedback')?.textContent.includes('Survey saved'));
      assert.deepEqual(row.audienceGroups[1].batchIds,[batchId]);
      assert.deepEqual(row.audienceGroups[1].filters,[[{filter:'toki_tier',operator:'is',values:['tier-gold']}]]);
      await page.goto(url,{waitUntil:'domcontentloaded'});
      const link=page.getByRole('button',{name:'Coffee routines',exact:true});
      await link.waitFor();start=Date.now();await link.click();
      await group.locator('input[value="Gold households"]').waitFor();
      assert.equal(await group.getByLabel('Targeting method').locator('option:checked').textContent(),'By batch');
      await matched.getByText('6',{exact:true}).waitFor();
      const nav=Date.now()-start;
      assert.ok(Math.max(cold,nav)<1000,`Survey at ${width}px direct ${cold} ms, list ${nav} ms`);
      if(channel==='dtc')await page.getByText('10 points per submission · 10 points max per magnet',{exact:true}).waitFor();
      if(channel==='dtc'){
        personalZero=true;
        await first.getByRole('button',{name:'Add Filter',exact:true}).click();
        await first.locator('[data-key="filter"]').selectOption('toki_tier');
        await first.locator('[data-key="value"]').selectOption('tier-gold');
        await matched.getByText('0',{exact:true}).waitFor();
        await summary.getByText('Matching customer-based filters requires cards linked to verified customer profiles. If cards have not been distributed or customers have not signed in yet, 0 matches is expected.',{exact:true}).waitFor();
      }
      if(width===1280){
        const source={id:crypto.randomUUID(),name:'A',source:'saved',updatedAt:row.startsAt,rules:{
          cardScope:'batches',batchIds:[batchId],filters:[],exclusions:[]}};
        const entries=[source];
        await page.route('**/api/admin/campaigns/audience/saved?*',r=>{
          if(r.request().method()==='GET')return r.fulfill({json:entries});
          const {id,name,...rules}=r.request().postDataJSON();
          const entry={id,name,rules,source:'saved',updatedAt:row.startsAt};
          entries.push(entry);
          return r.fulfill({json:entry});
        });
        await group.getByRole('button',{name:'Use saved audience'}).click();
        await page.getByRole('radio',{name:'A',exact:true}).check();
        await page.getByRole('button',{name:'Use audience',exact:true}).click();
        assert.equal(await group.getByRole('textbox').count(),0);
        const duplicate=group.getByRole('button',{name:'Duplicate audience'});
        await duplicate.click();
        await group.getByLabel('Audience Name').fill('Discard');
        await save.click();
        const pendingCopy=page.getByRole('alert').filter({hasText:'Save or cancel the audience copy first.'});
        await pendingCopy.waitFor();
        await group.getByRole('button',{name:'Cancel copy'}).click();
        await pendingCopy.waitFor({state:'hidden'});
        assert.equal(await group.getAttribute('aria-label'),'A');
        assert.equal(entries.length,1);
        await duplicate.click();
        await group.getByLabel('Audience Name').fill('B');
        await group.getByLabel('Targeting method').selectOption('all');
        await group.getByRole('button',{name:'Add exclusion'}).click();
        const exclude=group.locator('[data-rule-side="exclusions"]');
        await exclude.locator('[data-key="filter"]').selectOption('toki_tier');
        await exclude.locator('[data-key="value"]').selectOption('tier-gold');
        await group.getByRole('button',{name:'Save as new audience'}).click();
        await duplicate.waitFor();
        await page.getByText('Audience saved to library. Select Save draft to apply it to this activity.',{exact:true}).waitFor();
        assert.equal(await group.getAttribute('aria-label'),'B');
        assert.deepEqual(entries[0].rules,{cardScope:'batches',batchIds:[batchId],filters:[],exclusions:[]});
        assert.deepEqual(entries[1].rules.exclusions,[[{filter:'toki_tier',operator:'is',values:['tier-gold']}]]);
        assert.notEqual(entries[0].id,entries[1].id);
      }
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>document.documentElement.clientWidth+1),false,'page width at '+width+' zoom '+zoom);
      assert.deepEqual(errors,[]);
      t.diagnostic(width+'px '+zoom+'x '+channel+' saved Audience name and range direct '+cold+' ms / list '+nav+' ms');
      await context.close();
    }
  }finally{await browser.close();}
});

test('read-only Preview applies the selected audience without a side survey list',async t=>{
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const ctx=await browser.newContext({viewport:{width:1280,height:900}}),page=await ctx.newPage();
    page.setDefaultTimeout(5000);
    await ctx.grantPermissions(['local-network-access'],{origin});
    const shell=readFileSync(join(__dirname,'../../docs/design/brand-hub-v1.1/index.html'),'utf8').replace('<head>',
      '<head><base href="/brand-ui-assets/"><meta name="hommio-consumer-origin" content="http://127.0.0.1:5173">');
    await page.route(u=>u.origin===origin&&u.pathname.startsWith('/brand/'),r=>r.request().resourceType()==='document'?r.fulfill({body:shell,contentType:'text/html'}):r.continue());
    await page.route('**/api/auth/me?*',r=>r.fulfill({json:{customer:{id:826,nickname:'QA'},access:{canWriteConfig:true},authUser:{email:'test@example.test'}}}));
    await page.route('**/api/admin/component-preview/quikr-card?*',r=>r.fulfill({json:{sn:'QTEST-SURVEY'}}));
    await page.route('**/p/QTEST-SURVEY',r=>r.fulfill({contentType:'text/html',body:'<main>Survey preview card</main>'}));
    const writes=[],requests=[],errors=[];
    page.on('request',req=>{if(req.url().includes('/api/consumer/cards/'))writes.push(req.url());});
    page.on('pageerror',err=>errors.push(err.stack||err.message));
    await page.route('**/api/admin/profile-preview/options?*',r=>r.fulfill({json:{filters:[
      {key:'klaviyo_segment',label:'Klaviyo segment',multiple:true,options:[{label:'VIP customers',value:'vip'}]}],batches:[],drafts:[],
      publishedGroups:{'vip-campaign':[{id:'vip-audience',name:'VIP customers',type:'custom',cardScope:'all',filters:[
        [{filter:'klaviyo_segment',operator:'any',values:['vip']}]],exclusions:[]}]}}}));
    await page.route(/\/api\/admin\/profile-preview(?:\?|$)/,r=>{
      const body=r.request().method()==='POST'?r.request().postDataJSON():{};
      requests.push(body);
      const reason=body.facts?.klaviyo_segment?.includes('vip')?null:'Audience conditions do not match';
      return r.fulfill({json:{session:'PREVIEW-HUB-'+crypto.randomUUID().toUpperCase(),at:new Date().toISOString(),expiresAt:Date.now()+300000,
        published:{home:{brand:'Member preview',channel:'dtc',banners:[],products:[]},placements:[]},surveys:[{id:surveyId,title:'VIP coffee survey',repeatDays:0,reason}]}});
    });
    const start=Date.now();
    await page.goto(origin+'/brand/settings/preview',{waitUntil:'commit'});
    const preview=page.locator('[data-preview-root][data-ready-channel="dtc"]');
    await preview.waitFor();
    assert.equal(await page.getByText('Earn surveys',{exact:true}).count(),0);
    const cold=Date.now()-start;
    const audience=page.getByLabel('Audience',{exact:true});
    const selected=page.waitForResponse(r=>r.request().method()==='POST' && r.url().endsWith('/api/admin/profile-preview'));
    await audience.selectOption({label:'VIP customers'});
    await selected;
    await preview.waitFor();
    assert.equal(await page.getByText('VIP coffee survey',{exact:true}).count(),0);
    assert.ok(requests.some(b=>b.facts?.klaviyo_segment?.includes('vip')));
    assert.ok(requests.every(b=>!Object.hasOwn(b,'previous')));
    assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
    t.diagnostic('1280px controlled phone preview visible in '+cold+' ms');
  }finally{await browser.close();}
});
