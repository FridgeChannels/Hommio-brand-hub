const workspaceTime = require('../../../src/lib/workspace-time.cjs');
workspaceTime.setDisplayZone('America/Los_Angeles');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');
const { revealAction } = require('./action-menu-test.cjs');

const origin = 'http://127.0.0.1:4180';
const path = '/brand/resources/surveys';
const shell = readFileSync(resolve(__dirname, 'index.html'), 'utf8')
  .replace('<head>', '<head><base href="/brand-ui-assets/">');
const historical = {
  id: '10000000-0000-4000-8000-000000000001', title: 'Existing survey', revision: 1,
  lifecycleState: 'draft', audience: [], summary: { filled: 0, questions: [] },
  questions: [{ id: 'legacy', prompt: 'Which size?', options: ['1', '2'], required: true, audienceKey: 'household_size' }],
};
const restock = 'How often do you typically restock this product?';
const household = 'How many people, including yourself, live in your household?';
const subscription = 'How interested would you be in receiving this product on a regular subscription?';
const price = 'Which price tier do you usually prefer when shopping for products like this?';
const sensitivity = 'If the price of this product increased by 10%, how likely would you be to switch to a lower-priced alternative?';
const recipes = 'How interested are you in discovering new recipes featuring this product?';

async function withPage(run, viewport = { width: 1280, height: 800 }) {
  const browser = await chromium.launch({ channel: process.env.HUB_CHROME_CHANNEL || 'chrome' });
  const page = await browser.newPage({ viewport, timezoneId:'America/Los_Angeles' });
  const errors = [];
  let surveys = [historical];
  const posts = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(2200);
  try {
    await page.route(origin + '/brand/**', route => route.request().resourceType() === 'document'
      ? route.fulfill({ contentType: 'text/html', body: shell }) : route.continue());
    await page.route(origin + '/api/**', route => route.fulfill({ json: {} }));
    await page.route('**/api/auth/me?*', route => route.fulfill({ json: {
      customer: { id: 826, nickname: 'Survey QA' }, authUser: { email: 'operator@example.test' }, access: { canWriteConfig: true },
    } }));
    await page.route('**/api/admin/surveys?*', route => {
      if (new URL(route.request().url()).searchParams.get('view') === 'options') {
        return route.fulfill({ json: { dimensions: [{ key: 'household_size', label: 'Household size', answerChoices: ['1', '2'] }] } });
      }
      if (route.request().method() === 'GET') return route.fulfill({ json: { surveys } });
      const submitted = route.request().postDataJSON();
      posts.push(submitted);
      const id = submitted.id || '10000000-0000-4000-8000-000000000002';
      const previous = surveys.find(row => row.id === id);
      const updated = submitted.action === 'publish'
        ? { ...previous, revision: previous.revision + 1, lifecycleState: 'scheduled',
            startsAt:previous.startsAt || (submitted.data?.startImmediately ? new Date().toISOString() : null) }
        : { ...submitted.data, id, revision: (previous?.revision || 0) + 1, lifecycleState: submitted.data.state,
          questions: submitted.data.questions.map((q, i) => ({ ...q, id: 'server-' + i })),
          summary: { filled: 0, questions: [] } };
      surveys = [...surveys.filter(row => row.id !== id), updated];
      return route.fulfill({ json: { id, revision: updated.revision } });
    });
    await run(page, posts);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}

const button = (scope, name) => scope.getByRole('button', { name, exact: true });
const library = page => page.getByRole('dialog', { name: 'Add questions', exact: true });
const check = (scope, name) => scope.getByRole('checkbox', { name, exact: true });
const cards = page => page.locator('#res-questions fieldset');
const surveyDetails = page => page.locator('details').filter({has:page.locator('summary').getByText('Survey details',{exact:true})});
const isFocused = locator => locator.evaluate(el => el === document.activeElement);
const cardPrompts = page => cards(page).locator('[data-prompt]').evaluateAll(inputs => inputs.map(input => input.value));
const paintedAt = async (page, field) => {
  await field.waitFor();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  return performance.now();
};

test('a survey with all four question types can be previewed, saved and reopened', () => withPage(async (page,posts) => {
  await page.goto(origin+path+'/new');
  const add = async (prompt,type) => {
    await button(page,'Add question').click();
    await button(library(page),'Write your own question').click();
    const card = cards(page).last();
    await card.getByLabel('Question text').fill(prompt);
    await card.getByLabel('Question type').selectOption(type);
    return card;
  };
  const single = await add('Choose one','single_choice');
  await single.getByLabel('Answer options',{exact:true}).fill('Tea');
  await single.getByLabel('Option 2').fill('Coffee');
  const multi = await add('Choose several','multiple_choice');
  await multi.getByLabel('Answer options',{exact:true}).fill('Recipes');
  await multi.getByLabel('Option 2').fill('Offers');
  await multi.getByLabel('Question type').selectOption('text_input');
  await multi.getByPlaceholder('Short answer text').waitFor();
  assert.equal(await multi.getByLabel('Answer options',{exact:true}).isVisible(), false);
  await multi.getByLabel('Question type').selectOption('multiple_choice');
  assert.equal(await multi.getByLabel('Option 2').inputValue(),'Offers');
  await add('Leave feedback','text_input');
  const rating = await add('Rate the experience','rating');
  await rating.getByLabel('Rating scale').selectOption('7');
  await page.locator('main > .page-head .heading-actions').getByRole('button',{name:'Preview',exact:true}).click();
  const frame = page.frameLocator('[data-ep-result] iframe[data-consumer-home]');
  await frame.getByRole('radio',{name:'Tea',exact:true}).check();
  const score = frame.getByRole('radio',{name:'7',exact:true});
  await score.evaluate(input => input.scrollIntoView({block:'center'}));
  await score.check();
  const complete = frame.getByRole('button',{name:'Complete preview'});
  await complete.click();
  assert.doesNotMatch(await frame.locator('output').innerText(),/Survey complete/);
  await frame.getByRole('checkbox',{name:'Recipes',exact:true}).check();
  await frame.getByRole('checkbox',{name:'Offers',exact:true}).check();
  await frame.getByRole('textbox',{name:'Leave feedback'}).fill('Great tea');
  await complete.click();
  await frame.locator('output').getByText(/Survey complete/).waitFor();
  await page.getByRole('link',{name:'Back to editor'}).click();
  await button(page,'Continue to configuration').click();
  await page.getByLabel('Survey name').fill('Four question types');
  await page.getByRole('radio',{name:'Schedule for later'}).check();
  const startTime=page.getByLabel(/^Start time/);
  const endTime=page.getByLabel(/^End time/);
  await startTime.fill('2027-01-05T09:00');
  await endTime.fill('2027-07-05T09:00');
  assert.equal(await page.getByLabel('Start time (PST)',{exact:true}).count(),1);
  assert.equal(await page.getByLabel('End time (PDT)',{exact:true}).count(),1);
  assert.equal(await startTime.inputValue(),'2027-01-05T09:00');
  assert.equal(await endTime.inputValue(),'2027-07-05T09:00');
  let start = performance.now();
  await button(page,'Review survey').click();
  const review = page.locator('[data-survey-review]');
  const answers = review.getByRole('region',{name:'Questions & answers',exact:true});
  const switchedToReview = await paintedAt(page,answers.getByText('Choose one',{exact:true}))-start;
  const details = surveyDetails(page);
  await details.getByText(/Jan 5, 2027, 9:00 AM PST/).waitFor();
  const summary = details.locator('summary');
  await summary.waitFor();
  const previewName = details.getByText('Four question types',{exact:true});
  assert.equal(await previewName.isVisible(),true,'preview details are expanded on entry');
  const previewDetailsVisible = await paintedAt(page,previewName)-start;
  for (const section of [details, summary, answers, answers.getByRole('heading')]) {
    assert.ok(await section.evaluate(el=>{
      const css=getComputedStyle(el);
      return css.borderTopWidth==='0px' && css.borderBottomWidth==='0px' &&
        css.backgroundColor==='rgba(0, 0, 0, 0)' && css.boxShadow==='none';
    }), 'survey section titles sit directly on the page');
  }
  await summary.press('Enter');
  await previewName.waitFor({state:'hidden'});
  assert.equal(await details.getAttribute('open'),null);
  await summary.press('Space');
  await previewName.waitFor();
  assert.equal(await summary.evaluate(el=>getComputedStyle(el).borderBottomWidth),'0px');
  assert.equal(await summary.evaluate(el=>getComputedStyle(el).outlineStyle),'solid');
  assert.deepEqual(await details.locator('section').evaluateAll(cards=>cards.map(el=>getComputedStyle(el).borderTopWidth)),['1px','1px']);
  assert.equal(await answers.getByRole('listitem').first().evaluate(el=>getComputedStyle(el).borderTopWidth),'1px');
  assert.deepEqual(await details.getByRole('heading').allTextContents(),['Survey information','Delivery & responses']);
  assert.deepEqual(await answers.locator('legend').allTextContents(),['Choose one','Choose several','Leave feedback','Rate the experience']);
  assert.equal(await answers.getByRole('radio',{name:'Tea',exact:true}).isDisabled(),true);
  assert.equal(await answers.getByRole('radio',{name:'Coffee',exact:true}).isVisible(),true);
  assert.equal(await answers.getByRole('checkbox',{name:'Recipes',exact:true}).isDisabled(),true);
  assert.equal(await answers.getByRole('checkbox',{name:'Offers',exact:true}).isVisible(),true);
  assert.equal(await answers.getByRole('textbox',{name:'Leave feedback'}).isDisabled(),true);
  assert.equal(await answers.getByRole('group',{name:'Rate the experience'}).getByRole('radio').count(),7);
  assert.equal(await answers.getByRole('radio',{name:'7',exact:true}).isDisabled(),true);
  await answers.getByText(/Rating.*1.*7/).waitFor();

  console.log(`Survey review visible from configuration: first question ${Math.round(switchedToReview)} ms, name ${Math.round(previewDetailsVisible)} ms`);
  assert.ok(Math.max(switchedToReview,previewDetailsVisible)<=1000);
  for (const [width,zoom] of [[756,1],[1280,1],[1920,1],[890,1.5]]) {
    await page.setViewportSize({width,height:900});
    await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
    const infoBox = await details.boundingBox();
    const answerBox = await answers.boundingBox();
    assert.ok(infoBox.y+infoBox.height<=answerBox.y, `information precedes answers at ${width} px and ${zoom*100}%`);
    const [title, questionCard] = await Promise.all([answers.getByRole('heading').boundingBox(),answers.getByRole('listitem').first().boundingBox()]);
    assert.ok(Math.abs(title.x-infoBox.x)<=1 && Math.abs(questionCard.x-infoBox.x)<=1);
    assert.ok(await review.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().right<=innerWidth+1));
  }
  await page.setViewportSize({width:1280,height:800});
  await page.evaluate(()=>{document.documentElement.style.zoom=1;});
  await button(page,'Save draft').click();
  await page.waitForURL(origin+path);
  await page.getByRole('row',{name:/Four question types/}).getByText('Draft',{exact:true}).waitFor();
  assert.equal(posts.length,1);
  assert.equal(posts[0].data.state,'draft');
  assert.equal(posts[0].data.startsAt,'2027-01-05T17:00:00.000Z');
  assert.equal(posts[0].data.endsAt,'2027-07-05T16:00:00.000Z');
  assert.deepEqual(posts[0].data.questions.map(q=>[q.questionType||'single_choice',q.options,q.ratingScale??null]),[
    ['single_choice',['Tea','Coffee'],null], ['multiple_choice',['Recipes','Offers'],null],
    ['text_input',[],null], ['rating',[],7],
  ]);
  const savedPrompt = cards(page).first().locator('[data-prompt][value="Choose one"]');
  const entry = button(page,'Four question types');
  start = performance.now();
  await entry.click();
  const viaList = await paintedAt(page,savedPrompt)-start;
  start = performance.now();
  await page.reload({waitUntil:'commit'});
  const direct = await paintedAt(page,savedPrompt)-start;
  console.log(`Typed Survey editor prompt visible: ${Math.round(direct)} ms direct / ${Math.round(viaList)} ms via list`);
  assert.ok(direct<=1000 && viaList<=1000);
  await cards(page).last().getByRole('button',{name:'Edit question'}).click();
  assert.equal(await cards(page).last().getByLabel('Question type').inputValue(),'rating');
  const scale = cards(page).last().getByLabel('Rating scale');
  assert.equal(await scale.inputValue(),'7');
  for (const [width,zoom] of [[1024,1],[1440,1],[1920,1],[890,1.5]]) {
    await page.setViewportSize({width,height:900});
    await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
    assert.ok(await scale.evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
  }
}));

test('Survey configuration marks required fields and blocks both review entry points', () => withPage(async (page,posts) => {
  await page.route('**/api/admin/surveys?view=options&*',route=>route.fulfill({json:{dimensions:[
    {key:'batch',label:'Batch',options:[{value:'batch-1',label:'Batch One'}]},
    {key:'household_size',label:'Household Size',source:'Survey answers',options:[{value:'Two',label:'Two'}]},
  ]}}));
  await page.goto(origin+path+'/new');
  await button(page,'Add question').click();
  await button(library(page),'Write your own question').click();
  await cards(page).last().getByLabel('Question text').fill('How useful was the guide?');
  await cards(page).last().getByLabel('Question type').selectOption('rating');
  await button(page,'Continue to configuration').click();
  const form=page.locator('#res-survey');
  const config=form.locator('[data-section="2"]');
  const name=config.getByLabel('Survey name',{exact:true});
  await page.getByRole('radio',{name:'Schedule for later'}).check();
  const start=config.getByLabel(/^Start time/);
  const scope=config.getByLabel('Targeting method',{exact:true});
  const audienceName=config.getByLabel('Audience Name',{exact:true});
  const review=button(page,'Review survey');
  const reviewTab=page.getByRole('button',{name:/Preview & save/});
  const checkIssue=async (control,message)=>{
    assert.equal(await form.getAttribute('data-step'),'2');
    await page.locator('#survey-config-error').getByText(message,{exact:true}).waitFor();
    assert.equal(await control.getAttribute('aria-invalid'),'true');
    assert.equal(await control.evaluate(el=>el===document.activeElement),true);
    assert.equal(posts.length,0);
  };

  await review.click();
  await checkIssue(name,'Enter a survey name.');
  await name.fill('Survey validation fixture');
  await reviewTab.click();
  await checkIssue(start,'Choose a start time.');
  await start.fill('2027-01-05T09:00');
  for(const control of [name,start,scope,audienceName,config.getByLabel('Mark complete when',{exact:true})]){
    assert.equal(await control.evaluate(el=>el.required),true);
    assert.equal(await control.locator('..').locator('.field-required-mark').count(),1);
  }
  assert.equal(await config.getByLabel(/^End time/).evaluate(el=>el.required),false);
  assert.equal(await config.getByLabel(/^End time/).locator('..').locator('.field-required-mark').count(),0);
  await audienceName.clear();
  await review.click();
  await checkIssue(audienceName,'Enter an audience name.');
  await audienceName.fill('Registered magnets');
  await scope.selectOption('batches');
  await review.click();
  const batch=config.getByRole('checkbox',{name:'Batch One',exact:true});
  await checkIssue(batch,'Select at least one batch.');
  await batch.check();
  await button(page,'Add Filter').click();
  const filter=config.getByRole('combobox',{name:'Filter by',exact:true});
  await reviewTab.click();
  await checkIssue(filter,'Choose what to filter by.');
  await filter.selectOption('household_size');
  const value=config.getByRole('combobox',{name:'Value',exact:true});
  await review.click();
  await checkIssue(value,'Choose a filter value.');
  await value.selectOption('Two');
  await review.click();
  await page.locator('[data-survey-review]').getByText('No end date',{exact:true}).waitFor();
}));

for(const [state,startsIn] of [['Active',-3600000],['Upcoming',3600000]]){
  test('new Survey can publish directly to '+state, () => withPage(async (page,posts) => {
    // Exercise the scheduling flow with the same connected publishing prerequisite as Survey Union.
    await page.route(origin + '/api/admin/integration-status?*view=publishing',route=>route.fulfill({json:{status:'connected'}}));
    const name = 'Direct publish '+state;
    await page.goto(origin+path+'/new');
    await button(page,'Add question').click();
    await button(library(page),'Write your own question').click();
    await cards(page).last().getByLabel('Question text').fill('How useful was the guide?');
    await cards(page).last().getByLabel('Question type').selectOption('rating');
    await button(page,'Continue to configuration').click();
    await page.getByLabel('Survey name').fill(name);
    const immediate=page.getByRole('radio',{name:'Immediately'});
    assert.equal(await immediate.isChecked(),true);
    const schedule=page.getByRole('region',{name:'Schedule',exact:true});
    for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1152,1.5]]){
      await page.setViewportSize({width,height:850});
      await page.evaluate(z=>{document.documentElement.style.zoom=z},zoom);
      assert.ok(await schedule.evaluate(el=>el.scrollWidth<=el.clientWidth+1 && el.getBoundingClientRect().right<=innerWidth+1));
    }
    await page.evaluate(()=>{document.documentElement.style.zoom=1});
    await page.setViewportSize({width:1280,height:800});
    assert.equal(await page.locator('#ops-survey-start').isVisible(),false);
    await page.getByRole('radio',{name:'Schedule for later'}).check();
    await button(page,'Review survey').click();
    await page.getByRole('alert').getByText('Choose a start time.',{exact:true}).waitFor();
    assert.equal(await button(page,'Publish survey').isVisible(),false);
    assert.equal(posts.length,0);

    const now = Date.now();
    await page.locator('#ops-survey-start').fill(workspaceTime.displayInput(now-3600000));
    await button(page,'Review survey').click();
    await page.getByRole('alert').getByText('Choose a future start time.',{exact:true}).waitFor();
    if(state==='Active') await immediate.check();
    else await page.locator('#ops-survey-start').fill(workspaceTime.displayInput(now+startsIn));
    assert.equal(await page.getByLabel(/^End time \(P[DS]T\)$/).inputValue(),'');
    await button(page,'Review survey').click();
    if(state==='Active') await page.locator('[data-survey-review]').getByText('Immediately',{exact:true}).waitFor();
    await page.getByText('No end date',{exact:true}).waitFor();
    await button(page,'Publish survey').click();
    const dialog = page.getByRole('dialog');
    const confirm = button(dialog,state==='Active'?'Publish now':'Schedule survey');
    await confirm.waitFor();
    await dialog.getByText('It will stay open until you pause it.',{exact:true}).waitFor();
    await button(dialog,'Cancel').click();
    assert.equal(posts.length,0);

    if(state==='Active'){
      await page.route('**/api/admin/surveys?*',route=>route.request().method()==='POST'
        ? route.fulfill({status:503,json:{error:'Try publishing again.'}}) : route.fallback(),{times:1});
      await button(page,'Publish survey').click();
      await confirm.click();
      await page.getByRole('alert').getByText('Try publishing again.').waitFor();
      assert.equal(page.url(),origin+path+'/new');
      await page.getByRole('region',{name:'Questions & answers'}).getByText('How useful was the guide?',{exact:true}).waitFor();
    }
    await button(page,'Publish survey').click();
    let start=performance.now();
    await confirm.click();
    await page.waitForURL(origin+path);
    const row=page.getByRole('row',{name:new RegExp(name)});
    if(state==='Active') assert.ok(Date.parse(posts[0].data.startsAt)>=now && posts[0].data.startImmediately);
    const listed=await paintedAt(page,row.getByText(state,{exact:true}))-start;
    assert.equal(posts.length,1);
    assert.equal(posts[0].action,'save');
    assert.equal(posts[0].data.state,'scheduled');
    assert.equal(posts[0].data.endsAt,null);
    await row.getByText('No end date',{exact:false}).waitFor();
    const question=state==='Upcoming'?cards(page).first().locator('[data-prompt][value="How useful was the guide?"]'):
      page.getByRole('region',{name:'Questions & answers'}).getByText('How useful was the guide?',{exact:true});
    start=performance.now();
    await button(row,name).click();
    const detailFromList=await paintedAt(page,question)-start;
    start=performance.now();
    await page.reload({waitUntil:'commit'});
    const detailDirect=await paintedAt(page,question)-start;
    console.log(`${state} Survey: ${Math.round(listed)} ms to list row; first question ${Math.round(detailDirect)} ms direct / ${Math.round(detailFromList)} ms via list`);
    assert.ok(Math.max(listed,detailDirect,detailFromList)<1000);
    if(state==='Upcoming'){
      assert.equal(await page.getByLabel('Survey name',{exact:true}).inputValue(),name);
      const startAt=posts[0].data.startsAt;
      const startLabel='Start time ('+workspaceTime.displayAbbreviation(startAt)+')';
      assert.equal(await page.getByLabel(startLabel,{exact:true}).inputValue(),workspaceTime.displayInput(startAt));
      await page.getByText('Upcoming',{exact:true}).waitFor();
    }else{
      const details=surveyDetails(page);
      assert.equal(await details.getAttribute('open'),'');
      await details.getByText(state,{exact:true}).waitFor();
      await details.getByText(name,{exact:true}).waitFor();
    }
  }));
}

