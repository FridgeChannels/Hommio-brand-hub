const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {readFileSync}=require('node:fs');
const origin='http://127.0.0.1:4180';
const path='/brand/settings/account';
const proof='c'.repeat(64);
test('Account invitation, resend and cancel, first password, existing mailbox acceptance and recovery',async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const page=await browser.newPage({viewport:{width:1366,height:900}});
  page.setDefaultTimeout(3500);
  const account={authUser:{id:'test',email:'admin@example.test'},channels:['dtc'],customer:{id:1,nickname:'Citrus'},access:{role:'Admin',canWriteConfig:true,canWriteBrandInfo:true}};
  const shell=readFileSync(__dirname+'/index.html','utf8').replace('<head>','<head><base href="/brand-ui-assets/">').replace('<script src="./workspace-context.js">','<script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script><script src="./workspace-context.js">');
  await page.route(origin+'/brand/**',r=>r.fulfill({contentType:'text/html',body:shell}));
  let existing=false, firstPassword=false;
  const calls=[];
  const team={members:[{id:'one',email:'active@example.test'}],invitations:[],workspaces:[]};
  await page.route(origin+'/api/**',r=>{
    const req=r.request(),input=req.postDataJSON()||{},action=input.action||req.url().split('/').pop();
    calls.push(action);
    if(action==='invite')team.invitations.push({id:'two',email:input.email,status:'pending'});
    if(action==='cancel')team.invitations=[];
    const json=req.url().endsWith('/members')?team:action==='inspect'?{brand:'Citrus',email:'new@example.test',existing,firstPassword}:{ok:true};
    if(action==='accept' && firstPassword){assert.ok(input.password);return r.fulfill({json:{ok:true}})}
    if(action==='accept' && existing){assert.deepEqual(input,{token:proof});return r.fulfill({json:{ok:true,accepted:true}})}
    if(action==='setup')return r.fulfill({json:{ok:true,email:'new@example.test'}});
    if(action==='login')assert.equal(input.email,'new@example.test');
    return r.fulfill({json});
  });
  const button=name=>page.getByRole('button',{name,exact:true});
  const click=name=>button(name).click();
  const field=name=>page.getByLabel(name,{exact:true});
  await page.goto(origin+path,{waitUntil:'commit'});
  const active=page.getByText('active@example.test',{exact:true});
  await active.waitFor();
  console.log('Account direct',await page.evaluate(()=>performance.now()));
  await page.locator('#nav-settings a[href$="/settings/identity"]').click();
  const start=await page.evaluate(()=>performance.now());
  await page.locator('#nav-settings a[href$="/settings/account"]').click();
  await active.waitFor();
  console.log('Account switch',await page.evaluate(()=>performance.now())-start);
  await field('Member email').fill('new@example.test');
  await click('Invite member');
  await page.getByText('Pending',{exact:true}).waitFor();
  for(const [width,zoom] of [[809,1],[1150,1.5],[1920,1],[1366,1]]){
   await page.setViewportSize({width,height:900});
   await page.evaluate(z=>document.body.style.zoom=z,zoom);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   assert.ok(await button('Resend').isVisible());
  }
  await click('Resend');
  await click('Cancel invitation');
  await button('Resend').waitFor({state:'detached'});
  assert.ok(calls.includes('resend')&&calls.includes('cancel'));
  for (const path of ['/login', '/login?next=%2Fapi%2Fklaviyo%2Foauth%2Finstall']) {
   await page.goto(origin + path);
   await button('Sign in').waitFor();
   assert.ok(await page.getByRole('link', {name: 'Forgot password?', exact: true}).isVisible());
   assert.equal(await page.getByRole('link', {name: 'Set your first password', exact: true}).count(), 0);
  }
  await page.getByText('Forgot password?',{exact:true}).click();
  await field('Email').fill('new@example.test');
  await click('Send reset link');
  await page.getByText(/check your email/i).first().waitFor();
  assert.ok(calls.includes('forgot'));
  const password='A.Test.Pass1234';
  const retry='r'.repeat(64);
  const resetRequests=[];
  await page.route(origin+'/api/auth/reset',route=>{
    const input=route.request().postDataJSON();
    resetRequests.push(input);
    calls.push('reset');
    if(resetRequests.length===1)return route.fulfill({status:400,json:{error:'Choose a password different from your current password.',retry}});
    if(input.retry===retry && input.password===password)return route.fulfill({json:{ok:true}});
    return route.fulfill({status:410,json:{error:'This link has expired or is no longer valid.',requestNewLink:true}});
  });
  for(const mode of ['reset','invite','existing','passwordless']){
   firstPassword=mode==='passwordless';
   existing=mode==='existing'||firstPassword;
   await page.goto(origin+'/login#'+(existing?'invite':mode)+'='+proof);
   if(mode!=='reset')await page.getByText(/Citrus/).first().waitFor();
   if(existing&&!firstPassword){assert.equal(await page.locator('input[type=password]').count(),0);assert.equal(await page.getByText('Forgot password?').count(),0);}
   else{
    if(mode==='reset'){
     await field('New password').fill('Previous.Password1');
     await field('Confirm password').fill('Previous.Password1');
     await click('Reset password');
     await page.getByText('Choose a password different from your current password.').waitFor();
    }
    await field('New password').fill(password);
    await field('Confirm password').fill(password+'x');
    await click(mode==='reset'?'Reset password':'Accept invitation');
    await page.getByRole('alert').waitFor();
    await field('Confirm password').fill(password);
   }
   assert.ok(!page.url().includes(proof));
   if(mode==='reset'){await click('Reset password');await button('Sign in').waitFor();assert.ok(calls.includes('reset'))}
   else{await click('Accept invitation');if(existing&&!firstPassword)await page.getByRole('heading',{name:'Invitation accepted'}).waitFor();else await page.waitForURL(origin+'/brand/analytics');}
  }
  assert.equal(calls.filter(x=>x==='accept').length,3);
  assert.deepEqual(resetRequests.map(x=>x.retry),[undefined,retry]);
  await page.goto(origin+'/login#reset='+proof);
  await field('New password').fill(password);
  await field('Confirm password').fill(password);
  await click('Reset password');
  await page.getByRole('link',{name:'Request a new reset link'}).click();
  await button('Send reset link').waitFor();
  await page.goto(origin+'/login?setup');
  await field('Email').fill('new@example.test');
  await click('Send setup link');
  await page.getByRole('heading',{name:'Check your email'}).waitFor();
  await page.goto(origin+'/login#setup='+proof);
  await field('New password').fill(password);
  await field('Confirm password').fill(password);
  await click('Set password and sign in');
  await active.waitFor();
  assert.deepEqual(calls.filter(x=>['request-setup','setup','login'].includes(x)),['request-setup','setup','login']);
 }finally{await browser.close()}
});
