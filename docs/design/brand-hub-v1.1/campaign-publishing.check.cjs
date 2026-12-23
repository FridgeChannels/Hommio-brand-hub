const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {chromium}=require('playwright');
const origin='http://127.0.0.1:4180';
const banners='/brand/magnets/campaigns', surveys='/brand/resources/surveys';
const id='ee111aa9-af2f-4b22-9654-88fc181f673e',productId='b2cd16ec-793e-4784-bc71-893c57ffe1e6';
const account={authUser:{id:'fixture'},customer:{id:71,nickname:'Coffee'},access:{canWriteConfig:true}};
const shell=readFileSync(join(__dirname,'index.html'),'utf8').replace('<head>',
  '<head><base href="/brand-ui-assets/"><script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script>');
const times={startsAt:'2026-01-01T00:00:00Z',endsAt:'2099-01-01T00:00:00Z'};
const group={id:'audience',name:'All registered',cardScope:'all',type:'custom',filters:[],exclusions:[],experience:{destinationType:'product',productId}};
const draft={name:'Summer sale',...times,priority:3,audienceMode:'groups',audienceVersion:'sn-v1',audienceGroups:[group],
  audienceSummary:{unique:10,groups:[{id:group.id,matching:10,final:10}]},
  banner:{destinationType:'product',productId,imageUrl:'/api/consumer/banner-media/banner.webp',ctaLabel:'View product'}};
