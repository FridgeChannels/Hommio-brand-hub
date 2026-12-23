const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { join } = require('node:path');
const { chromium } = require('playwright');

const origin = 'http://127.0.0.1:4180';
const start = origin + '/brand/magnets/campaigns/';
const id = 'dae97e40-c11d-4065-be78-0ecd12f64cbb';
const catalogProduct={id:'qa-vanilla',title:'Vanilla Crunch Bar',image_url:'/brand-ui-assets/community-samples/brownie-hero.webp'};
const storageKey = 'hommio.brand.v11.audience.sample.824.campaigns';
const audience = (page,name) => page.getByRole('region',{name,exact:true});
const metricValue = (scope,label) => scope.locator('dl > div').filter({has:scope.page().getByText(label,{exact:true})}).locator('dd');
const finalHouseholds = scope => metricValue(scope,'Final Households');
const preview = scope => scope.getByRole('button',{name:'Check audience size',exact:true}).click();
const browserForTest = () => chromium.launch({executablePath:process.env.BRAND_TEST_CHROME});

async function assertBlankSelection(select,firstChoice=null){
  const state=await select.evaluate(element=>{
    const selected=element.selectedOptions[0];
    const first=[...element.options].find(option=>!option.hidden);
    return {value:element.value,label:selected?.text,hidden:selected?.hidden,disabled:selected?.disabled,first:first?.text??null};
  });
  assert.deepEqual(state,{value:'',label:'All',hidden:true,disabled:true,first:firstChoice});
}

async function visibleTime(locator,op,value){
  const before=performance.now();
  await op();
  await locator.waitFor({state:'visible',timeout:3000});
  if(value)assert.equal(await locator.inputValue(),value);
  return Math.round(performance.now()-before);
}

async function blockDataRequests(page,account=()=>824){
  const blocked=[];
  const html=(await readFile(join(__dirname,'index.html'),'utf8')).replace('<head>','<head><base href="/brand-ui-assets/">');
  await page.route(url=>url.origin===origin&&url.pathname.startsWith('/brand/'),route=>
    route.request().resourceType()==='document'?route.fulfill({contentType:'text/html',body:html}):route.continue());
  await page.route('**/api/auth/me?*',route=>route.fulfill({json:{customer:{id:account(),nickname:'Preview QA'},access:{canWriteConfig:true}}}));
  for(const endpoint of ['**/api/admin/campaigns**','**/api/admin/products**','**/api/admin/coupons**','**/api/preview/campaigns**']){
    await page.route(endpoint,route=>{
      blocked.push([route.request().method(),new URL(route.request().url()).pathname]);
      return route.abort();
    });
  }
  await page.route('**/api/admin/campaigns/banner-products?*',route=>route.fulfill({json:{products:[catalogProduct]}}));
  return blocked;
}

function localDraft(groups,summary){
  return {id,name:'Saved preview campaign',description:'',localOnly:true,priority:3,start:'2026-12-01',startTime:'00:00',
    end:'2031-12-31',endTime:'00:00',conditions:[],audienceMode:'groups',audienceGroups:groups,audienceSummary:summary,
    bannerArtwork:'/brand-ui-assets/community-samples/brownie-hero.webp',status:'Draft'};
}

async function previewUploadedCreative(page){
  await page.getByLabel(/^(Upload|Replace) Image$/).setInputFiles(join(__dirname,'community-samples','brownie-hero.webp'));
  await page.locator('[data-creative-image][src^="data:image/"]').waitFor();
}

async function openNewBrowserDraft(page){
  const fixture={...localDraft([],null),id:'new',creationKey:id,name:''};
  await page.addInitScript(({key,fixture})=>{
    if(!localStorage.getItem(key))localStorage.setItem(key,JSON.stringify({new:fixture}));
  },{key:storageKey,fixture});
  await page.goto(start+'new?preview=local&channel=dtc');
  await page.getByText('new · Browser preview',{exact:true}).waitFor();
}

const summaryFor = groups => ({matching:18,unique:18,overlapping:0,eligible:48,lastUpdated:'2026-12-03T00:00:00Z',
  groups:groups.map((group,index)=>({id:group.id,priority:index+1,matching:index?0:18,final:index?0:18,covered:48}))});

test('new Banner keeps its name and targeting after refreshing Audience, and focuses genuinely missing names', async t=>{
  const browser=await browserForTest();
  t.after(()=>browser.close());
  const account={customer:{id:826},authUser:{id:'banner-qa'},access:{canWriteConfig:true}};
  const html=(await readFile(join(__dirname,'index.html'),'utf8')).replace('<head>',
    '<head><base href="/brand-ui-assets/"><script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script>');
  const page=await browser.newPage({viewport:{width:1003,height:886},timezoneId:'America/Los_Angeles'});
  page.setDefaultTimeout(3500);
  page.on('pageerror',error=>t.diagnostic(error.stack||error.message));
  let saved;
  await page.route(url=>url.origin===origin&&url.pathname.startsWith('/brand/'),route=>route.request().resourceType()==='document'?route.fulfill({contentType:'text/html',body:html}):route.continue());
  await page.route('**/api/**',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/api/auth/me')return route.fulfill({json:account});
    if(path.endsWith('/audience/preview'))return route.fulfill({json:summaryFor(route.request().postDataJSON().groups)});
    if(path.endsWith('/audience'))return route.fulfill({json:{batches:[],filters:[]}});
    if(path.endsWith('/banner-products'))return route.fulfill({json:{products:[catalogProduct]}});
    if(path.endsWith('/campaigns')&&route.request().method()==='POST'){
      saved=route.request().postDataJSON().data;
      return route.fulfill({json:{id,status:'draft'}});
    }
    if(path.endsWith('/campaigns'))return route.fulfill({json:{campaigns:saved?[{...saved,id,status:'draft',draft:saved,blocks:[]}]:[]}});
    return route.fulfill({json:{}});
  });
  const name=page.getByRole('textbox',{name:'Banner name',exact:true});
  const next=page.getByRole('button',{name:'Next',exact:true});
  const headerActions=page.locator('.page-head .heading-actions').getByRole('button');
  const steps=page.getByRole('navigation',{name:'Banner steps'});
  const heading=page.getByRole('heading',{name:'Winter product launch',exact:true});
  const summary=page.getByRole('complementary',{name:'Audience Summary'});
  const matched=metricValue(summary,'Matched magnets').getByText('18',{exact:true});
  const rule=page.getByRole('textbox',{name:'Audience Name',exact:true});
  await page.goto(start+'new?step=basic&channel=dtc');
  await name.waitFor();
  assert.match(await page.locator('[data-workspace-time-zone]').innerText(),/^Your time · America\/Los_Angeles$/);
  await page.getByLabel('Starts',{exact:true}).fill('2027-07-01T09:15');
  await page.getByLabel('Ends',{exact:true}).fill('2027-12-01T09:15');
  assert.equal(await page.locator('[data-workspace-time-zone]').innerText(),'Your time · America/Los_Angeles');
  assert.equal(await page.locator('[data-personal-schedule-time]').count(),0);
  assert.doesNotMatch(await page.locator('.mx-form').innerText(),/E[DS]T|New_York/);
  assert.deepEqual(await headerActions.allTextContents(),['Save draft']);
  await name.pressSequentially('Winter product launch');
  const entry=await visibleTime(rule,()=>next.click());
  assert.equal(await rule.inputValue(),'Winter product launch audience');
  assert.deepEqual(await headerActions.allTextContents(),['Save draft']);
  await rule.fill('Winter customers');
  await matched.waitFor();
  assert.equal(await heading.count(),1);
  const before=performance.now();
  await page.reload({waitUntil:'commit'});
  await rule.waitFor();
  assert.equal(await heading.count(),1,'the name shown on Audience should survive reload');
  assert.equal(await rule.inputValue(),'Winter customers');
  t.diagnostic(`visible name and targeting ms reload=${Math.round(performance.now()-before)} step=${entry}`);
  await matched.waitFor();
  assert.equal(await page.locator('.ab-heading').count(),0);
  await next.click();
  await page.getByLabel('Banner type').waitFor();
  assert.deepEqual(await headerActions.allTextContents(),['Save draft']);
  assert.equal(await page.getByRole('heading',{name:'Creative',exact:true}).count(),0);
  assert.equal(await page.getByRole('heading',{name:'Banner image preview',exact:true}).count(),1);
  await steps.getByRole('button',{name:/Basic Information/}).click();
  assert.equal(await name.inputValue(),'Winter product launch');
  assert.equal(await page.getByRole('heading',{name:'Basic information',exact:true}).count(),0);
  await page.getByRole('button',{name:'Save draft',exact:true}).click();
  await page.waitForURL('**/campaigns/'+id);
  assert.equal(saved.name,'Winter product launch');
  assert.equal(saved.audienceGroups[0].name,'Winter customers');
  assert.equal(saved.startsAt,'2027-07-01T16:15:00.000Z');
  assert.equal(saved.endsAt,'2027-12-01T17:15:00.000Z');
  await page.goto(origin+'/brand/settings/account?channel=dtc');
  await page.getByRole('combobox',{name:'Display time zone',exact:true}).selectOption('America/Chicago');
  await page.goto(start+id+'?step=basic&channel=dtc');
  await page.getByText('Your time · America/Chicago',{exact:true}).waitFor();
  assert.equal(await page.getByLabel('Starts',{exact:true}).inputValue(),'2027-07-01T11:15');
  assert.equal(await page.getByLabel('Ends',{exact:true}).inputValue(),'2027-12-01T11:15');
  await page.getByRole('button',{name:'Save draft',exact:true}).click();
  await page.getByText('Draft saved.',{exact:true}).waitFor();
  assert.equal(saved.startsAt,'2027-07-01T16:15:00.000Z');
  assert.equal(saved.endsAt,'2027-12-01T17:15:00.000Z');
  await page.goto(start+'new?step=audience&channel=dtc');
  await matched.waitFor();
  await next.click();
  await name.waitFor();
  assert.equal(await name.inputValue(),'');
  assert.equal(await name.evaluate(el=>el===document.activeElement),true);
  assert.equal(new URL(page.url()).searchParams.get('step'),'basic');
  assert.equal(await page.getByRole('alert').textContent(),'Enter a banner name to continue.');
  await name.fill('Unsaved temporary launch');
  await page.goto(start.slice(0,-1));
  await page.getByRole('link',{name:'Create Banner',exact:true}).click();
  await name.waitFor();
  assert.equal(await name.inputValue(),'','Explicitly creating a new Banner must start with a blank title.');
});

