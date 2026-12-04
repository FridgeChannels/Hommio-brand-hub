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
 await page.getByLabel('Batch',{exact:true}).selectOption({label:'QA-331ceabc-561'});
 await page.getByRole('button',{name:'Add profile tag'}).click();
 await page.getByLabel('Profile tag',{exact:true}).selectOption('engagement_level');
 await page.getByLabel('Engagement Level',{exact:true}).selectOption({label:'Highly Active'});
 await page.getByLabel('Campaign draft',{exact:true}).selectOption({label:'Audience Preview · Batch and interests'});
 await page.getByRole('button',{name:'With draft',exact:true}).click();
 await page.getByText('Active batch members',{exact:false}).first().waitFor();
 await frame.getByRole('heading',{name:/Channel welcome|Selected batch offer/}).waitFor({timeout:22000});
 await page.getByRole('button',{name:'Published',exact:true}).click();
 await frame.getByRole('heading',{name:first,exact:true}).first().waitFor({timeout:22000});
 await page.getByLabel('Preview channel',{exact:true}).selectOption('amazon');
 await page.waitForFunction(()=>document.querySelector('[data-preview-root]')?.dataset.readyChannel==='amazon');
 assert.equal(await page.getByLabel('Batch',{exact:true}).inputValue(),'');
 assert.equal(await page.getByLabel('Campaign draft',{exact:true}).inputValue(),'');
 assert.equal(await frame.getByRole('link',{name:'Coupons',exact:true}).count(),0);
 assert.deepEqual(cardWrites,[]);
 console.log('QA passed',JSON.stringify({published:first,channels:['dtc','amazon'],cardRequests:cardWrites.length}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
