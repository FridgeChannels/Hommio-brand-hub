const assert = require('node:assert/strict');
const {test} = require('node:test');
const {chromium} = require('playwright');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
async function installFixtureShell(page) {
  await page.route('**/api/auth/me?*',route=>route.fulfill({json:{customer:{nickname:'QA brand'},authUser:{email:'qa@example.test'},access:{canWriteConfig:true}}}));
  let html=readFileSync(join(__dirname,'index.html'),'utf8');
  if(process.env.HUB_TEST_PRODUCTION_ASSETS==='1'){
    const {groupWorkspaceAssets}=await import('../../../dist/api/workspace-assets.js');
    const grouped=await groupWorkspaceAssets(__dirname,html);
    assert.equal(grouped.assets.size,3);
    for(const [file,body] of grouped.assets){
      await page.route('**/brand-ui-assets/'+file,route=>route.fulfill({body,contentType:file.endsWith('.js')?'text/javascript':'text/css'}));
    }
    html=grouped.html;
  }
  html=html.replace('<head>','<head><base href="/brand-ui-assets/">');
  await page.route(url=>url.origin===origin && url.pathname.startsWith('/brand/'),route=>
    route.request().resourceType()==='document'?route.fulfill({contentType:'text/html',body:html}):route.continue());
}
const origin = process.env.HUB_LIVE_ORIGIN || 'http://127.0.0.1:4180';
const painted = locator => locator.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())))));
const recordClick = link => link.evaluate(el=>{
  const target=el.getAttribute('href');
  // A status response can repaint the sidebar between scheduling and dispatching the click.
  const capture=event=>{
    if(event.target.closest('a')?.getAttribute('href')!==target)return;
    sessionStorage.setItem('toki-program-click',String(performance.timeOrigin+event.timeStamp));
    document.removeEventListener('click',capture,true);
  };
  document.addEventListener('click',capture,true);
});
const elapsedSinceClick = async (page, locator) => await painted(locator)+await page.evaluate(()=>{
  const clickedAt=sessionStorage.getItem('toki-program-click');
  if(!clickedAt) throw new Error('Navigation click was not recorded');
  return performance.timeOrigin-Number(clickedAt);
});

test('merchant publishes a Toki rate, reads a member tier and checks a rejected key',async()=>{
  const browser=await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    const page=await browser.newPage();
    await installFixtureShell(page);
    page.setDefaultTimeout(4000);
    let points=9, canWrite=true, fail=true;
    const writes=[];
    const pending=Promise.withResolvers();
    await page.route('**/api/auth/me?*',route=>route.fulfill({json:{customer:{nickname:'QA brand'},authUser:{email:'qa@example.test'},access:{canWriteConfig:canWrite}}}));
    await page.route('**/api/admin/points?**',async route=>{
      if(route.request().method()==='POST'){
        const data=route.request().postDataJSON();
        writes.push(data);
        if(fail)return route.fulfill({status:503,json:{error:'Could not save. Try again.'}});
        await pending.promise;
        points=data.actions[0].points;
        return route.fulfill({json:{updated:1,tokiSync:'pending'}});
      }
      await route.fulfill({json:{channel:'dtc',available:true,balanceSource:'toki',tokiConnected:true,shopifyConnected:true,coupons:[],
        actions:[{key:'open_card',label:'Open card',enabled:true,points,writable:true,maxCompletionsPerDay:null,tokiSync:points===9?'ready':'pending'}]}});
    });
    await page.route('**/api/admin/integration-status?**',route=>route.fulfill({json:{
      providers:{shopify:{status:'connected'},toki:{status:'connected'}},observedTiers:['Tea VIP'],membershipLevels:[{tier_id:'gold',name:'Tea VIP',benefits:['Double Tea Points']}]
    }}));
    await page.route('**/api/toki/settings',route=>route.fulfill({json:{connected:true,usesOAuth:false,shop:'tea.myshopify.com',callbackUrl:origin+'/api/toki/oauth/callback'}}));
    await page.route('**/api/admin/connections',route=>route.fulfill({json:route.request().method()==='GET'?
      {toki:{connected:true}}:{connected:true,health:'key_rejected'}}));
    await page.goto(origin+'/brand/resources/points?channel=dtc',{waitUntil:'domcontentloaded'});
    const edit=page.getByRole('button',{name:'Edit rules',exact:true});
    const save=page.getByRole('button',{name:'Save changes',exact:true});
    const rate=page.getByLabel('Points for Open card',{exact:true});
    const toggle=page.getByRole('switch',{name:'Enable Open card',exact:true});
    const openCard=page.getByRole('row').filter({hasText:'Open card'});
    const savedRate=openCard.getByText('+12',{exact:true});
    const original=openCard.getByText('+9',{exact:true});
    await edit.waitFor();
    await original.waitFor();
    assert.equal(await rate.count(),0);
    await page.getByText('Synced with Toki',{exact:true}).waitFor();
    const direct=await painted(original);
    await edit.click();
    assert.equal(await rate.inputValue(),'9');
    await toggle.uncheck();
    assert.equal(await rate.isDisabled(),true);
    assert.equal(await rate.inputValue(),'9');
    await toggle.check();
    await rate.fill('1.5');
    assert.equal(await save.isDisabled(),true);
    await rate.fill('12');
    assert.deepEqual(writes,[]);
    await save.click();
    await page.getByRole('alert').getByText('Could not save. Try again.',{exact:true}).waitFor();
    assert.equal(await rate.inputValue(),'12');
    fail=false;
    try{
      await save.click();
      const saving=page.getByRole('button',{name:'Saving…',exact:true});
      await saving.waitFor();
      assert.equal(await saving.isDisabled(),true);
      assert.equal(await page.getByRole('button',{name:'Cancel',exact:true}).isDisabled(),true);
      await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Membership',exact:true}).click();
      assert.equal(new URL(page.url()).pathname,'/brand/resources/points');
    }finally{pending.resolve();}
    await savedRate.waitFor();
    assert.equal(await rate.count(),0);
    assert.equal(await page.getByRole('dialog').count(),0);
    const expected={action:'publish-toki',actions:[{key:'open_card',expected:{enabled:true,points:9,maxCompletionsPerDay:null},
      enabled:true,points:12,maxCompletionsPerDay:null}],thresholds:[]};
    assert.deepEqual(writes,[expected,expected]);
    await page.getByText('Waiting for Toki sync',{exact:true}).waitFor();
    await page.goto(origin+'/brand/resources/membership?channel=dtc',{waitUntil:'domcontentloaded'});
    const tier=page.getByText('Tea VIP',{exact:true});
    await tier.waitFor().catch(async error=>{throw new Error(error.message+' — '+(await page.locator('main').innerText()).slice(-500));});
    await page.getByText('Double Tea Points',{exact:true}).waitFor();
    const memberDirect=await painted(tier);
    const link=page.getByRole('link',{name:'Points',exact:true}).first();
    await recordClick(link);
    await link.click();
    await savedRate.waitFor();
    const via=await elapsedSinceClick(page,savedRate);
    const membership=page.getByRole('link',{name:'Membership',exact:true}).first();
    await recordClick(membership);
    await membership.click();
    await tier.waitFor();
    const memberVia=await elapsedSinceClick(page,tier);
    const settings=page.getByRole('link',{name:'Toki Connected',exact:true});
    await recordClick(settings);
    await settings.click();
    const saved=page.getByRole('button',{name:'Check saved key',exact:true});
    await saved.waitFor();
    const settingsVia=await elapsedSinceClick(page,saved);
    await page.goto(origin+'/brand/settings/integrations/toki?channel=dtc');
    await saved.waitFor();
    const settingsDirect=await painted(saved);
    await saved.click();
    await page.getByText(/Toki rejected the saved key/).waitFor();
    canWrite=false;
    await page.goto(origin+'/brand/resources/points?channel=dtc');
    await savedRate.waitFor();
    assert.equal(await edit.count(),0);
    for(const [label, open, nav] of [['Points',direct,via],['Membership',memberDirect,memberVia],['Toki settings',settingsDirect,settingsVia]]){
      assert.ok(open>=0 && open<1000 && nav>=0 && nav<1000,label+' display '+open+' / '+nav+' ms');
      console.log('Brand Hub '+label+' visible (fixture): '+Math.round(open)+' ms direct / '+Math.round(nav)+' ms via navigation');
    }
  } finally {await browser.close();}
});

