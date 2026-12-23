const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const fs=require('node:fs');
const origin='http://127.0.0.1:4180/brand/magnets/campaigns';
const id='ee111aa9-af2f-4b22-9654-88fc181f673e';
const job='abc111a9-af2f-4b22-9654-88fc181f673e';
const account={authUser:{id:'fixture'},customer:{id:824},access:{canWriteConfig:true}};
const html=fs.readFileSync(__dirname+'/index.html','utf8').replace('<head>', '<head><base href="/brand-ui-assets/"><script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script>');
test('AI Banner preferences show only personal time and submit local inputs as UTC',async t=>{
 const browser=await chromium.launch({channel:'chrome'});
 t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1280,height:900},timezoneId:'America/Denver'});
 page.setDefaultTimeout(3000);
 let submitted;
 await page.route('**/brand/**',r=>r.fulfill({contentType:'text/html',body:html}));
 await page.route('**/api/**',r=>{
   const request=r.request(),path=new URL(request.url()).pathname;
   if(path==='/api/auth/me')return r.fulfill({json:account});
   if(path.endsWith('/ai')){
     if(request.method()==='POST'&&request.postDataJSON().action==='create'){
       submitted=request.postDataJSON();
       return r.fulfill({json:{rows:[{id:job,phase:'queued',state:'manual',brief:{goal:submitted.goal}}]}});
     }
     return r.fulfill({json:{rows:[],products:[],audiences:[]}});
   }
   if(path.endsWith('/campaigns'))return r.fulfill({json:{campaigns:[]}});
   return r.fulfill({json:{}});
 });
 await page.goto(origin+'/ai/new');
 await page.getByRole('textbox',{name:'What would you like to achieve?'}).fill('Spring launch');
 await page.getByText('Additional Preferences (Optional)',{exact:true}).click();
 await page.getByLabel('Start Date',{exact:true}).fill('2027-03-14T02:30');
 await page.getByLabel('End Date',{exact:true}).fill('2027-07-01T09:00');
 await page.getByText('Generate Banner',{exact:true}).click();
 await page.getByRole('alert').getByText('Choose a valid time in America/Denver.',{exact:true}).waitFor();
 assert.equal(submitted,undefined);
 await page.getByLabel('Start Date',{exact:true}).fill('2027-01-05T09:00');
 assert.match(await page.locator('#ai-form').innerText(),/Your time.*America\/Denver/);
 assert.doesNotMatch(await page.locator('#ai-form').innerText(),/New_York|E[DS]T|AM M[DS]T/);
 await page.getByText('Generate Banner',{exact:true}).click();
 await page.waitForFunction(()=>location.pathname.includes('/ai/progress'));
 assert.equal(submitted.startsAt,'2027-01-05T16:00:00.000Z');
 assert.equal(submitted.endsAt,'2027-07-01T15:00:00.000Z');
});
test('Direct AI URL, single recovered draft, autosave, recommendations and manual fallback',async t=>{
 const browser=await chromium.launch({channel:'chrome'});
 t.after(()=>browser.close());
 const page=await browser.newPage();
 page.setDefaultTimeout(3000);
 const errors=[];
 page.on('pageerror',err=>{errors.push(err.message);console.error(err.message)});
 let rows=[],offline=false,publishes=0,invalidProduct=true,failSave=false,empty=false;
 const draft={name:'Winter launch',priority:3,startsAt:'2031-01-01T00:00Z',endsAt:'2031-01-08T00:00Z',audienceVersion:'sn-v1',audienceMode:'groups',audienceGroups:[],banner:{destinationType:'product'},ai:{id:job,source:'generated',goal:'Winter launch',title:'Winter headline',detail:'A winter flavor'}};
 const campaign={name:draft.name,id,draft,status:'draft',blocks:[],revision:1,updatedAt:new Date().toISOString()};
 await page.route('**/brand/**',r=>r.fulfill({contentType:'text/html',body:html}));
 await page.route('**/api/**',r=>{
   const req=r.request(),url=new URL(req.url()),path=url.pathname;
   const body=req.method()==='POST'?req.postDataJSON():null;
   const reply=json=>r.fulfill({json});
   if(path==='/api/auth/me')return reply(account);
   if(path.endsWith('/ai')){
     if(offline)return r.fulfill({status:503,json:{error:'Unavailable'}});
     if(body?.action==='validate')return reply({checks:[{label:'Products and destination',step:2,status:invalidProduct?'Blocked':'Passed',message:invalidProduct?'Select an available product.':''}]});
     if(body?.action==='create') rows=[{id:job,campaign_id:id,phase:'ready',brief:{goal:'Winter launch'},state:'manual'}];
     if(body?.action==='adopt')rows[0].state='adopted';
     if(body?.action==='discard')rows[0].result={...rows[0].result,discardedAt:new Date().toISOString()};
     return reply({rows,products:[],audiences:[]});
   }
   if(path.endsWith('/audience/preview'))return reply({unique:12,groups:body.groups.map(g=>({id:g.id,matching:12,final:12}))});
   if(path.endsWith('/audience'))return reply({batches:[],filters:[]});
   if(path.endsWith('/default-banner'))return reply({defaultBanner:{alt:'Default creative',imageUrl:'/brand-ui-assets/default-banner.webp'}});
   if(path.endsWith('/banner-page'))return reply({page:{title:'Winter berry',url:null}});
   if(path.endsWith('/banner-products'))return reply({products:[{id:job,title:'Winter berry'}]});
   if(path.endsWith('/campaigns')){
     if(body?.action==='publish'){
       publishes++;
       Object.assign(campaign,body.data,{status:'published',draft:null});
       campaign.revision++;
       return r.abort();
     }
     if(body&&failSave){failSave=false;return r.fulfill({status:503,json:{error:'Temporary save failure'}})}
     if(body){assert.equal(body.action,'draft');campaign.draft=body.data;return reply({id,revision:++campaign.revision})}
     return reply({campaigns:empty?[]:[campaign]});
   }
   return reply({});
 });
 const click=text=>page.getByText(text,{exact:true}).first().click();
 const create=page.getByRole('link',{name:'Create Banner',exact:true});
 for(const width of [820,1280,1920]){
   await page.setViewportSize({width,height:850});
   const start=Date.now();
   await page.goto(origin);
   await page.getByText('Winter launch',{exact:true}).first().waitFor();
   console.log(width,'list',Date.now()-start);
   const goalStart=Date.now();
   assert.equal(await create.count(),1);
   assert.equal(await page.getByText('Create with AI',{exact:true}).count(),0);
   await page.goto(origin+'/ai/new');
   console.log(width,'goal',Date.now()-goalStart);
   const goal=page.locator('textarea[name="goal"]');
   await goal.fill('   ');
   assert.ok(await page.getByText('Generate Banner',{exact:true}).isDisabled());
   await goal.fill('Winter launch');
   if(width===820)await page.evaluate(()=>document.body.style.zoom='150%');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   if(width!==1920)continue;
   await page.getByText('Generate Banner',{exact:true}).press('Enter');
 }
 const name=page.locator('[data-field="name"]');
 const waitForSave=()=>page.locator('[id^="ai-save-"][data-state="Saved"]').waitFor({state:'attached'});
 failSave=true;
 await name.fill('Brand edited');
 await page.getByText('Temporary save failure',{exact:true}).waitFor();
 assert.equal(await name.inputValue(),'Brand edited');
 await page.locator('[data-do=ai-save]').click();
 await waitForSave();
 const opened=Date.now();
 await page.reload();
 assert.equal(await name.inputValue(),'Brand edited');
 console.log('saved name direct',Date.now()-opened);
 await page.getByText('Save draft',{exact:true}).click();
 await page.getByText('Draft saved.',{exact:true}).waitFor();
 await click('Next');
 const scope=page.locator('[data-change="ab-scope"]');
 assert.equal(await scope.inputValue(),'batches');
 await scope.selectOption('all');
 await page.locator('[data-ab-live-summary]').getByText('12',{exact:true}).waitFor();
 await click('Next');
 await page.locator('[data-change="mx-creative-product"]').selectOption(job);
 assert.equal(await page.getByRole('textbox',{name:/^(Headline|Description)$/}).count(),0);
 await page.getByRole('textbox',{name:'Button text',exact:true}).fill('Discover Winter berry');
 await page.locator('[data-do="mx-save"]').click();
 await waitForSave();
 assert.equal(campaign.draft.banner.ctaLabel,'Discover Winter berry');
 assert.equal(campaign.draft.audienceGroups[0].experience.title,'Winter headline');
 assert.equal(campaign.draft.audienceGroups[0].experience.detail,'A winter flavor');
 rows[0]={...rows[0],state:'pending',sent_at:new Date().toISOString(),brief:{goal:'Winter launch',validUntil:'2031-01-02T00:00Z',startsAt:draft.startsAt}};
 await page.goto(origin);
 assert.equal(await page.getByRole('button',{name:/^Notifications/}).count(),0);
 assert.equal(await page.getByRole('button',{name:'Remind Me Later',exact:true}).count(),0);
 assert.equal(await page.getByRole('button',{name:'Ignore',exact:true}).count(),0);
 const editTime=Date.now();
 await click('View Recommendation');
 assert.equal(await name.inputValue(),'Brand edited');
 console.log('recommendation to draft',Date.now()-editTime);
 await page.goto(origin);
 await page.getByRole('button',{name:'Discard',exact:true}).click();
 await page.getByText('Recommendation discarded.',{exact:true}).waitFor();
 assert.equal(rows[0].state,'adopted');
 assert.equal(await page.getByRole('region',{name:'AI Recommendations',exact:true}).count(),0);
 Object.assign(campaign.draft,{
   audienceGroups:[{id:job,name:'Berry fans',type:'custom',cardScope:'all',batchIds:[],filters:[],exclusions:[],experience:{destinationType:'product',productId:job}}],
   audienceSummary:{unique:12,groups:[{id:job,matching:12,final:12}]},
   banner:{imageUrl:'/brand-ui-assets/default-banner.webp',destinationType:'product',productId:job,ctaLabel:'Explore'}
 });
 const {title,detail,...legacyAI}=campaign.draft.ai;
 campaign.draft.ai={...legacyAI,productTitle:'Winter berry'};
 await page.goto(origin+'/'+id+'?step=review');
 await page.getByText('Select an available product.',{exact:true}).waitFor();
 assert.ok(await page.getByText('Schedule Banner',{exact:true}).isDisabled());
 invalidProduct=false;
 await page.reload();
 await click('Schedule Banner');
 const preview=page.getByRole('dialog',{name:'Review Your Banner'}).locator('.ai-phone');
 assert.equal(await preview.locator('strong').innerText(),'Brand edited');
 assert.equal(await preview.getByText('Description needed',{exact:true}).count(),0);
 await click('Publish Now');
 await page.getByText('Confirm & Publish',{exact:true}).waitFor();
 assert.equal(publishes,0);
 await click('Cancel');
 await click('Schedule Banner');
 const stored=structuredClone(campaign.draft);
 await click('Confirm Schedule');
 await page.locator('tbody').getByText('Scheduled',{exact:true}).waitFor();
 assert.equal(publishes,1);
 Object.assign(campaign,{status:'draft',draft:stored});
 await page.goto(origin+'/'+id+'?step=review');
 await click('Schedule Banner');
 await click('Publish Now');
 await click('Confirm & Publish');
 await page.locator('tbody').getByText('Active',{exact:true}).waitFor();
 assert.equal(publishes,2);
 Object.assign(campaign,{status:'draft',draft:stored});
 rows[0]={id:job,state:'manual',brief:{goal:'Winter launch'},phase:'running',step:3};
 const started=Date.now();
 await page.goto(origin+'/ai/progress?id='+job);
 await page.getByText('In progress',{exact:true}).waitFor();
 console.log('generation direct',Date.now()-started);
 await page.goto(origin);
 const resumeTime=Date.now();
 await click('Resume');
 await page.getByText('In progress',{exact:true}).waitFor();
 console.log('generation resume',Date.now()-resumeTime);
 rows[0].campaign_id=id;rows[0].phase='ready';
 await name.waitFor();
 assert.equal(await name.inputValue(),'Brand edited');
 rows[0]={id:job,state:'manual',brief:{goal:'Winter launch'},phase:'clarify',step:2,problem:'Choose a product'};
 await page.goto(origin+'/ai/progress?id='+job);
 await page.getByText('Choose a product',{exact:true}).waitFor();
 assert.equal(await page.locator('[name=goal]').inputValue(),'Winter launch');
 offline=true;
 empty=true;
 await page.goto(origin);
 await page.getByRole('heading',{name:'No banners yet',exact:true}).waitFor();
 assert.equal(await create.count(),1);
 assert.equal(await page.getByText('Create with AI',{exact:true}).count(),0);
 await create.click();
 await name.waitFor();
 assert.deepEqual(errors,[]);
});
