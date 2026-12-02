const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const origin=process.env.HUB_RESOURCE_ORIGIN||'http://localhost:4178';
(async()=>{
  const browser=await chromium.launch(), context=await browser.newContext();
  try{
    const page=await context.newPage(), go=path=>page.goto(origin+'/brand/resources/'+path);
    page.setDefaultTimeout(2500);
    await go('points');
    // Carry forward a browser with an earlier saved catalog of three actions.
    await page.evaluate(()=>Hub.set('resource-points',Hub.resources('points').slice(0,3).map(row=>row.id==='PTS-001'?{...row,value:19}:row)));
    await page.reload();
    const find=(name)=>page.getByLabel(name,{exact:true}), button=(name)=>page.getByRole('button',{name,exact:true});
    assert.ok(await page.getByText('Add to shopping list',{exact:true}).first().isVisible(),'The original shopping-list action must be available on existing workspaces.');
    assert.ok(await page.getByText('Claim coupon',{exact:true}).first().isVisible());
    const survey=page.getByRole('row').filter({hasText:'Complete a survey'});
    assert.equal(await survey.getByLabel('Points for Complete a survey').inputValue(),'19');
    assert.equal(await survey.getByRole('button').count(),0);
    await survey.getByText('All active surveys',{exact:true}).waitFor();
    await page.evaluate(()=>{
      const rows=Hub.resources('points').map(row=>row.id==='PTS-002'?{...row,limit:60}:row);
      Hub.set('resource-points',rows);
      Hub.set('action-caps',{'PTS-002':{cap:25},'PTS-004':{cap:0,tiers:[{tier:'Regular',points:2,max:20}]}});
    });
    await page.reload();
    const save=async()=>{await button('Save Changes').click();await button('Publish changes').click();};
    await find('Enable Add to shopping list').check();
    await find('Points for Add to shopping list').fill('0');
    await find('Points for Tap a card').fill('26');
    await button('Save Changes').click();
    await page.getByRole('alert').filter({hasText:/per.card.*25/i}).waitFor();
    assert.equal(await page.evaluate(()=>Hub.resources('points').find(x=>x.id==='PTS-001').value),19);
    await find('Points for Tap a card').fill('24');await save();await page.reload();
    assert.equal(await find('Points for Tap a card').inputValue(),'24');
    assert.ok(await find('Enable Add to shopping list').isChecked());assert.equal(await find('Points for Add to shopping list').inputValue(),'0');
    assert.equal(await page.evaluate(()=>Hub.get('action-caps',{})['PTS-002'].cap),25);
    assert.equal(await page.evaluate(()=>Hub.resources('points').find(x=>x.id==='PTS-001').value),19);
    await page.evaluate(()=>Hub.setConnection('toki',true));await go('membership');
    await button('Sync membership levels').click();await go('points');
    await page.getByRole('row').filter({hasText:'Add to shopping list'}).getByText('1 tier rule',{exact:true}).waitFor();
    await go('membership');
    const design=find('Published Design ID'),domain=find('Shopify domain');
    if(!(await design.isVisible()))await page.locator('summary').filter({hasText:/wallet configuration/i}).click();
    await page.getByText('Storefront embed details',{exact:true}).click();
    for(const value of ['toki-shopify-integration-embed-wallet-v2-root','toki-shopify-integration-embed-wallet-v2-settings','https://api.buildwithtoki.com/integrations/shopify/config','x-shopify-shop-domain'])await page.getByText(value,{exact:true}).waitFor();
    await design.fill('abc');await button('Save wallet').click();
    await page.getByRole('alert').filter({hasText:/published.*ID|UUID/i}).waitFor();
    await design.fill('e68ec55c-2092-4b5a-8ee4-8d8c53a50ca1');await domain.fill('FIELDWORK.myshopify.com');
    await find('Regular display name').fill('Brew regular');
    await button('Sync levels').click();
    assert.equal(await find('Regular display name').inputValue(),'Brew regular','Sync preserves unsaved local tier labels');
    assert.equal(await design.inputValue(),'e68ec55c-2092-4b5a-8ee4-8d8c53a50ca1','Sync preserves the wallet draft');
    await button('Save mapping').click();
    await page.reload();if(!(await design.isVisible()))await page.locator('summary').filter({hasText:/wallet configuration/i}).click();
    assert.match(await domain.inputValue(),/^fieldwork\.myshopify\.com$/);
    assert.equal(await design.inputValue(),'e68ec55c-2092-4b5a-8ee4-8d8c53a50ca1');
    assert.equal(await find('Regular display name').inputValue(),'Brew regular');
    await design.fill('');await button('Save wallet').click();assert.equal(await page.evaluate(()=>Hub.get('published-wallet',{}).design),null);
    await go('community');await page.locator('#ops-community-mode').selectOption('Custom');
    for(const check of await page.locator('input[name=op-source]:checked,input[name=op-tag]:checked').all())await check.uncheck();
    await button('Save collection settings').click();
    await page.getByRole('alert').filter({hasText:/one channel/i}).waitFor();
    await find('X').check();await button('Save collection settings').click();
    await page.getByRole('alert').filter({hasText:/one product tag/i}).waitFor();
    await find('Blend').check();await button('Save collection settings').click();await page.reload();
    assert.ok(await find('X').isChecked()&&await find('Blend').isChecked());
    await page.locator('#ops-community-mode').selectOption('Default');await page.locator('#ops-community-mode').selectOption('Custom');
    assert.equal(await find('X').isChecked(),false);
    await go('community?channel=amazon');
    await page.evaluate(()=>{const rows=Hub.resources('community');Hub.set('resource-community',rows.map(r=>({...r,imageUrl:location.origin+'/fieldwork-cards.webp'})));Hub.render();});
    await page.getByRole('button',{name:'Open Smooth morning brew'}).click();
    const drawer=page.getByRole('dialog');await drawer.getByText('A verified buyer',{exact:true}).waitFor();
    await drawer.getByText(/5 stars/i).waitFor();await drawer.locator('time[datetime]').waitFor();
    assert.match(await drawer.getByRole('link',{name:'Open product'}).getAttribute('href'),/amazon\.com\/dp\//);
    await drawer.getByRole('img',{name:'Image from the original post'}).waitFor();
    await go('membership?channel=dtc');
    const savedWorkspace=await context.storageState(),results=[];
    for(const [route,selector,value] of [['points','#res-value-PTS-002','24'],['membership','#res-tier-name-regular','Brew regular'],['community','tr.res-row td strong','First pour of the day']]){
      const times=[];
      for(const direct of [true,false]){
        const ctx=await browser.newContext({storageState:savedWorkspace}),tab=await ctx.newPage();let start;
        if(direct){start=Date.now();await tab.goto(origin+'/brand/resources/'+route);}
        else{await tab.goto(origin+'/brand/dashboard');const entry=tab.locator('#sidebar a[href*="resources/'+route+'"]').first();start=Date.now();await entry.click();}
        await tab.locator(selector).first().waitFor({state:'visible'});
        assert.equal(await tab.locator(selector).first().evaluate(el=>el.value??el.textContent),value);
        await tab.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
        times.push(Date.now()-start);await ctx.close();
      }
      assert.ok(times.every(t=>t<1000));results.push(route+' '+times.join('/')+' ms');
    }
    console.log('Five actions, combined save, tier rules, wallet, audience sources and original post details passed. Direct/click '+results.join(', '));
  } finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
