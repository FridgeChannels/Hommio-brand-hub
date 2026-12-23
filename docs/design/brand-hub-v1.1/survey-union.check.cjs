const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');
const { chromium } = require('playwright');
const { revealAction } = require('./action-menu-test.cjs');

const base = process.env.SURVEY_TEST_ORIGIN || pathToFileURL(resolve(__dirname, 'index.html')).href + '#';
const path = '/brand/resources/surveys';

test('live Survey retries a transient list failure and opens the correct protected or editable paused survey',async()=>{
  const origin='http://127.0.0.1:4180';
  const shell=readFileSync(resolve(__dirname,'index.html'),'utf8').replace('<head>','<head><base href="/brand-ui-assets/">');
  const browser=await chromium.launch({channel:process.env.HUB_CHROME_CHANNEL||'chrome'});
  try{
    const page=await browser.newPage({viewport:{width:1200,height:900}});
    page.setDefaultTimeout(3000);
    const id='10000000-0000-4000-8000-000000000001';
    const other='10000000-0000-4000-8000-000000000002';
    const sample={id,title:'Paused without history',startsAt:'2025-01-01T00:00:00Z',endsAt:'',lifecycleState:'paused',revision:2,points:30,maxPoints:30,repeatDays:0,
      audience:[],questions:[{id,prompt:'QA question?',required:true,options:['A','B']}],summary:{filled:0,questions:[]},hasHistory:false};
    const historic={...sample,id:other,title:'Paused with history',hasHistory:true,summary:{filled:1,questions:[]}};
    let listReads=0; let detailReads=0;
    await page.route(url=>url.origin===origin&&url.pathname.startsWith('/brand/'),route=>route.fulfill({contentType:'text/html',body:shell}));
    await page.route(origin+'/api/**',route=>route.fulfill({json:{}}));
    await page.route(origin+'/api/auth/me?*',route=>route.fulfill({json:{customer:{id:1,nickname:'QA'},access:{canWriteConfig:true}}}));
    await page.route(origin+'/api/admin/surveys?*',route=>{
      const query=new URL(route.request().url()).searchParams;
      if(query.get('view')==='options')return route.fulfill({json:{dimensions:[]}});
      if(query.get('id')){
        detailReads++;return route.fulfill({json:{surveys:[query.get('id')===other?historic:sample]}});
      }
      assert.equal(query.get('scope'),'list');
      if(++listReads===1)return route.fulfill({status:503,json:{error:'Temporary outage'}});
      return route.fulfill({json:{surveys:[{...sample,questions:[],questionCount:1},{...historic,questions:[],questionCount:1}]}});
    });
    await page.goto(origin+path);
    const row=page.getByRole('row',{name:/Paused without history/});
    await row.waitFor();
    assert.equal(listReads,2);
    assert.equal(detailReads,0);
    await row.getByRole('button',{name:/Actions for/}).click();
    await row.getByRole('button',{name:'Edit survey',exact:true}).click();
    await page.getByLabel('Survey name',{exact:true}).waitFor();
    assert.equal(detailReads,1);
    assert.equal(await page.getByLabel('Survey name',{exact:true}).inputValue(),sample.title);
    assert.equal(await page.locator('[data-protected]').count(),0);
    await page.getByRole('link',{name:'Survey list',exact:true}).click();
    const answered=page.getByRole('row',{name:/Paused with history/});
    await answered.getByRole('button',{name:/Actions for/}).click();
    await answered.getByRole('button',{name:'Edit survey',exact:true}).click();
    await page.locator('[data-protected]').waitFor();
    assert.equal(await page.getByLabel('Survey name',{exact:true}).inputValue(),historic.title);
    assert.equal(await page.locator('#ops-survey-repeat').isDisabled(),true);
    assert.equal(await page.getByLabel('Points per submission',{exact:true}).count(),0);
    await page.getByText('30 points per submission · 30 points max per magnet',{exact:true}).waitFor();
    assert.equal(detailReads,2);
  }finally{await browser.close();}
});

