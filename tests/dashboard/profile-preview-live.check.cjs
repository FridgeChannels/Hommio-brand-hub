const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {readFileSync}=require('node:fs');
const origin='http://127.0.0.1:4180';
const [,,email,password]=readFileSync(process.env.HOMMIO_QA_LOGIN_FILE,'utf8').split('\n');
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
 const ctx=await browser.newContext({viewport:{width:1440,height:930}}),page=await ctx.newPage();
 page.setDefaultTimeout(10000);
 const login=await ctx.request.post(origin+'/api/auth/login',{headers:{Origin:origin},data:{email:email.trim(),password:password.trim()}});
 assert.ok(login.ok(),'QA login '+login.status());
 assert.equal(Number((await (await ctx.request.get(origin+'/api/auth/me?view=account')).json()).customer.id),824);
 const cardWrites=[];page.on('request',r=>{if(r.url().includes('/api/consumer/cards/'))cardWrites.push(r.url());});
 await page.goto(origin+'/brand/settings/preview',{waitUntil:'commit'});
 const nav=page.getByRole('link',{name:'Preview',exact:true});await nav.waitFor();
 const frame=page.frameLocator('iframe[title="Consumer For You"]');
 await frame.locator('.recommendation').waitFor();
 const screen=()=>frame.locator('.rec-lead h1').innerText();
 const first=await screen();assert.ok(first.trim());
 // Two registered QA cards and their operator-selectable facts, verified against the shared catalog.
 const common={active_time:['Afternoon','Morning','Night'],engagement_level:['Highly Active']};
 for(const [channel,sn,box,facts] of [
   ['dtc','MOSH-QA-2125139D866E6555','2a851954-f482-473f-879b-24a9a6a6567d',{...common,purchase_intent:['High'],content_interest:['Recipes'],coupon_engagement:['High']}],
   ['amazon','MOSH-AMZ-QA-20261203-01','30aab1a5-f75c-4e7b-8a85-f3deb3715506',common]]){
   const [card,profile]=await Promise.all([ctx.request.get(origin+'/api/consumer/cards/'+sn),ctx.request.post(origin+'/api/admin/profile-preview',{data:{channel,box,facts}})]);
   assert.equal(card.status(),200);assert.equal(profile.status(),200);
   const real=await card.json(), {published}=await profile.json();
   for(const key of ['banners','products','brand','storefront','channel'])assert.deepEqual(real[key],published.home[key],channel+' '+key);
 }
 const options=await (await ctx.request.get(origin+'/api/admin/profile-preview/options?channel=dtc')).json();
 assert.ok(options.filters.some(f=>f.key==='engagement_level'));
 const groups=Object.entries(options.publishedGroups).flatMap(([id,groups])=>groups.map((group,index)=>({group,value:id+'/'+index})));
 const batchAudience=groups.find(({group})=>group.cardScope==='batches'&&group.batchIds.length);
 if(batchAudience){
   const audience=page.getByRole('combobox',{name:'Audience',exact:true});
   await audience.selectOption(batchAudience.value);
   await page.locator('[data-preview-root][data-ready-channel="dtc"]').waitFor();
   const scope=page.getByRole('region',{name:'Audience scope'});
   const labels=batchAudience.group.batchIds.map(id=>options.batches.find(box=>box.id===id)?.label||id);
   for(const label of labels)assert.ok((await scope.innerText()).includes(label),label);
   await audience.selectOption('');
 }
 const draft=page.getByRole('combobox',{name:'Campaign draft',exact:true});
 if(options.drafts.length){
   const [response]=await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/admin/profile-preview')&&
      r.request().postDataJSON()?.draft?.id===options.drafts[0].id),
     draft.selectOption(options.drafts[0].id)]);
   const scene=await response.json();
   if(scene.draftIssue)await page.getByText(scene.draftIssue,{exact:true}).first().waitFor();
   else{
     const groupId=options.drafts[0].groups?.[0]?.id||null;
     const position=scene.projected.placements.find(row=>row.draft&&(row.groupId||null)===groupId)?.position;
     if(position&&position<=5)await frame.getByRole('heading',{name:scene.projected.home.banners[position-1].title,exact:true}).waitFor();
   }
   await draft.selectOption('');
 }
 await frame.getByRole('heading',{name:first,exact:true}).first().waitFor();
 assert.equal(await page.getByRole('button',{name:/^(Published|With draft)$/}).count(),0);
 assert.deepEqual(cardWrites,[]);
 console.log('QA passed',JSON.stringify({published:first,channels:['dtc','amazon'],cardRequests:cardWrites.length,savedDrafts:options.drafts.length}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
