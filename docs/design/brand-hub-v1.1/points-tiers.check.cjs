const {test} = require('node:test');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');

const origin = process.env.HUB_RESOURCE_ORIGIN || 'http://127.0.0.1:4178';
const points = origin + '/brand/resources/points';
const btn = (scope,name) => scope.getByRole('button',{name,exact:true});
const tap = page => page.getByRole('row').filter({hasText:'Tap a card'});
const tierCount = page => tap(page).locator('#points-meta-PTS-002');
const save = async page => {
  await btn(page,'Save Changes').click();
  await btn(page.getByRole('dialog'),'Publish changes').click();
};
const sync = async page => {
  await page.goto(origin+'/brand/resources/membership');
  await btn(page,'Sync membership levels').click();
  await page.goto(points);
};
const oldRules=[{tier:'Regular',points:9,max:30},{tierId:'inactive',tier:'Alumni',points:7,max:21}];
const seedRules=async (page,tiers=oldRules)=>{
  await page.evaluate(tiers=>Hub.set('action-caps',{'PTS-002':{cap:20,tiers}}),tiers);
  await page.reload();
};

test('publishing inline rates preserves existing tiers and can retry a failed write',async()=>{
  const browser=await chromium.launch();
  try {
    const page=await browser.newPage();page.setDefaultTimeout(2500);
    await page.goto(points);await page.evaluate(()=>Hub.setConnection('toki',true));await sync(page);
    await seedRules(page);
    assert.equal(await tierCount(page).innerText(),'2 tier rules');
    assert.equal(await tap(page).getByRole('button').count(),0);
    const rate=page.getByLabel('Points for Tap a card',{exact:true});
    await rate.fill('6');
    await btn(page,'Save Changes').click();
    const dialog=page.getByRole('dialog');
    await page.evaluate(()=>{window.realPointsSet=Storage.prototype.setItem;Storage.prototype.setItem=()=>{throw Error('full');};});
    await btn(dialog,'Publish changes').click();
    await dialog.getByRole('alert').filter({hasText:/could not be saved/}).waitFor();
    assert.equal(await page.evaluate(()=>Hub.resources('points').find(row=>row.id==='PTS-002').value),5);
    await page.evaluate(()=>Storage.prototype.setItem=window.realPointsSet);
    await btn(dialog,'Publish changes').click();await page.reload();
    assert.equal(await rate.inputValue(),'6');
    assert.deepEqual(await page.evaluate(()=>Hub.get('action-caps',{})['PTS-002']),{cap:20,tiers:oldRules});
    await page.getByLabel('Enable Tap a card').uncheck();await save(page);await page.reload();
    assert.equal(await page.getByLabel('Enable Tap a card').isChecked(),false);
    assert.deepEqual(await page.evaluate(()=>Hub.get('action-caps',{})['PTS-002'].tiers),oldRules);
  } finally {await browser.close();}
});

test('disconnecting hides the tier summary and reconnecting restores it',async()=>{
  const browser=await chromium.launch();
  try {
    const page=await browser.newPage();page.setDefaultTimeout(2500);
    await page.goto(points);await page.evaluate(()=>Hub.setConnection('toki',true));await sync(page);
    await seedRules(page);
    for(const provider of ['shopify','toki']){
      await page.evaluate(p=>Hub.setConnection(p,false),provider);await page.reload();
      assert.equal(await tierCount(page).textContent(),'');
      const rate=page.getByLabel('Points for Tap a card',{exact:true});
      await rate.fill(provider==='shopify'?'7':'6');await save(page);
      await page.evaluate(p=>Hub.setConnection(p,true),provider);await page.reload();
      assert.equal(await tierCount(page).innerText(),'2 tier rules');
      assert.equal(await tap(page).getByRole('button').count(),0);
      assert.deepEqual(await page.evaluate(()=>Hub.get('action-caps',{})['PTS-002'].tiers),oldRules);
    }
    await page.goto(points+'?channel=amazon');assert.equal(await tap(page).count(),0);
  } finally {await browser.close();}
});

test('saved default and rule count are visible within a second on direct and sidebar entry',async()=>{
  const browser=await chromium.launch();
  try {
    for(const width of [1440,390]){
      const page=await browser.newPage({viewport:{width,height:900}});page.setDefaultTimeout(2500);
      await page.goto(points);
      await page.evaluate(()=>Hub.setConnection('toki',true));await sync(page);
      await seedRules(page,[oldRules[0]]);
      await page.getByLabel('Points for Tap a card',{exact:true}).fill('7');await save(page);
      const fresh=await browser.newContext({viewport:{width,height:900},storageState:await page.context().storageState()});
      const view=await fresh.newPage();
      const paint=async()=>{
        await tierCount(view).filter({hasText:'1 tier rule'}).waitFor({timeout:1500});
        assert.equal(await view.getByLabel('Points for Tap a card',{exact:true}).inputValue(),'7');
        return view.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));
      };
      await view.goto(points,{waitUntil:'commit'});const direct=await paint();
      for(const selector of ['#res-value-PTS-002','#points-meta-PTS-002']){
        assert.ok(await view.locator(selector).evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0 && r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight;}),'business field in first viewport');
      }
      await view.goto(origin+'/brand/dashboard');
      if(width===390)await btn(view,'Open navigation').click();
      await view.evaluate(()=>document.addEventListener('click',()=>{window.startedPoints=performance.now();},{capture:true,once:true}));
      await view.locator('#sidebar').getByRole('link',{name:'Points',exact:true}).click();
      const switched=await paint()-await view.evaluate(()=>window.startedPoints);
      console.log(width+'px · Tap a card 7, 1 tier · direct '+Math.round(direct)+'ms · sidebar '+Math.round(switched)+'ms');
      assert.ok(direct<1000 && switched<1000);
      if(width===390){await view.getByLabel('Points for Tap a card',{exact:true}).fill('8');await save(view);await view.reload();assert.equal(await view.getByLabel('Points for Tap a card',{exact:true}).inputValue(),'8');}
      await fresh.close();await page.close();
    }
  } finally {await browser.close();}
});
