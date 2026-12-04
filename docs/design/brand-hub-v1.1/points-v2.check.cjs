const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFile} = require('node:fs/promises');
const {join} = require('node:path');
const {chromium} = require('playwright');

const origin = process.env.HUB_RESOURCE_ORIGIN || 'http://127.0.0.1:4178';
const root = '/brand/resources/';
const button = (scope,name) => scope.getByRole('button',{name,exact:true});
const dialog = page => page.getByRole('dialog');

test('Hosted Points shows saved rules and stages only writable coupon thresholds for review', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1259, height: 886 } });
    const html=(await readFile(join(__dirname,'index.html'),'utf8')).replace('<head>','<head><base href="/brand-ui-assets/">');
    await page.route('**/brand/resources/points?*',route=>route.fulfill({contentType:'text/html',body:html}));
    let canWriteConfig=true;
    let points=25, writes=0, finishAttempt;
    const firstAttempt=new Promise(resolve=>{finishAttempt=resolve;});
    await page.route('**/api/auth/me?*', route=>route.fulfill({json:{customer:{nickname:'Test brand'},access:{canWriteConfig}}}));
    await page.route('**/api/admin/points?*', async route => {
      if(route.request().method()==='POST'){
        assert.deepEqual(route.request().postDataJSON(),{action:'publish-thresholds',thresholds:[{id:'coupon-1',expected:25,points:30}]});
        if(++writes===1){
          await firstAttempt;
          return route.fulfill({status:503,json:{error:'Could not publish coupon thresholds.'}});
        }
        points=30;
        return route.fulfill({json:{updated:1}});
      }
      return route.fulfill({ json: {
        balanceSource: 'hommio', actions: [{key:'open_card',label:'Tap a card',points:8,enabled:true}], coupons: [{ id: 'coupon-1', title: 'Existing coupon', enabled: true,
          unlocks: [{ conditionKey: 'points', audience: 'everyone', points, writable: true }] }],
      } });
    });
    await page.goto('http://127.0.0.1:4180' + root + 'points?channel=dtc');
    await page.getByRole('tab',{name:'Coupon Redemption Rules',exact:true}).click();
    const section = page.locator('#points-coupons');
    const row = section.getByRole('row').filter({ hasText: 'Existing coupon' });
    await row.getByText('25 pts', { exact: true }).waitFor({ timeout: 5000 });
    assert.equal(await button(section, 'Add Coupon Reward').count(), 0);
    assert.equal(await page.locator('main .points-section input').count(), 0);
    assert.equal(await page.locator('main .points-save-bar').isVisible(), false);
    await button(row, 'Edit Existing coupon').press('Enter');
    const required = dialog(page).getByLabel('Required Points', { exact: true });
    assert.equal(await required.inputValue(), '25');
    assert.equal(await dialog(page).getByRole('checkbox',{name:'Active',exact:true}).count(),0);
    assert.equal(await button(dialog(page),'Apply').isDisabled(),true);
    await required.fill('30');
    await button(dialog(page), 'Apply').click();
    await row.getByText('30 pts', { exact: true }).waitFor();
    await row.getByText('Pending publication',{exact:true}).waitFor();
    await button(page,'Review changes').click();
    await dialog(page).getByText('Existing coupon',{exact:true}).waitFor();
    await dialog(page).getByText('25 pts → 30 pts',{exact:true}).waitFor();
    const publish=button(dialog(page),'Publish changes');
    await publish.click();
    const busy=button(dialog(page),'Publishing…');
    await busy.waitFor();
    assert.equal(await busy.isDisabled(),true);
    assert.equal(await button(dialog(page),'Cancel').isDisabled(),true);
    await page.keyboard.press('Escape');
    assert.equal(await dialog(page).isVisible(),true);
    finishAttempt();
    await dialog(page).getByRole('alert').getByText('Could not publish coupon thresholds.').waitFor();
    await button(dialog(page),'Cancel').click();
    await button(page, 'Discard').click();
    await row.getByText('25 pts', { exact: true }).waitFor();
    assert.equal(await page.locator('main .points-save-bar').isVisible(), false);
    await button(row,'Edit Existing coupon').click();
    await required.fill('30');
    await button(dialog(page),'Apply').click();
    await button(page,'Review changes').click();
    await publish.click();
    await row.getByText('Pending publication',{exact:true}).waitFor({state:'hidden'});
    await row.getByText('30 pts',{exact:true}).waitFor();
    assert.equal(await row.getByText('Pending publication',{exact:true}).count(),0);
    canWriteConfig=false;
    await page.reload();
    await row.getByText('30 pts',{exact:true}).waitFor();
    assert.equal(await button(row,'Edit Existing coupon').count(),0);
  } finally {
    await browser.close();
  }
});

