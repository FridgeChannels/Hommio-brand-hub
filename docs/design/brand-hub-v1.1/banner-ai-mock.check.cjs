const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chromium } = require('playwright');

const origin = 'http://127.0.0.1:4180';
const banners = '/brand/magnets/campaigns';
const supplementalPanels = 'main :is(.ai-meta,.ai-block,.ai-preview,[data-ai-audience-suggestion],[data-do="ai-regen"])';
const waitForSave = page => page.locator('[id^="ai-save-"][data-state="Saved"]').waitFor({state:'attached'});

test('saved audience results scroll after five while search and actions stay visible', async t => {
  const browser=await chromium.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  page.setDefaultTimeout(4000);
  await page.addInitScript(()=>{
    const rules={cardScope:'all',batchIds:[],filters:[],exclusions:[]};
    const savedAudiences=Array.from({length:7},(_,i)=>({id:crypto.randomUUID(),rules,
      name:(i<5?'Returning audience ':'New audience ')+(i+1),source:'saved',updatedAt:new Date(2026,11,14,0,0,7-i).toISOString()}));
    localStorage.setItem('hommio.banner-mock.v1.dtc',JSON.stringify({jobs:[],campaigns:[],recommendationSamplesSeeded:true,savedAudiences}));
  });
  await page.goto(origin+banners+'/new?step=audience&channel=dtc');
  const started=performance.now();
  await page.getByRole('button',{name:'Use saved audience',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Use saved audience',exact:true});
  const list=dialog.locator('.ab-library-options');
  const search=dialog.getByRole('searchbox',{name:'Search audiences'});
  const apply=dialog.getByRole('button',{name:'Use audience',exact:true});
  const last=dialog.getByText('New audience 7',{exact:true});
  await dialog.getByText('Returning audience 1',{exact:true}).waitFor();
  const opened=Math.round(performance.now()-started);
  assert.ok(opened<1000);
  t.diagnostic(`first audience after opening picker ${opened} ms`);
  assert.equal(await dialog.getByRole('radio').count(),7);
  assert.ok(await list.evaluate(el=>el.scrollHeight>el.clientHeight));
  const fifth=await dialog.getByText('Returning audience 5',{exact:true}).locator('xpath=ancestor::label').boundingBox();
  const sixth=await dialog.getByText('New audience 6',{exact:true}).locator('xpath=ancestor::label').boundingBox();
  const viewport=await list.boundingBox();
  assert.ok(Math.abs(fifth.y+fifth.height-(viewport.y+viewport.height))<=1);
  assert.ok(sixth.y>=viewport.y+viewport.height);
  await search.fill('Returning audience');
  assert.equal(await dialog.getByRole('radio').count(),5);
  assert.ok(await list.evaluate(el=>el.scrollHeight===el.clientHeight));
  await search.fill('New audience 7');
  assert.equal(await dialog.getByRole('radio').count(),1);
  await search.fill('');
  for(const [width,height,zoom] of [[820,760,1.5],[1440,1000,1],[1920,1080,1]]){
    await page.setViewportSize({width,height});
    await page.evaluate(zoom=>{document.body.style.zoom=zoom;},zoom);
    await list.evaluate(el=>{el.scrollTop=0;});
    const searchInitial=await search.boundingBox();
    const applyInitial=await apply.boundingBox();
    assert.ok(searchInitial.y>=0&&applyInitial.y+applyInitial.height<=height,
      `search top ${searchInitial.y} and actions bottom ${applyInitial.y+applyInitial.height} at ${width}×${height}, ${zoom} zoom`);
    await list.hover();
    await page.mouse.wheel(0,1600);
    await page.waitForFunction(()=>{
      const options=document.querySelector('.ab-library-options');
      return options.scrollTop>0 && options.scrollHeight-options.clientHeight-options.scrollTop<=1;
    });
    const listBox=await list.boundingBox();
    const lastBox=await last.boundingBox();
    assert.ok(lastBox.y>=listBox.y&&lastBox.y+lastBox.height<=listBox.y+listBox.height);
    assert.equal((await search.boundingBox()).y,searchInitial.y);
    assert.equal((await apply.boundingBox()).y,applyInitial.y);
  }
  await dialog.getByRole('radio',{name:'New audience 7',exact:true}).check();
  await apply.click();
  await page.getByText('Based on New audience 7',{exact:true}).waitFor();
});

test('Banner audiences can be saved and reused without sharing draft edits', async t => {
  const browser=await chromium.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(4500);
  const requests=[];
  await page.route('**/api/**',route=>{requests.push(route.request().url());return route.abort();});
  await page.goto(origin+banners+'/new');
  await page.getByRole('textbox',{name:'Banner name',exact:true}).fill('Summer launch');
  await page.getByRole('button',{name:'Next',exact:true}).click();
  const summary=page.locator('[data-ab-live-summary]');
  const name=page.getByRole('textbox',{name:'Audience Name',exact:true});
  await summary.getByText('120',{exact:true}).waitFor();
  assert.equal(await name.inputValue(),'Summer launch audience');
  const use=page.getByRole('button',{name:'Use saved audience',exact:true});
  const scope=page.getByRole('combobox',{name:'Targeting method',exact:true});
  await scope.selectOption('batches');
  await page.getByRole('checkbox',{name:'Sample Batch B02',exact:true}).check();
  await summary.getByText('84',{exact:true}).waitFor();
  await use.click();
  const library=page.getByRole('dialog',{name:'Use saved audience',exact:true});
  await library.getByRole('searchbox',{name:'Search audiences'}).fill('Blueberry fan spotlight');
  await library.getByRole('radio',{name:'Blueberry fans',exact:true}).check();
  for(const [width,zoom] of [[820,1.5],[1440,1],[1920,1]]){
    await page.setViewportSize({width,height:900});
    await page.evaluate(value=>{document.body.style.zoom=value;},zoom);
    assert.ok(await library.evaluate(dialog=>{
      const rect=dialog.getBoundingClientRect();
      return rect.left>=0&&rect.right<=innerWidth+1&&rect.bottom<=innerHeight+1;
    }));
  }
  await library.getByText('Applying an audience replaces the current targeting rules.',{exact:true}).waitFor();
  await library.getByRole('button',{name:'Cancel',exact:true}).click();
  assert.ok(await page.getByRole('checkbox',{name:'Sample Batch B02',exact:true}).isChecked());
  await summary.getByText('84',{exact:true}).waitFor();
  await use.click();
  await library.getByRole('searchbox',{name:'Search audiences'}).fill('Blueberry fan spotlight');
  await library.getByRole('radio',{name:'Blueberry fans',exact:true}).check();
  const appliedAt=performance.now();
  await library.getByRole('button',{name:'Use audience',exact:true}).click();
  await summary.getByText('24',{exact:true}).waitFor();
  console.log('saved audience apply to matched magnets',Math.round(performance.now()-appliedAt),'ms');
  assert.equal(await name.inputValue(),'Summer launch audience');
  assert.ok(await page.getByRole('checkbox',{name:'Sample Batch B01',exact:true}).isChecked());
  await page.getByText('Based on Blueberry fans',{exact:true}).waitFor();

  const save=page.getByRole('button',{name:'Save audience',exact:true});
  await name.fill('');
  assert.ok(await save.isDisabled());
  await name.fill('Reusable blueberry audience');
  await page.evaluate(()=>{
    const mockFetch=window.fetch;
    window.fetch=async (url,options)=>{
      const response=await mockFetch(url,options);
      if(options?.method==='POST'&&String(url).includes('/audience/saved')){
        window.fetch=mockFetch;
        return Response.json({error:'The save response was interrupted.'},{status:503});
      }
      return response;
    };
  });
  await save.click();
  assert.equal(await page.getByRole('dialog',{name:'Save audience',exact:true}).count(),0);
  await page.getByText('Could not save audience.',{exact:true}).waitFor();
  const savingAt=performance.now();
  await save.click();
  await page.getByText('Audience saved.',{exact:true}).waitFor();
  console.log('audience save to confirmation',Math.round(performance.now()-savingAt),'ms');
  assert.equal(await name.inputValue(),'Reusable blueberry audience');
  await page.getByRole('checkbox',{name:'Lemon',exact:true}).check();
  await page.getByRole('checkbox',{name:'Blueberry',exact:true}).uncheck();
  await summary.getByText('12',{exact:true}).waitFor();

  await page.getByRole('button',{name:'Save draft',exact:true}).click();
  await page.waitForURL(/\/campaigns\/[\w-]+$/);
  const savedUrl=page.url();
  await page.goto(savedUrl+'?step=audience');
  await summary.getByText('12',{exact:true}).waitFor();
  const opened=await name.evaluate(element=>new Promise(resolve=>requestAnimationFrame(()=>{
    const rect=element.getBoundingClientRect();
    resolve(rect.top>=0&&rect.bottom<=innerHeight?performance.now():Infinity);
  })));
  assert.ok(opened<1000);
  console.log('saved audience name direct',Math.round(opened),'ms');
  await use.click();
  await library.getByRole('searchbox',{name:'Search audiences'}).fill('Reusable blueberry');
  await library.getByRole('radio',{name:'Reusable blueberry audience',exact:true}).check();
  await library.getByRole('button',{name:'Use audience',exact:true}).click();
  await summary.getByText('24',{exact:true}).waitFor();
  await page.getByText('Based on Reusable blueberry audience',{exact:true}).waitFor();
  await page.getByRole('combobox',{name:'Sales channel'}).selectOption('amazon');
  await page.goto(origin+banners+'/new?step=audience');
  await use.click();
  await library.getByRole('searchbox',{name:'Search audiences'}).fill('Reusable blueberry');
  await library.getByText('No audiences match your search.',{exact:true}).waitFor();
  assert.deepEqual(requests,[]);
});

test('the Banner list exposes both create paths from one dropdown', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(4500);
  const calls=[];
  await page.route('**/api/**',route=>{calls.push(route.request().url());return route.abort();});
  await page.goto(origin+banners);
  const recommendation=page.getByRole('heading',{name:'“Weekend tasting”'});
  await recommendation.waitFor();
  const directMs=await recommendation.evaluate(element=>new Promise(resolve=>requestAnimationFrame(()=>{
    const bounds=element.getBoundingClientRect();
    resolve(bounds.top>=0&&bounds.bottom<=innerHeight?performance.now():Infinity);
  })));
  assert.ok(directMs<1000);
  const trigger=page.getByRole('button',{name:'Create Banner',exact:true});
  const menu=page.getByRole('group',{name:'Create Banner',exact:true});
  const manual=menu.getByRole('link',{name:'Create Banner',exact:true});
  const ai=menu.getByRole('button',{name:'Create with AI',exact:true});
  assert.equal(await trigger.count(),1);
  assert.equal(await page.getByRole('button',{name:'Create with AI',exact:true}).count(),0);
  assert.equal(await page.getByRole('link',{name:'Create Banner',exact:true}).count(),0);
  for(const [width,zoom] of [[809,1],[820,1.5],[1280,1],[1440,1],[1920,1]]){
    await page.setViewportSize({width,height:900});
    await page.evaluate(value=>{document.body.style.zoom=value;},zoom);
    await trigger.press('ArrowDown');
    await manual.waitFor();
    assert.ok(await ai.isVisible());
    assert.ok(await manual.evaluate(element=>element===document.activeElement));
    const buttons=await menu.locator('li > :is(a,button)').evaluateAll(items=>items.map(item=>{
      const style=getComputedStyle(item);
      return {
        width:item.offsetWidth, height:item.offsetHeight, radius:style.borderRadius,
        fontSize:style.fontSize, lineHeight:style.lineHeight, padding:style.padding,
        background:style.backgroundColor, shadow:style.boxShadow,
      };
    }));
    for(const item of buttons){
      assert.equal(item.height,28);
      assert.equal(item.radius,'9999px');
      assert.equal(item.fontSize,'12px');
      assert.equal(item.lineHeight,'16px');
      assert.notEqual(item.shadow,'none');
    }
    assert.equal(buttons[0].width,buttons[1].width);
    assert.equal(buttons[0].padding,'6px 12px');
    assert.equal(buttons[1].padding,'4px 12px 4px 6px');
    assert.equal(buttons[1].background,'rgb(235, 235, 235)');
    assert.ok(await menu.evaluate(element=>Math.abs(element.getBoundingClientRect().right-
      element.previousElementSibling.getBoundingClientRect().right)<=1));
    assert.ok(await menu.evaluate(element=>{
      const bounds=element.getBoundingClientRect();
      return bounds.left>=0&&bounds.right<=innerWidth+1&&bounds.bottom<=innerHeight+1;
    }));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    // Chromium snaps outline offsets to device pixels at fractional zoom.
    const focusRing=control=>control.evaluate(el=>{
      const css=getComputedStyle(el);
      return {width:css.outlineWidth,offset:css.outlineOffset,token:css.getPropertyValue('--focus-offset').trim()};
    });
    const manualRing=await focusRing(manual);
    await page.keyboard.press('End');
    assert.ok(await ai.evaluate(element=>element===document.activeElement));
    assert.ok(await manual.evaluate(el=>getComputedStyle(el).backgroundColor!=='rgba(0, 0, 0, 0)'));
    const aiRing=await focusRing(ai);
    await page.keyboard.press('Escape');
    await menu.waitFor({state:'hidden'});
    assert.ok(await trigger.evaluate(element=>element===document.activeElement));
    const reference=await focusRing(trigger);
    assert.equal(reference.width,'2px');
    assert.equal(reference.token,'1px');
    assert.equal(Math.floor(parseFloat(reference.offset)*zoom),Math.floor(zoom));
    assert.deepEqual(manualRing,reference);
    assert.deepEqual(aiRing,reference);
  }
  await trigger.click();
  const manualStarted=performance.now();
  await manual.click();
  await page.waitForURL(origin+banners+'/new');
  await page.getByRole('textbox',{name:'Banner name',exact:true}).waitFor();
  const manualMs=performance.now()-manualStarted;
  await page.getByRole('link',{name:'Back to banners',exact:true}).click();
  await recommendation.waitFor();
  await trigger.click();
  const aiStarted=performance.now();
  await ai.click();
  await page.waitForURL(origin+banners+'/ai/new');
  await page.locator('textarea[name="goal"]').waitFor();
  const aiMs=performance.now()-aiStarted;
  assert.ok(manualMs<1000&&aiMs<1000);
  const nav=page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Banner',exact:true});
  const started=performance.now();
  await nav.click();
  await recommendation.waitFor();
  await recommendation.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const navMs=performance.now()-started;
  assert.ok(navMs<1000);
  console.log('recommendation direct / sidebar / manual entry / AI entry',
    ...[directMs,navMs,manualMs,aiMs].map(Math.round),'ms');
  assert.deepEqual(calls,[]);
});

test('local mock opens the original AI URL and completes a campaign without API traffic', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(5500);
  const calls = [];
  await page.route('**/api/**', route => {
    calls.push(route.request().method() + ' ' + new URL(route.request().url()).pathname);
    return route.abort();
  });
  await page.goto(origin + banners + '/ai/new');
  await page.getByText('Sample data', { exact: true }).waitFor();
  assert.equal(await page.getByRole('heading',{name:'Create Banner with AI',exact:true}).count(),1);
  const form = page.locator('#ai-form');
  const goal = page.getByRole('textbox',{name:'What would you like to achieve?',exact:true});
  const overview = form.locator('label:has(h2) + p');
  assert.match(await overview.innerText(),/^AI will prepare the banner objective,.*consumer preview\.$/);
  assert.equal(await form.getByText('Describe your audience, products or desired customer action.',{exact:true}).count(),0);
  assert.equal(await form.locator(':scope > .ai-note').count(),0);
  assert.doesNotMatch(await form.innerText(),/\bcampaigns?\b/i);
  assert.ok(await goal.isEditable());
  const goalPaint = await goal.evaluate(element => new Promise(resolve => requestAnimationFrame(() => {
    const bounds = element.getBoundingClientRect();
    resolve(bounds.top >= 0 && bounds.bottom <= innerHeight ? performance.now() : Infinity);
  })));
  assert.ok(goalPaint<1000);
  console.log('AI banner goal direct',Math.round(goalPaint),'ms');
  await goal.fill('Review the blueberry launch');
  await page.getByText('Generate Banner', { exact: true }).click();
  await page.getByRole('heading', { name: 'Creating your banner' }).waitFor();
  await page.locator('[data-field="name"]').waitFor();
  const draftUrl = page.url();
  assert.match(draftUrl, /campaigns\/[\da-f-]{36}$/);
  const name = page.locator('[data-field="name"]');
  const save = page.getByRole('button',{name:'Save draft',exact:true});
  assert.equal(await name.inputValue(), 'Review the blueberry launch');
  assert.ok(await save.isEnabled());
  const supplemental = page.locator(supplementalPanels);
  assert.equal(await supplemental.count(), 0, 'the prefilled draft should use the shared editor without supplemental panels');
  await name.fill('Blueberry sample launch');
  await waitForSave(page);
  await page.reload();
  assert.equal(await name.inputValue(), 'Blueberry sample launch');
  const painted = await name.evaluate(element => new Promise(resolve => requestAnimationFrame(() => {
    const bounds = element.getBoundingClientRect();
    resolve(bounds.top < innerHeight && bounds.bottom > 0 ? performance.now() : Infinity);
  })));
  console.log('mock saved draft direct', Math.round(painted), 'ms');
  assert.ok(painted < 1000);
  const enterAudience = page.getByText('Next', { exact: true });
  await enterAudience.evaluate(button => button.addEventListener('click', () => {
    window.audienceClick = performance.now();
  }, { capture: true, once: true }));
  await enterAudience.click();
  const summary = page.locator('[data-ab-live-summary]');
  const initialCount = summary.getByText('24', { exact: true });
  await initialCount.waitFor();
  assert.ok(await save.isEnabled());
  const clickMs = await initialCount.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => resolve(performance.now() - window.audienceClick))));
  assert.ok(clickMs < 1000);
  assert.equal(await page.getByRole('textbox', { name: 'Audience Name' }).inputValue(), 'Blueberry fans');
  assert.equal(await page.getByRole('combobox', { name: 'Targeting method' }).inputValue(), 'batches');
  assert.ok(await page.getByRole('checkbox', { name: 'Sample Batch B01' }).isChecked());
  assert.equal(await page.getByRole('combobox', { name: 'Filter by' }).inputValue(), 'flavor_preference');
  assert.equal(await page.getByRole('combobox', { name: 'Condition' }).inputValue(), 'any');
  assert.ok(await page.getByRole('checkbox', { name: 'Blueberry', exact: true }).isChecked());
  assert.equal(await supplemental.count(),0);
  await waitForSave(page);
  await page.reload();
  await initialCount.waitFor();
  const directMs = await initialCount.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => resolve(performance.now()))));
  assert.ok(directMs < 1000);
  console.log('sample audience matched magnets, direct / click', Math.round(directMs), '/', Math.round(clickMs), 'ms');

  await page.setViewportSize({width:820,height:900});
  await page.evaluate(() => { document.body.style.zoom='1.5'; });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth<=innerWidth+1));
  await initialCount.scrollIntoViewIfNeeded();
  assert.ok(await initialCount.isVisible());
  await page.evaluate(() => { document.body.style.zoom=''; });
  await page.setViewportSize({width:1440,height:900});

  await page.getByRole('checkbox', { name: 'Lemon', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Blueberry', exact: true }).uncheck();
  await summary.getByText('12', { exact: true }).waitFor();
  await page.locator('[data-change="ab-scope"]').selectOption('all');
  await summary.getByText('66', { exact: true }).waitFor();
  const enterCreative = page.getByText('Next', { exact: true });
  await enterCreative.evaluate(button => button.addEventListener('click', () => {
    window.creativeClick = performance.now();
  }, {capture:true,once:true}));
  await enterCreative.click();
  const creative = page.locator('.mx-creative-controls');
  assert.equal(await creative.getByRole('textbox',{name:/^(Headline|Description)$/}).count(),0);
  const buttonText = creative.getByRole('textbox',{name:'Button text',exact:true});
  const product = creative.getByRole('combobox',{name:'Product',exact:true});
  assert.equal(await creative.locator('.field').first().getByRole('combobox',{name:'Banner type',exact:true}).inputValue(),'product');
  assert.equal(await product.locator('option:checked').innerText(),'Blueberry Oat Bites');
  assert.equal(await buttonText.inputValue(),'Shop now');
  assert.ok(await save.isEnabled());
  const creativeClick = await buttonText.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => resolve(performance.now()-window.creativeClick))));
  assert.ok(creativeClick < 1000);
  assert.equal(await supplemental.count(),0);
  const image = page.getByRole('region',{name:'Banner image preview',exact:true}).getByRole('img');
  assert.ok(await image.isVisible());
  const artwork=await image.getAttribute('src');
  for(const [width,zoom] of [[820,1.5],[1440,1],[1920,1]]){
    await page.setViewportSize({width,height:900});
    await page.evaluate(value=>{document.body.style.zoom=value;},zoom);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    assert.ok(await buttonText.isVisible());
  }
  await buttonText.fill('Discover Blueberry');
  await waitForSave(page);
  await page.reload();
  assert.equal(await buttonText.inputValue(),'Discover Blueberry');
  assert.equal(await image.getAttribute('src'),artwork);
  assert.equal(await creative.getByRole('textbox',{name:/^(Headline|Description)$/}).count(),0);
  const creativeDirect = await buttonText.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => resolve(performance.now()))));
  assert.ok(creativeDirect < 1000);
  console.log('sample creative button text direct / click',Math.round(creativeDirect),'/',Math.round(creativeClick),'ms');
  const enterReview = page.getByText('Next', {exact:true});
  await enterReview.evaluate(button => button.addEventListener('click', () => {
    window.reviewClick = performance.now();
  }, {capture:true,once:true}));
  await enterReview.click();
  const review = page.locator('[data-review-card="creative"]');
  const reviewedHeadline = review.getByText('Try Blueberry Oat Bites',{exact:true}).first();
  await reviewedHeadline.waitFor();
  assert.ok(await review.getByText('Blueberry and oat snack bites.',{exact:true}).first().isVisible());
  assert.ok(await review.getByText('Discover Blueberry',{exact:true}).first().isVisible());
  assert.ok(await save.isEnabled());
  const reviewClick = await reviewedHeadline.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => resolve(performance.now()-window.reviewClick))));
  await page.reload();
  await reviewedHeadline.waitFor();
  const reviewDirect = await reviewedHeadline.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => resolve(performance.now()))));
  assert.ok(reviewDirect < 1000 && reviewClick < 1000);
  console.log('sample review headline direct / click',Math.round(reviewDirect),'/',Math.round(reviewClick),'ms');
  assert.equal(await supplemental.count(),0);
  assert.equal(await page.getByText('Validation Summary',{exact:true}).count(),0);
  const schedule = page.getByRole('button', { name: 'Schedule Banner', exact: true });
  await schedule.click();
  await page.getByRole('dialog',{name:'Review Your Banner',exact:true}).waitFor();
  await page.getByRole('button', { name: 'Publish Now', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm & Publish', exact: true }).click();
  await page.waitForURL(origin + banners);
  const row = page.getByRole('row').filter({ hasText: 'Blueberry sample launch' });
  await row.getByText('Active', { exact: true }).waitFor();
  await page.reload();
  await row.getByText('Active', { exact: true }).waitFor();
  assert.deepEqual(calls, []);
});