test('merchant can still read issued Shopify coupons by URL when Toki is bound',async()=>{
  const browser=await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    const page=await browser.newPage();
    await installFixtureShell(page);
    page.setDefaultTimeout(3500);
    let tokiBound=false;
    await page.route('**/api/admin/integration-status?**',route=>route.fulfill({json:{providers:{toki:{status:tokiBound?'connected':'disconnected'}}}}));
    await page.route('**/api/admin/coupons?**',route=>route.fulfill({json:{
      channel:'dtc',source:'shopify',canWrite:!tokiBound,tokiBound,shop:'tea.myshopify.com',
      coupons:[{id:'tea',title:'Tea coupon',externalId:'discount',source:'shopify',asins:[],
        unlocks:[],campaignStatus:'active',shopifyDisplay:{codes:['TEA-LEGACY']}}],
    }}));
    await page.route('**/api/admin/coupons/usage?**',route=>route.fulfill({json:{usage:{tea:{issued:3,used:1}}}}));
    await page.goto(origin+'/brand/resources/rewards?channel=dtc',{waitUntil:'domcontentloaded'});
    const coupon=page.getByRole('cell',{name:'TEA-LEGACY',exact:true});
    await coupon.waitFor();
    const direct=await painted(coupon);
    await page.getByRole('link',{name:'Import from Shopify',exact:true}).waitFor();
    tokiBound=true;
    await page.reload({waitUntil:'domcontentloaded'});
    await coupon.waitFor();
    const boundDirect=await painted(coupon);
    const nav=page.getByRole('navigation',{name:'Main navigation'});
    await nav.getByRole('link',{name:'Membership',exact:true}).waitFor();
    assert.equal(await nav.getByRole('link',{name:'Coupons',exact:true}).count(),0);
    await page.getByRole('link',{name:'View membership',exact:true}).waitFor();
    await page.getByText('Closed to new claims',{exact:true}).waitFor();
    await page.getByRole('cell',{name:'3 / 1',exact:true}).waitFor();
    assert.equal(await page.getByRole('link',{name:'Import from Shopify',exact:true}).count(),0);
    assert.ok(direct<1000 && boundDirect<1000,'Coupons display '+direct+' / '+boundDirect+' ms');
  } finally {await browser.close();}
});

test('Toki OAuth setup shows the same callback and saves the exact external redemption destination',async()=>{
  const browser=await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    for (const width of [840,1280,1920]) {
      const page=await browser.newPage({viewport:{width,height:900}});
      await installFixtureShell(page);
      page.setDefaultTimeout(3000);
      let destination='https://tea.example/rewards#redeem';
      await page.route('**/api/auth/me?*',route=>route.fulfill({json:{customer:{nickname:'My Store'},access:{canWriteConfig:true}}}));
      await page.route('**/api/admin/connections',route=>route.fulfill({json:{toki:{connected:true}}}));
      await page.route('**/api/admin/integration-status?**',route=>route.fulfill({json:{channel:'dtc',providers:{shopify:{status:'connected'},toki:{status:'connected'},klaviyo:{status:'disconnected'}}}}));
      await page.route('**/api/toki/settings',async route=>{
        if(route.request().method()==='POST') destination=route.request().postDataJSON().redemptionUrl;
        await route.fulfill({json:{connected:true,usesOAuth:true,redemptionUrl:destination,shop:'my-store.myshopify.com',
          callbackUrl:'https://brandhub.hommio.ai/api/toki/oauth/callback'}});
      });
      await page.goto(origin+'/brand/settings/integrations/toki?channel=dtc',{waitUntil:'domcontentloaded'});
      const field=page.getByLabel('Customer rewards page',{exact:true});
      assert.equal(await field.inputValue(),destination);
      const direct=await painted(field);
      const callback=page.getByLabel('OAuth callback URL',{exact:true});
      assert.equal(await callback.inputValue(),'https://brandhub.hommio.ai/api/toki/oauth/callback');
      await field.fill('https://tea.example/club?ref=home#offers');
      await page.getByRole('button',{name:'Save rewards page'}).click();
      await page.getByText('Rewards page saved.',{exact:true}).waitFor();
      await page.reload();
      assert.equal(await field.inputValue(),'https://tea.example/club?ref=home#offers');
      assert.equal(await page.getByLabel('Client Secret',{exact:true}).inputValue(),'');
      await page.goto(origin+'/brand/settings/integrations?channel=dtc');
      const nav=page.locator('a[href*="/brand/settings/integrations/toki"]').first();
      await recordClick(nav); await nav.click();
      assert.equal(await field.inputValue(),destination);
      const via=await elapsedSinceClick(page,field);
      console.log('Toki rewards page field '+width+'px: '+Math.round(direct)+' ms direct / '+Math.round(via)+' ms via integrations');
      assert.ok(direct<1000 && via<1000);
      await page.close();
    }
  } finally {await browser.close();}
});

test('merchant can open survey rewards without losing another earning rule draft',async()=>{
  const browser=await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    for(const [width,zoom,tokiConnected] of [[809,1,false],[1440,1,true],[1920,1,false],[1150,1.5,true]]){
      const context=await browser.newContext({viewport:{width,height:900}});
      try {
        await installFixtureShell(context);
        const page=await context.newPage();
        page.setDefaultTimeout(3500);
        await context.addInitScript(factor=>document.addEventListener('DOMContentLoaded',()=>document.documentElement.style.zoom=factor),zoom);
        let writes=0;
        await page.route('**/api/admin/points?**',route=>{
          if(route.request().method()!=='GET')++writes;
          if(new URL(route.request().url()).searchParams.get('scope')==='survey-rewards')return route.fulfill({json:{surveyRewards:[
            {id:'fixture-survey',title:'Weekly tea survey',phase:'Upcoming',editable:true,revision:1,points:7,maxPoints:14,tokiSync:'ready'},
          ]}});
          return route.fulfill({json:{channel:'dtc',available:true,balanceSource:tokiConnected?'toki':'hommio',tokiConnected,
          shopifyConnected:true,coupons:[],eventsToReview:1,actions:[
            {key:'open_card',label:'Open card',enabled:true,points:9,writable:true,tokiSync:'ready'},
            {key:'complete_survey',label:'Complete a survey',enabled:true,points:5,writable:false,tokiSync:'unsupported'},
          ]}});
        });
        await page.goto(origin+'/brand/resources/points?channel=dtc',{waitUntil:'domcontentloaded'});
        const field=page.getByRole('row').filter({hasText:'Open card'}).getByText('+9',{exact:true});
        await field.waitFor();
        const direct=await painted(field);
        if(tokiConnected){
          await page.getByText(/maximum points must be a multiple/i).waitFor();
          await page.getByText(/1 earning event needs review/i).waitFor();
        }
        const surveyRow=page.getByRole('row').filter({hasText:'Complete a survey'});
        const surveys=surveyRow.getByRole('button',{name:'Manage survey rewards',exact:true});
        assert.equal(await surveys.evaluate(control=>control.closest('td').cellIndex),2);
        assert.equal(await surveys.getAttribute('aria-expanded'),'false');
        assert.equal(await surveyRow.getByRole('spinbutton').count(),0);
        assert.equal(await surveyRow.getByRole('switch').count(),0);
        await page.getByRole('button',{name:'Edit rules',exact:true}).click();
        const rate=page.getByRole('spinbutton',{name:'Points for Open card',exact:true});
        await rate.fill('12');
        const pointsUrl=page.url();
        await surveys.press('Enter');
        const section=page.getByRole('table',{name:'Survey rewards',exact:true});
        const amount=section.getByRole('spinbutton',{name:'Points per submission for Weekly tea survey',exact:true});
        await amount.waitFor();
        assert.equal(await amount.inputValue(),'7');
        if(tokiConnected)await section.getByText('Synced with Toki',{exact:true}).waitFor();
        assert.equal(page.url(),pointsUrl);
        assert.equal(await rate.inputValue(),'12');
        assert.equal(await page.getByRole('button',{name:'Save changes',exact:true}).isEnabled(),true);
        assert.equal(await page.getByRole('dialog').count(),0);
        assert.equal(writes,0);
        await page.getByRole('button',{name:'Cancel',exact:true}).click();
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
        await page.getByRole('link',{name:'Products',exact:true}).click();
        const back=page.getByRole('link',{name:'Points',exact:true}).first();
        await recordClick(back);await back.click();
        await field.waitFor();
        const via=await elapsedSinceClick(page,field);
        assert.ok(direct>=0 && direct<1000 && via>=0 && via<1000,'Points display '+direct+' / '+via+' ms');
        console.log('Points '+width+'px '+zoom+'x: '+Math.round(direct)+'ms direct / '+Math.round(via)+'ms click');
      } finally {await context.close();}
    }
  } finally {await browser.close();}
});