test('registered Banner previews OR rules as one audience and shows only the deduplicated reach', async t => {
  const browser=await browserForTest();
  const html=(await readFile(join(__dirname,'index.html'),'utf8')).replace('<head>','<head><base href="/brand-ui-assets/">');
  try {
    for(const [width,zoom,channel] of [[809,1,'dtc'],[1259,1,'dtc'],[1920,1,'amazon'],[1150,1.5,'dtc']]){
      const context=await browser.newContext({viewport:{width,height:886}});
      await context.addInitScript(zoom=>addEventListener('DOMContentLoaded',()=>{document.documentElement.style.zoom=zoom;}),zoom);
      const page=await context.newPage();
      page.setDefaultTimeout(3500);
      const errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      const first={id:'b186d1a9-5d87-4be5-82e8-53166fcb9dd8',type:'custom',name:'All',cardScope:'all',batchIds:[],filters:[],exclusions:[]};
      const batchId='8d675b70-7928-44dc-95d5-903695a02ae7';
      const report=groups=>({eligible:6,unique:6,matching:groups.length===1?6:8,overlapping:groups.length===1?0:2,
        verifiedPersonal:groups.some(group=>group.filters.flat().some(rule=>rule.filter==='klaviyo_segment')),
        lastUpdated:'2026-12-07T01:44:00Z',groups:groups.map((group,index)=>({id:group.id,matching:index?2:6,final:index?2:6}))});
      let draft={name:'Saved Banner',priority:3,startsAt:'2026-12-01T00:00:00Z',endsAt:'2099-01-01T00:00:00Z',
        audienceMode:'groups',audienceVersion:'sn-v1',audienceGroups:[first],audienceSummary:report([first]),
        banner:{imageUrl:origin+'/brand-ui-assets/community-samples/brownie-hero.webp',destinationType:'activity',url:'https://example.com/banner'}};
      const requests=[];
      let fail=false, zero=false, delayed, catalogFails=false, personal=false;
      await page.route('**/brand/magnets/campaigns/**',route=>route.fulfill({contentType:'text/html',body:html}));
      await page.route('**/api/**',async route=>{
        const request=route.request(),url=new URL(request.url()),path=url.pathname;
        if(path==='/api/auth/me')return route.fulfill({json:{customer:{id:826},access:{canWriteConfig:true}}});
        if(path.endsWith('/audience/preview')){
          const {groups}=request.postDataJSON();
          requests.push([url.searchParams.get('channel'),groups]);
          if(delayed&&groups[1]?.cardScope==='all'){
            const pending=delayed;
            delayed=null;
            pending.started.resolve();
            await pending.release.promise;
            await route.fulfill({json:{...report(groups),unique:2}}).catch(()=>{});
            pending.finished.resolve();
            return;
          }
          if(fail){fail=false;return route.fulfill({status:503,json:{error:'Service unavailable'}});}
          if(personal)return route.fulfill({json:{unique:null,groups:groups.map(group=>({id:group.id,requiresLogin:true}))}});
          return route.fulfill({json:zero?{...report(groups),unique:0,matching:0,overlapping:0,
            groups:groups.map(group=>({id:group.id,matching:0,final:0}))}:report(groups)});
        }
        if(path.endsWith('/audience')&&catalogFails)return route.fulfill({status:503,json:{error:'Loading audience options took too long.'}});
        if(path.endsWith('/audience'))return route.fulfill({json:{batches:[{id:batchId,label:'Winter Batch'}],filters:[
          {key:'shopping_list_interest',label:'Shopping List Interest',multiple:true,options:[{value:'Coffee',label:'Coffee'}]},
          {key:'purchase_intent',label:'Purchase Intent',options:[{value:'High',label:'High'}]},
          {key:'replenishment_cycle',label:'Replenishment Cycle',options:[{value:'Weekly',label:'Weekly'}]},
          {key:'household_size',label:'Household Size',options:[{value:'2',label:'2'}]},
          {key:'klaviyo_segment',label:'Klaviyo segment',multiple:true,options:[{value:'loyal',label:'Loyal Fans'}]},
        ]}});
        if(path.endsWith('/campaigns')&&request.method()==='POST'){
          draft=request.postDataJSON().data;
          return route.fulfill({json:{id}});
        }
        if(path.endsWith('/campaigns'))return route.fulfill({json:{campaigns:[{...draft,id,status:'draft',revision:1,draft,blocks:[]}]}});
        if(path.endsWith('/editor'))return route.fulfill({json:{products:[],surveys:[],rewardCoupons:[]}});
        return route.fulfill({json:{}});
      });
      const edit=start+id+'?step=audience&channel='+channel;
      const cards=page.locator('[data-audience-card]'),rule=cards.first(),second=cards.nth(1);
      const ruleName=rule.getByRole('textbox',{name:'Audience Name',exact:true});
      const summary=page.getByRole('complementary',{name:'Audience Summary'});
      const previewButton=summary.getByRole('button',{name:'Check audience size',exact:true});
      const absent=/\bgroups?\b|Total Matching|Overlapping|audiences previewed|Preview details/i;
      const matched=metricValue(summary,'Matched magnets');
      const direct=await visibleTime(matched.getByText('6',{exact:true}),()=>page.goto(edit,{waitUntil:'commit'}));
      assert.equal(await summary.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(233, 240, 242)');
      assert.equal(await previewButton.count(),0);
      assert.equal(await page.getByRole('heading',{name:'Targeting rules',exact:true}).count(),0);
      assert.equal(await page.getByText('Cards that match any rule are included.',{exact:true}).count(),0);
      const range=rule.getByLabel('Targeting method');
      const addRule=page.getByRole('button',{name:'Add another rule',exact:true});
      const removeRule=page.getByRole('button',{name:'Remove rule',exact:true});
      assert.equal(await range.inputValue(),'all');
      assert.equal(await addRule.count(),0);
      assert.equal(await removeRule.count(),0);
      assert.equal(await range.locator('option:checked').textContent(),'All');
      assert.deepEqual(await range.locator('option').allTextContents(),['All','By batch']);
      await range.selectOption({label:'All'});
      assert.equal(await range.locator('option:checked').textContent(),'All');
      assert.equal(await rule.getByRole('button',{name:'Check audience size',exact:true}).count(),0);
      assert.equal(await metricValue(summary,'Matched magnets').textContent(),'6');
      assert.doesNotMatch(await page.locator('.ab-page').innerText(),absent);
      const savedSecond={...first,id:'91fc2c41-9d7c-4ead-97ed-7f4ba9577a2b',name:'Rule 2'};
      draft={...draft,audienceGroups:[first,savedSecond],audienceSummary:null};
      await page.goto(edit,{waitUntil:'commit'});
      const secondName=second.getByRole('textbox',{name:'Audience Name',exact:true});
      assert.equal(await secondName.inputValue(),savedSecond.name);
      assert.equal(await addRule.count(),0);
      assert.equal(await removeRule.count(),0);
      assert.equal(await page.locator('.ab-build > .ab-or').innerText(),'OR');
      await matched.getByText('6',{exact:true}).waitFor();
      await secondName.fill('');
      await summary.getByText('Enter an audience name.',{exact:true}).waitFor();
      await secondName.fill('Winter shoppers');
      const secondRange=second.getByLabel('Targeting method');
      await secondRange.selectOption({label:'By batch'});
      assert.equal(await secondRange.inputValue(),'batches');
      await summary.getByText('Select at least one batch.',{exact:true}).waitFor();
      assert.equal(await matched.textContent(),'—');
      await second.getByLabel('Winter Batch').check();
      const filterActions=second.locator('.ab-filter-actions');
      const addFilter=filterActions.getByRole('button',{name:'Add Filter',exact:true});
      const choose=filterActions.getByRole('button',{name:'Add condition',exact:true});
      const addAnd=filterActions.getByRole('button',{name:'Add AND condition',exact:true});
      const addOr=filterActions.getByRole('button',{name:'Add OR condition',exact:true});
      assert.equal(await second.locator('.ab-filter-head button').count(),0);
      assert.deepEqual(await filterActions.getByRole('button').allTextContents(),['Add Filter']);
      assert.equal(await addFilter.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(235, 235, 235)');
      await addFilter.click();
      assert.deepEqual(await filterActions.getByRole('button').allTextContents(),['Add condition']);
      const [topBorder,bottomBorder,clauseBorder]=await second.locator('.ab-filters').evaluate(el=>{
        const style=getComputedStyle(el);
        return [style.borderBlockStartWidth,style.borderBlockEndWidth,getComputedStyle(el.querySelector('.ab-clause')).borderBlockEndWidth];
      });
      assert.equal(topBorder,'0px');
      assert.equal(bottomBorder,'0px');
      assert.ok(parseFloat(clauseBorder)>0);
      const attributes=second.getByRole('combobox',{name:'Filter by',exact:true});
      const operator=second.getByRole('combobox',{name:'Condition',exact:true});
      const values=second.getByRole('combobox',{name:'Value',exact:true});
      assert.deepEqual(await attributes.locator('optgroup[label="Shopping Behavior"] option').allTextContents(),[
        'Items on shopping list','Recent product interest','Reported restock frequency',
      ]);
      for(const pending of [operator,values]){
        assert.equal(await pending.isDisabled(),true);
        assert.equal(await pending.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(255, 255, 255)');
        await assertBlankSelection(pending);
      }
      const removeFirst=second.getByRole('button',{name:'Remove filter 1',exact:true});
      assert.equal(await removeFirst.textContent(),'');
      assert.equal(await removeFirst.locator('svg path').getAttribute('d'),'m6 6 12 12M6 18 18 6');
      await removeFirst.click();
      assert.equal(await attributes.count(),0);
      assert.equal(await cards.count(),2);
      await addFilter.click();
      await attributes.first().selectOption('purchase_intent');
      assert.equal(await operator.isEnabled(),true);
      assert.equal(await values.first().isEnabled(),true);
      await values.first().selectOption('High');
      assert.equal(await second.getByRole('button',{name:'Add Filter',exact:true}).count(),0);
      await choose.press('ArrowDown');
      assert.equal(await choose.getAttribute('aria-expanded'),'true');
      assert.equal(await addAnd.evaluate(el=>document.activeElement===el),true);
      await addAnd.press('Escape');
      assert.equal(await choose.getAttribute('aria-expanded'),'false');
      assert.equal(await choose.evaluate(el=>document.activeElement===el),true);
      await choose.click();
      await addAnd.press('Enter');
      assert.equal(await choose.getAttribute('aria-expanded'),'false');
      assert.equal(await second.locator('.ab-clause').count(),1);
      assert.equal(await attributes.count(),2);
      await second.getByRole('button',{name:'Remove filter 2',exact:true}).click();
      await choose.click();
      await addOr.click();
      const innerOr=second.locator('.ab-filters > .ab-or');
      assert.equal(await innerOr.innerText(),'OR');
      assert.deepEqual(await innerOr.evaluate(el=>['::before','::after'].map(side=>getComputedStyle(el,side).content)),['none','none']);
      await attributes.last().selectOption('household_size');
      await values.last().selectOption('2');
      const clauses=second.locator('.ab-clause');
      await choose.click();
      await addAnd.click();
      assert.equal(await clauses.first().locator('.ab-filter-row').count(),1);
      assert.equal(await clauses.last().locator('.ab-filter-row').count(),2);
      const removeSecond=second.getByRole('button',{name:'Remove filter 2',exact:true});
      assert.equal(await removeSecond.textContent(),'');
      assert.equal(await removeSecond.locator('svg path').getAttribute('d'),'m6 6 12 12M6 18 18 6');
      await removeSecond.press('Enter');
      assert.deepEqual(await attributes.evaluateAll(controls=>controls.map(control=>control.value)),['purchase_intent','household_size']);
      await clauses.first().getByRole('button',{name:'Add AND condition',exact:true}).click();
      await attributes.nth(1).selectOption('household_size');
      fail=true;
      await values.nth(1).selectOption('2');
      await summary.getByRole('alert').filter({hasText:'Could not calculate matching cards'}).waitFor();
      await summary.getByRole('button',{name:'Try again',exact:true}).click();
      await metricValue(summary,'Matched magnets').getByText('6',{exact:true}).waitFor();
      assert.deepEqual(requests.at(-1),requests.at(-2));
      const [requestChannel,rules]=requests.at(-1);
      assert.equal(requestChannel,channel);
      assert.deepEqual(rules[0],first);
      assert.deepEqual(rules[1].batchIds,[batchId]);
      assert.deepEqual(rules[1].filters,[[{filter:'purchase_intent',operator:'is',values:['High']},
        {filter:'household_size',operator:'is',values:['2']}],[{filter:'household_size',operator:'is',values:['2']}]]);
      assert.equal(await summary.locator('dt').count(),1);
      assert.doesNotMatch(await page.locator('.ab-page').innerText(),absent);
      await page.getByRole('button',{name:'Save draft',exact:true}).click();
      await page.getByText('Draft saved.',{exact:true}).waitFor();
      await page.goto(edit,{waitUntil:'commit'});
      await metricValue(summary,'Matched magnets').getByText('6',{exact:true}).waitFor();
      assert.equal(await secondName.inputValue(),'Winter shoppers');
      assert.equal(await secondRange.locator('option:checked').textContent(),'By batch');
      assert.equal(await second.getByLabel('Winter Batch').isChecked(),true);
      await page.getByRole('button',{name:'01 Basic Information',exact:true}).click();
      const switched=await visibleTime(matched.getByText('6',{exact:true}),()=>page.getByRole('button',{name:'02 Audience',exact:true}).click());
      assert.ok(direct<1000&&switched<1000,`Saved rule ${direct}/${switched} ms`);
      const noOverflow=await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1);
      assert.equal(noOverflow,true,`viewport ${width} zoom ${zoom}`);
      await page.getByRole('button',{name:'Next',exact:true}).click();
      await page.getByRole('button',{name:'Next',exact:true}).click();
      const review=page.getByRole('region',{name:'Banner review'});
      await metricValue(review,'Matched magnets').getByText('6',{exact:true}).waitFor();
      assert.equal(await review.getByRole('heading',{name:'Targeting rules',exact:true}).count(),1);
      assert.doesNotMatch(await review.innerText(),absent);
      zero=true;
      await page.getByRole('button',{name:'02 Audience',exact:true}).click();
      await metricValue(summary,'Matched magnets').getByText('0',{exact:true}).waitFor();
      await secondRange.selectOption({label:'All'});
      assert.equal(await secondRange.inputValue(),'all');
      assert.equal(await secondRange.locator('option:checked').textContent(),'All');
      assert.equal(await second.getByLabel('Winter Batch').count(),0);
      await metricValue(summary,'Matched magnets').getByText('0',{exact:true}).waitFor();
      assert.equal(requests.at(-1)[1][1].cardScope,'all');
      assert.deepEqual(requests.at(-1)[1][1].batchIds,[]);
      if(width===1259){
        const slow={started:Promise.withResolvers(),release:Promise.withResolvers(),finished:Promise.withResolvers()};
        delayed=slow;
        await secondRange.selectOption('batches');
        await second.getByLabel('Winter Batch').check();
        await matched.getByText('0',{exact:true}).waitFor();
        const previousCount=requests.length;
        await secondRange.selectOption('all');
        await slow.started.promise;
        await secondRange.selectOption('batches');
        await second.getByLabel('Winter Batch').check();
        await matched.getByText('0',{exact:true}).waitFor();
        assert.equal(requests.length,previousCount+2);
        slow.release.resolve();
        await slow.finished.promise;
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(resolve)));
        assert.equal(await matched.textContent(),'0');
        assert.ok(await second.getByLabel('Winter Batch').evaluate(el=>el===document.activeElement));
      }
      await page.goto(start+'new?step=audience&channel='+channel,{waitUntil:'commit'});
      assert.equal(await ruleName.inputValue(),'Audience 1');
      assert.equal(await page.locator('main .page-head').getByText('new · Banner workspace',{exact:true}).count(),0);
      assert.equal(await range.locator('option:checked').textContent(),'All');
      assert.equal(await range.inputValue(),'all');
      if(channel==='dtc'){
        const zeroExplanation=summary.getByText('Matching customer-based filters requires cards linked to verified customer profiles. If cards have not been distributed or customers have not signed in yet, 0 matches is expected.',{exact:true});
        await matched.getByText('0',{exact:true}).waitFor();
        assert.equal(await zeroExplanation.count(),0,'An ordinary zero must not imply that customer sign-in is required.');
        await rule.getByRole('button',{name:'Add Filter',exact:true}).click();
        await rule.locator('[data-key="filter"]').selectOption('klaviyo_segment');
        await rule.getByLabel('Loyal Fans',{exact:true}).check();
        const zeroStart=performance.now();
        await matched.getByText('0',{exact:true}).waitFor();
        await zeroExplanation.waitFor();
        assert.ok(performance.now()-zeroStart<1000);
        assert.ok(await zeroExplanation.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1));
        zero=false;
        await rule.getByRole('combobox',{name:'Condition',exact:true}).selectOption('all');
        await matched.getByText('6',{exact:true}).waitFor();
        await summary.getByText('Based on verified customer data.',{exact:true}).waitFor();
        assert.equal(await zeroExplanation.count(),0);
        zero=true;
        await rule.getByRole('button',{name:'Remove filter 1',exact:true}).click();
        await matched.getByText('0',{exact:true}).waitFor();
        assert.equal(await zeroExplanation.count(),0);
      }
      if(width===1259){
        catalogFails=true;
        await page.reload({waitUntil:'commit'});
        await page.getByRole('alert').getByText('Loading audience options took too long.',{exact:true}).waitFor();
        await summary.getByText('Audience options are unavailable.',{exact:true}).waitFor();
        assert.equal(await summary.getByText('Loading audience options…',{exact:true}).count(),0);
        catalogFails=false;
        personal=true;
        await page.getByRole('button',{name:'Try again',exact:true}).click();
        await summary.getByText('Customer sign-in is required to determine coverage.',{exact:true}).waitFor();
        assert.equal(await matched.textContent(),'—');
      }
      assert.deepEqual(errors,[]);
      t.diagnostic(`${channel} ${width}px ${zoom}x saved rule direct/step ${direct}/${switched} ms`);
      await context.close();
    }
  } finally {
    await browser.close();
  }
});