test('Amazon Survey saves the submission interval from Completion conditions', () => withPage(async (page,posts) => {
  await page.goto(origin+path+'/'+historical.id+'?channel=amazon');
  const completion=page.getByRole('region',{name:'Completion conditions',exact:true});
  const interval=completion.getByLabel('Days between submissions');
  await interval.waitFor();
  assert.equal(await page.getByRole('region',{name:'Schedule',exact:true}).getByLabel('Days between submissions').count(),0);
  assert.equal(await interval.inputValue(),'0');
  await interval.fill('14');
  await page.locator('[data-survey-targets][data-state="ready"]').waitFor();
  await button(page,'Save draft').click();
  await page.getByText('Survey saved',{exact:true}).waitFor();
  assert.equal(posts[0].data.repeatDays,14);
  await page.reload();
  assert.equal(await interval.inputValue(),'14');
}));

test('formal results display the right count and aggregation for each question type', () => withPage(async page => {
  const survey = {
    ...historical, title:'Product feedback · Refill timing, packaging preferences and follow-up reminders for the home', hasHistory:true,
    lifecycleState:'scheduled', startsAt:'2025-12-04T12:00:00Z', endsAt:'2025-12-05T13:00:00Z',
    questions:[
      {id:'topics',prompt:'Pick topics',questionType:'multiple_choice',options:['Recipes','Offers'],required:true},
      {id:'comment',prompt:'What could we improve?',questionType:'text_input',options:[],required:false},
      {id:'score',prompt:'How was it?',questionType:'rating',ratingScale:5,options:[],required:true},
    ],
    summary:{filled:3,questions:[
      {id:'topics',prompt:'Pick topics',answered:2,options:[{answer:'Recipes',count:2},{answer:'Offers',count:1}]},
      {id:'comment',prompt:'What could we improve?',answered:2,options:[{answer:'<b>More recipes</b>',count:2}]},
      {id:'score',prompt:'How was it?',answered:3,average:4,options:[{answer:'3',count:1},{answer:'4',count:1},{answer:'5',count:1}]},
    ]},
  };
  await page.route('**/api/admin/surveys?view=live&*',route=>route.fulfill({json:{surveys:[survey]}}));
  const result = origin+path+'/'+survey.id+'/results';
  const crumbs=page.getByRole('navigation',{name:'Breadcrumb'});
  const surveyTitle=page.locator('main .page-head > p').filter({hasText:survey.title});
  const option = page.getByText('2 · 100%',{exact:true});
  let start = performance.now();
  await page.goto(result,{waitUntil:'commit'});
  const direct = await paintedAt(page,surveyTitle)-start;
  await option.waitFor();
  assert.equal(await crumbs.count(),0);
  assert.deepEqual(await page.getByRole('heading',{level:1}).allTextContents(),['Survey results']);
  assert.equal(await page.locator('main .page-head > p').innerText(),survey.title);
  const overview = page.getByRole('region',{name:'Current period results',exact:true});
  const insights = page.getByRole('region',{name:'Answer insights',exact:true});
  assert.equal(await overview.locator('[data-filled]').innerText(),'3');
  assert.deepEqual(await overview.locator('dt').allTextContents(),['Magnets with survey submissions','Status','Schedule']);
  await overview.getByText('Ended',{exact:true}).waitFor();
  await overview.getByText(workspaceTime.formatDisplay(survey.startsAt),{exact:true}).waitFor();
  await overview.getByText('– '+workspaceTime.formatDisplay(survey.endsAt),{exact:true}).waitFor();
  await insights.getByText('2 cards answered',{exact:true}).first().waitFor();
  assert.ok(await insights.evaluate(el=>['borderTopWidth','borderBottomWidth','borderLeftWidth','borderRightWidth']
    .every(side=>getComputedStyle(el)[side]==='0px')));
  for (const [width,zoom,scheduleWraps] of [[809,1,true],[1130,1,false],[1920,1,false],[890,1.5,true]]) {
    await page.setViewportSize({width,height:900});
    await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
    const period = await overview.boundingBox();
    const analysis = await insights.boundingBox();
    assert.ok(period.y+period.height<analysis.y && Math.abs(period.x-analysis.x)<=1);
    const [filledLabel,,scheduleLabel] = await overview.locator('dt').evaluateAll(labels=>labels.map(label=>label.getBoundingClientRect().top));
    assert.equal(scheduleLabel>filledLabel+1,scheduleWraps);
    assert.ok(await overview.locator('dl > div').evaluateAll(items=>items.every(item=>{
      const style = getComputedStyle(item);
      return style.borderTopWidth==='0px' && style.borderLeftWidth==='0px';
    })));
    assert.equal(await crumbs.count(),0);
    assert.ok(await surveyTitle.isVisible());
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
  }
  await page.setViewportSize({width:1280,height:900});
  await page.evaluate(()=>{document.documentElement.style.zoom=1;});
  await page.getByText('1 · 50%',{exact:true}).waitFor();
  await page.getByText('<b>More recipes</b>',{exact:true}).waitFor();
  await page.getByText('Average 4.0 / 5 · 3 cards answered',{exact:true}).waitFor();
  await page.locator('#sidebar').getByRole('link',{name:'Survey',exact:true}).click();
  const resultsAction = await revealAction(page.getByRole('row',{name:/Product feedback/}),'button','View results');
  start = performance.now();
  await resultsAction.click();
  const viaList = await paintedAt(page,surveyTitle)-start;
  await option.waitFor();
  console.log(`Survey name in results header: ${Math.round(direct)} ms direct / ${Math.round(viaList)} ms via list`);
  assert.ok(direct<=1000 && viaList<=1000);
  assert.equal(await crumbs.count(),0);
  await page.getByRole('link',{name:'View survey',exact:true}).click();
  await page.getByRole('heading',{name:'Questions & answers',exact:true}).waitFor();
  assert.equal(await crumbs.count(),0);
  await page.goto(origin+path+'/10000000-0000-4000-8000-000000000002/results');
  await page.getByRole('heading',{name:'Survey unavailable',exact:true}).waitFor();
  assert.equal(await crumbs.count(),0);
}));