test('live DTC Survey saves a draft, opens its Points reward, and publishes with the saved value', async () => {
  const origin = 'http://127.0.0.1:4180';
  const shell = readFileSync(resolve(__dirname, 'index.html'), 'utf8')
    .replace('<head>', '<head><base href="/brand-ui-assets/">');
  const id = '10000000-0000-4000-8000-000000000001';
  const browser = await chromium.launch({ channel: process.env.HUB_CHROME_CHANNEL || 'chrome' });
  let survey;
  let submitted;
  let rewardWrites=0;
  try {
    const page = await browser.newPage({ viewport: { width: 1150, height: 900 } });
    page.setDefaultTimeout(5000);
    await page.route(url => url.origin === origin && url.pathname.startsWith('/brand/'), route =>
      route.fulfill({ contentType: 'text/html', body: shell }));
    await page.route(origin + '/api/**', route => route.fulfill({ json: {} }));
    await page.route(origin + '/api/admin/integration-status?*view=publishing',route=>route.fulfill({json:{status:'connected'}}));
    await page.route(origin + '/api/auth/me?*', route => route.fulfill({ json: {
      customer: { nickname: 'QA Brand' }, authUser: { email: 'operator@example.test' }, access: { canWriteConfig: true },
    } }));
    await page.route(origin + '/api/admin/surveys?*', async route => {
      const url = new URL(route.request().url());
      assert.equal(url.searchParams.get('channel'), 'dtc');
      if (url.searchParams.get('view') === 'options') return route.fulfill({ json: { channel: 'dtc', dimensions: [] } });
      if (route.request().method() === 'GET') {
        return route.fulfill({ json: { channel: 'dtc', surveys: survey ? [survey] : [] } });
      }
      submitted = route.request().postDataJSON();
      const revision = (survey?.revision ?? 0) + 1;
      survey = { ...submitted.data, id, revision, lifecycleState: submitted.data.state, summary: { filled: 0, questions: [] } };
      return route.fulfill({ json: { id, revision, state: survey.lifecycleState } });
    });
    const lockedId='10000000-0000-4000-8000-000000000002';
    await page.route(origin+'/api/admin/points?*',route=>{
      const rewardRows=()=>[
        {id,title:survey.title,revision:survey.revision,phase:'Draft',editable:true,points:survey.points,maxPoints:survey.maxPoints},
        {id:lockedId,title:'Already started',revision:2,phase:'Active',editable:false,points:5,maxPoints:null},
      ];
      if(route.request().method()==='POST'){
        const payload=route.request().postDataJSON();
        assert.deepEqual(payload.surveyRewards,[{id,revision:survey.revision,points:rewardWrites?null:7,maxPoints:rewardWrites?null:11}]);
        assert.deepEqual(payload.actions,[]);
        const [{points,maxPoints}]=payload.surveyRewards;
        survey={...survey,points,maxPoints,revision:survey.revision+1};
        rewardWrites++;
        return route.fulfill({json:{updated:1,surveyRewards:rewardRows()}});
      }
      if(new URL(route.request().url()).searchParams.get('scope')==='survey-rewards')
        return route.fulfill({json:{surveyRewards:rewardRows()}});
      return route.fulfill({json:{tokiConnected:false,balanceSource:'hommio',actions:[
        {key:'complete_survey',label:'Complete survey',writable:false,enabled:false},
      ]}});
    });

    await page.goto(origin + path + '/new');
    const preview = page.locator('main > .page-head .heading-actions > button').filter({hasText:/^Preview$/});
    assert.ok(await preview.isVisible());
    await addCustomQuestion(page);
    await page.getByLabel('Question text', { exact: true }).fill('Which flavor?');
    await page.getByLabel('Answer options', { exact: true }).fill('Berry');
    await page.getByLabel('Option 2', { exact: true }).fill('Vanilla');
    await page.getByRole('button', { name: 'Continue to configuration' }).click();
    const config = page.locator('[data-section="2"]');
    await config.getByText('4 configuration sections', { exact: true }).waitFor({timeout:1500});
    const group = name => config.getByRole('region',{name,exact:true});
    const info = group('Survey information'), schedule = group('Schedule'), audience = group('Audience');
    const completion = group('Completion & points');
    assert.equal(await config.locator('[data-survey-config-section]').count(),4);
    for (const section of [info,schedule,audience,completion]) {
      assert.ok(await section.evaluate(el=>[el,el.querySelector('header')].every(node=>{
        const css=getComputedStyle(node);
        return css.borderTopWidth==='0px' && css.borderBottomWidth==='0px' &&
          css.backgroundColor==='rgba(0, 0, 0, 0)' && css.boxShadow==='none';
      })), 'configuration headings have no outer card');
    }
    assert.equal(await info.locator('.field-required-mark').count(),1);
    await info.getByText('Optional',{exact:true}).waitFor();
    assert.equal(await info.getByLabel('Survey name',{exact:true}).evaluate(el=>el.required),true);
    assert.equal(await config.getByText('Required to publish',{exact:true}).count(),0);
    assert.equal(await schedule.getAttribute('aria-describedby'),null);
    assert.equal(await audience.getAttribute('aria-describedby'),null);
    const interval=completion.getByLabel('Days between submissions');
    assert.equal(await schedule.getByLabel('Days between submissions').count(),0);
    assert.equal(await interval.inputValue(),'0');
    await completion.getByText(/Optional.*0 allows/).waitFor();
    await interval.fill('7');
    await completion.getByText('Default: All questions answered.',{exact:true}).waitFor();
    await completion.getByRole('heading',{name:'Survey points (optional)',exact:true}).waitFor();
    const inlinePoints=completion.getByLabel('Points per submission',{exact:true});
    const inlineCap=completion.getByLabel('Maximum points per magnet',{exact:true});
    await inlinePoints.waitFor();
    assert.equal(await inlinePoints.inputValue(),'');
    await inlinePoints.fill('3');
    await inlineCap.fill('9');
    for (const [width,zoom] of [[756,1],[1280,1],[1920,1],[890,1.5]]) {
      await page.setViewportSize({width,height:900});
      await page.evaluate(zoom=>{document.documentElement.style.zoom=zoom;},zoom);
      assert.ok(await config.locator('[data-survey-config-section]').evaluateAll(sections=>sections.every(section=>{
        const box=section.getBoundingClientRect();
        return box.left>=0 && box.right<=innerWidth+1 && section.scrollWidth<=section.clientWidth+1;
      })), `configuration sections fit at ${width} px and ${zoom*100}%`);
    }
    await page.setViewportSize({width:1150,height:900});
    await page.evaluate(()=>{document.documentElement.style.zoom=1;});
    await info.getByLabel('Survey name', { exact: true }).fill('QA survey points');
    await page.getByRole('radio',{name:'Schedule for later'}).check();
    await schedule.getByLabel(/^Start time/).fill('2027-01-05T09:00');
    const purpose = page.locator('#survey-purpose');
    const purposeHint = 'Label this survey so your team can find it by purpose in Brand Hub.';
    assert.equal(await purpose.getAttribute('aria-label'),'Survey purpose (optional)');
    assert.equal(await purpose.evaluate(el=>el.required),false);
    assert.equal(await purpose.locator('option:checked').innerText(),'All');
    const explanation = page.getByText(purposeHint,{exact:true});
    await explanation.waitFor();
    assert.equal(await purpose.getAttribute('aria-describedby'),await explanation.getAttribute('id'));
    await purpose.selectOption('Feedback');
    await purpose.selectOption({label:'All'});
    assert.equal(await purpose.inputValue(),'');
    const publication = page.getByLabel('Status',{exact:true});
    assert.equal(await publication.isVisible(),false);
    await page.getByRole('button', { name: 'Review survey', exact: true }).click();
    await page.locator('[data-survey-review]').getByText('3 points per submission · 9 points max per magnet',{exact:true}).waitFor();
    assert.equal(await publication.isVisible(),false);
    await page.getByRole('button',{name:'Set reward in Points',exact:true}).click();
    await page.waitForURL(origin+'/brand/resources/points?survey='+id);
    const table=page.getByRole('table',{name:'Survey rewards',exact:true});
    const row=table.getByRole('row').filter({hasText:'QA survey points'});
    const locked=table.getByRole('row').filter({hasText:'Already started'});
    const points=row.getByRole('spinbutton',{name:'Points per submission for QA survey points',exact:true});
    const maxPoints=row.getByRole('spinbutton',{name:'Maximum points per magnet for QA survey points',exact:true});
    await points.waitFor();
    assert.equal(await points.inputValue(),'3');
    assert.equal(await row.evaluate(element=>element===document.activeElement),true);
    assert.equal(submitted.data.points,3);
    assert.equal(submitted.data.maxPoints,9);
    assert.equal(submitted.data.repeatDays,7);
    const saveRules=page.getByRole('button',{name:'Save changes',exact:true});
    assert.equal(await locked.getByRole('spinbutton').count(),0);
    assert.equal(await row.getByRole('combobox').count(),0);
    await points.fill('-1');
    assert.equal(await saveRules.isDisabled(),true);
    await points.fill('7');
    await maxPoints.fill('11');
    await saveRules.click();
    await page.getByText('Survey rewards saved.',{exact:true}).waitFor();
    assert.equal(await maxPoints.inputValue(),'11');
    assert.equal(rewardWrites,1);
    for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1150,1.5]]){
      await page.setViewportSize({width,height:900});
      await page.evaluate(value=>{document.documentElement.style.zoom=value;},zoom);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    }
    await page.reload({waitUntil:'commit'});
    await points.waitFor();
    assert.equal(await points.inputValue(),'7');
    await row.getByRole('link',{name:'QA survey points',exact:true}).click();
    await completion.getByText('7 points per submission · 11 points max per magnet',{exact:true}).waitFor();
    await completion.getByRole('button',{name:'Set reward in Points',exact:true}).click();
    await points.waitFor();
    assert.equal(await points.inputValue(),'7');
    assert.equal(submitted.data.points,7);
    assert.equal(submitted.data.maxPoints,11);
    await points.fill('');
    assert.equal(await maxPoints.inputValue(),'');
    assert.equal(await maxPoints.isDisabled(),true);
    await saveRules.click();
    await page.getByText('Survey rewards saved.',{exact:true}).waitFor();
    assert.equal(await points.inputValue(),'');
    assert.equal(rewardWrites,2);
    const savedName = page.locator('input#res-survey-name[value="QA survey points"]');
    const namePaint = async () => {
      await savedName.waitFor();
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      return performance.now();
    };
    let start = performance.now();
    await row.getByRole('link',{name:'QA survey points',exact:true}).click();
    const viaPoints = await namePaint() - start;
    assert.equal(await page.getByText('Required to publish',{exact:true}).count(),0);
    await completion.getByText('No reward',{exact:true}).waitFor();
    assert.equal(submitted.action, 'save');
    assert.equal(submitted.data.state, 'draft');
    assert.equal(submitted.data.purpose, '');
    assert.equal(survey.points, null);
    assert.equal(survey.maxPoints, null);
    assert.equal(submitted.data.repeatDays, 7);
    start = performance.now();
    await page.reload({waitUntil:'commit'});
    const direct = await namePaint() - start;
    console.log(`Saved Survey name painted in ${Math.round(direct)} ms direct / ${Math.round(viaPoints)} ms via Points`);
    assert.ok(Math.max(direct,viaPoints)<=1000);
    assert.equal(await purpose.inputValue(),'');
    assert.equal(await interval.inputValue(),'7');
    const footer=page.locator('#res-survey > footer');
    const publish=footer.getByRole('button',{name:'Publish survey',exact:true});
    const revisionBeforePublish=survey.revision;
    await footer.getByRole('button',{name:'Save draft',exact:true}).waitFor();
    await page.locator('#ops-survey-start').clear();
    await publish.click();
    await page.getByRole('alert').filter({hasText:/start.*time/i}).waitFor();
    assert.equal(survey.revision,revisionBeforePublish);
    await page.locator('#ops-survey-start').fill('2098-12-17T07:00');
    await page.locator('#ops-survey-end').fill('2098-12-19T07:00');
    await page.locator('[data-survey-targets][data-state="ready"]').waitFor();
    await publish.click();
    const dialog=page.getByRole('dialog',{name:'Schedule this survey?'});
    await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
    assert.equal(survey.revision,revisionBeforePublish);
    await publish.click();
    await dialog.getByRole('button',{name:'Schedule survey',exact:true}).click();
    await footer.getByRole('button',{name:'Save survey',exact:true}).waitFor();
    assert.equal(await publish.count(),0);
    assert.deepEqual({action:submitted.action,id:submitted.id,revision:submitted.revision,state:submitted.data.state},
      {action:'save',id,revision:revisionBeforePublish,state:'scheduled'});
    assert.equal(submitted.data.points,null);
  } finally { await browser.close(); }
});