async function withPage(run, width=1440) {
  const browser=await chromium.launch();
  try {
    const page=await browser.newPage({viewport:{width,height:900}});
    page.setDefaultTimeout(2400);
    await page.goto(origin+root+'points');
    await run(page);
  } finally {
    await browser.close();
  }
}

async function publish(page) {
  await button(page,'Save Changes').click();
  await dialog(page).getByText('All eligible households in this brand’s DTC channel.').waitFor();
  await dialog(page).getByText('Effective immediately in this preview workspace.').waitFor();
  await button(dialog(page),'Publish changes').click();
  await page.getByRole('status').getByText('Published',{exact:true}).waitFor();
}

test('Points V2 presents three sections, action groups, distinct daily limits, and a unified draft',async()=>{
  await withPage(async page=>{
    assert.deepEqual(await page.locator('main h2').allTextContents(),[
      'Points Program','Points Earning Rules','Coupon Unlock Rules'
    ]);
    assert.equal(await button(page,'Preview Consumer Experience').count(),0);
    assert.equal(await page.locator('#points-preview-section,[data-preview-reward]').count(),0);
    const groups=page.locator('[data-points-group]');
    assert.deepEqual(await groups.locator('h3').allTextContents(),['General Actions','Conversion','Utility','Belonging']);
    await groups.last().getByText('No supported actions in this dimension.').waitFor();
    await groups.nth(1).getByText('Claim coupon',{exact:true}).waitFor();
    assert.equal(await page.getByText('Toki disconnected',{exact:true}).count(),0);

    const points=page.getByLabel('Points for Tap a card',{exact:true});
    const completions=page.getByLabel('Max Completions per Day for Tap a card',{exact:true});
    assert.equal(await completions.inputValue(),'');
    await points.fill('11');
    await completions.fill('1');
    await button(page,'Save Changes').click();
    await page.getByRole('alert').getByText(/daily points cap/i).waitFor();
    await points.fill('7');
    await button(page,'Save Changes').click();
    await button(dialog(page),'Cancel').click();
    await page.getByRole('status').getByText('Unsaved changes',{exact:true}).waitFor();
    await publish(page);
    await page.reload();
    assert.equal(await completions.inputValue(),'1');
    await points.fill('6');
    await button(page,'Discard').click();
    assert.equal(await points.inputValue(),'7');
    assert.equal(await page.evaluate(()=>Hub.resources('points').find(r=>r.id==='PTS-002').limit),10);
  },1024);
});

test('Inline edits preserve saved survey eligibility, overrides and survey content',async()=>{
  await withPage(async page=>{
    await page.evaluate(()=>{
      const saved=Hub.resources('surveys');
      const dates={startsAt:'2020-01-01T00:00',endsAt:'2090-01-01T00:00'};
      Hub.set('resource-surveys',[{...saved[0],...dates,points:12,maxPoints:36,repeatDays:7},
        saved[1],{...saved[0],...dates,id:'SUR-SEASON',name:'Seasonal roast',status:'Active'}]);
      Hub.set('points-settings',{'survey-earning':{scope:'selected',surveyIds:['SUR-SEASON'],overrides:{'SUR-001':12,'SUR-SEASON':14}}});
    });
    await page.reload();
    const surveyRate=page.getByLabel('Points for Complete a survey',{exact:true});
    await page.getByText('1 active survey selected',{exact:true}).waitFor();
    await surveyRate.fill('18');
    await publish(page);await page.reload();
    assert.equal(await surveyRate.inputValue(),'18');
    const stored=await page.evaluate(()=>Hub.get('points-settings',{})['survey-earning']);
    assert.deepEqual(stored,{scope:'selected',surveyIds:['SUR-SEASON'],overrides:{'SUR-001':12,'SUR-SEASON':14}});
    await page.goto(origin+root+'surveys/SUR-001');
    await page.getByText('How do you usually brew coffee?',{exact:true}).waitFor();
    await page.getByText('After 7 days',{exact:true}).waitFor();
    await page.getByText('Outside the earning scope',{exact:true}).waitFor();
    await page.getByRole('link',{name:'Manage in Points',exact:true}).click();
    await surveyRate.waitFor();
    assert.equal(await page.evaluate(()=>Hub.resources('surveys')[0].points),12);
  });
});