test('empty Survey results keep the saved questions and options without empty charts', () => withPage(async page => {
  const title='Survey with no completions';
  const survey={...historical,title,questions:[
    ...historical.questions,
    {id:'comment',prompt:'Any other feedback?',questionType:'text_input',options:[],required:false},
    {id:'score',prompt:'How useful was it?',questionType:'rating',ratingScale:7,options:[],required:false},
  ]};
  await page.route('**/api/admin/surveys?view=live&*',route=>route.fulfill({json:{surveys:[survey]}}));
  await page.goto(origin+path+'/'+survey.id+'/results');
  const insights=page.getByRole('region',{name:'Answer insights',exact:true});
  await insights.getByText('No recorded completions in this period.',{exact:true}).waitFor();
  assert.equal(await page.locator('[data-filled]').innerText(),'0');
  await page.getByText('No schedule',{exact:true}).waitFor();
  assert.equal(await insights.locator('.survey-option-bar-track').count(),0);
  assert.deepEqual(await insights.getByRole('listitem').allTextContents(),['1','2']);
  await insights.getByText('No text responses.',{exact:true}).waitFor();
  await insights.getByText('Rating · 1–7',{exact:true}).waitFor();
}));

async function assertCenteredAddQuestion(page) {
  const trigger = page.locator('[data-do="res-add-question"]');
  const buttonBounds = await trigger.boundingBox();
  const questions = await page.locator('#res-questions').boundingBox();
  assert.ok(Math.abs(buttonBounds.x + buttonBounds.width/2 - questions.x - questions.width/2) <= 1,
    'Add question is horizontally centered in Question builder');
  assert.ok(buttonBounds.y >= questions.y + questions.height, 'Add question follows the question list');
}