test('Survey rewards can be entered directly for an unanswered active survey and saved without pausing',async()=>{
  const browser=await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    for(const [width,zoom,toki] of [[987,1,false],[1440,1,true],[1920,1,false],[1150,1.5,true]]){
      const page=await browser.newPage({viewport:{width,height:900}});
      page.setDefaultTimeout(3500);
      await installFixtureShell(page);
      await page.addInitScript(factor=>document.addEventListener('DOMContentLoaded',()=>document.documentElement.style.zoom=factor),zoom);
      const active={id:'unanswered',title:'Unanswered survey',phase:'Active',editable:true,revision:1,points:null,maxPoints:null};
      const locked={id:'answered',title:'Answered survey',phase:'Active',editable:false,points:8,maxPoints:null};
      const ended={id:'ended',title:'Ended survey',phase:'Ended',editable:false,points:null,maxPoints:null};
      const writes=[];
      let rejectSave=false;
      await page.route('**/api/admin/points?*',route=>{
        const payload=route.request().postDataJSON();
        if(payload){
          if(rejectSave)return route.fulfill({status:409,json:{error:'A survey is no longer editable. Refresh Points to see its current reward.'}});
          writes.push(payload);
          const change=payload.surveyRewards[0];
          Object.assign(active,{points:change.points,maxPoints:change.maxPoints,revision:active.revision+1});
          return route.fulfill({json:{surveyRewards:[active,locked,ended],updated:1}});
        }
        if(new URL(route.request().url()).searchParams.get('scope')==='survey-rewards')
          return route.fulfill({json:{surveyRewards:[active,locked,ended]}});
        return route.fulfill({json:{channel:'dtc',available:true,balanceSource:toki?'toki':'hommio',tokiConnected:toki,
          actions:[{key:'open_card',label:'Open card',enabled:true,points:5,writable:true},
            {key:'complete_survey',label:'Complete survey',enabled:true,writable:false}],coupons:[]}});
      });
      await page.goto(origin+'/brand/resources/points?channel=dtc');
      await page.getByRole('button',{name:'Manage survey rewards'}).click();
      const table=page.getByRole('table',{name:'Survey rewards'});
      const points=table.getByRole('spinbutton',{name:'Points per submission for Unanswered survey'});
      const cap=table.getByRole('spinbutton',{name:'Maximum points per magnet for Unanswered survey'});
      const save=page.getByRole('button',{name:'Save changes',exact:true});
      await points.waitFor();
      assert.equal(await table.getByRole('combobox').count(),0);
      assert.equal(await table.getByRole('row',{name:/Answered survey/}).getByRole('spinbutton').count(),0);
      await table.getByText(/submissions recorded/i).waitFor();
      await table.getByText(/survey has ended/i).waitFor();
      assert.equal(await cap.getAttribute('placeholder'),'No limit');
      assert.equal(await save.isEnabled(),false);
      await points.fill('10');
      await cap.fill('20');
      assert.equal(await save.isEnabled(),true);
      await save.click();
      await page.getByText('Survey rewards saved.',{exact:true}).waitFor();
      assert.deepEqual(writes[0],{action:toki?'publish-toki':'publish',actions:[],thresholds:[],
        surveyRewards:[{id:'unanswered',revision:1,points:10,maxPoints:20}]});
      assert.equal(await points.inputValue(),'10');
      await points.fill('14');
      await page.getByRole('button',{name:'Cancel',exact:true}).click();
      assert.equal(await points.inputValue(),'10');
      await points.fill('');
      assert.equal(await cap.inputValue(),'');
      await save.click();
      await page.getByText('Survey rewards saved.',{exact:true}).waitFor();
      assert.deepEqual(writes[1].surveyRewards,[{id:'unanswered',revision:2,points:null,maxPoints:null}]);
      assert.equal(await points.inputValue(),'');
      if(width===987){
        await points.fill('0');
        assert.equal(await save.isEnabled(),false);
        await points.fill('15');
        await page.getByRole('link',{name:'Unanswered survey',exact:true}).click();
        await page.getByRole('dialog',{name:'Unsaved changes'}).getByRole('button',{name:'Keep editing'}).click();
        assert.equal(await points.inputValue(),'15');
        rejectSave=true;
        await save.click();
        await page.getByRole('alert').filter({hasText:'A survey is no longer editable'}).waitFor();
        assert.equal(await points.inputValue(),'15');
        assert.equal(writes.length,2);
        await page.getByRole('button',{name:'Cancel',exact:true}).click();
        assert.equal(await points.inputValue(),'');
      }
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),true);
      await page.close();
    }
  }finally{await browser.close();}
});

test('Survey rewards show paused, pending, active and failed Toki states independently of points',async()=>{
  const browser=await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try{
    const page=await browser.newPage({viewport:{width:1100,height:900}});
    await installFixtureShell(page);
    await page.route('**/api/admin/points?*',route=>{
      if(new URL(route.request().url()).searchParams.get('scope')==='survey-rewards')return route.fulfill({json:{surveyRewards:[
        {id:'paused',title:'Paused verified',phase:'Paused',points:30,editable:true,tokiSync:'ready',tokiEnabled:false,tokiMapped:true},
        {id:'pausing',title:'Pause in progress',phase:'Paused',points:30,editable:true,tokiSync:'pending',tokiEnabled:false,tokiMapped:true},
        {id:'resume',title:'Active restoring',phase:'Active',points:30,editable:true,tokiSync:'pending',tokiEnabled:true,tokiMapped:true},
        {id:'active',title:'Active verified',phase:'Active',points:50,editable:false,tokiSync:'ready',tokiEnabled:true,tokiMapped:true},
        {id:'failed',title:'Pause failed',phase:'Paused',points:30,editable:false,tokiSync:'retry',tokiEnabled:false,tokiMapped:true},
      ]}});
      return route.fulfill({json:{channel:'dtc',available:true,balanceSource:'toki',tokiConnected:true,shopifyConnected:true,
        actions:[{key:'complete_survey',label:'Complete survey',enabled:true,writable:false}],coupons:[]}});
    });
    await page.goto(origin+'/brand/resources/points?channel=dtc');
    await page.getByRole('button',{name:'Manage survey rewards'}).click();
    const table=page.getByRole('table',{name:'Survey rewards'});
    for(const [title,status] of [['Paused verified','Rewards paused in Toki'],['Pause in progress','Pausing in Toki'],['Active restoring','Syncing active rewards with Toki'],['Active verified','Synced with Toki'],['Pause failed','Toki sync will retry']]){
      await table.getByRole('row',{name:new RegExp(title)}).getByText(status,{exact:true}).waitFor({timeout:2000});
    }
    assert.equal(await table.getByText('Synced with Toki',{exact:true}).count(),1);
  }finally{await browser.close();}
});