test('live Upcoming Survey opens from its name and Actions, saves in place, and locks when it starts', async () => {
  const origin = 'http://127.0.0.1:4180';
  const listUrl = origin + path;
  const id = '10000000-0000-4000-8000-000000000931';
  const detailUrl = listUrl + '/' + id;
  const shell = readFileSync(resolve(__dirname, 'index.html'), 'utf8')
    .replace('<head>', '<head><base href="/brand-ui-assets/">');
  const browser = await chromium.launch({ channel: process.env.HUB_CHROME_CHANNEL || 'chrome' });
  const group = { id, name:'Audience 1', type:'custom', cardScope:'all', batchIds:[], filters:[], exclusions:[] };
  let survey = { id, title:'Upcoming flavor survey', lifecycleState:'scheduled', revision:1,
    startsAt:'2026-12-17T12:00:00.000Z', endsAt:'2026-12-19T12:00:00.000Z',
    audience:[], audienceGroups:[group], hasHistory:false, summary:{filled:0,questions:[]},
    questions:[{id, prompt:'Which flavor?', required:true, options:['Berry','Vanilla']}] };
  let submitted;
  try {
    const page = await browser.newPage({viewport:{width:1259,height:886}});
    page.setDefaultTimeout(2000);
    await page.clock.install({time:new Date('2026-12-09T12:00:00Z')});
    await page.route(url => url.origin === origin && url.pathname.startsWith('/brand')
      && !url.pathname.startsWith('/brand-ui-assets'), route => route.fulfill({contentType:'text/html', body:shell}));
    await page.route(origin + '/api/**', route => route.fulfill({json:{}}));
    await page.route(origin + '/api/auth/me?*', route => route.fulfill({json:{
      customer:{id:1,nickname:'QA Brand'}, authUser:{email:'operator@example.test'}, access:{canWriteConfig:true},
    }}));
    await page.route(origin + '/api/admin/surveys?*', async route => {
      if (new URL(route.request().url()).searchParams.get('view')==='options') return route.fulfill({json:{channel:'dtc',dimensions:[]}});
      if (route.request().method()==='GET') return route.fulfill({json:{channel:'dtc',surveys:[survey]}});
      submitted=route.request().postDataJSON();
      survey={...survey,...submitted.data,lifecycleState:submitted.data.state,revision:2};
      return route.fulfill({json:{id,revision:2}});
    });

    await page.goto(listUrl);
    await status(page,id).getByText('Upcoming',{exact:true}).waitFor();
    const name = page.locator('#res-survey-name');
    const waitForPaint = async locator => {
      await locator.waitFor();
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      return performance.now();
    };
    let start=performance.now();
    await page.getByRole('button',{name:survey.title,exact:true}).click();
    const viaList=await waitForPaint(name)-start;
    const savedName = name.and(page.locator('[value="Upcoming flavor survey"]'));
    await savedName.waitFor();
    start=performance.now();
    await page.goto(detailUrl,{waitUntil:'commit'});
    const direct=await waitForPaint(savedName)-start;
    assert.ok(Math.max(viaList,direct)<=1000,`name paint ${Math.round(direct)} ms direct / ${Math.round(viaList)} ms via list`);
    console.log(`Upcoming Survey name painted in ${Math.round(direct)} ms direct / ${Math.round(viaList)} ms via list`);

    await page.getByRole('link',{name:'Survey list',exact:true}).click();
    await surveyAction(surveyRow(page,id),'Edit survey');
    await page.waitForURL(detailUrl);
    await page.locator('[data-survey-targets][data-state="ready"]').waitFor();
    await name.fill('Updated flavor survey');
    await page.getByLabel('Question text',{exact:true}).fill('Which flavor should we launch?');
    await page.locator('#ops-survey-end').fill('2026-12-20T07:00');
    const footer=page.locator('#res-survey > footer');
    const save=footer.getByRole('button',{name:'Save survey',exact:true});
    await save.waitFor();
    assert.equal(await page.getByRole('heading',{name:'Publishing',exact:true}).count(),0);
    assert.equal(await footer.getByRole('button').count(),1);
    await save.click();
    await page.locator('#feedback.visible').filter({hasText:/^Survey saved$/}).waitFor();
    await page.getByRole('heading',{name:'Updated flavor survey',exact:true}).waitFor();
    assert.deepEqual({id:submitted.id,revision:submitted.revision,state:submitted.data.state,startsAt:submitted.data.startsAt},
      {id,revision:1,state:'scheduled',startsAt:'2026-12-17T12:00:00.000Z'});
    assert.equal(submitted.data.endsAt,'2026-12-20T12:00:00.000Z');
    await page.getByRole('link',{name:'Survey list',exact:true}).click();
    await status(page,id).getByText('Upcoming',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Updated flavor survey',exact:true}).click();
    assert.equal(await page.getByLabel('Question text',{exact:true}).inputValue(),'Which flavor should we launch?');
    assert.equal(await page.locator('#ops-survey-end').inputValue(),'2026-12-20T07:00');

    await page.clock.fastForward(8*86400000+1000);
    await page.getByText('Active · Read only',{exact:true}).waitFor();
    assert.equal(await name.count(),0);
    await page.getByRole('link',{name:'Survey',exact:true}).click();
    await status(page,id).getByText('Active',{exact:true}).waitFor();
    assert.equal(await surveyRow(page,id).getByRole('button',{name:'Edit survey',exact:true,includeHidden:true}).count(),0);
  } finally { await browser.close(); }
});

async function browserTest(run, width = 1380) {
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    if (base.startsWith('file:')) await page.addInitScript({ path: resolve(__dirname, '../../../src/lib/workspace-time.cjs') });
    await page.clock.setFixedTime(new Date('2026-12-02T12:00:00'));
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(3000);
    await run(page, name => page.getByRole('button', { name, exact: true }));
    assert.deepEqual(errors, []);
  } finally { await browser.close(); }
}

