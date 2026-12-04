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
 const options=await (await ctx.request.get(origin+'/api/admin/profile-preview/options?channel=dtc')).json();assert.equal(options.filters.length,13);
 await page.evaluate(()=>{
   document.addEventListener('change',()=>{window.qaBatchStart=performance.now();},{capture:true,once:true});
   function painted(event){
     if(!window.qaBatchStart||event.source!==document.querySelector('iframe')?.contentWindow||event.data?.type!=='hommio-for-you-painted')return;
     requestAnimationFrame(()=>{window.qaBatchPaint=Math.round(performance.now()-window.qaBatchStart);});
     removeEventListener('message',painted);
   }
   addEventListener('message',painted);
 });
 await Promise.all([page.waitForResponse(r=>r.url().includes('profile-preview')&&r.request().method()==='POST'),
   page.getByLabel('Batch',{exact:true}).selectOption('2a851954-f482-473f-879b-24a9a6a6567d')]);
 await page.waitForFunction(()=>document.querySelector('[data-preview-root]')?.dataset.readyChannel==='dtc');
 await page.waitForFunction(()=>Number.isFinite(window.qaBatchPaint));
 const switchMs=await page.evaluate(()=>window.qaBatchPaint);
 await page.getByRole('button',{name:'Add profile tag'}).click();
 await page.getByLabel('Profile tag',{exact:true}).selectOption('engagement_level');
 await page.getByLabel('Engagement Level',{exact:true}).selectOption({label:'Highly Active'});
 await page.getByLabel('Campaign draft',{exact:true}).selectOption({label:'Audience Preview · Batch and interests'});
 await page.getByRole('button',{name:'With draft',exact:true}).click();
 await page.getByText('Active batch members',{exact:false}).first().waitFor();
 await frame.getByRole('heading',{name:/Channel welcome|Selected batch offer/}).waitFor({timeout:22000});
 const suggestion=page.getByRole('button',{name:'Use example for Active batch members'});
 await page.getByText('Try this draft’s audience',{exact:true}).click();
 await suggestion.click();
 await page.getByRole('button',{name:'Apply example profile'}).click();
 await page.getByText('Active batch members',{exact:false}).first().waitFor();
 await page.getByRole('button',{name:'Published',exact:true}).click();
 await frame.getByRole('heading',{name:first,exact:true}).first().waitFor({timeout:22000});
 await page.getByLabel('Preview channel',{exact:true}).selectOption('amazon');
 await page.waitForFunction(()=>document.querySelector('[data-preview-root]')?.dataset.readyChannel==='amazon');
 assert.equal(await page.getByLabel('Batch',{exact:true}).inputValue(),'');
 assert.equal(await page.getByLabel('Campaign draft',{exact:true}).inputValue(),'');
 assert.equal(await frame.getByRole('link',{name:'Coupons',exact:true}).count(),0);
 await page.getByLabel('Preview channel',{exact:true}).selectOption('dtc');
 await page.waitForFunction(()=>document.querySelector('[data-preview-root]')?.dataset.readyChannel==='dtc');
 await page.getByRole('link',{name:'Brand identity',exact:true}).click();
 await page.locator('#in-name').fill('Unsaved QA appearance');
 await page.getByRole('button',{name:'Open preview',exact:true}).click();
 await frame.getByRole('heading',{name:'More Unsaved QA appearance'}).waitFor();
 await page.getByRole('button',{name:'Published',exact:true}).click();
 await page.waitForFunction(()=>document.querySelector('[data-pp="published"]')?.getAttribute('aria-pressed')==='true');
 await page.goBack({waitUntil:'commit'});
 await page.locator('#in-name').waitFor();
 assert.equal(await page.locator('#in-name').inputValue(),'Unsaved QA appearance');
 await page.goto(origin+'/brand/magnets/campaigns/new',{waitUntil:'commit'});
 await page.getByLabel('Campaign name',{exact:true}).fill('Unsaved proof');
 await page.getByRole('button',{name:'Open preview',exact:true}).click();
 await page.getByText('Unsaved proof · Editor snapshot',{exact:true}).waitFor({state:'attached'});
 await page.locator('[data-preview-status]').getByText(/Choose|Complete/i).waitFor();
 await page.getByRole('button',{name:'Published',exact:true}).click();
 await frame.locator('.recommendation').waitFor();
 assert.deepEqual(cardWrites,[]);
 console.log('QA passed',JSON.stringify({published:first,channels:['dtc','amazon'],cardRequests:cardWrites.length,switchMs}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