test('sample recommendation and editor are usable across desktop widths and channels', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(3500);
  const calls = [];
  await page.route('**/api/**', route => {
    calls.push(route.request().url());
    return route.abort();
  });
  const draftName = page.locator('[data-field="name"]');
  for (const width of [820,1440,1920]) {
    await page.setViewportSize({width,height:940});
    await page.goto(origin+banners);
    const sample = page.getByRole('row').filter({hasText:'Weekend tasting'});
    await sample.waitFor();
    const recommendedName = page.locator('.ai-strip').getByRole('heading',{name:'“Weekend tasting”'});
    await recommendedName.waitFor();
    const painted = await recommendedName.evaluate(element => new Promise(resolve => requestAnimationFrame(() => {
      const bounds = element.getBoundingClientRect();
      resolve(bounds.top < innerHeight && bounds.bottom > 0 ? performance.now() : Infinity);
    })));
    assert.ok(painted < 1000);
    console.log('mock sample banner direct', width, Math.round(painted), 'ms');
    if (width===820) {
      await page.evaluate(() => { document.body.style.zoom='1.5'; });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth<=innerWidth+1));
    }
  }
  const adopt = page.getByRole('button',{name:'View Recommendation',exact:true});
  await adopt.evaluate(element => element.addEventListener('click', () => { window.sampleClick=performance.now(); },{once:true,capture:true}));
  await adopt.click();
  assert.equal(await draftName.inputValue(),'Weekend tasting');
  const opened = await draftName.evaluate(() => new Promise(resolve => requestAnimationFrame(() => resolve(performance.now()-window.sampleClick))));
  console.log('mock recommendation to draft', Math.round(opened), 'ms');
  assert.ok(opened < 1000);
  await draftName.fill('Weekend tasting · Brand edit');
  await waitForSave(page);
  await page.getByRole('link',{name:'Back to banners',exact:true}).click();
  await page.locator('.ai-strip').getByRole('heading',{name:'“Weekend tasting · Brand edit”'}).waitFor();
  await page.getByRole('combobox',{name:'Sales channel'}).selectOption('amazon');
  await page.getByRole('row').filter({hasText:'Weekend tasting'}).waitFor();
  assert.equal(await page.getByRole('row').filter({hasText:'Weekend tasting · Brand edit'}).count(),0);
  await page.locator('.ai-strip').getByRole('heading',{name:/to introduce Lemon Crunch Bites to Lemon fans\./}).waitFor();
  await page.getByRole('button',{name:'View Recommendation',exact:true}).click();
  await page.getByText('Next',{exact:true}).click();
  assert.equal(await page.getByRole('textbox',{name:'Audience Name'}).inputValue(),'Lemon fans');
  assert.ok(await page.getByRole('checkbox',{name:'Sample Batch B02'}).isChecked());
  await page.locator('[data-ab-live-summary]').getByText('28',{exact:true}).waitFor();
  assert.deepEqual(calls,[]);
});