const button=(page,name)=>page.getByRole('button',{name,exact:true});
async function setup(t,width=1280,zoom=1){
  const browser=await chromium.launch();t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width,height:910}});
  page.setDefaultTimeout(3500);
  const state={page,status:'disconnected',oauth:'success',posts:[],authorizations:0,errors:[]};
  page.on('pageerror',error=>state.errors.push(error.message));
  const banner={...times,id,revision:1,name:draft.name,status:'draft',draft,blocks:[]};
  const survey={...times,id,revision:1,title:'Coffee poll',lifecycleState:'draft',repeatDays:0,audience:[],audienceGroups:[group],
    questions:[{id:'q',prompt:'Coffee?',required:true,options:['Yes','No']}],summary:{filled:0,questions:[]}};
  state.survey=survey;
  await page.route(origin+'/brand/**',r=>r.fulfill({contentType:'text/html',body:shell.replace(JSON.stringify(account),JSON.stringify(state.account||account)).replace('</head>','<style>body{zoom:'+zoom+'}</style></head>')}));
  await page.route('https://www.klaviyo.com/**',r=>{
    if(state.oauth==='success')state.status=state.grant||'connected';
    const callback=origin+'/brand/settings/integrations/klaviyo?klaviyo_oauth='+state.oauth;
    return r.fulfill({contentType:'text/html',body:'<script>location.replace('+JSON.stringify(callback)+')</script>'});
  });
  await page.route(origin+'/api/**',r=>{
    const req=r.request(),u=new URL(req.url()),path=u.pathname;
    const reply=(json,status=200)=>r.fulfill({json,status});
    if(path==='/api/auth/me')return reply(state.account||account);
    if(path==='/api/brand-config')return reply({klaviyo:{hasOAuthToken:true,oauthAppConfigured:true,accountName:'Coffee'}});
    if(path==='/api/admin/integration-status'&&u.searchParams.has('include')&&state.countFailure)return r.abort();
    if(path==='/api/admin/integration-status'&&u.searchParams.get('view')==='publishing')return reply({status:state.status,scheduled:{banners:2,surveys:1}});
    if(path==='/api/klaviyo/oauth/start'){state.authorizations++;return reply({authorizeUrl:'https://www.klaviyo.com/oauth/authorize?state=test'});}
    if(path==='/api/admin/campaigns/audience')return reply({filters:[],batches:[],unique:10,groups:draft.audienceSummary.groups});
    if(path==='/api/admin/surveys'&&u.searchParams.get('view')==='options')return reply({dimensions:[]});
    if(path==='/api/admin/campaigns'||path==='/api/admin/surveys'){
      if(req.method()==='GET')return reply({channel:'dtc',campaigns:[banner],surveys:[survey],products:[],batches:[]});
      const body=req.postDataJSON();state.posts.push(body);
      if(state.fail)return reply({error:'Save failed.'},503);
      if(body.action==='draft'){banner.draft=body.data;banner.revision++;}
      if(body.action==='save'){Object.assign(survey,body.data);survey.revision++;}
      return reply({id,status:'draft',revision:2});
    }
    return reply({});
  });
  return state;
}
for(const [width,zoom] of [[809,1],[1152,1.5],[1920,1]])test('DTC publishing prompt and explicit return confirmation '+width,async t=>{
  const s=await setup(t,width,zoom),p=s.page;
  const load=Date.now();
  await p.goto(origin+banners,{waitUntil:'commit'});
  await p.getByRole('link',{name:draft.name,exact:true}).waitFor();
  const direct=Date.now()-load;
  await button(p,'Connect Klaviyo').waitFor();
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await button(p,'Publish '+draft.name).click();
  const dialog=p.getByRole('dialog');
  await button(dialog,'Connect Klaviyo').click();
  await button(dialog,'Confirm publish').waitFor();
  assert.equal(s.authorizations,1);assert.deepEqual(s.posts,[]);
  await button(dialog,'Cancel').click();
  const started=Date.now();
  await p.locator('#sidebar a[href*="/brand/resources/surveys"]').first().click();
  await p.getByText('Coffee poll',{exact:true}).first().waitFor();
  const switched=Date.now()-started;
  await button(p,'Actions for Coffee poll').waitFor();
  console.log({width,direct,switched});
  assert.ok(direct<1000&&switched<1000);
  assert.deepEqual(s.errors,[]);
});
test('Banner saves before OAuth and returns to review on cancellation without a publication',async t=>{
  const s=await setup(t),p=s.page;
  s.oauth='denied';
  await p.goto(origin+banners+'/'+id+'?step=review');
  await button(p,'Connect Klaviyo').click();
  await p.getByText(/Klaviyo connection cancelled/i).first().waitFor();
  assert.equal(new URL(p.url()).pathname,banners+'/'+id);
  assert.equal(new URL(p.url()).searchParams.get('step'),'review');
  assert.deepEqual(s.posts.map(x=>x.action),['draft']);
  assert.equal(s.posts[0].data.name,draft.name);
  assert.equal(s.authorizations,1);
  assert.deepEqual(s.errors,[]);
});
test('Survey keeps edits when a draft fails and requires another click after OAuth',async t=>{
  const s=await setup(t),p=s.page;
  await p.goto(origin+surveys+'/'+id);
  const connect=button(p,'Connect Klaviyo');
  await p.locator('[data-survey-targets][data-state=ready]').waitFor();
  await p.locator('#res-survey-name').fill('My new question');
  s.fail=true;
  await connect.click();
  await p.getByText(/Save failed/).first().waitFor();
  assert.equal(s.authorizations,0);
  assert.equal(await p.locator('#res-survey-name').inputValue(),'My new question');
  s.fail=false;await connect.click();
  await button(p,'Publish survey').waitFor();
  assert.equal(s.authorizations,1);
  assert.deepEqual(s.posts.map(x=>x.data.state),['draft','draft']);
  assert.equal(await p.locator('#res-survey-name').inputValue(),'My new question');
  assert.deepEqual(s.errors,[]);
});
test('Survey list requires explicit resume after reconnecting, retaining the selected survey',async t=>{
  const s=await setup(t),p=s.page;
  s.status='refresh_required';
  s.survey.lifecycleState='paused';
  const start=Date.now();
  await p.goto(origin+surveys,{waitUntil:'commit'});
  await button(p,'Coffee poll').waitFor();
  const direct=Date.now()-start;
  await button(p,'Actions for Coffee poll').click();
  await button(p,'Resume survey').click();
  await button(p.getByRole('dialog'),'Reconnect Klaviyo').click();
  const confirm=button(p.getByRole('dialog'),'Resume survey');
  await confirm.waitFor();
  assert.deepEqual(s.posts,[]);
  await confirm.click();
  await p.getByText('Survey status saved.',{exact:true}).waitFor();
  assert.deepEqual(s.posts,[{id,revision:1,action:'resume'}]);
  const switchAt=Date.now();
  await p.locator('#sidebar a[href*="/brand/magnets/campaigns"]').first().click();
  await p.getByRole('link',{name:draft.name,exact:true}).waitFor();
  const switched=Date.now()-switchAt;
  console.log({surveyDirect:direct,bannerSwitched:switched});
  assert.ok(direct<1000&&switched<1000);
  assert.deepEqual(s.errors,[]);
});
test('Checking again never launches OAuth or publishes. Partial access explains the missing grant',async t=>{
  const s=await setup(t),p=s.page;
  s.status='unknown';
  await p.goto(origin+banners+'/'+id+'?step=review');
  await button(p,'Retry connection check').waitFor();
  s.status='permissions_required';
  await button(p,'Retry connection check').click();
  await button(p,'Update permissions').waitFor();
  assert.equal(s.authorizations,0);
  assert.deepEqual(s.posts,[]);
  s.grant='permissions_required';
  await button(p,'Update permissions').click();
  await p.getByText(/still missing the required access/).waitFor();
  assert.deepEqual(s.posts.map(x=>x.action),['draft']);
  assert.equal(s.authorizations,1);
  assert.deepEqual(s.errors,[]);
});
test('Only a brand administrator can start a campaign connection',async t=>{
  const s=await setup(t),p=s.page;
  s.account={...account,access:{canWriteConfig:false}};
  await p.goto(origin+surveys);
  await p.getByText(/Ask your brand administrator to connect Klaviyo/).waitFor();
  assert.equal(await button(p,'Connect Klaviyo').count(),0);
  assert.equal(s.authorizations,0);
  assert.deepEqual(s.errors,[]);
});
test('Disconnect warning reports scheduled counts and handles unavailable counts',async t=>{
  const s=await setup(t),p=s.page;
  await p.goto(origin+'/brand/settings/integrations/klaviyo');
  for(const failure of [false,true]){
    s.countFailure=failure;
    await button(p,'Disconnect Klaviyo').click();
    const dialog=p.getByRole('dialog');
    await dialog.getByText(failure?/could not be verified/:/3 scheduled campaigns \(2 banners, 1 survey/).waitFor();
    assert.match(await dialog.innerText(),/Live campaigns and purchase links continue/);
    await button(dialog,'Cancel').click();
  }
  assert.deepEqual(s.errors,[]);
});
test('Scheduled and paused surveys explain timing and how to resume when Klaviyo is unavailable',async t=>{
  const s=await setup(t),p=s.page;
  s.survey.lifecycleState='scheduled';
  s.survey.startsAt='2098-12-01T00:00:00Z';
  await p.goto(origin+surveys);
  await button(p,'Connect Klaviyo').waitFor();
  assert.match(await p.locator('[data-campaign-access]').innerText(),/1 scheduled survey .*paused/);
  await button(p,'Coffee poll').click();
  await p.getByText(/withdraw the schedule/i).waitFor();
  s.survey.lifecycleState='paused';
  await p.goto(origin+surveys);
  await button(p,'Connect Klaviyo').waitFor();
  assert.match(await p.locator('[data-campaign-access]').innerText(),/resume .* manually/i);
  assert.deepEqual(s.posts,[]);
  assert.equal(s.authorizations,0);
});
test('An authorization return never reopens a draft under a different workspace',async t=>{
  const s=await setup(t),p=s.page;
  await p.goto(origin+banners);
  await button(p,'Publish '+draft.name).click();
  s.account={...account,customer:{id:72,nickname:'Another brand'}};
  await button(p.getByRole('dialog'),'Connect Klaviyo').click();
  await p.waitForURL('**/brand/settings/integrations/klaviyo?klaviyo_oauth=success');
  await button(p,'Disconnect Klaviyo').waitFor();
  assert.equal(await p.getByRole('dialog').count(),0);
  assert.deepEqual(s.posts,[]);
});
test('Creating a survey returns to step 3 with the saved ID and no automatic publication',async t=>{
  const s=await setup(t),p=s.page;
  await p.goto(origin+surveys+'/new');
  await button(p,'Add question').click();
  await button(p,'Write your own question').click();
  await p.getByLabel('Question text',{exact:true}).fill('Favorite flavor?');
  await p.getByLabel('Answer options',{exact:true}).fill('Vanilla');
  await p.getByLabel('Option 2',{exact:true}).fill('Mint');
  await button(p,'Continue to configuration').click();
  await p.locator('#res-survey-name').fill('Summer poll');
  await p.getByRole('radio',{name:'Schedule for later'}).check();
  await p.getByLabel(/^Start time/).first().fill('2090-01-05T09:00');
  await p.locator('[data-survey-targets][data-state=ready]').waitFor();
  await button(p,'Review survey').click();
  await button(p,'Connect Klaviyo').click();
  await p.waitForURL(origin+surveys+'/'+id+'?step=3');
  await button(p,'Publish survey').waitFor();
  assert.equal(await p.locator('#res-survey').getAttribute('data-step'),'3');
  assert.deepEqual(s.posts.map(x=>[x.action,x.id,x.data.state]),[['save',null,'draft']]);
  await button(p,'Back').click();
  assert.equal(await p.locator('#res-survey-name').inputValue(),'Summer poll');
  assert.deepEqual(s.errors,[]);
});
test('Banner audience step keeps All customers available and returns to the same step',async t=>{
  const s=await setup(t),p=s.page;
  s.oauth='denied';
  await p.goto(origin+banners+'/'+id+'?step=audience');
  await p.getByText(/You can continue with All customers/).first().waitFor();
  await button(p,'Connect Klaviyo').click();
  await p.getByText(/connection cancelled/).waitFor();
  assert.equal(new URL(p.url()).searchParams.get('step'),'audience');
  assert.deepEqual(s.posts.map(x=>x.action),['draft']);
  assert.deepEqual(s.errors,[]);
});