const surveyRow = (page,id) => page.locator('tr[data-id="'+id+'"]');
const status = (page,id) => surveyRow(page,id).locator('.survey-status .badge');
const surveyAction = async (scope,name) => (await revealAction(scope, 'button', name)).click();
const surveyPreview = page => page.frameLocator('[data-ep-result] iframe[data-consumer-home]');
const backToSurvey = page => page.getByRole('link', { name: 'Back to editor', exact: true }).click();
const completePreview = frame => frame.getByRole('button', { name: 'Complete preview', exact: true }).click();
async function addCustomQuestion(page) {
  await page.getByRole('button',{name:'Add question',exact:true}).click();
  await page.getByRole('dialog',{name:'Add question'}).getByRole('button',{name:'Write your own question',exact:true}).click();
}
async function changeStatus(page,id,label,expected) {
  await surveyAction(surveyRow(page,id),label);
  await status(page,id).getByText(expected,{exact:true}).waitFor();
}
async function saveAndWait(page) {
  await page.locator('#res-survey > footer').getByRole('button',{name:/^Save (survey|draft)$/}).click();
  await page.locator('#feedback.visible').filter({hasText:/^Survey saved$/}).waitFor();
}
async function openCopy(page) {
  await page.goto(base + path);
  await surveyAction(surveyRow(page,'SUR-001'),'Duplicate survey');
  await page.getByRole('textbox',{name:'Survey name',exact:true}).waitFor();
  return page.url().split('/').pop().split('?')[0];
}

for (const width of [1161, 390]) {
  test('read-only survey header shows Preview and supports keyboard return at '+width+'px', () => browserTest(async (page, button) => {
    await page.goto(base + path + '/SUR-001');
    const header = page.locator('main .page-head');
    const more = header.getByRole('button', { name: 'Actions for Find your morning brew', exact: true });
    const results = header.getByRole('button', { name: 'View results' });
    const preview = header.locator('.heading-actions > button').filter({hasText:/^Preview$/});
    const duplicate = header.getByRole('button', { name: 'Duplicate survey' });
    const openList = async () => {
      if(width<700)await button('Open navigation').click();
      await page.locator('#sidebar').getByRole('link',{name:'Survey',exact:true}).click();
    };
    assert.equal(await header.getByRole('button').count(), 2);
    assert.equal(await header.getByRole('link').count(), 0);
    assert.ok(await preview.isVisible());

    await more.focus();
    await page.keyboard.press('Enter');
    assert.ok(await results.evaluate(el => el === document.activeElement));
    assert.ok(await duplicate.isVisible());
    const bounds = await duplicate.boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= width);
    await page.keyboard.press('Tab');
    assert.ok(await duplicate.evaluate(el => el === document.activeElement));
    await page.keyboard.press('Escape');
    assert.ok(await preview.isVisible());
    assert.ok(await more.evaluate(el => el === document.activeElement));

    await more.click();
    await header.getByRole('heading').click();
    assert.ok(await duplicate.isHidden());
    await preview.click();
    await surveyPreview(page).getByRole('heading', { name: 'Find your morning brew', exact: true }).waitFor();
    await backToSurvey(page);
    assert.ok(await preview.isVisible());
    assert.ok(await page.locator('#content').evaluate(el => el === document.activeElement));

    await more.click();
    await results.click();
    assert.equal(await page.locator('[data-filled]').innerText(), '64');
    await page.getByRole('link', { name: 'View survey', exact: true }).click();
    await openList();
    await surveyRow(page, 'SUR-001').getByRole('button', { name: 'Find your morning brew', exact: true }).click();
    const originalSurvey=page.url();
    await more.click();
    await duplicate.click();
    await page.getByLabel('Survey name', { exact: true }).waitFor();
    assert.doesNotMatch(page.url(), /SUR-001/);
    await header.locator('.heading-title').getByRole('link',{name:'Back to previous page',exact:true}).click();
    await page.waitForURL(originalSurvey);
    await openList();
    await surveyRow(page,'SUR-001').waitFor();
  }, width));
}

test('lifecycle locks the active original and paused history, preserves results and gives copies a fresh ID', () => browserTest(async (page,button) => {
  await page.goto(base+path+'/SUR-001');
  assert.equal(await button('Save survey').count(),0);
  assert.equal(await page.getByRole('textbox').count(),0);
  await surveyAction(page,'Preview');
  const frame = surveyPreview(page);
  await frame.getByRole('radio').nth(0).check();
  await frame.getByRole('radio').nth(3).check();
  await completePreview(frame);
  assert.match(await frame.locator('output').innerText(), /Survey complete/);
  await backToSurvey(page);
  await page.locator('#topbar').getByRole('link',{name:'Survey',exact:true}).click();
  await changeStatus(page,'SUR-001','Pause survey','Paused');
  assert.equal(await status(page,'SUR-001').innerText(),'Paused');
  assert.match(await surveyRow(page,'SUR-001').innerText(),/64/);
  await surveyRow(page,'SUR-001').getByRole('button',{name:'Find your morning brew',exact:true}).click();
  assert.equal(await button('Save survey').count(),0);
  await surveyAction(page,'Duplicate survey');
  await page.getByLabel('Survey name',{exact:true}).waitFor();
  assert.doesNotMatch(page.url(),/SUR-001/);
  await page.getByLabel('Survey name',{exact:true}).fill('A different survey');
  await saveAndWait(page);
  await surveyAction(page,'View results');
  assert.equal(await page.locator('[data-filled]').innerText(),'0');
  await page.getByRole('link',{name:'Back to previous page',exact:true}).click();
  await page.getByLabel('Survey name',{exact:true}).waitFor();
  await page.locator('#topbar').getByRole('link',{name:'Survey',exact:true}).click();
  await changeStatus(page,'SUR-001','Resume survey','Active');
  await surveyAction(surveyRow(page,'SUR-001'),'View results');
  assert.equal(await page.locator('[data-filled]').innerText(),'64');
  assert.match(await page.locator('main').innerText(),/31.*48%/);
}));