test('the deck requires a ready recommendation and a saved draft and deduplicates by draft ID', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(4000);
  await page.goto(origin+banners);
  const deck=page.getByRole('region',{name:'AI Recommendations',exact:true});
  await deck.getByRole('heading',{name:'“Weekend tasting”'}).waitFor();
  await page.evaluate(()=>{
    const key='hommio.banner-mock.v1.dtc';
    const data=JSON.parse(localStorage.getItem(key));
    const [weekend,blueberry,lemon]=data.jobs;
    weekend.phase='partial';
    data.campaigns=data.campaigns.filter(row=>row.id!==lemon.campaign_id);
    data.jobs.push({...blueberry,id:crypto.randomUUID()});
    localStorage.setItem(key,JSON.stringify(data));
  });
  await page.reload();
  await deck.getByRole('heading',{name:'“Blueberry fan spotlight”'}).waitFor();
  assert.equal(await deck.getByRole('group',{name:'Browse recommendations'}).count(),0);
  assert.equal(await deck.getByRole('article').count(),1);
  await deck.getByRole('button',{name:'Discard',exact:true}).click();
  await deck.waitFor({state:'detached'});
  await page.reload();
  await page.getByRole('row').filter({hasText:'Blueberry fan spotlight'}).getByText('Draft',{exact:true}).waitFor();
  assert.equal(await deck.count(),0);
});