test('Coupon drawers link existing coupons, prevent duplicate thresholds, and preserve the other unlock rules',async()=>{
  await withPage(async page=>{
    await page.evaluate(()=>{
      const [first,second]=Hub.resources('rewards');
      Hub.set('resource-rewards',[{...first,expires:'2090-12-31'},{...second,expires:'2090-12-31'},
        {...second,id:'COUPON-AVAILABLE',name:'Coffee Club Welcome',code:'WELCOME',condition:'First tap',expires:'2090-12-31'},
        {...second,id:'COUPON-EXPIRED',name:'Winter trial',code:'WINTER',condition:'First tap',expires:'2020-01-01'}]);
    });
    await page.reload();
    await button(page,'Add Coupon Reward').click();
    const search=dialog(page).getByRole('searchbox',{name:'Search imported coupons'});
    await search.fill('Winter');
    await dialog(page).getByText('Expired',{exact:true}).waitFor();
    assert.equal(await dialog(page).getByRole('radio',{name:'Winter trial',exact:true}).isDisabled(),true);
    await search.fill('Morning ritual');
    assert.equal(await dialog(page).getByRole('radio',{name:'Morning ritual · 10% off',exact:true}).isDisabled(),true);
    await search.fill('Coffee Club');
    await dialog(page).getByRole('radio',{name:'Coffee Club Welcome',exact:true}).check();
    await dialog(page).getByLabel('Required Points',{exact:true}).fill('-1');
    await button(dialog(page),'Add Reward').click();
    await dialog(page).getByRole('alert').getByText(/non-negative whole number/i).waitFor();
    await dialog(page).getByLabel('Required Points',{exact:true}).fill('200');
    await button(dialog(page),'Add Reward').click();
    await page.getByText('200 pts',{exact:true}).first().waitFor();
    assert.equal(await page.locator('[data-coupon-rule]').count(),3);
    await publish(page);
    await page.reload();
    await button(page,'Edit Coffee Club Welcome').click();
    await dialog(page).getByRole('checkbox',{name:'Active'}).uncheck();
    await button(dialog(page),'Apply').click();
    await publish(page);
    await page.reload();
    const rule=page.locator('[data-coupon-rule]').filter({hasText:'Coffee Club Welcome'});
    await rule.getByText('Inactive',{exact:true}).waitFor();
    await page.goto(origin+root+'rewards?detail=COUPON-AVAILABLE');
    await dialog(page).getByText('200 points · Inactive',{exact:true}).waitFor();
    assert.equal(await dialog(page).getByLabel('Points for everyone').count(),0);
  });
});

test('Integrated Loyalty reuses authorization, isolates rule authority, and reports lost connections',async()=>{
  await withPage(async page=>{
    await page.getByRole('radio',{name:'Integrated Loyalty',exact:true}).check();
    await page.getByText('Toki disconnected',{exact:true}).waitFor();
    assert.equal(await page.locator('#points-preview-section').count(),0);
    await button(page,'Save Changes').click();
    await page.getByRole('alert').getByText(/connect toki/i).waitFor();
    await page.getByRole('link',{name:'Connect Toki',exact:true}).click();
    const toki=page.getByRole('article').filter({has:page.getByRole('heading',{name:'Toki / Loyalty',exact:true})});
    await button(toki,'Connect').click();
    await button(dialog(page),'Connect').click();
    await page.getByText('Toki connected',{exact:true}).waitFor();
    await page.getByText('Households are matched when they sign in to Shopify.',{exact:true}).waitFor();
    assert.equal(await page.getByLabel('Points for Tap a card',{exact:true}).count(),0);
    await publish(page);
    await page.evaluate(()=>Hub.setConnection('toki',false));
    await page.reload();
    await page.getByRole('status').getByText('Integration needs attention',{exact:true}).waitFor();
    await page.getByRole('radio',{name:'Hommio Points',exact:true}).check();
    assert.equal(await page.getByLabel('Points for Tap a card',{exact:true}).inputValue(),'5');
    await publish(page);
    assert.equal(await page.getByText('Toki disconnected',{exact:true}).count(),0);
  });
});