test('Points shows First magnet tap and retries loading earning rules',async()=>{
  const browser=await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    const page=await browser.newPage({viewport:{width:1259,height:886}});
    page.setDefaultTimeout(4500);
    await installFixtureShell(page);
    let fail=false;
    await page.route('**/api/admin/points?*',route=>route.fulfill(fail
      ?{status:503,json:{error:'Fixture database detail'}}
      :{json:{available:true,balanceSource:'hommio',shopifyConnected:true,actions:[
        {key:'first_nfc_tap',label:'First magnet tap',points:7,enabled:true,writable:true}],coupons:[]}}));
    const route='/brand/resources/points';
    const row=page.getByRole('row').filter({hasText:'First magnet tap'});
    const amount=row.getByText('+7',{exact:true});
    await page.goto(origin+route+'?channel=dtc',{waitUntil:'commit'});
    const direct=await painted(amount);
    await page.locator('#sidebar').getByRole('link',{name:'Products',exact:true}).click();
    const entry=page.locator('#sidebar').getByRole('link',{name:'Points',exact:true});
    await recordClick(entry);await entry.click();
    const switched=await elapsedSinceClick(page,amount);
    console.log('Saved first magnet tap rule: '+Math.round(direct)+' ms direct / '+Math.round(switched)+' ms sidebar');
    fail=true;
    await page.reload();
    await page.getByRole('alert').getByText('Couldn’t load points rules. Try again.',{exact:true}).waitFor();
    fail=false;
    await page.getByRole('button',{name:'Try again',exact:true}).click();
    await amount.waitFor();
  } finally {await browser.close();}
});

test('merchant sees revoked consent and can open reauthorization',async()=>{
  const browser=await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    const page=await browser.newPage();
    await installFixtureShell(page);
    await page.route('**/api/toki/settings',route=>route.fulfill({json:{connected:false,usesOAuth:true,needsReconnect:true,shop:'my-store.myshopify.com',redemptionUrl:'https://tea.example/rewards',callbackUrl:origin+'/api/toki/oauth/callback'}}));
    await page.route('**/api/admin/integration-status?*',route=>route.fulfill({json:{channel:'dtc',providers:{shopify:{status:'connected'},toki:{status:'refresh_required'}}}}));
    await page.goto(origin+'/brand/resources/membership?channel=dtc',{waitUntil:'domcontentloaded'});
    const membershipStatus=page.getByRole('link',{name:'Reconnect Toki',exact:true});
    const settingsStatus=page.getByText('Reconnect Toki to resume membership updates and points.',{exact:true});
    const directMembership=await painted(membershipStatus);
    const settings=membershipStatus;
    await recordClick(settings); await settings.click();
    const viaSettings=await elapsedSinceClick(page,settingsStatus);
    await page.reload({waitUntil:'domcontentloaded'});
    const directSettings=await painted(settingsStatus);
    const membership=page.getByRole('link',{name:'Membership',exact:true}).first();
    await recordClick(membership); await membership.click();
    const viaMembership=await elapsedSinceClick(page,membershipStatus);
    await settings.click();
    for(const [name,first,via] of [['Membership',directMembership,viaMembership],['Toki settings',directSettings,viaSettings]]){
      console.log(name+' reconnection visible (fixture): '+Math.round(first)+' ms direct / '+Math.round(via)+' ms via navigation');
      assert.ok(first<1000 && via<1000);
    }
    assert.equal(await page.getByLabel('Customer rewards page',{exact:true}).inputValue(),'https://tea.example/rewards');
    assert.equal(await page.getByRole('button',{name:'Reconnect Toki'}).isEnabled(),true);
  } finally {await browser.close();}
});

test('Toki settings restores a rejected store outcome and links to setup before authorization',async()=>{
  const browser=await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try{
    const page=await browser.newPage();
    await installFixtureShell(page);
    await page.route('**/api/toki/settings',route=>route.fulfill({json:{connected:false,shop:'my-store.myshopify.com',
      authorizationResult:'shop_mismatch',callbackUrl:origin+'/api/toki/oauth/callback'}}));
    await page.goto(origin+'/brand/settings/integrations/toki');
    const error=page.locator('[data-native-setting="toki"] [role="alert"]').getByText(/does not match the Shopify store/);
    await error.waitFor();
    assert.equal(await page.getByRole('link',{name:'Open Toki in Shopify',exact:true}).getAttribute('href'),
      'https://my-store.myshopify.com/admin/apps/toki-loyalty-rewards');
    assert.equal(await page.getByLabel('OAuth callback URL',{exact:true}).getAttribute('readonly'),'');
    assert.equal(await page.getByLabel('Customer rewards page',{exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Connect Toki',exact:true}).isEnabled(),true);
    await page.reload();
    await error.waitFor();
  }finally{await browser.close();}
});

test('Toki settings explains membership verification and the verified permissions before retrying',async()=>{
  const browser=await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try{
    for(const [width,zoom,connected] of [[809,1,false],[1280,1,true],[1920,1,false],[1150,1.5,true]]){
      const page=await browser.newPage({viewport:{width,height:900}});
      await installFixtureShell(page);
      await page.addInitScript(factor=>document.addEventListener('DOMContentLoaded',()=>document.documentElement.style.zoom=factor),zoom);
      await page.route('**/api/toki/settings',route=>route.fulfill({json:{connected,usesOAuth:true,shop:'my-store.myshopify.com',
        authorizationResult:connected?null:'membership_unavailable',callbackUrl:origin+'/api/toki/oauth/callback'}}));
      await page.route('**/api/admin/integration-status?*',route=>route.fulfill({json:{channel:'dtc',providers:{shopify:{status:'connected'},toki:{status:connected?'connected':'disconnected'}}}}));
      await page.goto(origin+'/brand/settings/integrations/toki'+(connected?'':'?toki_oauth=membership_unavailable'),{waitUntil:'commit'});
      const status=page.locator('[data-toki-connection-card] [data-integration-status]').getByText(connected?'Connected':'Not connected',{exact:true});
      const direct=await painted(status);
      assert.equal(await status.evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight),true,'connection status is in the first viewport');
      const guide=page.getByRole('region',{name:'Toki permissions',exact:true});
      await guide.getByText(/Merchant settings.*Read/).first().waitFor();
      const details=guide.locator('details');
      await details.locator('summary').click();
      assert.equal(await details.getAttribute('open'),'');
      assert.match(await details.innerText(),/Dashboard — Read was unchecked/);
      assert.match(await details.innerText(),/Billing settings/);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= document.documentElement.clientWidth+1),true);
      await details.locator('summary').click();
      const setup=page.getByRole('link',{name:'Open Toki in Shopify',exact:true});
      assert.equal(await setup.getAttribute('href'),'https://my-store.myshopify.com/admin/apps/toki-loyalty-rewards');
      if(!connected){
        const failure=page.locator('[data-setting-error]');
        await failure.getByText(/membership directory.*Merchant settings.*Save settings/s).waitFor();
        await page.reload({waitUntil:'commit'});
        await failure.getByText(/membership directory.*Merchant settings.*Save settings/s).waitFor();
      }
      await page.locator('main .page-head').getByRole('link',{name:'Integrations',exact:true}).click();
      const entry=page.getByRole('link',{name:'Loyalty Integration',exact:true});
      await recordClick(entry); await entry.click();
      const switched=await elapsedSinceClick(page,status);
      if(!connected)await page.locator('[data-setting-error]').getByText(/membership directory.*Merchant settings.*Save settings/s).waitFor();
      assert.ok(direct<1000 && switched<1000,`${width}px ${direct} / ${switched} ms`);
      console.log(`Toki permissions ${width}px ${zoom}x (${connected?'connected':'disconnected'} fixture): ${Math.round(direct)} / ${Math.round(switched)} ms direct / switch`);
      await page.close();
    }
  }finally{await browser.close();}
});