async function openLibrary(page) {
  await button(page, 'Add question').click();
  const panel = library(page);
  await panel.waitFor();
  await check(panel, subscription).waitFor();
  return panel;
}

test('new survey disables Continue to configuration whenever there are no questions', () => withPage(async page => {
  await page.goto(origin + path + '/new');
  const steps = page.getByRole('navigation', { name: 'Survey creation', exact: true });
  const build = steps.getByRole('button', { name: /^1\s*Build Questions$/ });
  const add = button(page, 'Add question');
  const next = button(page, 'Continue to configuration');
  const empty = page.getByText('No questions yet.', { exact: true });
  const error = page.locator('#res-survey-error');
  await empty.waitFor();
  assert.equal(await build.count(), 1, 'the first step is labeled Build Questions');
  assert.equal(await build.getAttribute('aria-current'), 'step');
  assert.equal(await next.isDisabled(), true, 'empty survey starts with a disabled Continue button');
  for (const [width, zoom] of [[1024, 1], [1440, 1], [1920, 1], [890, 1.5]]) {
    await page.setViewportSize({ width, height: 860 });
    await page.evaluate(value => { document.documentElement.style.zoom = value; }, zoom);
    assert.ok(await next.evaluate(el => {
      const style = getComputedStyle(el);
      const bounds = el.getBoundingClientRect();
      return bounds.width > 0 && bounds.right <= innerWidth && style.cursor === 'not-allowed' &&
        style.backgroundColor !== getComputedStyle(document.querySelector('[data-do="res-add-question"]')).backgroundColor;
    }), `disabled button is visible and uses muted styling at ${width}px and ${zoom * 100}%`);
  }
  const bounds = await next.boundingBox();
  await page.mouse.click(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  assert.equal(await empty.isVisible(), true);
  assert.equal(await error.isVisible(), false);
  await add.focus();
  await page.keyboard.press('Tab');
  assert.equal(await isFocused(next), false);

  const addPreset = async () => {
    const panel = await openLibrary(page);
    await check(panel, household).check();
    await button(panel, 'Add question').click();
    assert.equal(await next.isEnabled(), true);
  };
  await addPreset();
  await next.press('Enter');
  await page.getByLabel('Survey name').waitFor();
  await button(page, 'Back').click();
  await (await revealAction(cards(page).first(), 'button', 'Remove question')).click();
  await empty.waitFor();
  assert.equal(await next.isDisabled(), true);
  await addPreset();
  await next.click();
  await page.getByLabel('Survey name').waitFor();
  await build.press('Enter');
  assert.equal(await build.getAttribute('aria-current'), 'step');
  assert.deepEqual(await cardPrompts(page), [household]);
}));

test('question library stays on the right with its search and actions visible while the list scrolls', () => withPage(async page => {
  await page.goto(origin + path + '/new');
  const trigger = button(page, 'Add question');
  await trigger.click();
  const panel = page.locator('#survey-question-library');
  const search = panel.getByRole('searchbox', { name: 'Search questions' });
  const title = panel.getByRole('heading', { name: 'Add questions', exact: true });
  await title.waitFor({ timeout: 1200 });
  assert.equal(await panel.evaluate(el => el.matches(':modal')), true);
  await check(panel, subscription).waitFor();
  assert.equal(await isFocused(search), true);
  await page.setViewportSize({ width: 1158, height: 470 });
  const list = panel.locator('.survey-library-list');
  const footer = panel.locator('.survey-library-footer');
  const custom = button(panel, 'Write your own question');
  const geometry = await panel.evaluate(async el => {
    await Promise.all(el.getAnimations().map(animation => animation.finished));
    const rect = el.getBoundingClientRect();
    return {top:rect.top,right:rect.right,bottom:rect.bottom,width:document.documentElement.clientWidth,height:innerHeight};
  });
  assert.ok(Math.abs(geometry.top) <= 1 && Math.abs(geometry.right - geometry.width) <= 1 &&
    Math.abs(geometry.bottom - geometry.height) <= 1, 'the drawer fills the right edge '+JSON.stringify(geometry));
  const searchBefore = await search.boundingBox();
  const customBefore = await custom.boundingBox();
  const footerBefore = await footer.boundingBox();
  assert.ok(await list.evaluate(el => { el.scrollTop = el.scrollHeight; return el.scrollTop > 0; }));
  assert.deepEqual(await search.boundingBox(), searchBefore);
  assert.deepEqual(await custom.boundingBox(), customBefore);
  assert.deepEqual(await footer.boundingBox(), footerBefore);
  await page.mouse.click(20, 220);
  await panel.waitFor({ state: 'hidden' });
  assert.equal(await isFocused(trigger), true);
}));

test('question library searches, appends in seed order, prevents duplicates, and creates custom questions', () => withPage(async page => {
  await page.goto(origin + path + '/new');
  const colors = locator => locator.evaluate(el => {
    const style = getComputedStyle(el);
    return {background:style.backgroundColor, text:style.color};
  });
  const panel = await openLibrary(page);
  const search = panel.getByRole('searchbox', { name: 'Search questions' });
  assert.equal(await cards(page).count(), 0);
  assert.equal(await isFocused(search), true);
  assert.deepEqual(await panel.getByRole('checkbox').evaluateAll(inputs => inputs.map(input =>
    input.getAttribute('aria-label'))), [subscription, price, sensitivity, household, recipes]);
  assert.deepEqual(await panel.getByText(/Single choice · \d options/).allTextContents(), [5,5,6,5,5].map(n => 'Single choice · ' + n + ' options'));
  assert.equal(await button(panel, 'Add question').isDisabled(), true);
  await search.press('Tab');
  assert.equal(await isFocused(check(panel, subscription)), true);
  await page.keyboard.press('Space');
  await panel.getByText('1 selected', { exact: true }).waitFor();
  await page.keyboard.press('Space');
  await panel.getByText('0 selected', { exact: true }).waitFor();

  await check(panel, household).check();
  await search.fill('REGULAR SUBSCRIPTION');
  assert.equal(await panel.getByRole('checkbox').count(), 1);
  await search.press('Enter');
  assert.equal(await panel.isVisible(), true);
  await check(panel, subscription).check();
  await search.fill('unmatched search');
  await panel.getByText('No matching questions.', { exact: true }).waitFor();
  await panel.getByText('2 selected', { exact: true }).waitFor();
  assert.equal(await cards(page).count(), 0);
  await button(panel, 'Add 2 questions').click();
  await panel.waitFor({ state: 'hidden' });
  assert.deepEqual(await cardPrompts(page), [subscription, household]);
  const next = button(page, 'Continue to configuration');
  await next.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
  assert.deepEqual(await colors(button(page,'Add question')),await colors(next));
  await assertCenteredAddQuestion(page);
  assert.deepEqual(await cards(page).first().locator('[data-option]').evaluateAll(inputs => inputs.map(input => input.value)),
    ['Very interested', 'Somewhat interested', 'Slightly interested', 'Not interested', "I'm not sure"]);
  assert.equal(await cards(page).first().getByLabel('Question text').isEditable(), false);
  assert.equal(await cards(page).first().getByLabel('Use answer for card targeting').count(), 0);

  await openLibrary(page);
  assert.equal(await search.inputValue(), '');
  assert.equal(await check(panel, subscription).isDisabled(), true);
  assert.equal(await panel.getByText('Added', { exact: true }).count(), 2);
  await check(panel, price).check();
  await button(panel, 'Cancel').click();
  await openLibrary(page);
  await panel.getByText('0 selected', { exact: true }).waitFor();
  await check(panel, price).check();
  await page.keyboard.press('Escape');
  assert.equal(await isFocused(button(page, 'Add question')), true);
  await openLibrary(page);
  await check(panel, price).check();
  await page.mouse.click(20, 220);
  await panel.waitFor({ state: 'hidden' });
  assert.deepEqual(await cardPrompts(page), [subscription, household]);
  await openLibrary(page);
  await check(panel, price).check();
  await button(panel, 'Close question picker').click();
  await panel.waitFor({ state: 'hidden' });
  assert.equal(await isFocused(button(page, 'Add question')), true);
  await openLibrary(page);
  await panel.getByText('0 selected', { exact: true }).waitFor();
  await check(panel, price).check();
  await search.fill('question of my own');
  await button(panel, 'Add 1 & write your own question').click();
  assert.deepEqual(await cardPrompts(page), [subscription, household, price, '']);
  assert.equal(await isFocused(cards(page).last().getByLabel('Question text')), true);
  assert.equal(await cards(page).last().getByLabel('Use answer for card targeting').count(), 0);
  await openLibrary(page);
  await search.fill('something new');
  await search.press('Tab');
  const write = button(panel, 'Write your own question');
  assert.equal(await isFocused(write), true);
  await page.keyboard.press('Enter');
  assert.deepEqual(await cardPrompts(page), [subscription, household, price, '', '']);
  assert.equal(await isFocused(cards(page).last().getByLabel('Question text')), true);
}));

test('preset conversion confirms first, removal restores availability, and legacy mapping survives', () => withPage(async page => {
  await page.goto(origin + path + '/' + historical.id);
  const legacy = cards(page).first();
  assert.equal(await legacy.getByLabel('Use answer for card targeting').inputValue(), 'household_size');
  const panel = await openLibrary(page);
  await check(panel, household).check();
  await button(panel, 'Add question').click();
  const preset = cards(page).last();
  const convert = async () => {
    await (await revealAction(preset, 'button', 'Edit as custom question')).click();
    return page.getByRole('dialog', { name: 'Edit as custom question' });
  };
  let dialog = await convert();
  await dialog.getByText('Editing this question will let you change its wording and answers, but responses will no longer be used for card targeting.').waitFor();
  await button(dialog, 'Cancel').click();
  assert.equal(await preset.getByLabel('Question text').isEditable(), false);
  dialog = await convert();
  await button(dialog, 'Edit as custom question').click();
  assert.equal(await preset.getByLabel('Question text').isEditable(), true);
  assert.equal(await preset.getByLabel('Question text').inputValue(), household);
  assert.equal(await preset.getByLabel('Option 2').inputValue(), '2 people');
  await openLibrary(page);
  await check(panel, household).check();
  await button(panel, 'Add question').click();
  await (await revealAction(cards(page).last(), 'button', 'Remove question')).click();
  await openLibrary(page);
  assert.equal(await check(panel, household).isEnabled(), true);
  await page.keyboard.press('Escape');
  assert.equal(await legacy.getByLabel('Use answer for card targeting').inputValue(), 'household_size');
}));

test('preset option removal uses the right-hand controls and preserves the remaining answers on save', t => withPage(async (page, posts) => {
  await page.goto(origin + path + '/new');
  const panel = await openLibrary(page);
  await check(panel, household).check();
  const addStarted = performance.now();
  await button(panel, 'Add question').click();
  const card = cards(page).first();
  const options = card.locator('[data-option]');
  const remove = button(card, 'Remove option');
  const expected = ['1 person', '3–4 people'];
  assert.equal(await remove.count(), 5);
  await card.getByLabel('Answer options',{exact:true}).waitFor();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const optionsPaintMs = Math.round(performance.now()-addStarted);
  t.diagnostic('First preset answer and remove button drawn in '+optionsPaintMs+' ms.');
  assert.ok(optionsPaintMs<1000);
  for(const [width,zoom] of [[1024,1],[1440,1],[1920,1],[890,1.5]]) {
    await page.setViewportSize({width,height:900});
    await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
    assert.ok(await remove.evaluateAll(buttons=>buttons.every(control=>{
      const box = control.getBoundingClientRect();
      return box.width>0 && box.right<=innerWidth && box.left>=control.previousElementSibling.getBoundingClientRect().right;
    })));
  }
  await remove.last().press('Enter');
  await remove.nth(1).click();
  assert.equal(await isFocused(card.getByLabel('Option 2')),true);
  await remove.last().click();
  assert.deepEqual(await options.evaluateAll(inputs=>inputs.map(input=>input.value)),expected);
  assert.equal(await remove.count(),2);
  assert.ok((await remove.evaluateAll(buttons=>buttons.every(control=>control.disabled))));
  assert.equal(await card.getByLabel('Question text').isEditable(),false);
  assert.ok(await options.evaluateAll(inputs=>inputs.every(input=>input.readOnly)));
  await openLibrary(page);
  const libraryRow = panel.locator('label').filter({has:check(page,household)});
  await libraryRow.getByText('Single choice · 5 options',{exact:true}).waitFor();
  assert.equal(await check(panel,household).isDisabled(),true);
  await page.keyboard.press('Escape');

  await (await revealAction(page.locator('main .page-head'),'button','Preview')).click();
  const frame = page.frameLocator('[data-ep-result] iframe[data-consumer-home]');
  await frame.getByRole('radio',{name:'3–4 people',exact:true}).waitFor();
  assert.deepEqual(await frame.locator('label').allTextContents(),expected.map(label=>' '+label));
  assert.equal(posts.length,0);
  await page.getByRole('link',{name:'Back to editor',exact:true}).click();
  await button(page,'Continue to configuration').click();
  await page.getByLabel('Survey name').fill('Household options survey');
  await page.getByRole('radio',{name:'Schedule for later'}).check();
  await page.getByLabel(/^Start time/).fill('2027-01-01T09:00');
  await button(page,'Review survey').click();
  await button(page,'Save draft').click();
  await page.waitForURL(origin + path);
  assert.deepEqual(posts[0].data.questions[0].options,expected);
  await button(page,'Household options survey').click();
  await page.reload();
  await remove.first().waitFor();
  assert.deepEqual(await options.evaluateAll(inputs=>inputs.map(input=>input.value)),expected);
  assert.equal(await card.getByLabel('Question text').isEditable(),false);
}));

test('a legacy browser draft keeps its retired question and can preview and save it directly', () => withPage(async (page, posts) => {
  const key = 'hommio.brand.v11.question-library-draft-826-new';
  const options = ['Less than 7 days', 'Every 7–13 days'];
  await page.addInitScript(({key,prompt,options}) => {
    if (window !== window.top || localStorage.getItem(key) !== null) return;
    localStorage.setItem(key,JSON.stringify({ data:{
      id:'new', name:'Existing restock draft', status:'Draft', completion:'All questions answered',
      step:3, questionContext:null, dimensions:{}, questions:[{id:'old-restock',prompt,options,required:true,
        origin:{kind:'preset',presetKey:'replenishment_cycle.default',version:1,requiresContext:true}}],
    } }));
  },{key,prompt:restock,options});
  const start = performance.now();
  await page.goto(origin + path + '/new',{waitUntil:'commit'});
  const questionInReview = page.locator('[data-survey-review]').getByText(restock,{exact:true});
  const directToReview = await paintedAt(page,questionInReview)-start;
  console.log(`Stored Survey review first question visible: ${Math.round(directToReview)} ms direct`);
  assert.ok(directToReview<=1000);
  await button(page,'Back').click();
  assert.equal(await page.getByLabel('Survey name').inputValue(), 'Existing restock draft');
  await page.getByRole('radio',{name:'Schedule for later'}).check();
  await page.getByLabel(/^Start time/).fill('2027-01-01T09:00');
  assert.equal(await page.getByRole('heading',{name:'Product context',exact:true}).count(),0);
  await (await revealAction(page.getByRole('main'),'button','Preview')).click();
  await page.frameLocator('[data-ep-result] iframe[data-consumer-home]').getByText(restock,{exact:true}).waitFor();
  await page.getByRole('link',{name:'Back to editor',exact:true}).click();
  await button(page,'Review survey').click();
  await page.locator('[data-survey-review]').getByText(restock,{exact:true}).waitFor();
  await button(page,'Save draft').click();
  await page.waitForURL(origin + path);
  assert.equal(posts[0].data.questions[0].prompt,restock);
  assert.deepEqual(posts[0].data.questions[0].options,options);
  assert.equal(await page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key),null);
  await button(page,'Existing restock draft').click();
  await page.reload();
  const question = cards(page).first().getByLabel('Question text');
  await question.waitFor();
  assert.equal(await question.inputValue(),restock);
  assert.equal(await question.isEditable(),false);
}));