test('saved Points, Coupon and Survey data paint within one second on direct and clicked entry',async()=>{
  const browser=await chromium.launch();
  try {
    const setup=await browser.newPage();
    await setup.goto(origin+root+'points');
    await setup.getByLabel('Points for Tap a card',{exact:true}).fill('7');
    await publish(setup);
    const storageState=await setup.context().storageState();

    for(const width of [1024,1280,1440,1920]) {
      const cases=[
        ['Points',root+'points','/brand/dashboard',
          page=>page.locator('#sidebar').getByRole('link',{name:'Points',exact:true}),
          page=>page.getByLabel('Points for Tap a card',{exact:true}),
          node=>node.value==='7'],
        ['Coupon',root+'rewards?detail=RWD-001',root+'rewards',
          page=>button(page,'Open Morning ritual · 10% off'),
          page=>dialog(page).getByRole('heading',{name:'Morning ritual · 10% off',exact:true}),
          node=>node.textContent.trim()==='Morning ritual · 10% off'],
        ['Survey',root+'surveys/SUR-001',root+'surveys',
          page=>button(page,'Find your morning brew'),
          page=>page.getByText('How do you usually brew coffee?',{exact:true}),
          node=>node.textContent.trim()==='How do you usually brew coffee?']
      ];
      for(const [name,destination,from,link,field,hasData] of cases) {
        const times=[];
        for(const direct of [true,false]) {
          const context=await browser.newContext({viewport:{width,height:900},storageState});
          const page=await context.newPage();
          if(direct) await page.goto(origin+destination,{waitUntil:'commit'});
          else {
            await page.goto(origin+from);
            await page.evaluate(()=>document.addEventListener('click',()=>{window.entryStart=performance.now();},{capture:true,once:true}));
            await link(page).click();
          }
          await field(page).waitFor({timeout:1500});
          assert.ok(await field(page).evaluate(hasData));
          const elapsed=await field(page).evaluate(node=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
            const rect=node.getBoundingClientRect();
            resolve({time:performance.now()-(window.entryStart||0),
              visible:rect.top>=0 && rect.bottom<=innerHeight && rect.left>=0 && rect.right<=innerWidth});
          }))));
          assert.ok(elapsed.visible,name+' business field fits in the first viewport');
          assert.ok(elapsed.time<1000,name+' field took '+elapsed.time+' ms');
          assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
          if(name==='Points' && !direct) {
            assert.equal(await page.locator('#points-earning button').count(),0);
            await button(page,'Add Coupon Reward').click();
            assert.ok(await dialog(page).evaluate(node=>node.scrollWidth<=node.clientWidth));
            await dialog(page).getByText(/No unlinked coupons are available/).waitFor();
            assert.equal(await button(dialog(page),'Add Reward').isDisabled(),true);
            await button(dialog(page),'Cancel').click();
            await page.getByLabel('Points for Tap a card').fill('8');
            assert.ok(await button(page,'Save Changes').evaluate(node=>{
              const rect=node.getBoundingClientRect();
              return rect.left>=0 && rect.right<=innerWidth && rect.top>=0 && rect.bottom<=innerHeight;
            }));
            await button(page,'Discard').click();
          }
          times.push(Math.round(elapsed.time));await context.close();
        }
        console.log(width+'px '+name+' · direct '+times[0]+' ms · click '+times[1]+' ms');
      }
    }
  } finally {
    await browser.close();
  }
});

test('desktop earning rules share column headers and drawers support a keyboard editing flow',async()=>{
  await withPage(async page=>{
    const earning=page.locator('#points-earning');
    assert.equal(await earning.getByRole('button',{name:/^Configure/i}).count(),0);
    assert.equal(await earning.getByRole('columnheader').count(),4);
    assert.equal(await earning.getByRole('table').count(),1);
    assert.deepEqual(await earning.getByRole('rowgroup').filter({has:page.getByRole('heading')}).locator('h3').allTextContents(),[
      'General Actions','Conversion','Utility','Belonging'
    ]);

    const rate=page.getByLabel('Points for Tap a card',{exact:true});
    await rate.focus();await page.keyboard.press('Tab');
    assert.ok(await page.getByLabel('Max Completions per Day for Tap a card',{exact:true}).evaluate(node=>node===document.activeElement));
    await page.keyboard.press('Tab');
    assert.ok(await page.getByLabel('Enable View a product',{exact:true}).evaluate(node=>node===document.activeElement));
    const add=button(page,'Add Coupon Reward');
    await add.focus();
    await page.keyboard.press('Enter');
    const search=dialog(page).getByRole('searchbox',{name:'Search imported coupons'});
    assert.equal(await search.evaluate(node=>node===document.activeElement && node.matches(':focus-visible')),true);
    assert.ok(await button(dialog(page),'Add Reward').evaluate(node=>{
      const distance=node.closest('dialog').getBoundingClientRect().bottom-node.getBoundingClientRect().bottom;
      return distance>=0 && distance<=24;
    }));
    await page.keyboard.type('shipping');
    await dialog(page).getByText('Free standard shipping',{exact:true}).waitFor();
    assert.equal(await dialog(page).getByText('Morning ritual · 10% off',{exact:true}).isVisible(),false);
    await page.keyboard.press('Escape');
    assert.equal(await add.evaluate(node=>node===document.activeElement),true);
  },1024);
});

