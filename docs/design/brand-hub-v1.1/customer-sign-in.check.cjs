const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const {readFileSync} = require('node:fs');
const origin='http://127.0.0.1:4180';
const setup='/brand/setup-status', step='/brand/settings/integrations/shopify?section=customer-account';
const id='35a7058d-a6dd-4aa4-814a-d281fb004c02';
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try {
    const ctx=await browser.newContext({viewport:{width:1280,height:900}});
    const page=await ctx.newPage();
    page.setDefaultTimeout(3500);
    page.on('pageerror',e=>console.error(e.message));
    let role='Admin';
    const state={clientType:'public',revision:'version1',status:'Not configured',verifiedAt:null};
    const shopify={shopDomain:'demo.myshopify.com',status:'active',hasAccessToken:true,customerSignIn:state};
    const shell=readFileSync(__dirname+'/index.html','utf8').replace('<head>','<head><base href="/brand-ui-assets/">');
    await ctx.route('**/*',route=>{
      const req=route.request(),url=new URL(req.url()),path=url.pathname;
      const json=data=>route.fulfill({json:data});
      if(url.origin==='https://cards.example.test'){
        state.status='Verified';state.verifiedAt=new Date().toISOString();
        return route.fulfill({contentType:'text/html',body:'Sign-in verified'});
      }
      if(url.origin!==origin)return route.abort();
      if(path.startsWith('/brand/'))return route.fulfill({contentType:'text/html',body:shell});
      if(!path.startsWith('/api/'))return route.continue();
      if(path==='/api/auth/me')return json({customer:{id:71,nickname:'Coffee',product_line:'both'},authUser:{email:'qa@example.test'},access:{role,canWriteConfig:true}});
      if(path==='/api/admin/integration-status')return json({channel:'dtc',providers:{shopify:{status:'connected',shop:shopify.shopDomain}}});
      if(path==='/api/admin/storefront')return json({domains:[shopify.shopDomain],connected:true,canVerify:true});
      if(path==='/api/brand-config')return json({consumerCustomerCallbackUrl:'https://cards.example.test/api/consumer/shopify/callback',shopify,klaviyo:{}});
      if(path==='/api/brand-config/customer-sign-in'){
        const body=req.postDataJSON();
        assert.equal(body.revision,state.revision);
        if(req.method()==='POST')return json({url:'https://cards.example.test/api/consumer/cards/QTEST-11111111-1111-1111-1111-111111111111/connect?setup='+'a'.repeat(43)});
        assert.equal(body.clientId,id);
        assert.equal(body.clientType,'public');
        assert.ok(!body.clientSecret);
        shopify.shopifyCustomerAccountClientId=body.clientId;
        state.revision='version2';state.status='Verification required';
        return json({saved:true});
      }
      if(path==='/api/admin/setup-status'){
        const complete=state.status==='Verified';
        const task={group:'store',id:'customer-account',label:'Shopify · Customer Account API',detail:'Let cardholders sign in to your store.',destination:step,
          status:state.status,verifiedAt:state.verifiedAt,action:complete?'Review':'Set up',complete};
        const others=['shopify','domain','products','brand','klaviyo','home','destinations','services','batch'].map((id,i)=>({group:i<5?'store':'experience',id,label:id,detail:id,status:'Ready',complete:true}));
        others.splice(2,0,task);
        return json({revision:'cart',channel:'dtc',canWrite:role==='Admin',core:{completed:complete?10:9,total:10,complete},
          tasks:others,next:complete?null:task,experienceReady:true,complete});
      }
      return json({});
    });
    const editor=page.locator('[data-native-setting=customer]');
    const field=editor.locator('[name=clientId]');
    const action=name=>editor.getByRole('button',{name,exact:true});
    const row=page.locator('[data-setup-task=customer-account]');
    const measure=async(label,begin,target)=>{
      const start=Date.now();await begin();await target.waitFor();
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
      const ms=Date.now()-start;
      console.log(label,ms+'ms');assert.ok(ms<=1000);
    };
    await measure('Analytics direct',()=>page.goto(origin+'/brand/analytics'),page.getByRole('link',{name:'Set up customer sign-in'}));
    await measure('Setup via Analytics',()=>page.getByRole('link',{name:'Open Checklist'}).first().click(),row.getByText('Not configured',{exact:true}));
    await measure('Analytics via navigation',()=>page.getByRole('link',{name:'Analytics',exact:true}).first().click(),page.getByRole('link',{name:'Set up customer sign-in'}));
    await measure('Setup direct',()=>page.goto(origin+setup),row.getByText('Not configured',{exact:true}));
    await page.getByText('9 / 10 checks complete',{exact:true}).waitFor();
    await page.getByText(/Set up customer sign-in/).first().waitFor();
    const next=page.getByRole('link',{name:'Set up customer sign-in',exact:true});
    await next.waitFor();
    assert.equal(await next.getAttribute('href'),await row.getByRole('link').getAttribute('href'));
    await measure('Shopify via Setup',()=>row.getByRole('link').click(),editor.getByText('Not configured',{exact:true}));
    assert.ok(await field.evaluate(el=>el.getBoundingClientRect().top<innerHeight));
    assert.equal(await editor.locator('[name=javascriptOrigin]').inputValue(),'https://cards.example.test');
    assert.ok(await editor.locator('[name=clientSecret]').isHidden());
    await ctx.grantPermissions(['clipboard-read','clipboard-write'],{origin});
    await action('Copy JavaScript origin').click();
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'https://cards.example.test');
    await editor.locator('[name=clientType]').selectOption('confidential');
    await field.fill(id);
    await action('Save Customer Account credentials').click();
    await editor.getByText(/Enter the secret/).waitFor();
    await editor.locator('[name=clientType]').selectOption('public');
    await action('Save Customer Account credentials').click();
    await editor.getByText('Verification required',{exact:true}).waitFor();
    await field.fill(id+'1'); assert.ok(await action('Test sign-in').isDisabled());
    await field.fill(id);
    const [popup]=await Promise.all([ctx.waitForEvent('page'),action('Test sign-in').click()]);
    await popup.getByText('Sign-in verified').waitFor();await popup.close();await page.bringToFront();
    await action('Test again').waitFor();
    await measure('Setup via Settings',()=>editor.getByRole('link',{name:'Open Checklist'}).click(),row.getByText('Verified',{exact:true}));
    await page.getByText('10 / 10 checks complete',{exact:true}).waitFor();
    for(const [width,zoom] of [[809,1],[1280,1.5],[1920,1]]){
      await page.setViewportSize({width,height:900});
      await page.evaluate(z=>document.body.style.zoom=z,zoom);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await row.getByRole('link').click();
      await action('Test again').waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await editor.getByRole('link',{name:'Open Checklist'}).click();await row.waitFor();
      console.log('desktop',width,zoom);
    }
    await measure('Shopify direct',()=>page.goto(origin+step),editor.locator('[name=clientId][value="'+id+'"]'));
    assert.equal(await editor.locator('[name=clientSecret]').inputValue(),'');
    state.status='Needs attention';state.verifiedAt=null;await page.reload();
    await editor.getByText('Needs attention',{exact:true}).waitFor();
    await action('Test sign-in').waitFor();
    role='Member';await page.reload();await editor.getByText(/administrator/).waitFor();
    assert.equal(await action('Test again').count(),0);
    assert.equal(await action('Test sign-in').count(),0);
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