test('a missing catalog can retry and the combined action keeps every selection after an add error', () => withPage(async page => {
  let attempts = 0;
  await page.route('**/survey-question-presets.js', async route => {
    if(++attempts>1)return route.continue();
    await new Promise(resolve => setTimeout(resolve,200));
    return route.abort();
  });
  await page.goto(origin + path + '/new');
  await button(page,'Add question').click();
  const panel = library(page);
  await panel.getByText('Loading questions…',{exact:true}).waitFor();
  await panel.getByText("Couldn't load questions.",{exact:false}).waitFor();
  assert.equal(await button(panel,'Write your own question').isEnabled(),true);
  await button(panel,'Retry').click();
  await check(panel,household).check();
  await check(panel,recipes).check();
  await panel.getByRole('searchbox').fill('recipes');
  await page.evaluate(() => {
    const original = crypto.randomUUID.bind(crypto);
    let calls = 0;
    crypto.randomUUID = () => {
      if(++calls === 2)throw Error('Test failure');
      return original();
    };
  });
  const combined = button(panel,'Add 2 & write your own question');
  await combined.click();
  await panel.getByRole('alert').getByText("Couldn't add questions. Try again.").waitFor();
  assert.equal(await cards(page).count(),0);
  assert.equal(await panel.getByRole('searchbox').inputValue(),'recipes');
  assert.equal(await check(panel,recipes).isChecked(),true);
  await combined.click();
  assert.deepEqual(await cardPrompts(page),[household,recipes,'']);
}));