test('Banner shows batch options and estimates a batch while the filter catalog is still loading', async () => {
  const browser=await browserForTest();
  let finishCatalog;
  const catalog=new Promise(resolve=>{finishCatalog=resolve;});
  try {
    const page=await browser.newPage();
    const html=(await readFile(join(__dirname,'index.html'),'utf8')).replace('<head>','<head><base href="/brand-ui-assets/">');
    await page.route('**/brand/magnets/campaigns/**',route=>route.fulfill({contentType:'text/html',body:html}));
    await page.route('**/api/**',async route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.pathname==='/api/auth/me')return route.fulfill({json:{customer:{id:826},access:{canWriteConfig:true}}});
      if(url.pathname.endsWith('/audience')&&url.searchParams.get('scope')==='estimate'){
        await catalog;
        return route.fulfill({json:{filters:[]}});
      }
      if(url.pathname.endsWith('/audience')&&url.searchParams.get('scope')==='batches'){
        return route.fulfill({json:[{id:'8d675b70-7928-44dc-95d5-903695a02ae7',label:'Winter Batch'}]});
      }
      if(url.pathname.endsWith('/audience/preview')){
        const {groups}=request.postDataJSON();
        const size=groups[0].cardScope==='batches'?1000:3000;
        return route.fulfill({json:{estimate:true,snapshotId:1,lastUpdated:'2026-12-09T01:00:00Z',
          unique:size,groups:groups.map(group=>({id:group.id,matching:size,final:size}))}});
      }
      return route.fulfill({json:{}});
    });
    await page.goto(start+'new?step=audience&channel=dtc',{waitUntil:'commit'});
    const summary=page.getByRole('complementary',{name:'Audience Summary'});
    await metricValue(summary,'Matched magnets').getByText('3,000',{exact:true}).waitFor({timeout:3000});
    await page.getByLabel('Targeting method',{exact:true}).selectOption({label:'By batch'});
    await page.getByRole('checkbox',{name:'Winter Batch'}).check();
    await metricValue(summary,'Matched magnets').getByText('1,000',{exact:true}).waitFor({timeout:3000});
    assert.doesNotMatch(await summary.innerText(),/Estimate as of/);
    assert.ok(await page.getByText('Loading card audience…',{exact:true}).isVisible());
  } finally {
    finishCatalog();
    await browser.close();
  }
});