test('lifecycle uses lifetime responses when the current period is empty', () => browserTest(async (page,button) => {
  await page.goto(base+path);
  await page.evaluate(()=>{
    const rows=Hub.resources('surveys');
    Hub.set('resource-surveys',rows.map(row=>row.id==='SUR-001'?{...row,status:'Paused',startsAt:'2026-12-02T11:00',endsAt:'2026-12-20T00:00'}:row));
  });
  await page.goto(base+path+'/SUR-001/results');
  assert.equal(await page.locator('[data-filled]').innerText(),'0');
  await page.getByRole('link',{name:'View survey'}).click();
  assert.equal(await button('Save survey').count(),0);
  assert.ok(await (await revealAction(page,'button','Duplicate survey')).isVisible());
}));

test('another survey with formal submission history is locked after pause even when no current-period cards are shown', () => browserTest(async (page,button) => {
  const id=await openCopy(page);
  await page.evaluate(id=>{
    Hub.set('survey-response-history-'+id,{at:'2025-02-10T14:00',cards:3,questions:[]});
    Hub.set('resource-surveys',Hub.resources('surveys').map(row=>row.id===id?{...row,status:'Paused'}:row));
  },id);
  await page.reload();
  assert.equal(await button('Save survey').count(),0);
  await surveyAction(page,'View results');
  assert.equal(await page.locator('[data-filled]').innerText(),'0');
  await page.getByRole('link',{name:'View survey'}).click();
  await surveyAction(page,'Duplicate survey');
  await page.getByLabel('Survey name',{exact:true}).waitFor();
  assert.ok(!page.url().endsWith(id));
}));

for(const width of [1161,390]){
  test('survey list paints the effective status beside the survey name at '+width+'px',()=>browserTest(async page=>{
    async function painted(){
      const menu=status(page,'SUR-001');
      await menu.waitFor();
      const visible=await menu.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
        const name=el.closest('tr').querySelector('.survey-title-link');
        const onScreen=node=>{
          const r=node.getBoundingClientRect();
          return r.width>0 && r.left>=0 && r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight;
        };
        resolve(el.textContent==='Active' && name.textContent==='Find your morning brew' && onScreen(el) && onScreen(name));
      }))));
      assert.ok(visible);
    }
    let start=Date.now();
    await page.goto(base+path);
    await painted();
    const direct=Date.now()-start;
    await page.goto(base+'/brand/dashboard');
    if(width<700)await page.getByRole('button',{name:'Open navigation'}).click();
    start=Date.now();
    await page.locator('#nav-magnets').getByRole('link',{name:'Survey',exact:true}).click();
    await painted();
    const click=Date.now()-start;
    console.log(width+'px survey name and status: direct '+direct+'ms, sidebar '+click+'ms');
    assert.ok(Math.max(direct,click)<=1000);
  },width));
}

test('lifecycle activates, pauses, edits and resumes a zero-response survey under the same ID', () => browserTest(async (page,button) => {
  const id=await openCopy(page);
  await page.goto(base+path);
  await changeStatus(page,id,'Activate survey','Active');
  await page.goto(base+path+'/'+id);
  assert.equal(await button('Save survey').count(),0);
  await page.goto(base+path);
  await changeStatus(page,id,'Pause survey','Paused');
  await page.goto(base+path+'/'+id);
  await page.getByLabel('Question text',{exact:true}).first().fill('Changed while paused?');
  await saveAndWait(page);
  await page.goto(base+path);
  assert.equal(await status(page,id).innerText(),'Paused');
  await changeStatus(page,id,'Resume survey','Active');
  await page.goto(base+path+'/'+id);
  await page.getByText('Changed while paused?',{exact:true}).waitFor();
  assert.equal(await button('Save survey').count(),0);
  await surveyAction(page,'View results');
  assert.equal(await page.locator('[data-filled]').innerText(),'0');
}));

test('lifecycle uses the schedule boundaries and withdraws to the same draft', () => browserTest(async (page,button) => {
  await page.clock.install({time:new Date('2026-12-02T12:00:00')});
  const id=await openCopy(page);
  await page.getByLabel('Start time').fill('2026-12-02T12:01');
  await page.getByLabel('End time').fill('2026-12-02T12:02');
  await saveAndWait(page);
  await page.goto(base+path);
  await changeStatus(page,id,'Schedule survey','Upcoming');
  await changeStatus(page,id,'Withdraw schedule','Draft');
  assert.equal(await status(page,id).innerText(),'Draft');
  await changeStatus(page,id,'Schedule survey','Upcoming');
  await page.clock.fastForward(61000);
  await changeStatus(page,id,'Pause survey','Paused');
  await page.clock.fastForward(60000);
  await surveyRow(page,id).getByText('Ended',{exact:true}).waitFor();
  assert.equal(await surveyRow(page,id).locator('[data-do=survey-transition]').count(),0);
  await page.goto(base+path+'/'+id);
  assert.equal(await button('Save survey').count(),0);
}));

test('lifecycle rechecks a stale editor and lets a draft preview without schedule or audience', () => browserTest(async (page,button) => {
  // Simulate a background tab saving before its storage notification arrives.
  await page.addInitScript(()=>window.addEventListener('storage',event=>event.stopImmediatePropagation(),{capture:true}));
  const id=await openCopy(page);
  const list=await page.context().newPage();
  await list.clock.setFixedTime(new Date('2026-12-02T12:00:00'));
  await list.goto(base+path);
  await page.getByLabel('Survey name',{exact:true}).fill('Should not replace the live title');
  await changeStatus(list,id,'Activate survey','Active');
  await button('Save draft').click();
  await page.locator('#feedback').filter({hasText:'The survey changed'}).waitFor();
  await page.reload();
  assert.equal(await button('Save survey').count(),0);
  assert.doesNotMatch(await page.locator('main h1').innerText(),/Should not/);
  await page.goto(base+path+'/new');
  await addCustomQuestion(page);
  await page.getByLabel('Question text').fill('Ready to preview?');
  await page.getByLabel('Answer options').fill('Yes');
  await page.getByLabel('Option 2').fill('No');
  await surveyAction(page,'Preview');
  const frame = surveyPreview(page);
  await frame.getByRole('radio', { name: 'Yes', exact: true }).check();
  await completePreview(frame);
  assert.match(await frame.locator('output').innerText(), /Survey complete/);
}));

test('lifecycle keeps an invalid or expired draft out of the active audience',()=>browserTest(async page=>{
  await page.goto(base+path);
  await surveyAction(surveyRow(page,'SUR-002'),'Activate survey');
  await page.getByRole('alert').filter({hasText:/dimension/i}).waitFor();
  assert.equal(await status(page,'SUR-002').innerText(),'Draft');
  await page.evaluate(()=>{
    Hub.set('resource-surveys',Hub.resources('surveys').map(row=>row.id==='SUR-002'?{
      ...row,startsAt:'2026-11-01T00:00',endsAt:'2026-12-01T00:00',dimensions:{city:'Seattle'}
    }:row));
  });
  await page.reload();
  await surveyAction(surveyRow(page,'SUR-002'),'Activate survey');
  await page.getByRole('alert').filter({hasText:/future end/i}).waitFor();
  assert.equal(await status(page,'SUR-002').innerText(),'Draft');
}));