test('the retired template is absent and all remaining presets can publish without product context', () => withPage(async (page,posts) => {
  // Match the live publishing prerequisite for list activation as well as direct publication.
  await page.route(origin + '/api/admin/integration-status?*view=publishing',route=>route.fulfill({json:{status:'connected'}}));
  await page.goto(origin + path + '/new');
  const panel = await openLibrary(page);
  const search = panel.getByRole('searchbox');
  await search.fill('restock');
  await panel.getByText('No matching questions.',{exact:true}).waitFor({timeout:1200});
  await search.clear();
  for(const row of await panel.getByRole('checkbox').all())await row.check();
  const prompts = [subscription,price,sensitivity,household,recipes];
  await button(panel,'Add 5 questions').click();
  assert.deepEqual(await cardPrompts(page),prompts);
  await openLibrary(page);
  assert.equal(await panel.getByText('Added',{exact:true}).count(),5);
  assert.equal(await button(panel,'Add question').isDisabled(),true);
  await page.keyboard.press('Escape');
  await button(page,'Continue to configuration').click();
  for (const name of ['Select product','Use a category']) assert.equal(await button(page,name).count(),0);
  assert.equal(await page.getByRole('heading',{name:'Product context',exact:true}).count(),0);
  await page.getByLabel('Survey name').fill('Five preset survey');
  const now = Date.now();
  await page.getByRole('radio',{name:'Immediately'}).check();
  await page.getByLabel(/^End time \(P[DS]T\)$/).fill(workspaceTime.displayInput(now+3600000));
  await button(page,'Review survey').click();
  const previewPrompts = page.locator('[data-survey-review] legend');
  assert.deepEqual(await previewPrompts.allTextContents(),prompts);
  await button(page,'Save draft').click();
  await page.waitForURL(origin + path);
  assert.deepEqual(posts[0].data.questions.map(q=>q.prompt),prompts);
  const row = page.getByRole('row',{name:/Five preset survey/});
  await (await revealAction(row,'button','Activate survey')).click();
  await row.getByText('Active',{exact:true}).waitFor();
  assert.equal(posts.at(-1).action,'publish');
  assert.equal(posts[0].data.startsAt,null);
  assert.equal(posts.at(-1).data.startImmediately,true);
}));

