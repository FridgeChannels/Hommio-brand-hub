// Local end-to-end check in the independent brand 824 QA workspace.
const {chromium}=require('playwright');
const {readFileSync}=require('node:fs');
const {randomUUID}=require('node:crypto');
const assert=require('node:assert/strict');
const brand='http://127.0.0.1:4180',consumer='http://127.0.0.1:5173';
const dtc='MOSH-QA-2125139D866E6555',amazon='MOSH-AMZ-QA-20261203-01';
const campaigns='/api/admin/campaigns?view=live&channel=dtc',surveys='/api/admin/surveys?view=live&channel=dtc';
const endpoint=sn=>'/api/consumer/cards/'+sn;
const [,,email,password]=readFileSync(process.env.HOMMIO_QA_LOGIN_FILE,'utf8').split('\n');
async function run(){
  const browser=await chromium.launch({channel:'chrome'});
  const context=await browser.newContext({viewport:{width:1366,height:920}});
  const page=await context.newPage();
  page.setDefaultTimeout(12000);
  const request=async(path,data)=>{
    const r=data?await context.request.post(brand+path,{headers:{Origin:brand},data}):await context.request.get(brand+path);
    if(!r.ok())throw new Error(path+' HTTP '+r.status()+' '+(await r.text()).slice(0,250));
    return r.json();
  };
  let campaign,survey,item;
  try{
    await request('/api/auth/login',{email:email.trim(),password:password.trim()});
    assert.equal(Number((await request('/api/auth/me?view=account')).customer.id),824);
    const catalog=await request('/api/admin/campaigns/audience?view=live&source=sn&channel=dtc');
    assert.equal(catalog.length,13);
    const base=(await request(campaigns)).campaigns.flatMap(row=>row.blocks).find(b=>b.block_type==='hero'&&b.payload.imageUrl);
    assert.ok(base,'QA needs a previously registered banner');
    const ing=catalog[0].options.find(o=>o.value.startsWith('item:')&&!o.cards);assert.ok(ing);
    const label=ing.value.slice(5),name='QA SN '+randomUUID().slice(0,8);
    const startsAt=new Date(Date.now()-3600000).toISOString(),endsAt=new Date(Date.now()+3600000).toISOString();
    const config={name,creationKey:randomUUID(),startsAt,endsAt,priority:5,description:'Registered QA card verification',
      audienceMode:'groups',audienceVersion:'sn-v1',audienceGroups:[{id:randomUUID(),name:'QA current list',type:'custom',
      filters:[[{filter:'engagement_level',operator:'is',values:['Dormant']}]],exclusions:[],
      experience:{destinationType:'activity',title:name,url:'https://example.com/qa'}}],
      banner:{imageUrl:base.payload.imageUrl,alt:name,destinationType:'activity',url:'https://example.com/qa'}};
    const draft=await request(campaigns,{action:'draft',data:config});campaign=draft.id;
    const sconfig={creationKey:randomUUID(),state:'draft',title:name+' survey',startsAt,endsAt,repeatDays:0,
      audience:[{kind:'dimension',dimensionKey:'engagement_level',value:'Dormant'}],
      questions:[{prompt:'How many people are in your household?',required:true,options:['1','2','3–4','5+']}]};
    const s=await request(surveys,{action:'save',data:sconfig});survey=s.id;
    const editPath='/brand/magnets/campaigns/'+campaign+'?step=audience';
    const edit=async()=>{
      await page.goto(brand+editPath,{waitUntil:'commit'});
      await page.locator('[data-change="ab-rule"][data-key="filter"]').waitFor();
      console.log('Saved campaign condition painted',Math.round(await page.evaluate(()=>performance.now())),'ms');
    };
    await edit();
    const field=page.locator('[data-change="ab-rule"][data-key="filter"]');
    assert.equal(await field.locator('optgroup option').count(),13);
    await field.selectOption('shopping_list_interest');
    const preview=async(expected,change)=>{
      const [result]=await Promise.all([page.waitForResponse(r=>r.url().includes('/audience/preview')&&r.request().method()==='POST'),
        change()]);
      assert.equal(result.status(),200);assert.equal((await result.json()).unique,expected);
      await page.waitForFunction(n=>document.querySelector('.ab-summary-total dd')?.textContent===String(n),expected);
    };
    await preview(0,()=>page.locator('[data-change="ab-rule"][data-key="value"][value="'+ing.value+'"]').check());
    const shopping=endpoint(dtc)+'/shopping';
    const id=randomUUID();
    await request(shopping,{action:'add',id,label,operationId:randomUUID()});item=id;
    await preview(1,()=>page.reload({waitUntil:'commit'}).then(async()=>{
      await field.selectOption('shopping_list_interest');
      await page.locator('[data-change="ab-rule"][data-key="value"][value="'+ing.value+'"]').check();
    }));
    await page.locator('[data-do="mx-step"][data-step="3"]').first().click();
    await page.locator('[data-mx-sn-form] input').fill(dtc);
    await page.locator('[data-mx-sn-form] button').click();
    await page.getByText('Draft audience matches this card.',{exact:true}).waitFor();
    await page.locator('[data-do="mx-publish"]').click();
    const [written]=await Promise.all([page.waitForResponse(r=>r.url().includes('/api/admin/campaigns?')&&r.request().method()==='POST'),
      page.locator('[data-do="mx-confirm"]').click()]);
    assert.equal(written.status(),200);
    await page.goto(brand+'/brand/resources/surveys/'+survey,{waitUntil:'commit'});
    await page.locator('[data-survey-dimension="engagement_level"]').uncheck();
    await page.locator('[data-survey-dimension="shopping_list_interest"]').check();
    await page.locator('[data-survey-operator="shopping_list_interest"]').selectOption('all');
    await page.locator('[data-survey-dimension-value="shopping_list_interest"]').selectOption(ing.value);
    await page.locator('[data-answer-map]').first().selectOption('household_size');
    await page.locator('[data-do="shell-actions"]').first().click();
    const [saved]=await Promise.all([page.waitForResponse(r=>r.url().includes('/api/admin/surveys?')&&r.request().method()==='POST'),
      page.locator('[data-do="res-survey-save"]').first().click()]);
    assert.equal(saved.status(),200,(await saved.text()).slice(0,200));
    const sr=(await request(surveys)).surveys.find(v=>v.id===survey);
    assert.equal(sr.audience[0].snFilter.operator,'all');assert.equal(sr.questions[0].audienceKey,'household_size');
    await request(surveys,{action:'publish',id:survey,revision:sr.revision});
    const home=async(sn,expected)=>{
      const url=consumer+'/p/'+sn;
      const [r]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname===endpoint(sn)&&r.request().method()==='GET'),
        page.goto(url,{waitUntil:'commit'})]);assert.equal(r.status(),200);
      const body=await r.json();
      assert.equal(body.banners.some(b=>b.title===name),expected);
      if(expected)await page.locator('img[alt="'+name+'"]').first().waitFor({state:'attached'});
      else {await page.waitForLoadState('domcontentloaded');assert.equal(await page.locator('img[alt="'+name+'"]').count(),0);}
    };
    const earn=async(expected)=>{
      const [r]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname===endpoint(dtc)+'/earn-surveys'),
        page.goto(consumer+'/p/'+dtc+'/me?tab=earn',{waitUntil:'commit'})]);assert.equal(r.status(),200);
      assert.equal((await r.json()).surveys.some(v=>v.id===survey),expected);
      if(expected)await page.getByText(sconfig.title,{exact:true}).first().waitFor();
    };
    await home(dtc,true);await home(amazon,false);await earn(true);
    assert.equal((await context.request.get(brand+endpoint(amazon)+'/earn-surveys')).status(),404);
    const row=(await request(shopping)).items.find(v=>v.id===item);
    await request(shopping,{action:'edit',id:item,revision:row.revision,label,purchased:true,operationId:randomUUID()});
    await home(dtc,false);await earn(false);
    console.log(JSON.stringify({ingredient:label,dtc,amazon,matchedBefore:0,matchedAfter:1,purchased:0,campaign,survey}));
  }catch(err){
    console.error('Page',page.url(),(await page.locator('body').innerText().catch(()=>'' )).slice(-900));throw err;
  }finally{
    try{
      if(item){const url=endpoint(dtc)+'/shopping',row=(await request(url)).items.find(v=>v.id===item);
        if(row)await request(url,{action:'remove',id:item,revision:row.revision,operationId:randomUUID()});}
      if(campaign){const c=(await request(campaigns)).campaigns.find(v=>v.id===campaign);
        if(c?.status==='published')await request(campaigns,{action:'end',id:campaign,revision:c.revision});}
      if(survey){const s=(await request(surveys)).surveys.find(v=>v.id===survey);
        if(s?.lifecycleState==='scheduled')await request(surveys,{action:'pause',id:survey,revision:s.revision});}
    }finally{await browser.close();}
  }
}
run().catch(err=>{console.error(err.message);process.exitCode=1;});