test('Banner first step offers five priority choices and puts Back at the upper left', async () => {
  const browser=await browserForTest();
  try {
    const page=await browser.newPage({viewport:{width:809,height:749}});
    page.setDefaultTimeout(3500);
    await blockDataRequests(page);
    await openNewBrowserDraft(page);
    const priority=page.getByRole('combobox',{name:'Priority',exact:true});
    const back=page.getByRole('link',{name:'Back to banners',exact:true});
    const header=page.locator('main .page-head');
    const footer=page.locator('.mx-wizard-foot');
    await priority.waitFor();
    assert.deepEqual(await priority.getByRole('option').allTextContents(),['1','2','3','4','5']);
    assert.equal(await priority.inputValue(),'3');
    assert.equal(await header.getByRole('link',{name:'Back to banners',exact:true}).count(),1);
    assert.equal(await footer.getByRole('link',{name:'Back to banners',exact:true}).count(),0);
    for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
      await page.setViewportSize({width,height:850});
      await page.evaluate(zoom=>{document.documentElement.style.zoom=zoom;},zoom);
      assert.ok(await back.evaluate(el=>el.getBoundingClientRect().right<=el.parentElement.querySelector('h1').getBoundingClientRect().left+1));
    }
    await page.getByRole('textbox',{name:'Banner name',exact:true}).fill('Five positions');
    await priority.selectOption('5');
    await footer.getByRole('button',{name:'Next',exact:true}).click();
    const switched=await visibleTime(priority,()=>footer.getByRole('button',{name:'Previous',exact:true}).click(),'5');
    await page.getByRole('button',{name:'Save draft',exact:true}).click();
    await page.getByRole('status').filter({hasText:'Draft saved in this browser.'}).waitFor();
    const direct=await visibleTime(priority,()=>page.reload({waitUntil:'domcontentloaded'}),'5');
    assert.ok(direct<1000&&switched<1000,`Saved priority direct/step ${direct}/${switched} ms`);
    console.log(`Saved Banner priority ${direct}/${switched} ms (direct/step)`);
    await header.getByRole('link',{name:'Back to previous page',exact:true}).click();
    await page.waitForURL(url=>url.pathname==='/brand/magnets/campaigns/new');
    await back.click();
    assert.equal(new URL(page.url()).pathname,'/brand/magnets/campaigns');
  } finally {
    await browser.close();
  }
});

test('Banner legacy priority requires an explicit new choice before continuing or saving', async () => {
  const browser=await browserForTest();
  try {
    const page=await browser.newPage();
    page.setDefaultTimeout(3500);
    await blockDataRequests(page);
    const fixture={...localDraft([],null),priority:97};
    await page.addInitScript(({key,fixture})=>localStorage.setItem(key,JSON.stringify({[fixture.id]:fixture})),{key:storageKey,fixture});
    await page.goto(start+id+'?preview=local&step=basic&channel=dtc');
    const priority=page.getByRole('combobox',{name:'Priority',exact:true});
    assert.equal(await priority.inputValue(),'');
    assert.match(await priority.getAttribute('aria-describedby'),/priority/);
    await page.getByText(/Saved priority: 97/).waitFor();
    await page.getByRole('button',{name:'Next',exact:true}).click();
    const message=page.getByRole('alert').filter({hasText:'Choose a priority from 1 to 5.'});
    await message.waitFor();
    await page.getByRole('button',{name:'Save draft',exact:true}).click();
    await message.waitFor();
    assert.equal(await page.evaluate(({key,id})=>JSON.parse(localStorage.getItem(key))[id].priority,{key:storageKey,id}),97);
    await priority.selectOption('2');
    await page.getByRole('button',{name:'Save draft',exact:true}).click();
    await page.getByRole('status').filter({hasText:'Draft saved in this browser.'}).waitFor();
    assert.equal(Number(await page.evaluate(({key,id})=>JSON.parse(localStorage.getItem(key))[id].priority,{key:storageKey,id})),2);
  } finally {
    await browser.close();
  }
});