test('Points hides completed purchase while other Hommio rules can be published and turned off',async()=>{
  const browser=await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    const page=await browser.newPage({viewport:{width:1280,height:900}});
    await installFixtureShell(page);
    let enabled=false, points=null;
    const writes=[];
    await page.route('**/api/admin/points?**',async route=>{
      if(route.request().method()==='POST'){
        const body=route.request().postDataJSON();
        assert.equal(body.action,'publish');
        assert.deepEqual(body.actions.map(row=>row.key),['open_card']);
        enabled=body.actions[0].enabled;
        points=body.actions[0].points;
        writes.push(enabled);
        return route.fulfill({json:{updated:1}});
      }
      await route.fulfill({json:{channel:'dtc',available:true,balanceSource:'hommio',shopifyConnected:true,coupons:[],
        actions:[{key:'purchase_completed',label:'Completed purchase',enabled:true,points:60,writable:true},
          {key:'open_card',label:'Open card',enabled,points,writable:true,maxCompletionsPerDay:null}]}});
    });
    await page.goto(origin+'/brand/resources/points?channel=dtc',{waitUntil:'domcontentloaded'});
    const edit=page.getByRole('button',{name:'Edit rules',exact:true});
    const assertHidden=async()=>{
      assert.equal(await page.getByText('Completed purchase',{exact:true}).count(),0);
      assert.equal(await page.getByRole('heading',{name:'Conversion',exact:true}).count(),0);
      assert.equal(await page.getByLabel(/(Points for|Enable) Completed purchase/).count(),0);
    };
    await edit.waitFor();
    await assertHidden();
    await page.getByText(/Choose how customers earn points/).waitFor();
    await edit.click();
    const value=page.getByLabel('Points for Open card',{exact:true});
    const toggle=page.getByLabel('Enable Open card',{exact:true});
    await value.waitFor();
    await assertHidden();
    await toggle.check();
    await value.fill('20');
    assert.deepEqual(writes,[]);
    const save=async()=>{
      await page.getByRole('button',{name:'Save changes',exact:true}).click();
      await edit.waitFor();
    };
    await save();
    await edit.click();
    assert.equal(await value.inputValue(),'20');
    await toggle.uncheck();
    assert.ok(await value.isDisabled());
    await save();
    assert.deepEqual(writes,[true,false]);
    const openCard=page.getByRole('row').filter({hasText:'Open card'});
    await openCard.getByText('Inactive',{exact:true}).waitFor();
    for(const [width,zoom] of [[987,1],[1024,1],[1440,1],[1920,1],[920,1.5]]){
      await page.setViewportSize({width,height:860});
      await page.evaluate(factor=>{document.documentElement.style.zoom=String(factor);},zoom);
      await openCard.scrollIntoViewIfNeeded();
      assert.equal(await openCard.isVisible(),true);
      await assertHidden();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1),true);
    }
  } finally {
    await browser.close();
  }
});

test('Points hides completed purchase for Toki and retains other Conversion actions',async()=>{
  const browser=await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    const page=await browser.newPage();
    await installFixtureShell(page);
    await page.route('**/api/admin/points?*',route=>route.fulfill({json:{channel:'dtc',available:true,
      balanceSource:'toki',tokiConnected:true,shopifyConnected:true,actions:[
        {key:'purchase_completed',label:'Completed purchase',enabled:false,points:null,writable:false},
        {key:'purchase_cta_click',label:'Purchase button click',enabled:true,points:5,writable:true}
      ]}}));
    await page.goto(origin+'/brand/resources/points?channel=dtc');
    for(const editing of [false,true]){
      if(editing)await page.getByRole('button',{name:'Edit rules'}).click();
      await page.getByText('Purchase button click',{exact:true}).waitFor();
      assert.equal(await page.getByRole('heading',{name:'Conversion',exact:true}).count(),1);
      assert.equal(await page.getByText('Completed purchase',{exact:true}).count(),0);
    }
  }finally{await browser.close();}
});

test('detached Toki keeps Coupons and Shopify sync reachable without enabling new claims',async()=>{
  const browser=await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    for (const [width,zoom] of [[1280,1],[1440,1],[1920,1],[820,1],[1280,1.5]]) {
      const page=await browser.newPage({viewport:{width,height:900}});
      try {
        await installFixtureShell(page);
        page.setDefaultTimeout(3500);
        await page.addInitScript(factor=>document.addEventListener('DOMContentLoaded',()=>document.documentElement.style.zoom=factor),zoom);
        await page.route('**/api/admin/integration-status?**',route=>route.fulfill({json:{providers:{toki:{status:'disconnected'}}}}));
        await page.route('**/api/admin/points?**',route=>route.fulfill({json:{channel:'dtc',available:true,
          balanceSource:'toki',tokiConnected:false,shopifyConnected:true,actions:[
            {key:'open_card',label:'Open card',enabled:true,points:9,writable:false},
          ]}}));
        await page.route('**/api/admin/coupons?**',route=>route.fulfill({json:{channel:'dtc',source:'shopify',
          canWrite:true,tokiBound:false,shopifyClaimsClosed:true,shop:'tea.myshopify.com',
          coupons:[{id:'tea',title:'Tea coupon',externalId:'discount',source:'shopify',asins:[],
            unlocks:[],campaignStatus:'active',shopifyDisplay:{codes:['PREVIOUS']}}],
        }}));
        await page.route('**/api/admin/coupons/usage?**',route=>route.fulfill({json:{usage:{}}}));
        const calls=[];
        await page.route('**/api/admin/coupons/imports?**',route=>{
          const refresh=route.request().method()==='POST';
          if(refresh)calls.push(route.request().postDataJSON());
          return route.fulfill({json:{canWrite:true,shopifyBound:true,campaigns:[{
            id:'gid://shopify/DiscountCodeNode/42',title:'Tea offer',status:'active',imported:false,
            shopifyDisplay:{codes:[refresh?'UPDATED':'SAVED'],details:['20% off']},
          }]}});
        });
        const nav=page.getByRole('navigation',{name:'Main navigation'});
        const coupons=nav.getByRole('link',{name:'Coupons',exact:true});
        const cell=code=>page.getByRole('cell',{name:code,exact:true});
        const sync=page.getByRole('button',{name:'Sync coupons',exact:true});
        const checkFit=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),
          'Page overflow at '+width+' / '+zoom);
        await page.goto(origin+'/brand/resources/rewards?channel=dtc',{waitUntil:'domcontentloaded'});
        const direct=await painted(cell('PREVIOUS'));
        await coupons.waitFor();
        await page.getByText('Closed to new claims',{exact:true}).waitFor();
        const notice=await page.getByText(/Toki is disconnected/).innerText();
        assert.doesNotMatch(notice,/you can sync/i);
        await checkFit();
        await nav.getByRole('link',{name:'Points',exact:true}).click();
        await page.getByRole('link',{name:'Connect Toki',exact:true}).waitFor();
        assert.equal(await nav.getByRole('link',{name:'Membership',exact:true}).count(),0);
        assert.equal(await page.getByRole('tab',{name:/redemption/i}).count(),0);
        await recordClick(coupons);
        await coupons.click();
        const switched=await elapsedSinceClick(page,cell('PREVIOUS'));
        const link=page.getByRole('link',{name:'Import from Shopify',exact:true});
        await recordClick(link);
        await link.click();
        const importSwitch=await elapsedSinceClick(page,cell('UPDATED'));
        assert.deepEqual(calls,[{action:'refresh'}]);
        await sync.waitFor();
        await checkFit();
        await page.reload({waitUntil:'domcontentloaded'});
        await cell('PREVIOUS').waitFor();
        assert.equal(await page.getByRole('dialog',{name:'Import from Shopify'}).count(),0);
        assert.deepEqual(calls,[{action:'refresh'}]);
        await page.goto(origin+'/brand/resources/rewards/import/shopify?channel=dtc',{waitUntil:'domcontentloaded'});
        const importDirect=await painted(cell('SAVED'));
        assert.deepEqual(calls,[{action:'refresh'}]);
        await sync.click();
        await cell('UPDATED').waitFor();
        assert.deepEqual(calls,[{action:'refresh'},{action:'refresh'}]);
        const times=[direct,switched,importDirect,importSwitch].map(Math.round);
        console.log('Coupons and import, direct/switch (ms)',width,zoom,times);
        assert.ok(times.every(ms=>ms<1000));
      } finally {await page.close();}
    }
  } finally {await browser.close();}
});