test('Survey module label is concise and first survey name paints under one second for direct and sidebar entry', () => browserTest(async page => {
  for (const channel of ['dtc', 'amazon']) {
    const route = base + path + '?channel=' + channel;
    const dashboard = base + '/brand/dashboard?channel=' + channel;
    let started = Date.now();
    await page.goto(route);
    await page.locator('#nav-magnets').getByRole('link', { name: 'Survey', exact: true }).waitFor();
    assert.equal(await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Survey content', exact: true }).count(), 0);
    await page.getByRole('heading', { name: 'Survey', exact: true }).waitFor();
    assert.match(await page.locator('#topbar').innerText(), /Campaigns\s*\/\s*Survey/);
    await page.getByText('Find your morning brew', { exact: true }).waitFor();
    const directMs = Date.now() - started;
    assert.ok(directMs <= 1000, channel + ' direct survey name took ' + directMs + 'ms');

    await page.goto(dashboard);
    started = Date.now();
    await page.locator('#nav-magnets').getByRole('link', { name: 'Survey', exact: true }).click();
    await page.getByText('Find your morning brew', { exact: true }).waitFor();
    const clickedMs = Date.now() - started;
    assert.ok(clickedMs <= 1000, channel + ' sidebar survey name took ' + clickedMs + 'ms');
    console.log(channel + ' first survey name: direct ' + directMs + 'ms, sidebar ' + clickedMs + 'ms');

    await page.getByRole('columnheader',{name:'Survey name',exact:true}).waitFor({timeout:1200});
    await page.evaluate(()=>{
      const surveys=Hub.resources('surveys');
      Hub.set('resource-surveys',surveys.map(row=>row.id==='SUR-001'?{...row,purpose:'Preference'}:row));
      Hub.render();
    });
    const first=surveyRow(page,'SUR-001').getByRole('cell').first();
    const second=surveyRow(page,'SUR-002').getByRole('cell').first();
    assert.doesNotMatch(await first.innerText(),/Preference/);
    assert.doesNotMatch(await second.innerText(),/—/);
    await page.getByRole('searchbox',{name:'Search Surveys',exact:true}).fill('Preference');
    assert.equal(await second.isVisible(),false);
    await first.getByRole('button',{name:'Find your morning brew',exact:true}).click();
    await page.getByRole('heading',{name:'Find your morning brew',exact:true}).waitFor();
  }
}, 1440));

for (const width of [1440,390]) {
  test('saved survey details paint within one second on direct and list entry at '+width+'px', () => browserTest(async page => {
    const readDetails = async () => {
      const input = page.locator('.survey-review-details').getByText('Find your morning brew',{exact:true});
      await input.waitFor();
      const onScreen = await input.evaluate(el => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
        const rect = el.getBoundingClientRect();
        resolve(rect.top >= 0 && rect.bottom <= innerHeight);
      }))));
      assert.ok(onScreen,'saved survey name is displayed within the expanded details');
    };
    let started = Date.now();
    await page.goto(base + path + '/SUR-001');
    await readDetails();
    const direct = Date.now()-started;
    await page.goto(base + path);
    started = Date.now();
    await page.getByRole('button',{name:'Find your morning brew',exact:true}).click();
    await readDetails();
    const click = Date.now()-started;
    console.log(width+'px saved survey name: direct '+direct+'ms, list click '+click+'ms');
    assert.ok(Math.max(direct,click)<=1000);
    const firstQuestion=page.getByText('How do you usually brew coffee?',{exact:true});
    await firstQuestion.scrollIntoViewIfNeeded();
    assert.ok(await firstQuestion.evaluate(el=>{
      const box=el.getBoundingClientRect();
      return box.top>=0 && box.bottom<=innerHeight;
    }), 'first question remains reachable below the expanded details');
  },width));
}

test('list opens current-period aggregate results, preserves the original and duplicates into an empty draft', () => browserTest(async (page, button) => {
  await page.goto(base + path);
  const original = page.locator('tr[data-id="SUR-001"]');
  await surveyAction(original,'View results');
  await page.getByRole('heading', { name: 'Answer insights' }).waitFor();
  assert.equal(await page.locator('[data-filled]').innerText(), '64');
  assert.match(await page.locator('main').innerText(), /31.*48%/);
  await page.getByRole('link', { name: 'Survey list', exact: true }).click();
  await page.getByLabel('Survey status').selectOption('Draft');
  assert.equal(await original.count(), 0);
  await page.getByLabel('Survey status').selectOption('');
  await page.getByLabel('Search Surveys', { exact: true }).fill('morning');
  assert.equal(await page.locator('tbody tr:visible').count(), 1);
  await surveyAction(original,'Duplicate survey');
  const surveyName=page.getByRole('textbox',{name:'Survey name',exact:true});
  await surveyName.waitFor();
  assert.match(await surveyName.inputValue(), /copy/i);
  await surveyAction(page,'View results');
  assert.equal(await page.locator('[data-filled]').innerText(), '0');
  await page.getByRole('link', { name: 'Back to previous page', exact: true }).click();
  await surveyName.waitFor();
  await page.locator('#topbar').getByRole('link', { name: 'Survey', exact: true }).click();
  assert.match(await original.innerText(), /64/);
}));

