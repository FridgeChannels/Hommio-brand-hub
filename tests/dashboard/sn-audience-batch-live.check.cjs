// Requires the independent MOSH QA brand, its registered DTC card and two DTC boxes.
const {chromium}=require('playwright');
const {readFileSync}=require('node:fs');
const {randomUUID}=require('node:crypto');
const assert=require('node:assert/strict');
const origin='http://127.0.0.1:4180',consumer='http://127.0.0.1:5173';
const list='/api/admin/campaigns?view=live&channel=dtc';
const dtc='MOSH-QA-2125139D866E6555', amazon='MOSH-AMZ-QA-20261203-01';
const [,,email,password]=readFileSync(process.env.HOMMIO_QA_LOGIN_FILE,'utf8').split('\n');

async function run(){
  const browser=await chromium.launch({channel:'chrome'});
  const ctx=await browser.newContext({viewport:{width:1440,height:1000}});
  const page=await ctx.newPage();
  page.setDefaultTimeout(12000);
  const api=async(path,data)=>{
    const r=data?await ctx.request.post(origin+path,{headers:{Origin:origin},data}):await ctx.request.get(origin+path);
    assert.ok(r.ok(),path+' '+r.status()+' '+(!r.ok()?(await r.text()).slice(0,180):''));
    return r.json();
  };
  let campaign;
  try{
    await api('/api/auth/login',{email:email.trim(),password:password.trim()});
    assert.equal(Number((await api('/api/auth/me?view=account')).customer.id),824);
    const rows=(await api(list)).campaigns;
    const banner=rows.flatMap(row=>row.blocks).find(b=>b.block_type==='hero'&&b.payload.imageUrl).payload;
    const name='QA batch ranges '+randomUUID().slice(0,8);
    const audienceGroups=['Saved channel rule','Saved batch rule'].map(name=>({
      id:randomUUID(),type:'custom',name,cardScope:'all',batchIds:[],filters:[],exclusions:[],
    }));
    const config={name,description:'Audience range verification',priority:5,creationKey:randomUUID(),
      startsAt:new Date(Date.now()-3600000).toISOString(),endsAt:new Date(Date.now()+3600000).toISOString(),
      audienceMode:'groups',audienceVersion:'sn-v1',audienceGroups,
      banner:{imageUrl:banner.imageUrl,alt:name,destinationType:'activity',url:'https://example.com/qa'}};
    campaign=(await api(list,{action:'draft',data:config})).id;
    const edit='/brand/magnets/campaigns/'+campaign+'?step=audience';
    await page.goto(origin+edit,{waitUntil:'commit'});
    const cards=page.locator('[data-audience-card]'),first=cards.nth(0),second=cards.nth(1);
    assert.equal(await first.getByLabel('Targeting method').inputValue(),'all');
    assert.equal(await page.getByRole('button',{name:'Add another rule',exact:true}).count(),0);
    assert.equal(await first.getByLabel('Filter by',{exact:true}).count(),0);
    const g1='Channel members', g2='Active batch members';
    await first.getByLabel('Audience Name').fill(g1);
    await second.getByLabel('Audience Name').fill(g2);
    await second.getByLabel('Targeting method').selectOption('batches');
    await page.locator('[data-ab-live-summary]').getByText('Select at least one batch.',{exact:true}).waitFor();
    const qaBox=second.getByLabel('QA-331ceabc-561',{exact:true});
    const boxB=second.getByLabel('MOSH-DTC-QA-150-B02',{exact:true});
    await qaBox.check();await boxB.check();
    assert.equal(await first.getByLabel('Targeting method').inputValue(),'all');
    await second.getByRole('button',{name:'Add Filter'}).click();
    const attribute=second.locator('select[data-key="filter"]');
    assert.equal(await attribute.locator('optgroup option').count(),13);
    assert.equal(await attribute.locator('optgroup').count(),4);
    await attribute.selectOption('recipe_interest');
    await second.getByLabel('Dinner',{exact:true}).check();
    await second.getByRole('button',{name:'Add condition',exact:true}).click();
    await second.getByRole('button',{name:'Add OR condition'}).click();
    await second.locator('select[data-key="filter"]').last().selectOption('engagement_level');
    const preview=async(change)=>{
      const [r]=await Promise.all([page.waitForResponse(r=>r.url().includes('/audience/preview')&&r.request().method()==='POST'),change()]);
      assert.equal(r.status(),200);const body=await r.json();
      await page.waitForFunction(n=>document.querySelector('.ab-summary-total dd')?.textContent===String(n),body.unique);
      return body;
    };
    const report=await preview(()=>second.locator('select[data-key="value"]').last().selectOption('Highly Active'));
    assert.equal(report.groups.length,2);assert.ok(report.groups[1].final>0);
    assert.equal(report.groups[0].final,report.eligible);assert.equal(report.unique,report.eligible);
    assert.equal(report.overlapping,report.groups[1].final);
    const save=async()=>{const [r]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname==='/api/admin/campaigns'&&r.request().method()==='POST'),
      page.locator('[data-do="mx-save"]').click()]);assert.equal(r.status(),200,(await r.text()).slice(0,160));};
    await save();await page.goto(origin+edit,{waitUntil:'commit'});
    assert.equal(await second.getByLabel('Audience Name').inputValue(),g2);
    assert.ok(await qaBox.isChecked());assert.ok(await boxB.isChecked());
    if(process.env.HOMMIO_AUDIENCE_SCREENSHOT)await page.screenshot({path:process.env.HOMMIO_AUDIENCE_SCREENSHOT,fullPage:true});
    await page.locator('[data-ab-live-summary] dd').filter({hasText:/^\d[\d,]*$/}).waitFor();
    await page.locator('button.mx-step[data-step="2"]').click();
    for(const [i,groupName] of [g1,g2].entries()){
      const section=page.locator('.panel').filter({has:page.getByRole('heading',{name:groupName,exact:true})});
      await section.getByLabel('Banner type').selectOption('activity');
      await section.getByLabel('Content or service URL').fill('https://example.com/qa/'+i);
      await section.getByLabel('Offer title (optional)').fill(name+' '+i);
    }
    await page.locator('button.mx-step[data-step="3"]').click();
    const byCard=async()=>{
      await page.locator('[data-mx-sn-form] input').fill(dtc);
      const [r]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname==='/api/admin/campaigns/preview'),
        page.locator('[data-mx-sn-form] button').click()]);
      assert.equal(r.status(),200,(await r.text()).slice(0,180));
      return (await r.json()).matchedGroups.map(g=>g.name);
    };
    assert.deepEqual(await byCard(),[g1,g2]);
    // Change only group 2: a known card must immediately drop out of that group's preview.
    await page.locator('button.mx-step[data-step="1"]').click();
    await page.locator('[data-ab-live-summary] dd').filter({hasText:/^\d[\d,]*$/}).waitFor();
    await preview(()=>qaBox.uncheck());
    await page.locator('button.mx-step[data-step="3"]').click();
    assert.deepEqual(await byCard(),[g1]);
    await page.locator('[data-do="mx-publish"]').click();
    const [write]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname==='/api/admin/campaigns'&&r.request().method()==='POST'),
      page.locator('[data-do="mx-confirm"]').click()]);
    assert.equal(write.status(),200,(await write.text()).slice(0,200));
    for(const [sn,expected] of [[dtc,[name+' 0']],[amazon,[]]]){
      const [r]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname==='/api/consumer/cards/'+sn),
        page.goto(consumer+'/p/'+sn,{waitUntil:'commit'})]);
      assert.equal(r.status(),200);
      const result=(await r.json()).banners.filter(b=>b.title?.startsWith(name));
      assert.deepEqual(result.map(b=>b.title),expected);
      if(expected.length)await page.locator('.rec-buy').getByText(expected[0],{exact:true}).waitFor({timeout:20000});
    }
    console.log(JSON.stringify({campaign,eligible:report.eligible,unique:report.unique,overlap:report.overlapping,matchedBefore:2,matchedAfter:1,consumerDTC:1,consumerAmazon:0}));
  }catch(err){
    console.error('QA page:',page.url(),(await page.locator('body').innerText().catch(()=>'' )).slice(-1200));throw err;
  }finally{
    try{if(campaign){const row=(await api(list)).campaigns.find(c=>c.id===campaign);
      if(row?.status==='published')await api(list,{action:'end',id:campaign,revision:row.revision});}}
    finally{await browser.close();}
  }
}
run().catch(err=>{console.error(err);process.exitCode=1;});