test('single-audience Creative combines product selection with image confirmation', async () => {
  const browser=await browserForTest();
  try {
    const page=await browser.newPage({viewport:{width:809,height:850}});
    page.setDefaultTimeout(3500);
    await blockDataRequests(page);
    await openNewBrowserDraft(page);
    const next=page.getByRole('button',{name:'Next',exact:true});
    await page.getByRole('textbox',{name:'Banner name',exact:true}).fill('Winter Banner');
    await next.click();
    const group=audience(page,'Audience 1');
    await group.getByRole('combobox',{name:'Filter by',exact:true}).selectOption('purchase_intent');
    await group.getByRole('combobox',{name:'Value',exact:true}).selectOption('High');
    await preview(group);
    await finalHouseholds(group).getByText('18',{exact:true}).waitFor();
    await next.click();
    const product=page.getByRole('combobox',{name:'Product',exact:true});
    await product.waitFor();
    assert.equal(await product.count(),1);
    assert.equal(await page.getByRole('combobox',{name:'Banner type',exact:true}).inputValue(),'product');
    assert.equal(await page.getByRole('combobox',{name:'Coupon',exact:true}).count(),0);
    assert.equal(await page.getByRole('textbox',{name:/Offer title|Offer details/}).count(),0);
    await product.selectOption(catalogProduct.id);
    await previewUploadedCreative(page);
    await next.click();
    await page.getByRole('heading',{name:'Audience Summary',exact:true}).waitFor();
    await page.getByText(catalogProduct.title,{exact:true}).waitFor();
    const switched=await visibleTime(product,()=>page.getByRole('button',{name:'03 Creative',exact:true}).click(),catalogProduct.id);
    await page.getByRole('button',{name:'Save draft',exact:true}).click();
    await page.getByRole('status').filter({hasText:'Draft saved in this browser.'}).waitFor();
    const oldUrl=new URL(page.url());
    oldUrl.searchParams.set('step','experience');
    const direct=await visibleTime(product,()=>page.goto(oldUrl.href,{waitUntil:'domcontentloaded'}),catalogProduct.id);
    assert.ok(direct<1000&&switched<1000);
    console.log(`Saved Banner product ${direct}/${switched} ms (direct/step)`);
  } finally {
    await browser.close();
  }
});