test('three-step creation keeps a channel draft, validates choices, previews interactively and saves card rules', () => browserTest(async (page, button) => {
  await page.goto(base + path + '/new');
  await button('Continue to configuration').click();
  assert.match(await page.getByRole('alert').innerText(), /question/i);
  await addCustomQuestion(page);
  await page.getByLabel('Question text', { exact: true }).fill('Select a bag');
  await page.getByLabel('Answer options', { exact: true }).fill('Small');
  await page.getByLabel('Option 2', { exact: true }).fill('Large');
  await button('Add option').click();
  await page.getByLabel('Option 3', { exact: true }).fill('Medium');
  await surveyAction(page,'Duplicate question');
  const cards = page.locator('#res-questions fieldset');
  await cards.nth(1).getByLabel('Question text', { exact: true }).fill('Second question');
  await surveyAction(cards.nth(1),'Move up');
  assert.equal(await cards.first().getByLabel('Question text', { exact: true }).inputValue(), 'Second question');
  await page.reload();
  assert.equal(await cards.count(), 2);
  await button('Continue to configuration').click();
  await page.getByLabel('Survey name', { exact: true }).fill('Size test');
  await page.getByLabel('Survey purpose').selectOption('Feedback');
  await page.getByLabel('Internal notes').fill('For the December panel');
  const publication = page.getByLabel('Status', { exact: true });
  assert.equal(await publication.isVisible(),false);
  await page.getByLabel('Start time').fill('2026-12-01T09:00');
  await page.getByLabel('End time').fill('2026-12-31T17:00');
  await page.getByLabel('Days between submissions').fill('7');
  await page.getByRole('link',{name:'Manage in Points',exact:true}).waitFor();
  const startedReview = Date.now();
  await button('Review survey').click();
  const review = page.locator('[data-survey-review]');
  await review.getByText('Second question',{exact:true}).waitFor();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  console.log('First question visible after entering review: '+(Date.now()-startedReview)+' ms.');
  assert.equal(await publication.isVisible(),false);
  const publish = button('Publish survey');
  const draft = button('Save draft');
  assert.equal(await publish.evaluate(control=>Boolean(document.querySelector('[data-survey-review]')
    .compareDocumentPosition(control)&Node.DOCUMENT_POSITION_FOLLOWING)),true);
  await publish.click();
  assert.match(await page.getByRole('alert').innerText(), /dimension/i);
  assert.doesNotMatch(await page.getByRole('alert').innerText(), /batch/i);
  await button('Back').click();
  assert.equal(await publication.isVisible(),false);
  await page.getByLabel('Include City',{exact:true}).check();
  await page.getByLabel('City value',{exact:true}).selectOption('Seattle');
  await page.getByLabel('Mark complete when').selectOption('At least one question answered');
  await button('Review survey').click();
  assert.match(await review.innerText(),/Seattle/);
  await surveyAction(page,'Preview');
  const frame = surveyPreview(page);
  await completePreview(frame);
  assert.match(await frame.locator('output').innerText(), /Answer one question/);
  await frame.getByRole('radio').first().check();
  await completePreview(frame);
  assert.match(await frame.locator('output').innerText(), /Survey complete/);
  await backToSurvey(page);
  await publish.waitFor();
  assert.equal(await review.locator('details').getAttribute('open'),'');
  for(const [width,height,zoom] of [[756,749,1],[890,720,1.5]]) {
    await page.setViewportSize({width,height});
    await page.evaluate(zoom=>{document.documentElement.style.zoom=zoom;},zoom);
    await button('Back').click();
    const start = performance.now();
    await button('Review survey').click();
    await review.getByText('Second question',{exact:true}).waitFor();
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    const elapsed = Math.round(performance.now()-start);
    console.log(`First question in ${width} px review at ${Math.round(zoom*100)}%: ${elapsed} ms.`);
    assert.ok(elapsed < 1000);
    for (const control of [draft,publish]) {
      assert.ok(await control.evaluate(el => {
        const box=el.getBoundingClientRect();
        return box.width>0 && box.left>=0 && box.right<=innerWidth+1;
      }));
    }
  }
  await publish.click();
  await button('Publish now').click();
  await page.waitForURL(/\/brand\/resources\/surveys$/);
  const saved = page.getByRole('row',{name:/Size test/});
  await saved.getByText('Active',{exact:true}).waitFor();
  await button('Size test').click();
  await page.reload();
  await page.locator('.survey-review-details').waitFor();
  assert.match(await page.locator('main').innerText(), /25 per completion/);
  assert.match(await page.locator('main').innerText(), /After 7 days/);
  assert.match(await page.locator('main').innerText(), /For the December panel/);
  await surveyAction(page,'View results');
  assert.equal(await page.locator('[data-filled]').innerText(), '0');
  await page.getByLabel('Sales channel').selectOption('amazon');
  await page.waitForURL(/\/brand\/resources\/surveys$/);
  await page.getByLabel('Sales channel').waitFor();
  assert.equal(await page.getByLabel('Sales channel').inputValue(), 'amazon');
  assert.equal(await page.getByText('Size test', { exact: true }).count(), 0);
  await button('New survey').click();
  await page.getByText('No questions yet.', { exact: true }).waitFor();
  assert.equal(await cards.count(), 0);
  assert.equal(await page.getByLabel('Points per completion').count(), 0);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}, 390));

test('saved draft stays directly editable and preview leaves saved results intact', () => browserTest(async (page, button) => {
  await openCopy(page);
  await page.getByLabel('Days between submissions').fill('18');
  await addCustomQuestion(page);
  const card = page.locator('#res-questions fieldset').last();
  await card.getByLabel('Question text', { exact: true }).fill('Another question?');
  await card.getByLabel('Answer options', { exact: true }).fill('Yes\nNo');
  await surveyAction(page,'Preview');
  const frame = surveyPreview(page);
  await frame.locator('fieldset').nth(0).getByRole('radio').first().check();
  await frame.locator('fieldset').nth(1).getByRole('radio').first().check();
  const finalQuestion = frame.locator('fieldset').nth(2);
  await completePreview(frame);
  assert.equal(await frame.locator('output').innerText(), '');
  assert.ok(await finalQuestion.locator('input:invalid').count() > 0);
  await finalQuestion.getByRole('radio', { name: 'Yes', exact: true }).check();
  await completePreview(frame);
  assert.match(await frame.locator('output').innerText(), /Survey complete/);
  await backToSurvey(page);
  await saveAndWait(page);
  await page.reload();
  assert.equal(await page.locator('#res-questions fieldset').count(), 3);
  assert.equal(await page.getByLabel('Days between submissions').inputValue(), '18');
  await surveyAction(page,'View results');
  assert.equal(await page.locator('[data-filled]').innerText(), '0');
  await page.goto(base+path+'/SUR-001/results');
  assert.equal(await page.locator('[data-filled]').innerText(), '64');
}));

test('selecting a question opens the original inline card, and duplicate or incomplete options block advancement', () => browserTest(async (page, button) => {
  await openCopy(page);
  const second = page.locator('#res-questions fieldset').nth(1);
  await second.getByRole('button', {name:'Edit question'}).click();
  assert.equal(await second.getByLabel('Question text').inputValue(), 'Which roast do you reach for?');
  assert.equal(await page.locator('[data-prompt]:visible').count(), 1);
  await second.getByRole('button', {name:'Add option'}).click();
  await second.getByRole('button', {name:'Remove option'}).last().click();
  await second.getByLabel('Option 2').fill('Light');
  await button('Save draft').click();
  assert.match(await page.getByRole('alert').innerText(), /duplicate/i);
  await page.reload();
  await second.getByRole('button', {name:'Edit question'}).click();
  assert.equal(await second.getByLabel('Option 2').inputValue(), 'Medium');
}));
test('a saved survey can return from its results without losing edits, while reset only clears the current new draft', () => browserTest(async (page, button) => {
  await openCopy(page);
  await page.getByLabel('Internal notes').fill('Pending review');
  await surveyAction(page,'View results');
  await page.getByRole('link', {name:'Back to previous page',exact:true}).click();
  assert.equal(await page.getByLabel('Internal notes').inputValue(),'Pending review');
  await page.locator('#topbar').getByRole('link',{name:'Survey',exact:true}).click();
  await button('New survey').click();
  await addCustomQuestion(page);
  await page.getByLabel('Question text').fill('Temporary');
  await surveyAction(page.locator('main'),'Discard draft');
  await button('Keep editing').click();
  assert.equal(await page.getByLabel('Question text').inputValue(),'Temporary');
  await surveyAction(page.locator('main'),'Discard draft');
  await page.getByRole('dialog').getByRole('button',{name:'Discard draft'}).click();
  await button('New survey').click();
  await page.getByText('No questions yet.', { exact: true }).waitFor();
  assert.equal(await page.getByLabel('Question text').count(),0);
}));