test('discard follows the actual deck size and keeps the original banner draft', async t => {
  const browser=await chromium.launch();
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(4000);
  const calls=[];
  await page.route('**/api/**',route=>{calls.push(route.request().url());return route.abort();});
  await page.goto(origin+banners);
  const deck=page.getByRole('region',{name:'AI Recommendations',exact:true});
  const weekend=deck.getByRole('heading',{name:'“Weekend tasting”'});
  const blueberry=deck.getByRole('heading',{name:'“Blueberry fan spotlight”'});
  const lemon=deck.getByRole('heading',{name:'“Lemon crunch feature”'});
  const discard=deck.getByRole('button',{name:'Discard',exact:true});
  const layers=deck.locator('.ai-deck-layer');
  const nav=page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Banner',exact:true});
  const channel=page.getByRole('combobox',{name:'Sales channel'});
  await weekend.waitFor();
  assert.ok(await discard.isEnabled());
  assert.equal(await layers.count(),2);
  const frontEdge=await deck.getByRole('article').evaluate(card=>card.getBoundingClientRect().bottom);
  const backEdges=await layers.evaluateAll(cards=>cards.map(card=>card.getBoundingClientRect().bottom));
  assert.ok(backEdges.every(edge=>edge>frontEdge));
  assert.equal(new Set(backEdges).size,2);
  await deck.getByRole('button',{name:'View Recommendation',exact:true}).click();
  const name=page.getByRole('textbox',{name:'Banner name',exact:true});
  assert.equal(await name.inputValue(),'Weekend tasting');
  const draftUrl=page.url();
  await nav.click();
  await weekend.waitFor();
  await page.evaluate(()=>{
    const fetchSample=window.fetch;
    window.fetch=(url,options)=>{
      if(options?.body && JSON.parse(options.body).action==='discard'){
        window.fetch=fetchSample;
        return Promise.resolve(Response.json({error:'Could not discard this recommendation.'},{status:503}));
      }
      return fetchSample(url,options);
    };
  });
  await discard.click();
  await page.getByText('Could not discard this recommendation.',{exact:true}).waitFor();
  assert.ok(await weekend.isVisible());
  assert.equal(await layers.count(),2);
  const discardStarted=performance.now();
  await discard.click();
  await blueberry.waitFor();
  const discardedMs=performance.now()-discardStarted;
  assert.ok(discardedMs<1000);
  await deck.getByText('1 / 2',{exact:true}).waitFor();
  assert.equal(await layers.count(),1);
  const directStarted=performance.now();
  await page.reload({waitUntil:'commit'});
  await blueberry.waitFor();
  const directMs=performance.now()-directStarted;
  assert.ok(directMs<1000);
  console.log('remaining recommendation direct / discard',Math.round(directMs),'/',Math.round(discardedMs),'ms');
  await channel.selectOption('amazon');
  await weekend.waitFor();
  assert.equal(await layers.count(),2);
  await channel.selectOption('dtc');
  await blueberry.waitFor();
  for(const [width,zoom] of [[820,1.5],[1440,1],[1920,1]]){
    await page.setViewportSize({width,height:900});
    await page.evaluate(value=>{document.body.style.zoom=value;},zoom);
    assert.ok(await discard.evaluate(button=>button.getBoundingClientRect().right<=innerWidth+1));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  await discard.click();
  await lemon.waitFor();
  assert.equal(await layers.count(),0);
  assert.equal(await deck.getByRole('group',{name:'Browse recommendations'}).count(),0);
  await discard.click();
  await deck.waitFor({state:'detached'});
  const weekendRow=page.getByRole('row').filter({hasText:'Weekend tasting'});
  await page.reload();
  await weekendRow.getByText('Draft',{exact:true}).waitFor();
  assert.equal(await deck.count(),0);
  await weekendRow.getByRole('link',{name:'Weekend tasting',exact:true}).click();
  await page.waitForURL(draftUrl);
  assert.equal(await name.inputValue(),'Weekend tasting');
  await page.goto(draftUrl+'?step=review');
  await page.getByRole('button',{name:'Schedule Banner',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:'Cancel',exact:true}).click();
  assert.deepEqual(calls,[]);
});

test('legacy unconfigured sample adopts a suggestion and keeps a sibling audience edit', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:1280,height:850}});
  page.setDefaultTimeout(4000);
  const legacy = 'ee111aa9-af2f-4b22-9654-88fc181f673e';
  const edited = 'ee111aa9-af2f-4b22-9654-88fc181f673f';
  await page.addInitScript(({legacy,edited})=>{
    if(localStorage.getItem('hommio.banner-mock.v1.dtc')) return;
    const productId='f04a0000-0000-4000-8000-000000000002';
    const groupId='abc111a9-af2f-4b22-9654-88fc181f673e';
    const date=days=>new Date(Date.now()+days*86400000).toISOString();
    const name='Saved sample launch';
    const jobs=[legacy,edited].map(id=>({id,brief:{goal:name},campaign_id:id,phase:'ready',step:7,state:'manual',
      result:{plan:{name},audience:'Needs selection'}}));
    const campaigns=[legacy,edited].map(id=>{
      const group={id:groupId,type:'custom',name:id===legacy?name+' · '+groupId.slice(0,8):'Selected audience',
        cardScope:id===legacy?'batches':'all',batchIds:[],filters:[],exclusions:[],experience:{destinationType:'product',productId}};
      const draft={name,description:'Saved description',priority:3,startsAt:date(1),endsAt:date(8),
        audienceMode:'groups',audienceVersion:'sn-v1',audienceGroups:[group],
        banner:{imageUrl:'/brand-ui-assets/default-banner.webp',destinationType:'product',productId,ctaLabel:'Shop now'},
        ai:{id,source:'generated',goal:name,title:'Sample headline',detail:'Sample detail',edited:{audienceGroups:true}}};
      return {id,name,status:'draft',revision:2,blocks:[],updatedAt:date(0),draft};
    });
    localStorage.setItem('hommio.banner-mock.v1.dtc',JSON.stringify({jobs,campaigns,
      defaultBanner:{imageUrl:'/brand-ui-assets/default-banner.webp',alt:'Default Banner'}}));
  },{legacy,edited});
  const summary=page.locator('[data-ab-live-summary]');
  await page.goto(origin+banners+'/'+legacy+'?step=audience');
  await summary.getByText('54',{exact:true}).waitFor();
  assert.equal(await page.getByRole('textbox',{name:'Audience Name'}).inputValue(),'Lemon fans');
  assert.ok(await page.getByRole('checkbox',{name:'Sample Batch B02'}).isChecked());
  await page.reload();
  await summary.getByText('54',{exact:true}).waitFor();
  await page.goto(origin+banners+'/'+edited+'?step=audience');
  await summary.getByText('120',{exact:true}).waitFor();
  assert.equal(await page.getByRole('textbox',{name:'Audience Name'}).inputValue(),'Selected audience');
  assert.equal(await page.getByRole('combobox',{name:'Targeting method'}).inputValue(),'all');
});