test('integration health and earning sync distinguish local settings from Toki drift',async()=>{
  const browser=await chromium.launch({executablePath:process.env.HUB_CHROME_PATH,channel:process.env.HUB_CHROME_CHANNEL});
  try {
    const page=await browser.newPage();
    await installFixtureShell(page);
    page.setDefaultTimeout(3000);
    let syncedAt='2026-12-21T12:00:00Z';
    const providers={
      shopify:{status:'connected'},toki:{status:'connected',syncedAt},
      klaviyo:{status:'refresh_required',syncStatus:'authorization',syncedAt}
    };
    await page.route('**/api/admin/setup-status?**',route=>route.fulfill({json:{
      channel:'dtc',providers,canWrite:true,store:'connected',tasks:{loyalty:{configured:true}}
    }}));
    await page.route('**/api/admin/integration-status?**',route=>route.fulfill({json:{channel:'dtc',providers}}));
    await page.route('**/api/toki/settings',route=>{
      if(route.request().method()==='POST'){
        assert.deepEqual(route.request().postDataJSON(),{action:'sync-memberships'});
        syncedAt='2026-12-22T12:00:00Z';
        return route.fulfill({json:{count:3,syncedAt}});
      }
      return route.fulfill({json:{connected:true,usesOAuth:true,syncedAt,shop:'tea.myshopify.com',callbackUrl:origin+'/api/toki/oauth/callback'}});
    });
    await page.route('**/api/admin/points?**',route=>{
      const scope=new URL(route.request().url()).searchParams.get('scope');
      return route.fulfill({json:scope==='toki-sync'?{rules:{open_card:'drift'}}:{
        channel:'dtc',available:true,balanceSource:'toki',tokiConnected:true,shopifyConnected:true,
        actions:[{key:'open_card',label:'Open card',enabled:true,configured:true,points:15,writable:true,tokiSync:'ready'},
          {key:'monthly_nfc_goal',label:'Monthly goal',configured:false,enabled:false,points:null,writable:true}]
      }});
    });
    const go=path=>page.goto(origin+'/brand/'+path+'?channel=dtc',{waitUntil:'domcontentloaded'});
    const times={};
    await go('settings/integrations');
    await page.locator('[data-provider-card=klaviyo]').getByText('Needs attention',{exact:true}).waitFor();
    const time=page.locator('[data-provider-card=toki] [data-integration-sync]');
    await time.waitFor();
    assert.notEqual(await time.innerText(),'—');
    times.overviewDirect=await painted(time);
    const loyalty=page.getByRole('link',{name:'Loyalty Integration'});
    await recordClick(loyalty);
    await loyalty.click();
    const sync=page.getByRole('button',{name:'Sync membership levels'});
    await sync.waitFor();
    const displayed=page.locator('[data-toki-connection-card] [data-integration-sync]');
    times.tokiClick=await elapsedSinceClick(page,displayed);
    const before=await displayed.innerText();
    await page.getByText(/Regenerating it immediately invalidates the previous secret/).waitFor();
    await sync.click();
    await page.getByText('Membership levels synced: 3.',{exact:true}).waitFor();
    assert.notEqual(await displayed.innerText(),before);
    const saved=await displayed.innerText();
    await page.reload();
    await sync.waitFor();
    assert.equal(await displayed.innerText(),saved);
    times.tokiDirect=await painted(displayed);
    await go('resources/points');
    await page.getByRole('columnheader',{name:/Toki sync/}).waitFor();
    await page.getByText('Not configured',{exact:true}).first().waitFor();
    const points=page.getByRole('row').filter({hasText:'Open card'}).getByText('+15',{exact:true});
    times.pointsDirect=await painted(points);
    await page.getByRole('button',{name:'Check Toki sync'}).click();
    const row=page.getByRole('row').filter({hasText:'Open card'});
    await row.getByText('Out of sync',{exact:true}).waitFor();
    await row.getByText('Active',{exact:true}).waitFor();
    await row.getByText('+15',{exact:true}).waitFor();
    const integrations=page.getByRole('link',{name:'Integrations',exact:true}).first();
    await recordClick(integrations);await integrations.click();
    await page.locator('[data-provider-card=klaviyo]').getByText('Needs attention',{exact:true}).waitFor();
    times.overviewClick=await elapsedSinceClick(page,time);
    const back=page.getByRole('link',{name:'Points',exact:true}).first();
    await recordClick(back);await back.click();
    times.pointsClick=await elapsedSinceClick(page,points);
    console.log(times);
    assert.ok(Object.values(times).every(ms=>ms>0&&ms<1000));
    for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1280,1.5]]){
      await page.evaluate(zoom=>document.body.style.zoom=zoom,zoom);
      await page.setViewportSize({width,height:900});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    await page.route('**/api/brand-config?**',route=>route.fulfill({json:{klaviyo:{
      hasOAuthToken:true,oauthAppConfigured:true,segmentDirectory:{status:'authorization',syncedAt}
    }}}));
    await page.route('**/api/klaviyo/oauth/start',route=>route.fulfill({json:{authorizeUrl:'https://www.klaviyo.com/oauth/authorize?state=test'}}));
    await page.route('https://www.klaviyo.com/**',route=>route.fulfill({body:'Test authorization'}));
    await go('settings/integrations/klaviyo');
    await page.getByRole('button',{name:'Reconnect Klaviyo',exact:true}).click();
    await page.waitForURL('https://www.klaviyo.com/oauth/authorize?state=test');
  } finally {await browser.close();}
});

async function releasePage(browser) {
  const page=await browser.newPage();
  page.setDefaultTimeout(4500);
  await installFixtureShell(page);
  await page.route('**/api/auth/me?*',route=>route.fulfill({json:{customer:{nickname:'QA brand'},authUser:{email:'qa@example.test'},access:{canWriteConfig:true,role:'Admin'}}}));
  await page.route('**/api/admin/{setup-status,integration-status}?**',route=>route.fulfill({json:{channel:'dtc',canWrite:true,store:'connected',tasks:{loyalty:{configured:true}},providers:{shopify:{status:'connected'},toki:{status:'connected'},klaviyo:{status:'connected',syncStatus:'ready'}}}}));
  return page;
}
async function desktopSizes(page,field){
  for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1440,1.5]]){
    await page.setViewportSize({width,height:900});
    await page.evaluate(z=>document.documentElement.style.zoom=z,zoom);
    await field.scrollIntoViewIfNeeded();
    assert.ok(await field.isVisible());
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),String(width));
  }
}

test('live segment refresh follows the worker without a second POST',async()=>{
  const browser=await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try{
    const page=await releasePage(browser);
    let starts=0;
    await page.route('**/api/brand-config?**',route=>route.fulfill({json:{klaviyo:{
      hasOAuthToken:true,oauthAppConfigured:true,scopes:['accounts:read','segments:read','profiles:read','events:read','profiles:write','events:write','templates:read','campaigns:read'],
      segmentDirectory:{status:'ready',count:starts?18:17,syncedAt:'2026-12-22T09:35:03Z'}
    }}}));
    await page.route('**/api/klaviyo/segments/sync',route=>{
      starts++;
      return route.fulfill({json:{segmentDirectory:{status:'running',count:17}}});
    });
    await page.goto(origin+'/brand/settings/integrations/klaviyo?channel=dtc',{waitUntil:'domcontentloaded'});
    const saved=page.getByText(/17 segments synced/);
    await saved.waitFor();
    const cold=await painted(saved);
    await page.getByLabel('Main navigation').getByRole('link',{name:'Integrations',exact:true}).click();
    await page.getByRole('button',{name:'Actions for Klaviyo'}).click();
    const link=page.getByRole('link',{name:'Klaviyo settings'});
    await recordClick(link);
    await link.click();
    await saved.waitFor();
    const switched=await elapsedSinceClick(page,saved);
    console.log('Klaviyo segment count ms',cold,switched);
    const sync=page.getByRole('button',{name:'Sync now'});
    await desktopSizes(page,sync);
    await sync.click();
    await page.getByText(/Syncing segments/).waitFor();
    await page.getByText(/18 segments synced/).waitFor();
    assert.equal(starts,1);
    assert.ok(cold<1000&&switched<1000);
  }finally{await browser.close();}
});