test('disconnected targeting rules survive a content edit and the Amazon editor offers only appropriate audience and reward fields', () => browserTest(async (page, button) => {
  await page.goto(base + path + '/SUR-002');
  await page.evaluate(() => {
    const rows=Hub.resources('surveys');
    Hub.set('resource-surveys', rows.map(row => row.id === 'SUR-002' ? {...row, batchIds:['BAT-024'], dimensions:{ membership_tier:'Regular' }} : row));
    Hub.set('integration-toki', false);
  });
  await page.reload();
  await page.getByLabel('Internal notes').fill('Copy review');
  await saveAndWait(page);
  assert.equal(await page.evaluate(() => Hub.resources('surveys').find(row=>row.id==='SUR-002').dimensions.membership_tier),'Regular');
  await page.getByLabel('Sales channel').selectOption('amazon');
  await page.getByRole('button', {name:'Your first cup',exact:true}).click();
  assert.equal(await page.locator('[data-survey-config-section]').count(),4);
  await page.getByRole('region',{name:'Completion conditions',exact:true}).waitFor();
  assert.equal(await page.getByRole('heading',{name:'Survey points (optional)',exact:true}).count(),0);
  assert.equal(await page.getByLabel('Points per completion').count(),0);
  assert.equal(await page.getByLabel('Membership tier',{exact:true}).count(),0);
  assert.equal(await page.getByLabel('Opened email',{exact:true}).count(),0);
  await page.getByLabel('Internal notes').fill('Amazon only');
  await saveAndWait(page);
  await page.reload();
  assert.equal(await page.getByLabel('Internal notes').inputValue(),'Amazon only');
  await page.getByLabel('Sales channel').selectOption('dtc');
  await page.getByRole('button',{name:'Your first cup',exact:true}).click();
  assert.equal(await page.getByLabel('Internal notes').inputValue(),'Copy review');
}));

test('survey publishing uses only selected dimensions, including surveys with legacy batches', () => browserTest(async (page, button) => {
  await page.goto(base + path + '/SUR-002');
  await page.evaluate(() => {
    const rows=Hub.resources('surveys');
    Hub.set('resource-surveys', rows.map(row => row.id === 'SUR-002' ? {...row, batchIds:['OLD-BATCH-A'], dimensions:{batch:'OLD-BATCH-B'},
      startsAt:'2026-11-01T04:00:00Z',endsAt:'2026-12-31T12:00:00Z'} : row));
  });
  await page.reload();
  assert.equal(await page.getByText('Eligible batches', {exact:true}).count(), 0);
  assert.equal(await page.locator('#ops-survey-dim-batch').count(), 0);
  assert.doesNotMatch(await page.locator('.survey-audience').innerText(), /batch/i);
  assert.equal(await page.locator('[data-survey-batch]').count(), 0);
  await button('Publish survey').click();
  assert.match(await page.getByRole('alert').innerText(),/dimension/i);
  await page.getByLabel('Include City', {exact:true}).check();
  await page.getByLabel('City value', {exact:true}).selectOption('Seattle');
  await page.getByLabel('Include Coffee ritual', {exact:true}).check();
  await button('Publish survey').click();
  assert.match(await page.getByRole('alert').innerText(),/value/i);
  await page.getByLabel('Coffee ritual value', {exact:true}).selectOption('Morning brewer');
  await button('Publish survey').click();
  await page.getByRole('dialog').getByRole('button',{name:'Publish now',exact:true}).click();
  await page.locator('#feedback.visible').filter({hasText:'Survey published'}).waitFor();
  const saved = await page.evaluate(() => Hub.get('resource-surveys',[]).find(row => row.id === 'SUR-002'));
  assert.equal(saved.batchIds, undefined);
  assert.deepEqual(saved.dimensions, {
    city: { filter: 'city', operator: 'is', values: ['Seattle'] },
    ritual: { filter: 'ritual', operator: 'is', values: ['Morning brewer'] },
  });
  await page.reload();
  await page.locator('.survey-review-details').waitFor();
  assert.match(await page.locator('main').innerText(),/Seattle/);
  assert.match(await page.locator('main').innerText(),/Morning brewer/);
  assert.ok(await page.locator('main .mock-tag').count()>0);
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
}));

test('survey list, copies and resumed new drafts ignore both legacy batch fields', () => browserTest(async (page,button) => {
  await page.goto(base + path);
  await page.evaluate(() => {
    const rows = Hub.resources('surveys');
    const old = {...rows[0], batchIds:['OLD-BATCH-A'], dimensions:{batch:'OLD-BATCH-B',city:'Seattle'}};
    Hub.set('resource-surveys',[old,...rows.slice(1)]);
    Hub.set('survey-create-draft',{...old,id:'new',step:3,startsAt:'2026-12-01T09:00',endsAt:'2026-12-31T17:00'});
  });
  await page.reload();
  const row = page.locator('tr[data-id="SUR-001"]');
  assert.match(await row.innerText(),/Seattle/);
  assert.doesNotMatch(await row.innerText(),/OLD-BATCH/);
  await surveyAction(row,'Duplicate survey');
  await page.waitForURL(/surveys\/SUR-/);
  const copy = await page.evaluate(() => Hub.get('resource-surveys',[])[0]);
  assert.equal(copy.batchIds,undefined);
  assert.deepEqual(copy.dimensions,{city:'Seattle'});
  await page.goto(base + path + '/new');
  const review = page.locator('[data-survey-review]');
  const summary = await review.innerText();
  assert.match(summary,/Seattle/);
  assert.doesNotMatch(summary,/OLD-BATCH/);
  await button('Save draft').click();
  await page.waitForURL(/\/brand\/resources\/surveys$/);
  assert.match(await page.locator('main').innerText(),/Seattle/);
}));

test('results retain the answered wording and show zero counts for added choices and new questions', () => browserTest(async (page, button) => {
  await page.goto(base+path);
  // Saved under the former editing rules, before active surveys became read-only.
  await page.evaluate(()=>{
    const rows=Hub.resources('surveys'), original=rows.find(row=>row.id==='SUR-001');
    original.questions[0].options.push('Cold brew');
    original.questions.push({prompt:'Favorite cup size?',options:['Small','Large']});
    Hub.set('resource-surveys',rows);
  });
  await page.goto(base + path + '/SUR-001');
  await surveyAction(page,'View results');
  const bars = page.locator('.survey-answer-block');
  assert.match(await bars.filter({hasText:'How do you usually brew coffee?'}).innerText(), /Cold brew\s+0 · 0%/);
  assert.match(await bars.filter({hasText:'Favorite cup size?'}).innerText(), /Large\s+0 · 0%/);
  assert.equal(await page.locator('[data-filled]').innerText(),'64');
  const header = page.locator('main .page-head');
  assert.equal(await header.getByRole('link',{name:'View analytics',exact:true}).count(),0);
  await header.getByRole('link',{name:'View survey',exact:true}).click();
  await page.getByText('Questions & answers',{exact:true}).waitFor();
  await page.locator('#sidebar').getByRole('link',{name:'Analytics',exact:true}).click();
  await page.getByRole('heading',{name:'Analytics',exact:true}).waitFor();
  await page.locator('[data-analyse-metric="active_household"] strong').waitFor();
}));