test('Coupon unlock table aligns rules, preserves missing sources and publishes the edited row',async()=>{
  await withPage(async page=>{
    const table=page.getByRole('table',{name:'Coupon Unlock Rules',exact:true});
    await table.waitFor();
    assert.deepEqual(await table.getByRole('columnheader').allTextContents(),
      ['Coupon','Required Points','Status','Source','Inventory','Valid through','Actions']);
    await page.evaluate(()=>{
      const [first,second]=Hub.pointsCoupons();
      Hub.set('resource-rewards',[{...first,claim_limit:2,expires:'2090-02-11'},
        {...second,source:'Excel',inventory:0,expires:'2090-12-31'}]);
      Hub.set('points-settings',{'coupon-unlocks':[
        {couponId:first.id,requiredPoints:100,enabled:true},{couponId:second.id,requiredPoints:0,enabled:false},
        {couponId:'REMOVED-COUPON',requiredPoints:null,enabled:false}]});
    });
    await page.reload();
    assert.equal(await table.getByRole('columnheader',{name:'Claims per household'}).count(),1);
    const name='Morning ritual · 10% off';
    const row=table.getByRole('row').filter({has:page.getByRole('rowheader',{name,exact:true})});
    for(const value of ['100 pts','Active','Shopify','680 available','2090-02-11','2'])
      await row.getByRole('cell',{name:value,exact:true}).waitFor();
    const second=table.getByRole('row').filter({hasText:'Free standard shipping'});
    for(const value of ['0 pts','Excel','0 available'])await second.getByRole('cell',{name:value,exact:true}).waitFor();
    await second.getByText('Inactive',{exact:true}).waitFor();
    const missing=table.getByRole('row').filter({hasText:'REMOVED-COUPON'});
    await missing.getByText('Coupon unavailable',{exact:true}).waitFor();
    await missing.getByText('Set points',{exact:true}).waitFor();
    await button(row,'Edit '+name).click();
    await dialog(page).getByLabel('Required Points',{exact:true}).fill('125');
    await button(dialog(page),'Apply').click();await row.getByText('125 pts',{exact:true}).waitFor();
    await publish(page);await page.reload();
    await row.getByText('125 pts',{exact:true}).waitFor();
    await second.getByText('0 pts',{exact:true}).waitFor();
    await page.setViewportSize({width:390,height:844});
    const edit=button(row,'Edit '+name);
    await edit.scrollIntoViewIfNeeded();await edit.click();
    assert.equal(await dialog(page).getByLabel('Required Points',{exact:true}).inputValue(),'125');
    await button(dialog(page),'Cancel').click();
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    const storageState=await page.context().storageState();
    for(const width of [1161,390]){
      const fresh=await page.context().browser().newContext({viewport:{width,height:960},storageState});
      try{
        const view=await fresh.newPage();
        const field=view.getByRole('row').filter({has:view.getByRole('rowheader',{name,exact:true})}).getByText('125 pts',{exact:true});
        const paint=async()=>{
          await field.scrollIntoViewIfNeeded({timeout:1500});
          return field.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
            const rect=el.getBoundingClientRect();
            resolve({visible:rect.top>=0 && rect.bottom<=innerHeight && rect.left>=0 && rect.right<=innerWidth,time:performance.now()});
          }))));
        };
        await view.goto(origin+root+'points',{waitUntil:'commit'});
        const direct=await paint();
        await view.goto(origin+'/brand/dashboard');
        if(width===390)await button(view,'Open navigation').click();
        await view.evaluate(()=>document.addEventListener('click',()=>{window.startPoints=performance.now();},{capture:true,once:true}));
        await view.locator('#sidebar').getByRole('link',{name:'Points',exact:true}).click();
        const click=await paint(),elapsed=click.time-await view.evaluate(()=>window.startPoints);
        assert.ok(direct.visible && click.visible && direct.time<1000 && elapsed<1000);
        console.log(width+'px · '+name+' 125 pts · direct '+Math.round(direct.time)+'ms · sidebar '+Math.round(elapsed)+'ms');
      } finally{await fresh.close();}
    }
    await page.getByRole('radio',{name:'Integrated Loyalty',exact:true}).check();
    assert.equal(await table.count(),0);
    await page.getByText('Coupon unlocks are managed by Toki.',{exact:true}).waitFor();
    await page.evaluate(()=>Hub.set('points-settings',{'coupon-unlocks':[]}));
    await page.reload();await page.getByText('No coupon unlock rules yet.',{exact:true}).waitFor();
    assert.equal(await table.count(),0);
  },1161);
});