test('an empty catalog keeps the custom entry and household questions need no product context', () => withPage(async page => {
  await page.route('**/survey-question-presets.js', route=>route.fulfill({
    contentType:'text/javascript', body:'window.surveyQuestionPresetSeed = {presets: []};',
  }));
  await page.goto(origin + path + '/new');
  await button(page,'Add question').click();
  const panel = library(page);
  await panel.getByText('No questions available.',{exact:true}).waitFor();
  await button(panel,'Write your own question').click();
  assert.equal(await isFocused(cards(page).last().getByLabel('Question text')),true);

  await page.unroute('**/survey-question-presets.js');
  await page.reload();
  await openLibrary(page);
  await check(panel,household).check();
  await button(panel,'Add question').click();
  await button(page,'Continue to configuration').click();
  assert.equal(await page.getByRole('heading',{name:'Product context'}).count(),0);
  await page.getByLabel('Survey name').fill('Household survey');
  await page.getByRole('radio',{name:'Schedule for later'}).check();
  await page.getByLabel(/^Start time/).fill('2027-01-01T09:00');
  await button(page,'Review survey').click();
  await page.locator('[data-survey-review]').getByText(household,{exact:true}).waitFor();
  assert.equal(await page.getByText('Choose a product or category before publishing.',{exact:true}).count(),0);
}));