test('audiences preview all matches independently without group priority', async () => {
  const browser=await browserForTest();
  try {
    const page=await browser.newPage({viewport:{width:1259,height:886}});
    page.setDefaultTimeout(3000);
    let account=824;
    const blocked=await blockDataRequests(page,()=>account);
    await openNewBrowserDraft(page);
    await page.getByRole('textbox',{name:'Banner name',exact:true}).fill('Browser audience test');
    await page.getByRole('button',{name:'Next',exact:true}).click();
    const first=audience(page,'Audience 1'),second=audience(page,'Audience 2');
    await first.waitFor();
    const summary=page.getByRole('complementary',{name:'Audience Summary'});
    assert.deepEqual(await summary.getByRole('heading').allTextContents(),['Audience Summary']);
    assert.equal(await page.getByRole('combobox',{name:'Audience Source',exact:true}).count(),0);
    const attribute=first.getByRole('combobox',{name:'Filter by',exact:true});
    const [nameBox,countBox,filterBox,addBox,removeBox,previewBox,cardBox]=await Promise.all([
      first.getByRole('textbox',{name:'Audience Name',exact:true}).boundingBox(),finalHouseholds(first).boundingBox(),attribute.boundingBox(),
      first.getByRole('button',{name:'Add Filter',exact:true}).boundingBox(),first.getByRole('button',{name:'Remove Audience',exact:true}).boundingBox(),
      first.getByRole('button',{name:'Check audience size',exact:true}).boundingBox(),first.boundingBox(),
    ]);
    assert.ok(countBox.y<filterBox.y&&countBox.x>nameBox.x+nameBox.width,'The name and count should share the card header');
    assert.ok(addBox.y<filterBox.y,'Add Filter should sit above the filter rows');
    assert.ok(previewBox.x-(removeBox.x+removeBox.width)<=16&&removeBox.y===previewBox.y,'The footer actions should sit together');
    assert.ok(cardBox.height<370,'The initial card should use a compact height');
    await first.getByRole('textbox',{name:'Audience Name',exact:true}).fill('Interested shoppers');
    await audience(page,'Interested shoppers').getByRole('textbox',{name:'Audience Name',exact:true}).fill('Audience 1');
    await assertBlankSelection(attribute,'Product Category');
    assert.deepEqual(await attribute.locator('optgroup').evaluateAll(groups=>groups.map(group=>group.children.length)),[6,6,3,3,2]);
    await preview(first);
    await first.getByText('Select at least one filter',{exact:true}).waitFor();
    assert.equal(await attribute.getAttribute('aria-invalid'),'true');
    await attribute.selectOption('purchase_intent');
    await first.getByRole('combobox',{name:'Value',exact:true}).selectOption('High');
    assert.equal(await finalHouseholds(first).textContent(),'—');
    await preview(first);
    await finalHouseholds(first).getByText('18',{exact:true}).waitFor();

    await page.getByRole('button',{name:'Add Another Audience',exact:true}).click();
    await second.getByRole('combobox',{name:'Filter by',exact:true}).selectOption('purchase_intent');
    await second.getByRole('combobox',{name:'Value',exact:true}).selectOption('High');
    await preview(second);
    await finalHouseholds(second).getByText('18',{exact:true}).waitFor();
    await second.getByText('Preview details',{exact:true}).click();
    assert.equal(await second.getByText('Already Assigned',{exact:true}).count(),0);
    assert.deepEqual(await summary.getByRole('heading').allTextContents(),['Audience Summary']);
    assert.equal(await metricValue(summary,'Unique Households').textContent(),'18');
    assert.deepEqual(await summary.locator('dt').allTextContents(),['Unique Households']);
    assert.equal(await summary.getByRole('button',{name:/Move Audience/}).count(),0);
    assert.equal(await finalHouseholds(first).textContent(),'18');
    await attribute.selectOption('price_preference');
    await preview(second);
    await finalHouseholds(second).getByText('18',{exact:true}).waitFor();
    assert.equal(await finalHouseholds(first).textContent(),'—');
    await attribute.selectOption('purchase_intent');
    await first.getByRole('combobox',{name:'Value',exact:true}).selectOption('High');
    await preview(first);
    await finalHouseholds(first).getByText('18',{exact:true}).waitFor();
    await second.getByRole('combobox',{name:'Value',exact:true}).selectOption('Low');
    assert.equal(await finalHouseholds(first).textContent(),'18');
    assert.equal(await finalHouseholds(second).textContent(),'—');
    await preview(second);
    await finalHouseholds(second).getByText('15',{exact:true}).waitFor();
    await finalHouseholds(first).getByText('18',{exact:true}).waitFor();

    await second.getByRole('button',{name:'Add Filter',exact:true}).click();
    const category=second.getByRole('combobox',{name:'Filter by',exact:true}).nth(1);
    assert.equal(await category.evaluate(el=>el===document.activeElement),true);
    await category.selectOption('product_category');
    await second.getByRole('checkbox',{name:'Protein Bars',exact:true}).check();
    await preview(second);
    await finalHouseholds(second).getByText('10',{exact:true}).waitFor();
    await second.getByRole('checkbox',{name:'Snacks',exact:true}).check();
    await preview(second);
    await finalHouseholds(second).getByText('15',{exact:true}).waitFor();
    await second.getByRole('button',{name:'Remove filter 2',exact:true}).click();
    await second.getByRole('combobox',{name:'Value',exact:true}).selectOption('High');
    await preview(second);
    await finalHouseholds(second).getByText('18',{exact:true}).waitFor();

    await page.getByRole('button',{name:'Save draft',exact:true}).click();
    await page.getByRole('status').filter({hasText:'Draft saved in this browser.'}).waitFor();
    const localUrl=page.url();
    await page.reload();
    await finalHouseholds(first).getByText('18',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Next',exact:true}).click();
    const product=page.getByRole('combobox',{name:'Product',exact:true});
    await product.waitFor();
    assert.equal(await product.count(),1);
    await product.selectOption(catalogProduct.id);
    await previewUploadedCreative(page);
    await page.getByRole('button',{name:'Next',exact:true}).click();
    const experiences=page.getByRole('heading',{name:'Audience Summary',exact:true});
    await experiences.waitFor();
    await page.getByRole('heading',{name:'Audience Segments',exact:true}).waitFor();
    assert.equal(await page.getByText(catalogProduct.title,{exact:true}).count(),1);
    const review=page.getByRole('region',{name:'Banner review'});
    await metricValue(review,'Unique Households').getByText('18',{exact:true}).waitFor();
    assert.deepEqual(await review.locator('.ab-review-reach dt').allTextContents(),['Unique Households']);
    const groups=review.locator('.ab-review-segments li');
    assert.equal(await groups.count(),2);
    assert.match(await groups.first().innerText(),/Recent product interest.*High/i);
    const actions=page.locator('.page-head .heading-actions');
    assert.deepEqual(await actions.getByRole('button').allTextContents(),['Save draft','Publish']);
    assert.equal(await actions.getByRole('button',{name:'Publish',exact:true}).isDisabled(),true);
    await page.getByText(/Publishing is unavailable for browser previews/).waitFor();
    await actions.getByRole('button',{name:'Save draft',exact:true}).click();
    await page.getByRole('status').filter({hasText:'Draft saved in this browser.'}).waitFor();
    const assigned=await page.evaluate(({key,id})=>JSON.parse(localStorage.getItem(key))[id].audienceGroups.map(group=>group.experience),
      {key:storageKey,id:new URL(localUrl).pathname.split('/').at(-1)});
    assert.deepEqual(assigned,[1,2].map(()=>({destinationType:'product',productId:catalogProduct.id,productTitle:catalogProduct.title})));
    await page.getByRole('button',{name:'02 Audience',exact:true}).click();
    await finalHouseholds(first).getByText('18',{exact:true}).waitFor();
    await finalHouseholds(second).getByText('18',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Next',exact:true}).click();
    assert.equal(await product.inputValue(),catalogProduct.id);
    await page.getByRole('button',{name:'02 Audience',exact:true}).click();
    await second.getByRole('button',{name:'Remove Audience',exact:true}).click();
    const removeDialog=page.getByRole('dialog',{name:'Remove Audience?',exact:true});
    await removeDialog.getByRole('button',{name:'Cancel',exact:true}).click();
    await second.waitFor();
    await second.getByRole('button',{name:'Remove Audience',exact:true}).click();
    await removeDialog.getByRole('button',{name:'Remove Audience',exact:true}).click();
    await second.waitFor({state:'hidden'});
    await finalHouseholds(first).getByText('18',{exact:true}).waitFor();

    const otherChannel=new URL(localUrl);
    otherChannel.searchParams.set('channel','amazon');
    await page.goto(otherChannel.href);
    await page.getByRole('heading',{name:'Browser draft could not be found',exact:true}).waitFor();
    account=825;
    await page.goto(localUrl);
    await page.getByRole('heading',{name:'Browser draft could not be found',exact:true}).waitFor();
    assert.deepEqual(blocked,[]);
  } finally {
    await browser.close();
  }
});

test('right summary restores deduplicated reach for a saved draft and drops stale results', async () => {
  const browser=await browserForTest();
  try {
    const page=await browser.newPage({viewport:{width:1259,height:886},timezoneId:'America/Los_Angeles'});
    const blocked=await blockDataRequests(page);
    const groups=Array.from({length:3},(_,index)=>({id:'existing-'+index,name:'Audience '+(index+1),type:'custom',
      filters:[[{filter:'purchase_intent',operator:'is',values:['High']}]],exclusions:[]}));
    const report={matching:54,unique:18,lastUpdated:'2026-12-03T00:00:00Z',groups:groups.map((group,index)=>
      ({id:group.id,matching:18,final:index?0:18,alreadyAssigned:index?18:0}))};
    const fixture=localDraft(groups,report);
    await page.addInitScript(({key,fixture})=>localStorage.setItem(key,JSON.stringify({[fixture.id]:fixture})),{key:storageKey,fixture});
    await page.goto(start+id+'?step=audience&channel=dtc&preview=local');
    const summary=page.getByRole('complementary',{name:'Audience Summary'});
    await summary.waitFor();
    const unique=metricValue(summary,'Unique Households');
    assert.equal(await summary.getByText('Unique Households',{exact:true}).count(),1);
    assert.deepEqual(await summary.locator('dt').allTextContents(),['Unique Households']);
    await unique.getByText('18',{exact:true}).waitFor();
    await summary.getByText(/Sample data updated.*Dec 2, 2026.*PST/).waitFor();
    const third=audience(page,'Audience 3');
    await preview(third);
    await finalHouseholds(third).getByText('18',{exact:true}).waitFor();
    assert.equal(await unique.textContent(),'18');
    const second=audience(page,'Audience 2');
    await second.getByRole('combobox',{name:'Value',exact:true}).selectOption('Low');
    assert.equal(await unique.textContent(),'18');
    await preview(second);
    await unique.getByText('33',{exact:true}).waitFor();
    assert.deepEqual(blocked,[]);
  } finally {
    await browser.close();
  }
});

test('old remaining audiences exclude matches from all other groups regardless of position', async () => {
  const browser=await browserForTest();
  try {
    const page=await browser.newPage({viewport:{width:1259,height:886}});
    const blocked=await blockDataRequests(page);
    const groups=[{id:'remaining',name:'Remaining households',type:'remaining',filters:[],exclusions:[]},
      {id:'other',name:'High intent',type:'custom',filters:[[{filter:'purchase_intent',operator:'is',values:['High']}]],exclusions:[]}];
    const fixture=localDraft(groups,null);
    await page.addInitScript(({key,fixture})=>localStorage.setItem(key,JSON.stringify({[fixture.id]:fixture})),{key:storageKey,fixture});
    await page.goto(start+id+'?step=audience&channel=dtc&preview=local');
    const remaining=audience(page,groups[0].name),other=audience(page,groups[1].name);
    await preview(remaining);
    await finalHouseholds(remaining).getByText('30',{exact:true}).waitFor();
    await preview(other);
    await finalHouseholds(other).getByText('18',{exact:true}).waitFor();
    const summary=page.getByRole('complementary',{name:'Audience Summary'});
    assert.equal(await metricValue(summary,'Unique Households').textContent(),'48');
    assert.deepEqual(await summary.locator('dt').allTextContents(),['Unique Households']);
    await other.getByRole('combobox',{name:'Value',exact:true}).selectOption('Low');
    assert.equal(await finalHouseholds(remaining).textContent(),'—');
    await preview(remaining);
    await finalHouseholds(remaining).getByText('33',{exact:true}).waitFor();
    assert.deepEqual(blocked,[]);
  } finally {
    await browser.close();
  }
});

test('existing campaigns use only the Audience Builder to edit Household Conditions', async t => {
  const browser=await browserForTest();
  try {
    const page=await browser.newPage({viewport:{width:1259,height:886}});
    page.setDefaultTimeout(3000);
    const name='Existing campaign with card targeting';
    const campaign={id,name,status:'draft',priority:4,startsAt:'2026-01-01T00:00:00Z',endsAt:'2099-01-01T00:00:00Z',
      audienceMode:'conditions',audience:[{kind:'batch',boxId:'box-original'}],blocks:[]};
    const writes=[];
    let editorReads=0;
    await page.route('**/api/**',route=>{
      const request=route.request(),path=new URL(request.url()).pathname;
      if(request.method()!=='GET')writes.push(path);
      if(path==='/api/auth/me')return route.fulfill({json:{customer:{id:824,nickname:'Preview QA'},access:{canWriteConfig:true}}});
      if(path==='/api/admin/campaigns')return route.fulfill({json:{campaigns:[campaign]}});
      if(path==='/api/admin/campaigns/counts')return route.fulfill({json:{counts:{[id]:7}}});
      if(path==='/api/admin/campaigns/editor')editorReads++;
      return route.fulfill({status:401,json:{error:'Sign in'}});
    });
    const url=start+id+'?channel=dtc';
    const attribute=page.getByRole('combobox',{name:'Filter by',exact:true});
    const direct=await visibleTime(attribute,()=>page.goto(url+'&step=audience',{waitUntil:'domcontentloaded'}));
    assert.equal(await attribute.locator('option:not([hidden])').count(),20);
    await audience(page,'Audience 1').waitFor();
    await page.getByRole('heading',{name,exact:true}).waitFor();
    await page.getByRole('complementary',{name:'Audience Summary'}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Build Audience Groups',exact:true}).count(),0);
    assert.equal(await page.getByRole('button',{name:'Edit saved card conditions',exact:true}).count(),0);

    await page.goto(url+'&step=basic');
    const switched=await visibleTime(attribute,()=>page.getByRole('button',{name:'02 Audience',exact:true}).click());
    t.diagnostic(`Existing campaign Attribute direct ${direct} ms, step switch ${switched} ms`);
    assert.ok(direct<=1000&&switched<=1000);
    await attribute.selectOption('purchase_intent');
    await page.getByRole('combobox',{name:'Value',exact:true}).selectOption('High');
    const group=audience(page,'Audience 1');
    await preview(group);
    await finalHouseholds(group).getByText('18',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Save draft',exact:true}).click();
    await page.getByRole('status').filter({hasText:'Draft saved in this browser.'}).waitFor();
    assert.notEqual(new URL(page.url()).pathname,new URL(url).pathname);
    assert.equal(new URL(page.url()).searchParams.get('preview'),'local');
    const previewDirect=await visibleTime(finalHouseholds(group).getByText('18',{exact:true}),()=>page.reload({waitUntil:'domcontentloaded'}));
    t.diagnostic(`Saved browser preview group count direct ${previewDirect} ms`);
    assert.ok(previewDirect<=1000);
    await page.goto(url+'&step=audience&audience=cards');
    await audience(page,'Audience 1').waitFor();
    assert.equal(await attribute.locator('option:not([hidden])').count(),20);
    assert.equal(await page.getByRole('heading',{name:'Household conditions',exact:true}).count(),0);
    await page.goto(url+'&step=review');
    await page.getByText('box-original',{exact:true}).waitFor();
    assert.equal(editorReads,0);
    assert.deepEqual(writes,[]);
  } finally {
    await browser.close();
  }
});

test('saved Batch filters are still usable in existing browser drafts', async () => {
  const browser=await browserForTest();
  try {
    const page=await browser.newPage({viewport:{width:1259,height:886}});
    page.setDefaultTimeout(3000);
    const blocked=await blockDataRequests(page);
    const group={id,name:'Saved Batch audience',type:'custom',filters:[[{filter:'batch',operator:'is',values:['SAMPLE-BATCH-001']}]],exclusions:[]};
    const fixture=localDraft([group],null);
    await page.addInitScript(({key,fixture})=>localStorage.setItem(key,JSON.stringify({[fixture.id]:fixture})),{key:storageKey,fixture});
    await page.goto(start+id+'?step=audience&channel=dtc&preview=local');
    const card=audience(page,group.name);
    const attribute=card.getByRole('combobox',{name:'Filter by',exact:true});
    assert.equal(await attribute.inputValue(),'batch');
    const value=card.getByRole('combobox',{name:'Value',exact:true});
    await preview(card);
    await finalHouseholds(card).getByText('12',{exact:true}).waitFor();
    await value.selectOption('SAMPLE-BATCH-002');
    assert.equal(await finalHouseholds(card).textContent(),'—');
    await preview(card);
    await finalHouseholds(card).getByText('15',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Add Another Audience',exact:true}).click();
    assert.equal(await audience(page,'Audience 2').getByRole('combobox',{name:'Filter by',exact:true}).locator('option[value="batch"]').count(),0);
    assert.deepEqual(blocked,[]);
  } finally {
    await browser.close();
  }
});

test('browser draft counts and experiences paint within one second across desktop widths', async t => {
  const browser=await browserForTest();
  const groups=[{id,name:'Existing browser audience group',type:'recommended',recommendation:'high_intent',filters:[],exclusions:[],
    experience:{destinationType:'product',productId:catalogProduct.id,productTitle:catalogProduct.title}}];
  const fixture={...localDraft(groups,summaryFor(groups)),destinationType:'product',productId:catalogProduct.id,productTitle:catalogProduct.title};
  try {
    for(const [width,zoom] of [[809,1],[1440,1],[1920,1],[1150,1.5]]){
      const page=await browser.newPage({viewport:{width,height:886}});
      await page.addInitScript(({key,fixture,zoom})=>{
        localStorage.setItem(key,JSON.stringify({[fixture.id]:fixture}));
        if(zoom!==1)document.addEventListener('DOMContentLoaded',()=>{document.documentElement.style.zoom=zoom;});
      },{key:storageKey,fixture,zoom});
      const blocked=await blockDataRequests(page);
      const url=start+id+'?channel=dtc&preview=local';
      const navigate=step=>page.goto(url+'&step='+step,{waitUntil:'domcontentloaded'});
      const openStep=name=>page.getByRole('button',{name,exact:true}).click();
      const summary=page.getByRole('complementary',{name:'Audience Summary'});
      const count=metricValue(summary,'Unique Households').getByText('18',{exact:true});
      const experience=page.getByRole('combobox',{name:'Product',exact:true});
      const review=page.getByText(catalogProduct.title,{exact:true});
      const timings={
        audienceDirect:await visibleTime(count,()=>navigate('audience')),
        expSwitch:await visibleTime(experience,()=>openStep('03 Creative'),catalogProduct.id),
        expDirect:await visibleTime(experience,()=>navigate('experience'),catalogProduct.id),
        reviewSwitch:await visibleTime(review,()=>openStep('04 Review')),
        reviewDirect:await visibleTime(review,()=>navigate('review'))
      };
      assert.equal(await page.getByRole('region',{name:'Banner review'}).getByText(/audiences previewed/i).count(),0);
      timings.audienceSwitch=await visibleTime(count,()=>openStep('02 Audience'));
      await summary.getByText('1 of 1 audiences previewed',{exact:true}).waitFor();
      t.diagnostic(`${width}px at ${Math.round(zoom*100)}% zoom: ${JSON.stringify(timings)} ms`);
      for(const [key,value] of Object.entries(timings)) assert.ok(value<=1000,`${key} took ${value} ms`);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
      const summaryBox=await summary.boundingBox();
      const builderBox=await audience(page,groups[0].name).boundingBox();
      const sticky=await summary.evaluate(el=>getComputedStyle(el).position);
      if(width===809||zoom>1){
        assert.ok(summaryBox.y>builderBox.y);
        assert.equal(sticky,'static');
      }else{
        assert.ok(summaryBox.x>builderBox.x+builderBox.width);
        assert.equal(sticky,'sticky');
      }
      assert.deepEqual(blocked,[]);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});

test('saved exclusions still apply without an exclusion editor', async () => {
  const browser=await browserForTest();
  try {
    const page=await browser.newPage({viewport:{width:1280,height:820}});
    const group={id,name:'Saved morning shoppers',type:'custom',
      filters:[[{filter:'active_time',operator:'any',values:['Morning']}]],
      exclusions:[[{filter:'subscription_interest',operator:'is',values:['Active Subscriber']}]]};
    const fixture=localDraft([group],null);
    await page.addInitScript(({key,fixture})=>localStorage.setItem(key,JSON.stringify({[fixture.id]:fixture})),{key:storageKey,fixture});
    const blocked=await blockDataRequests(page);
    await page.goto(start+id+'?step=audience&channel=dtc&preview=local');
    const card=audience(page,group.name);
    await card.waitFor();
    assert.equal(await card.getByRole('heading',{name:'Exclude',exact:true}).count(),0);
    assert.equal(await card.getByRole('button',{name:'Add Exclusion',exact:true}).count(),0);
    assert.equal(await card.getByRole('combobox',{name:'Filter by',exact:true}).count(),1);
    await preview(card);
    await finalHouseholds(card).getByText('8',{exact:true}).waitFor();
    await card.getByRole('checkbox',{name:'Morning',exact:true}).uncheck();
    await card.getByRole('checkbox',{name:'Evening',exact:true}).check();
    assert.equal(await finalHouseholds(card).textContent(),'—');
    await preview(card);
    await finalHouseholds(card).getByText('8',{exact:true}).waitFor();
    assert.deepEqual(blocked,[]);
  } finally {
    await browser.close();
  }
});

test('unavailable evidence blocks previews and calculation errors leave filters ready to retry', async () => {
  const browser=await browserForTest();
  try {
    const page=await browser.newPage({viewport:{width:1259,height:886}});
    page.setDefaultTimeout(3000);
    const group={id,name:'Saved pricing audience',type:'custom',
      filters:[[{filter:'price_preference',operator:'is_not',values:['Premium']}]],exclusions:[]};
    const fixture=localDraft([group],summaryFor([group]));
    await page.addInitScript(({key,fixture})=>localStorage.setItem(key,JSON.stringify({[fixture.id]:fixture})),{key:storageKey,fixture});
    const blocked=await blockDataRequests(page);
    await page.route('**/audience-sample.js*',async route=>{
      const response=await route.fetch();
      const script=await response.text();
      await route.fulfill({response,body:script+
        '\n(() => { const create=window.createAudienceSample; window.createAudienceSample=H=>{\n'+
        '  const sample=create(H); sample.catalog.filters.find(filter=>filter.id==="price_preference").available=false;\n'+
        '  let failOnce=true; const preview=sample.preview; sample.preview=groups=>{\n'+
        '    if(failOnce){failOnce=false;throw Error("Preview failed. Try again.");} return preview(groups); }; return sample;\n'+
        '}; })();'});
    });
    await page.goto(start+id+'?step=audience&channel=dtc&preview=local');
    const card=audience(page,group.name);
    const attribute=card.getByRole('combobox',{name:'Filter by',exact:true});
    assert.equal(await attribute.locator('option[value="price_preference"]').getAttribute('disabled'),'');
    assert.equal(await finalHouseholds(card).textContent(),'—');
    await preview(card);
    await card.getByRole('alert').getByText('Not enough data to calculate this audience',{exact:true}).waitFor();
    await attribute.selectOption('specific_product');
    await card.getByRole('checkbox',{name:'Chocolate Protein Bar',exact:true}).check();
    await card.getByRole('button',{name:'Add Filter',exact:true}).click();
    await card.getByRole('combobox',{name:'Filter by',exact:true}).nth(1).selectOption('product_category');
    await card.getByRole('checkbox',{name:'Snacks',exact:true}).check();
    await preview(card);
    await card.getByRole('alert').getByText('Preview failed. Try again.',{exact:true}).waitFor();
    assert.equal(await card.getByRole('checkbox',{name:'Snacks',exact:true}).isChecked(),true);
    await preview(card);
    await card.getByText('No households match your filters',{exact:true}).waitFor();
    assert.equal(await finalHouseholds(card).textContent(),'0');
    assert.deepEqual(blocked,[]);
  } finally {
    await browser.close();
  }
});

test('other Brand Hub forms keep real dropdown values and omit instructions from the menus', async t => {
  const browser=await browserForTest();
  try {
    const page=await browser.newPage({timezoneId:'America/Los_Angeles',viewport:{width:1280,height:820}});
    page.setDefaultTimeout(2600);
    const fixtureAccount={customer:{id:826,nickname:'QA'},authUser:{id:'dropdown-qa'},access:{canWriteConfig:true}};
    const shell=(await readFile(join(__dirname,'index.html'),'utf8')).replace('<head>',
      '<head><base href="/brand-ui-assets/"><script id="brand-account" type="application/json">'+JSON.stringify(fixtureAccount)+'</script>');
    await page.route(url=>url.origin===origin&&url.pathname.startsWith('/brand/'),route=>
      route.request().resourceType()==='document'?route.fulfill({body:shell,contentType:'text/html'}):route.continue());
    await page.route('**/api/**',route=>{
      const req=route.request(),url=new URL(req.url()),path=url.pathname;
      if(path==='/api/auth/me')return route.fulfill({json:fixtureAccount});
      if(path.endsWith('/admin/surveys')){
        if(req.method()==='POST')return route.fulfill({json:{id:'survey-test'}});
        if(url.searchParams.get('view')==='options'){
          return route.fulfill({json:{dimensions:[{key:'shopping_ingredient',label:'Shopping list ingredient',values:['Coffee']}]}});
        }
        return route.fulfill({json:{surveys:[{id:'survey-test',title:'Taste survey',purpose:'Preference',lifecycleState:'draft',
          questions:[{id:'flavor',prompt:'Pick a flavor',options:['Vanilla','Chocolate'],required:true}],audience:[]}]}});
      }
      if(path.endsWith('/admin/recipes')&&req.method()==='GET'){
        return route.fulfill({json:{recipes:[{id:'oats',title:'Morning oats',enabled:true,updatedAt:'2026-12-03T00:00:00Z'}]}});
      }
      if(path==='/api/reorder/discounts')return route.fulfill({json:{discounts:[],canWrite:true}});
      if(path==='/api/reorder/amazon-setup'){
        return route.fulfill({json:{sellingAccounts:[
          {id:'us',label:'US Store',marketplace_code:'US',status:'active'},
          {id:'ca',label:'Canada Store',marketplace_code:'CA',status:'active'},
        ]}});
      }
      if(path==='/api/reorder/products'){
        return route.fulfill({json:{products:[
          {id:'oats-us',selling_account_id:'us',asin:'B000000001',product_name:'Morning oats'},
          {id:'tea-ca',selling_account_id:'ca',asin:'B000000002',product_name:'Evening tea'},
        ]}});
      }
      return route.fulfill({status:401,json:{error:'Sign in'}});
    });
    const timings={};
    const open=path=>page.goto(origin+path,{waitUntil:'domcontentloaded'});
    const sidebar=label=>page.locator('#sidebar').getByRole('link',{name:label,exact:true}).click();
    const recipe=page.getByRole('link',{name:'Morning oats',exact:true});
    const survey=page.getByRole('button',{name:'Taste survey',exact:true});
    timings.recipeDirect=await visibleTime(recipe,()=>open('/brand/resources/recipes?channel=dtc'));
    const status=page.getByRole('combobox',{name:'Status',exact:true});
    assert.equal(await status.locator('option').first().textContent(),'All');
    await status.selectOption('published');
    await status.selectOption('');
    await recipe.waitFor();
    timings.surveySwitch=await visibleTime(survey,()=>sidebar('Survey'));
    timings.surveyDirect=await visibleTime(survey,()=>open('/brand/resources/surveys?channel=dtc'));
    timings.recipeSwitch=await visibleTime(recipe,()=>sidebar('Recipes'));

    await page.goto(origin+'/brand/resources/recipes/new?channel=dtc');
    const units=page.getByRole('combobox',{name:'Unit',exact:true});
    if(await units.count()===0)await page.getByRole('button',{name:'Add Ingredient',exact:true}).click();
    const unit=units.first();
    await assertBlankSelection(unit,'Cup');
    await unit.selectOption('Cup');
    assert.equal(await unit.inputValue(),'Cup');

    await page.goto(origin+'/brand/resources/surveys/new?channel=dtc');
    await page.getByRole('button',{name:'Add question',exact:true}).click();
    await page.getByRole('dialog',{name:'Add question'}).getByRole('button',{name:'Write your own question',exact:true}).click();
    await page.getByLabel('Question text',{exact:true}).fill('What would you pick?');
    await page.getByLabel('Answer options',{exact:true}).fill('Vanilla');
    await page.getByLabel('Option 2',{exact:true}).fill('Chocolate');
    await page.getByRole('button',{name:'Continue to configuration',exact:true}).click();
    const purpose=page.locator('#survey-purpose');
    assert.equal(await purpose.locator('option:checked').textContent(),'All');
    await purpose.selectOption('Feedback');
    await purpose.selectOption({label:'All'});
    await page.getByRole('button',{name:'Add Filter',exact:true}).click();
    await assertBlankSelection(page.getByRole('combobox',{name:'Condition',exact:true}));
    await page.getByRole('button',{name:'Remove filter 1',exact:true}).click();
    await page.locator('#res-survey-name').fill('Optional purpose survey');
    await page.getByRole('radio',{name:'Schedule for later'}).check();
    await page.getByLabel(/^Start time/).fill('2027-01-05T09:00');
    await page.getByRole('button',{name:'Review survey',exact:true}).click();
    const savedSurvey=page.waitForRequest(req=>req.method()==='POST'&&new URL(req.url()).pathname.endsWith('/admin/surveys'));
    await page.getByRole('button',{name:'Save draft',exact:true}).click();
    assert.equal((await savedSurvey).postDataJSON().data.purpose,'');

    const account=page.getByRole('combobox',{name:'Selling Account / Marketplace',exact:true});
    const product=page.getByRole('combobox',{name:'Amazon Catalog Item',exact:true});
    timings.promotionDirect=await visibleTime(account,()=>open('/brand/resources/rewards?channel=amazon&create=promotion'),'us');
    await assertBlankSelection(product,'Morning oats · B000000001');
    await product.selectOption('oats-us');
    await account.selectOption('ca');
    await assertBlankSelection(product,'Evening tea · B000000002');
    await product.selectOption('tea-ca');
    assert.equal(await product.inputValue(),'tea-ca');
    await page.getByText('Close',{exact:true}).click();
    await page.getByRole('button',{name:'Manage promotions',exact:true}).click();
    const record=page.getByRole('button',{name:'Record Amazon promotion',exact:true});
    timings.promotionSwitch=await visibleTime(account,()=>record.click(),'us');
    await page.getByLabel(/^Start \(P[DS]T\)$/).fill('2027-01-05T09:00');
    await page.getByLabel(/^End \(P[DS]T\)$/).fill('2027-07-05T09:00');
    assert.equal(await page.getByLabel('Start (PST)',{exact:true}).count(),1);
    assert.equal(await page.getByLabel('End (PDT)',{exact:true}).count(),1);
    t.diagnostic(`${JSON.stringify(timings)} ms`);
    for(const [key,value] of Object.entries(timings))assert.ok(value<=1000,`${key} took ${value} ms`);
  } finally {
    await browser.close();
  }
});