test('recommendations stay selected and leave the deck after a successful schedule or expiry', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:1440,height:900}});
  page.setDefaultTimeout(4000);
  const calls=[];
  await page.route('**/api/**',route=>{calls.push(route.request().url());return route.abort();});
  await page.clock.install({time:new Date('2030-12-14T14:00:00Z')});
  await page.goto(origin+banners);
  const list=page.locator('main');
  const recommendation=list.locator('.ai-strip');
  const title=recommendation.getByRole('heading',{name:'“Weekend tasting”'});
  const blueberry=recommendation.getByRole('heading',{name:'“Blueberry fan spotlight”'});
  const lemon=recommendation.getByRole('heading',{name:'“Lemon crunch feature”'});
  const next=recommendation.getByRole('button',{name:'Next recommendation',exact:true});
  const previous=recommendation.getByRole('button',{name:'Previous recommendation',exact:true});
  const open=recommendation.getByRole('button',{name:'View Recommendation',exact:true});
  const nav=page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Banner',exact:true});
  await title.waitFor();
  assert.match(await recommendation.getByRole('article').innerText(),/We recommend launching “Weekend tasting” on Dec 15, 2030, 9:00 AM EST to introduce Blueberry Oat Bites to Blueberry fans\./);
  await recommendation.getByText('The image, headline, and banner draft are ready for you to review and edit.',{exact:true}).waitFor();
  assert.ok(await next.isEnabled());
  assert.ok(await previous.isDisabled());
  await recommendation.getByText('1 / 3',{exact:true}).waitFor();
  assert.equal(await recommendation.getByRole('article').count(),1);
  assert.equal(await recommendation.locator('.ai-deck-stacked').count(),1);
  assert.equal(await list.getByRole('button',{name:'Add campaign date',exact:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:/^Notifications/}).count(),0);
  assert.ok(await recommendation.evaluate(el=>Boolean(el.compareDocumentPosition(document.querySelector('main table')) & Node.DOCUMENT_POSITION_FOLLOWING)));
  await next.press('Enter');
  await blueberry.waitFor();
  assert.match(await blueberry.innerText(),/“Blueberry fan spotlight” on Dec 15, 2030, 9:00 AM EST to introduce Blueberry Oat Bites to Blueberry fans\./);
  await recommendation.getByText('2 / 3',{exact:true}).waitFor();
  await open.click();
  await list.locator('[data-field="name"]').waitFor();
  assert.equal(await list.locator('[data-field="name"]').inputValue(),'Blueberry fan spotlight');
  await nav.click();
  await blueberry.waitFor();
  await page.reload();
  await blueberry.waitFor();
  const channel=page.getByRole('combobox',{name:'Sales channel'});
  await channel.selectOption('amazon');
  await title.waitFor();
  await channel.selectOption('dtc');
  await blueberry.waitFor();
  await previous.click();
  await title.waitFor();
  await open.click();
  await list.locator('[data-field="name"]').waitFor();
  const draftUrl=page.url();
  assert.match(draftUrl,/campaigns\/[\da-f-]{36}$/);

  const clickStarted=performance.now();
  await nav.click();
  await title.waitFor();
  const clickedMs=performance.now()-clickStarted;
  assert.ok(clickedMs<1000);
  const cold=performance.now();
  await page.reload({waitUntil:'commit'});
  await title.waitFor();
  const directMs=performance.now()-cold;
  assert.ok(directMs<1000);
  console.log('sample recommendation name direct / list click',Math.round(directMs),'/',Math.round(clickedMs),'ms');
  for (const [width,zoom] of [[820,1.5],[1440,1],[1920,1]]) {
    await page.setViewportSize({width,height:900});
    await page.evaluate(value=>{document.body.style.zoom=value;},zoom);
    assert.ok(await title.isVisible());
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    assert.ok(await open.evaluate(el=>el.getBoundingClientRect().right<=innerWidth+1));
  }
  await open.click();
  await page.waitForURL(draftUrl);
  assert.equal(page.url(),draftUrl);
  const name = list.locator('[data-field="name"]');
  for (const [width,zoom] of [[820,1.5],[1440,1],[1920,1]]) {
    await page.setViewportSize({width,height:900});
    await page.evaluate(value=>{document.body.style.zoom=value;},zoom);
    assert.equal(await name.inputValue(),'Weekend tasting');
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    assert.equal(await page.locator(supplementalPanels).count(),0);
  }
  await page.goto(draftUrl+'?step=review');
  const schedule=list.getByRole('button',{name:'Schedule Banner',exact:true});
  await schedule.click();
  await page.getByRole('dialog').getByRole('button',{name:'Cancel',exact:true}).click();
  await nav.click();
  await title.waitFor();
  await page.goto(draftUrl+'?step=review');
  await page.evaluate(()=>{
    const read=window.fetch;
    window.fetch=(url,options)=>{
      if(options?.body && JSON.parse(options.body).action==='publish'){
        window.fetch=read;
        return Promise.resolve(Response.json({error:'Sample schedule failed.'},{status:422}));
      }
      return read(url,options);
    };
  });
  await schedule.click();
  await page.getByRole('dialog').getByRole('button',{name:'Confirm Schedule',exact:true}).click();
  await list.getByText('Sample schedule failed.',{exact:true}).waitFor();
  await nav.click();
  await title.waitFor();
  await page.goto(draftUrl+'?step=review');
  await schedule.click();
  await page.getByRole('dialog').getByRole('button',{name:'Confirm Schedule',exact:true}).click();
  await page.waitForURL(origin+banners);
  await blueberry.waitFor();
  await recommendation.getByText('1 / 2',{exact:true}).waitFor();
  const weekendRow=list.getByRole('row').filter({hasText:'Weekend tasting'});
  await weekendRow.getByText('Scheduled',{exact:true}).waitFor();
  await page.reload();
  await blueberry.waitFor();
  await page.clock.fastForward(6*86400000+2000);
  await lemon.waitFor();
  assert.equal(await next.count(),0);
  assert.equal(await previous.count(),0);
  assert.equal(await recommendation.locator('.ai-deck-stacked').count(),0);
  await list.getByRole('row').filter({hasText:'Blueberry fan spotlight'}).getByText('Draft',{exact:true}).waitFor();
  await page.clock.fastForward(3*86400000+2000);
  await recommendation.waitFor({state:'detached'});
  await page.reload();
  await list.getByRole('row').filter({hasText:'Lemon crunch feature'}).getByText('Draft',{exact:true}).waitFor();
  assert.equal(await recommendation.count(),0);
  assert.deepEqual(calls,[]);
});
