const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {chromium}=require('playwright');
const origin='http://127.0.0.1:4180',path='/brand/resources/surveys';
const id='734edd8d-5529-4c44-bb8b-12dd464851de';

test('Survey operators correct wording, export, end and delete without changing rewards',async t=>{
  const browser=await chromium.launch({channel:'chrome'});t.after(()=>browser.close());
  for(const [width,zoom,channel] of [[809,1,'dtc'],[1280,1,'dtc'],[1440,1,'dtc'],[1920,1,'amazon'],[1150,1.5,'dtc']]){
    const page=await browser.newPage({viewport:{width,height:950}});
    page.setDefaultTimeout(3000);
    await page.addInitScript(z=>document.addEventListener('DOMContentLoaded',()=>document.documentElement.style.zoom=z),zoom);
    const account={authUser:{id:'survey-qa'},customer:{id:826},access:{canWriteConfig:true},channels:['dtc','amazon']};
    const shell=readFileSync('docs/design/brand-hub-v1.1/index.html','utf8').replace('<head>','<head><base href="/brand-ui-assets/"><script type="application/json" id="brand-account">'+JSON.stringify(account)+'</script>');
    const survey={id,title:'Morning habits',revision:3,startsAt:'2025-01-01T00:00:00Z',endsAt:null,lifecycleState:'scheduled',hasHistory:true,
      audience:[],audienceGroups:[{id,name:'All cards',type:'custom',cardScope:'all',batchIds:[],filters:[],exclusions:[]}],
      rewardCouponId:channel==='dtc'?id:null,points:channel==='dtc'?10:null,maxPoints:null,repeatDays:5,questions:[{id,prompt:'Coffe?',options:['Yes','No'],required:true}],
      summary:{filled:3,questions:[{id,prompt:'Coffe?',options:[{answer:'Yes',count:3}]}]}};
    const draft={...survey,title:'Discard me',id:'734edd8d-5529-4c44-bb8b-12dd464851df',lifecycleState:'draft',hasHistory:false,summary:{filled:0,questions:[]}};
    let rows=[survey,draft];const writes=[],errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/brand/**',r=>r.fulfill({body:shell,contentType:'text/html'}));
    await page.route('**/api/**',r=>{
      const u=new URL(r.request().url());
      if(u.pathname==='/api/auth/me')return r.fulfill({json:account});
      if(u.pathname.endsWith('/audience/preview'))return r.fulfill({json:{unique:10,groups:[{id,matching:10,final:10}]}});
      if(!u.pathname.endsWith('/surveys'))return r.fulfill({json:{}});
      if(u.searchParams.get('view')==='options')return r.fulfill({json:{dimensions:[]}});
      if(u.searchParams.get('view')==='export')return r.fulfill({body:'xlsx',headers:{'Content-Disposition':'attachment; filename=survey.xlsx'}});
      if(r.request().method()==='GET')return r.fulfill({json:{surveys:rows,channel}});
      const body=r.request().postDataJSON();writes.push(body);
      if(body.action==='revise'){survey.questions=body.data.questions;survey.revision++;}
      if(body.action==='end')survey.endsAt='2026-01-01T00:00:00Z';
      if(body.action==='delete'&&body.id===id)return r.fulfill({status:409,json:{error:'Referenced surveys cannot be deleted.'}});
      if(body.action==='delete')rows=rows.filter(row=>row.id!==body.id);
      return r.fulfill({json:{id:body.id,revision:survey.revision}});
    });
    const button=name=>page.getByRole('button',{name,exact:true});
    const menu=async name=>button('Actions for '+name).click();
    const time=async(go,field)=>{const start=Date.now();await go();await field.waitFor();const ms=Date.now()-start;assert.ok(ms<1000,'paint '+ms);return ms;};
    const url=origin+path, go=s=>page.goto(url+s+'?channel='+channel,{waitUntil:'commit'});
    const name=button(survey.title), title=page.locator('#res-survey-name');
    const times=[await time(()=>go(''),name)];
    await menu(survey.title);
    assert.equal(await button('Delete survey').count(),0);
    times.push(await time(()=>button('Edit survey').click(),title));
    await page.locator('[data-survey-targets][data-state="ready"]').waitFor();
    assert.equal(await page.locator('#ops-survey-repeat').isDisabled(),true);
    assert.equal(await page.locator('[data-do=survey-add-option]:visible').count(),0);
    assert.equal(await page.locator('[data-do=res-add-question]:visible').count(),0);
    await page.locator('[data-prompt]').fill('Coffee?');
    await page.locator('[data-option]').first().fill('Yes!');
    await button('Save changes').click();
    await page.locator('[data-prompt][value="Coffee?"]').waitFor();
    assert.equal(writes[0].action,'revise');
    assert.equal(writes[0].data.points,survey.points);
    assert.equal(writes[0].data.rewardCouponId??null,survey.rewardCouponId);
    assert.equal(writes[0].data.questions[0].id,id);
    assert.deepEqual(writes[0].data.questions[0].options,['Yes!','No']);
    times.push(await time(()=>go('/'+id),title));
    times.push(await time(()=>page.getByRole('link',{name:'Survey list'}).click(),name));
    await menu(survey.title);
    const download=page.waitForEvent('download');
    await button('Export results').click();
    assert.match((await download).suggestedFilename(),/xlsx$/);
    await page.keyboard.press('Escape');
    if(!await button('View results').isVisible())await menu(survey.title);
    times.push(await time(()=>button('View results').click(),page.locator('[data-filled]').filter({hasText:'3'})));
    times.push(await time(()=>go('/'+id+'/results'),page.locator('[data-filled]').filter({hasText:'3'})));
    await button('Export results').waitFor();
    await go('');await menu(survey.title);await button('End survey').click();
    const dialog=page.getByRole('dialog');
    await dialog.getByRole('button',{name:'Cancel'}).click();assert.equal(writes.length,1);
    await menu(survey.title);await button('End survey').click();
    await dialog.getByRole('button',{name:'End survey'}).click();
    await page.getByRole('row').filter({has:name}).getByText('Ended',{exact:true}).waitFor();
    await menu(draft.title);await button('Delete survey').click();
    await dialog.getByRole('button',{name:'Delete survey'}).click();
    await name.waitFor();await button(draft.title).waitFor({state:'detached'});
    assert.deepEqual(writes.map(w=>w.action),['revise','end','delete']);
    if(width===1280){
      await name.click();
      await page.getByText('Ended · Read only',{exact:true}).waitFor();
      assert.equal(await button('Edit survey').count(),0);
      survey.lifecycleState='paused';survey.endsAt=null;
      await go('');await name.click();
      await button('Edit survey').click();
      await page.locator('[data-survey-targets][data-state="ready"]').waitFor();
      await page.locator('[data-prompt]').fill('Pausing for coffee?');
      await button('Save changes').click();
      await page.locator('[data-prompt][value="Pausing for coffee?"]').waitFor();
      assert.equal(writes.at(-1).action,'revise');
      assert.equal(writes.at(-1).data.rewardCouponId,id);
      await go('');await page.getByRole('row').filter({has:name}).getByText('Paused',{exact:true}).waitFor();
      await menu(survey.title);
      assert.equal(await button('Delete survey').count(),0);
      survey.hasHistory=false;survey.summary.filled=0;survey.lifecycleState='scheduled';
      await go('');await menu(survey.title);
      assert.equal(await button('Export results').isDisabled(),true);
      assert.equal(await button('Export results').getAttribute('title'),'No responses to export.');
      assert.equal(await button('Delete survey').count(),0);
      await button('Edit survey').click();
      await page.locator('[data-survey-targets][data-state="ready"]').waitFor();
      assert.equal(await page.locator('#ops-survey-repeat').isEnabled(),true);
      await button('Add question').waitFor();
      survey.lifecycleState='paused';
      await go('');await menu(survey.title);await button('Delete survey').click();
      await dialog.getByRole('button',{name:'Delete survey'}).click();
      await page.getByText('Referenced surveys cannot be deleted.',{exact:true}).waitFor();
      assert.equal(await name.isVisible(),true);
    }
    assert.deepEqual(errors,[]);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    console.log({width,zoom,channel,times});
    await page.close();
  }
});