test('live activity comparison awaits store data before reporting no configuration',async()=>{
  const browser=await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  const release=Promise.withResolvers();
  try{
    const page=await releasePage(browser);
    const label='Tap at least 4 times per month';
    await page.route('**/api/admin/points?**',async route=>{
      if(new URL(route.request().url()).searchParams.get('scope')==='toki-activities'){
        await release.promise;
        return route.fulfill({json:{activities:[{name:label,limit:'perMonth',points:15}]}});
      }
      return route.fulfill({json:{channel:'dtc',available:true,tokiConnected:true,balanceSource:'toki',shopifyConnected:true,
        actions:[{key:'monthly_nfc_goal',label,configured:false,enabled:false,points:null,writable:true}]}});
    });
    await page.goto(origin+'/brand/resources/points?channel=dtc',{waitUntil:'domcontentloaded'});
    const row=page.getByRole('row').filter({hasText:label});
    await row.waitFor();
    assert.match(await row.innerText(),/Checking Toki/);
    release.resolve();
    const amount=row.getByText('+15 pts',{exact:true});
    await amount.waitFor();
    const cold=await painted(amount);
    await page.getByLabel('Main navigation').getByRole('link',{name:'Integrations',exact:true}).click();
    const link=page.getByRole('link',{name:'Points',exact:true});
    await recordClick(link);
    await link.click();
    await amount.waitFor();
    const switched=await elapsedSinceClick(page,amount);
    console.log('Toki monthly 15 pts ms',cold,switched);
    await desktopSizes(page,amount);
    assert.ok(cold<1000&&switched<1000);
  }finally{release.resolve();await browser.close();}
});

test('Toki OAuth return rechecks stale confirmation without a page reload or a second authorization',async()=>{
  const browser=await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    const page=await browser.newPage({viewport:{width:809,height:900}});
    await installFixtureShell(page);
    page.setDefaultTimeout(3000);
    const path='/brand/settings/integrations/toki';
    let reads=0,documents=0,writes=0,mode='stale';
    page.on('request',request=>{
      if(request.resourceType()==='document')documents++;
      if(request.url().includes('/api/toki/')&&request.method()!=='GET')writes++;
    });
    await page.route('**/api/admin/integration-status?**',route=>route.fulfill({json:{channel:'dtc',providers:{}}}));
    await page.route('**/api/toki/settings',route=>{
      reads++;
      if(mode==='temporary'&&reads===1)return route.fulfill({status:503,json:{}});
      const connected=mode==='immediate'||(['stale','temporary'].includes(mode)&&reads>1);
      return route.fulfill({json:{connected,usesOAuth:connected,shop:'tea.myshopify.com',
        syncedAt:connected?'2026-12-21T12:00:00Z':null,callbackUrl:origin+'/api/toki/oauth/callback'}});
    });
    const go=async(result,scenario)=>{
      mode=scenario;reads=documents=0;
      await page.goto(origin+path+(result?'?toki_oauth='+result:''),{waitUntil:'domcontentloaded'});
    };
    const card=page.locator('[data-toki-connection-card]');
    const badge=card.locator('[data-integration-status]');
    for(const scenario of ['stale','temporary','immediate']){
      await go('success',scenario);
      if(scenario==='stale'){
        await card.getByText('Confirming your Toki connection…').waitFor();
        assert.equal(await badge.innerText(),'Checking…');
      }
      await badge.getByText('Connected',{exact:true}).waitFor();
      const elapsed=Math.round(await painted(badge));
      console.log('OAuth return',scenario,elapsed+'ms');
      assert.ok(elapsed<1000);
      assert.equal(documents,1);
      assert.equal(reads,scenario==='immediate'?1:2);
      await card.getByRole('button',{name:'Sync membership levels'}).waitFor();
      assert.notEqual(await card.locator('[data-integration-sync]').innerText(),'—');
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }
    await page.setViewportSize({width:1280,height:900});
    await page.evaluate(()=>document.body.style.zoom=1.5);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await card.getByRole('button',{name:'Sync membership levels'}).scrollIntoViewIfNeeded();
    await go('success','unconfirmed');
    await card.getByText('Confirming your Toki connection…').waitFor();
    await page.evaluate(()=>window.Hub.go('/brand/settings/integrations'));
    await card.waitFor({state:'detached'});
    await page.waitForTimeout(400);
    assert.equal(reads,1);
    await go('success','unconfirmed');
    await badge.getByText('Not connected',{exact:true}).waitFor({timeout:5500});
    assert.ok(reads>1&&reads<=6);
    assert.equal(documents,1);
    assert.equal(await card.getByRole('button',{name:'Sync membership levels'}).count(),0);
    for(const result of ['denied','']){
      await go(result,'unconfirmed');
      await badge.getByText('Not connected',{exact:true}).waitFor();
      if(result)await card.getByText(/Authorization was declined/).waitFor();
      assert.equal(reads,1);
    }
    assert.equal(writes,0);
  } finally {await browser.close();}
});

async function feedbackWorkspace(run) {
  const browser=await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL});
  try {
    const page=await browser.newPage({viewport:{width:1280,height:850}});
    page.setDefaultTimeout(3000);
    await installFixtureShell(page);
    const shop='tea.myshopify.com';
    const providers={shopify:{status:'connected',shop},toki:{status:'connected'},klaviyo:{status:'connected'}};
    const errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    await page.route('**/api/**',r=>r.request().url().includes('/api/auth/me')?r.fallback():r.fulfill({json:{}}));
    await page.route('**/api/admin/{setup-status,integration-status}?**',r=>r.fulfill({json:{
      channel:'dtc',providers,canWrite:true,store:'connected',tasks:{loyalty:{configured:true}},
      membershipLevels:['Bronze','Silver','Gold'].map(name=>({name,benefits:['Free tea']}))
    }}));
    await page.route('**/api/brand-config?**',r=>r.fulfill({json:{shopify:{hasAccessToken:true,status:'active',shopDomain:shop}}}));
    await page.route('**/api/toki/settings',r=>r.fulfill({json:{connected:true,usesOAuth:true,shop,callbackUrl:origin+'/api/toki/oauth/callback'}}));
    const times={};
    const direct=async(path,field,key)=>{
      await page.goto(origin+'/brand/'+path+(path.includes('?')?'&':'?')+'channel=dtc',{waitUntil:'domcontentloaded'});
      times[key+'Direct']=await painted(field);
    };
    const click=async(link,field,key)=>{
      await recordClick(link);await link.click();
      times[key+'Click']=await elapsedSinceClick(page,field);
    };
    const layout=async()=>{
      for(const [width,zoom] of [[809,1],[1280,1],[1440,1],[1920,1],[1280,1.5]]){
        await page.setViewportSize({width,height:864});
        await page.evaluate(z=>document.documentElement.style.zoom=z,zoom);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),page.url()+' '+width+' '+zoom);
      }
      await page.evaluate(()=>document.documentElement.style.zoom=1);
    };
    const role=(name,type='button')=>page.getByRole(type,{name,exact:true}).first();
    await run({page,direct,click,layout,role,shop});
    console.log(times);
    assert.deepEqual(errors,[]);
    assert.ok(Object.values(times).every(t=>t>0&&t<1000));
  }finally{await browser.close();}
}