for(const [width,height,zoom] of [[1024,768,1],[1440,900,1],[1920,1080,1],[890,720,1.5]]) {
  test('question library fits '+width+'×'+height+' at '+zoom*100+'%', t => withPage(async page => {
    if(zoom!==1)await page.addInitScript(value=>{
      document.addEventListener('DOMContentLoaded',()=>{document.documentElement.style.zoom=value;});
    },zoom);
    const directStart = performance.now();
    await page.goto(origin + path + '/new',{waitUntil:'domcontentloaded'});
    const panel = await openLibrary(page);
    await assertCenteredAddQuestion(page);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const direct = Math.round(performance.now()-directStart);
    const geometry = await panel.evaluate(async node=>{
      await Promise.all(node.getAnimations().map(animation => animation.finished));
      const drawer = node.getBoundingClientRect();
      const list = node.querySelector('.survey-library-list');
      const footer = node.querySelector('.survey-library-footer').getBoundingClientRect();
      const search = node.querySelector('.survey-library-search').getBoundingClientRect();
      list.scrollTop = list.scrollHeight;
      return {
        fits:Math.abs(drawer.top)<=1 && drawer.left>=0 && Math.abs(drawer.right-document.documentElement.clientWidth)<=1 &&
          Math.abs(drawer.bottom-document.documentElement.clientHeight)<=1,
        footerVisible:footer.bottom<=drawer.bottom && footer.top>=list.getBoundingClientRect().bottom-1,
        searchVisible:search.top>=drawer.top && search.bottom<=drawer.bottom,
        scrollsIfNeeded:list.scrollHeight<=list.clientHeight+1 || list.scrollTop>0,
        shellFits:document.documentElement.scrollWidth<=document.documentElement.clientWidth+1,
      };
    });
    assert.deepEqual(geometry,{fits:true,footerVisible:true,searchVisible:true,scrollsIfNeeded:true,shellFits:true});
    await page.keyboard.press('Escape');
    await page.getByRole('link',{name:'Survey list',exact:true}).click();
    const newSurvey = button(page,'New survey');
    await newSurvey.waitFor();
    const switchStart = performance.now();
    await newSurvey.click();
    await openLibrary(page);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const switched = Math.round(performance.now()-switchStart);
    t.diagnostic('First preset drawn after direct navigation / list entry: '+direct+' / '+switched+' ms.');
    assert.ok(direct<1000 && switched<1000);
  },{width,height}));
}