test('01 Shopify import confirms progress, retries in place and shows the same saved result across settings',()=>feedbackWorkspace(async({page,role,shop,direct,click,layout})=>{
  const products=Array.from({length:10},(_,i)=>({id:'tea-'+i,title:'Tea blend '+i,channel:'dtc',status:'active',tags:[]}));
  let notice=null,imports=0;
  const gate=Promise.withResolvers();
  await page.route('**/api/admin/products?*',async r=>{
    const data=r.request().postDataJSON();
    if(!data)return r.fulfill({json:{channel:'dtc',products:notice?products:products.slice(0,1),dailySyncNotice:notice}});
    if(data.action==='source')return r.fulfill({json:{shop:'Tea',shopDomain:shop}});
    if(data.action==='preview')return r.fulfill({json:{revision:'v1',products}});
    assert.equal(data.action,'import');
    assert.equal(data.productIds.length,10);
    if(++imports===1){
      await gate.promise;
      return r.fulfill({status:503,json:{error:'Store unavailable. Try again.'}});
    }
    notice={added:9,updated:1,removed:0,finishedAt:'2026-12-22T16:24:00Z'};
    return r.fulfill({json:{count:10,...notice}});
  });
  const product=page.getByText('Tea blend 0',{exact:true}).first();
  await direct('resources/products',product,'products');
  await role('Sync products').click();await role('Start sync').click();
  const confirm=role('Confirm import');
  await confirm.click();
  try{assert.ok(await role('Importing…').isDisabled());}finally{gate.resolve();}
  await page.getByText('Store unavailable. Try again.').waitFor();
  assert.equal(await page.locator('input[data-shopify-product]:checked').count(),10);
  await confirm.click();
  await page.locator('#feedback.visible').filter({hasText:'9 products added'}).waitFor();
  await role('Tea blend 9').waitFor();
  const summary=page.locator('[data-product-sync-notice]');
  await summary.filter({hasText:'9 added · 1 updated'}).waitFor();
  const stamp=await summary.locator('time').innerText();
  await layout();
  const overview=page.locator('[data-provider-card=shopify]').getByText(stamp,{exact:true});
  await click(role('Integrations','link'),overview,'integrations');
  await direct('settings/integrations',overview,'integrations');
  await layout();
  const detail=page.locator('[data-native-setting=shopify]').getByText(stamp,{exact:true});
  await page.locator('[data-provider-card=shopify] [data-do=shell-actions]').click();
  await click(page.locator('[data-provider-card=shopify] a').first(),detail,'shopify');
  await direct('settings/integrations/shopify',detail,'shopify');
  await layout();
  await click(role('Products','link'),product,'products');
  await page.reload();
  await summary.getByText(stamp,{exact:true}).waitFor();
  assert.equal(imports,2);
}));

function withRules(run){
  return feedbackWorkspace(async ctx=>{
    const {page,direct}=ctx;
    const label='Tap at least 4 times per month';
    let state='unlinked';
    const writes=[];
    await page.route('**/api/admin/points?**',async r=>{
      if(r.request().method()!=='GET')writes.push(r.request().method());
      const scope=new URL(r.request().url()).searchParams.get('scope');
      if(scope==='toki-activities')return r.fulfill({json:{activities:state==='partial'?null:state==='ready'?[]:[{name:label,points:15,limit:'perMonth'}]}});
      if(scope==='toki-sync'){
        if(state==='error')return r.fulfill({status:503,json:{}});
        return r.fulfill({json:state==='reconnect'?{reconnect:true}:{rules:{open_card:state==='drift'?'drift':'ready'}}});
      }
      return r.fulfill({json:{channel:'dtc',available:true,balanceSource:'toki',tokiConnected:true,shopifyConnected:true,
        actions:[{key:'open_card',label:'Open card',enabled:true,configured:true,points:7,writable:true,tokiSync:'ready'},
          {key:'monthly_nfc_goal',label,configured:false,enabled:false,points:null,writable:true}]}});
    });
    const value=page.getByText('+7',{exact:true}).first();
    await direct('resources/points',value,'points');
    await page.getByText('Active in Toki',{exact:true}).waitFor();
    await run({...ctx,value,set:s=>state=s});
    assert.deepEqual(writes,[]);
  });
}

test('02 unlinked Toki activity has an inline reason and read-only review',()=>withRules(async({page,role,layout,click,value})=>{
  const row=page.getByRole('row').filter({hasText:'Active in Toki'});
  await row.getByText(/same name and frequency/i).waitFor();
  await page.setViewportSize({width:809,height:780});
  assert.ok(await role('Review activity').evaluate(el=>el.getBoundingClientRect().right<=el.closest('td').getBoundingClientRect().right));
  assert.ok(await role('Review activity').evaluate(el=>el.getBoundingClientRect().right<=el.closest('.table-scroll').getBoundingClientRect().right));
  await layout();
  await role('Review activity').click();
  const modal=page.getByRole('dialog');
  for(const text of ['+15 pts','Once per month','Managed by Toki'])await modal.getByText(text,{exact:true}).waitFor();
  await click(role('Open Toki settings','link'),role('Reconnect Toki'),'toki');
  await click(role('Points','link'),value,'points');
}));

test('03 Toki checks report progress, unlinked, drift, partial, failure, success and reconnect without writes',()=>withRules(async({page,role,set,layout})=>{
  const check=role('Check Toki sync'), toast=page.locator('#feedback.visible');
  const gate=Promise.withResolvers();
  await page.route('**/api/admin/points?**scope=toki-sync',async r=>{await gate.promise;await r.fallback();},{times:1});
  await check.click();
  try{assert.ok(await role('Checking…').isDisabled());}finally{gate.resolve();}
  await toast.filter({hasText:'1 not linked'}).waitFor();
  const result=page.locator('[data-toki-check-result]');
  await result.filter({hasText:/Last checked.*1 synced.*1 not linked/}).waitFor();
  await layout();
  await role('Review issues').click();
  assert.match(await page.locator(':focus').innerText(),/Not linked/);
  for(const [state,message] of [['drift','1 out of sync'],['partial','Could not check store activities'],['error','Could not check Toki sync'],['ready','All linked rules are in sync'],['reconnect','Reconnect Toki']]){
    set(state);await check.click();
    await toast.filter({hasText:message}).waitFor();
    await result.filter({hasText:message}).waitFor();
  }
}));

test('04 Toki callback and Membership expose previous Shopify coupons with original terms and no new claims',()=>feedbackWorkspace(async({page,role,direct,click,layout})=>{
  const coupon={id:'legacy',title:'Welcome',externalId:'WELCOME',source:'shopify',asins:[],unlocks:[],
    enabled:false,shopifyLinked:true,campaignStatus:'active',shopifyDisplay:{codes:['WELCOME'],details:['10% off']}};
  await page.route('**/api/admin/coupons?*',r=>r.fulfill({json:{source:'shopify',tokiBound:true,canWrite:false,coupons:[coupon,
    {...coupon,id:'archived',archivedAt:'2026-12-01T00:00:00Z',shopifyDisplay:{codes:['OLD10']}}]}}));
  await page.route('**/api/admin/coupons/usage?*',r=>r.fulfill({json:{usage:{legacy:{issued:3,used:1}}}}));
  await direct('settings/integrations/toki?toki_oauth=success',role('Reconnect Toki'),'toki');
  const link=role('View coupon history','link');
  await page.getByText(/original terms/).waitFor();
  await link.waitFor();
  await page.getByText(/3 membership levels synced/i).waitFor();
  await page.setViewportSize({width:809,height:780});
  assert.equal((await link.boundingBox()).y,(await role('View membership levels','link').boundingBox()).y);
  assert.ok((await link.boundingBox()).y<(await page.locator('.in-toki-credentials').boundingBox()).y);
  await layout();
  const tier=page.getByText('Gold',{exact:true}).first();
  await click(role('View membership levels','link'),tier,'membership');
  await direct('resources/membership',tier,'membership');
  await layout();
  const code=page.getByRole('cell',{name:'WELCOME',exact:true});
  await click(link,code,'history');
  await direct('resources/rewards',code,'history');
  await page.getByText('Closed to new claims').waitFor();
  await page.getByText('3 / 1',{exact:true}).waitFor();
  assert.equal(await role('Import from Shopify','link').count(),0);
  await role('Archived (1)').click();
  await page.getByRole('cell',{name:'OLD10',exact:true}).waitFor();
  assert.equal(await role('Restore').count(),0);
  await role('Back to current coupons').click();await code.waitFor();
  await layout();
}));
