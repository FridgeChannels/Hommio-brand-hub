const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { chromium } = require('playwright');
const origin = 'http://127.0.0.1:4180';
const account = {customer:{nickname:'Coffee & Co',id:71},authUser:{id:'operator'},access:{canWriteConfig:true}};
const shell = readFileSync(join(__dirname,'index.html'),'utf8')
  .replace('<head>','<head><base href="/brand-ui-assets/">')
  .replace('<script src="./workspace-context.js">','<script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script><script src="./workspace-context.js">');
const id = '1327c521-82d4-4bda-8d1c-c2deb722bf72';
const batches='/brand/magnets/batches', setup='/brand/setup-status', community='/brand/resources/community';
const direct=async(page,path)=>page.goto(origin+path+'?channel=dtc',{waitUntil:'commit'});
async function timed(page, locator, name, click) {
  if(click){
    await page.evaluate(()=>document.addEventListener('click',e=>window.start=e.timeStamp,{capture:true,once:true}));
    await click.click();
  }
  await locator.waitFor({state:'visible'});
  const time=await locator.evaluate((el,via)=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
    resolve(performance.now()-(via?window.start:0));
  }))),Boolean(click));
  console.log(name,click?'switch':'direct',Math.round(time),'ms');
  assert.ok(time<1000);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
}
async function fixture(browser,width,zoom){
  const page=await browser.newPage({viewport:{width,height:920}});
  page.setDefaultTimeout(3000);
  const state={page,enabled:false,ready:false,actions:[]};
  await page.route(origin+'/brand/**',r=>r.fulfill({contentType:'text/html',body:shell.replace('</head>','<style>html{zoom:'+zoom+'}</style></head>')}));
  await page.route(origin+'/api/**',r=>{
    const url=new URL(r.request().url()), path=url.pathname;
    const reply=json=>r.fulfill({json});
    if(path==='/api/auth/me')return reply(account);
    if(path==='/api/admin/dashboard-metrics')return reply({readings:[{key:'active_household',display:'6'}]});
    if(path==='/api/admin/orders')return reply({orders:[{id:'156',quantity:3,stage:'ready_to_ship'}]});
    if(path==='/api/admin/batches')return reply({defaultCapacity:1000,orders:[{id:'156',boxes:[{id,boxCode:'COFFEE-01',capacity:1000,sns:['SN1','SN2']}]}]});
    if(path==='/api/admin/community')return reply({channel:'dtc',enabled:state.enabled,posts:[],sources:[],tags:[],
      discovery:{revision:1,criteria:{platforms:['YouTube'],accounts:['coffee'],hashtags:[],keywords:[]}}});
    if(path==='/api/admin/storefront'){
      assert.deepEqual(r.request().postDataJSON(),{action:'reverify'});
      state.ready=true;
      return reply({});
    }
    if(path==='/api/admin/setup-status'){
      if(r.request().method()==='POST'){state.actions.push(r.request().postDataJSON());return reply({});}
      const tasks=[
        {id:'brand',label:'Brand identity',complete:true,detail:'Coffee & Co'},
        {id:'domain',label:'Store domain',complete:state.ready,detail:state.ready?'coffee.example':'Verify your store domain.'},
        {id:'preview',label:'Consumer preview',complete:state.actions.length>0,detail:'Open preview and verify the purchase link.'},
        {id:'sample',label:'Sample card',complete:false,detail:'Tap a registered card.'},
      ].map(t=>({...t,group:['preview','sample'].includes(t.id)?'experience':'store',status:t.complete?'Ready':'Needs attention'}));
      return reply({channel:'dtc',canWrite:true,revision:'version',experienceReady:state.ready,tasks,complete:false,
        core:{completed:tasks.filter(t=>t.complete).length,total:tasks.length},next:tasks.find(t=>!t.complete)});
    }
    return reply({});
  });
  return state;
}

for(const [width,zoom] of [[809,1.25],[1280,1],[1920,1]])test('repurchase workflows at '+width+'px, zoom '+zoom,async()=>{
  const browser=await chromium.launch();
  try {
    const state=await fixture(browser,width,zoom), {page}=state;
    const main=page.locator('main');
    const nav=path=>page.locator('#sidebar a[href*="'+path+'"]').first();
    const brand=main.getByText('Coffee & Co',{exact:true}).first();
    const gate=main.getByRole('heading',{name:'Activate Community',exact:true});
    const review=main.getByRole('button',{name:'Review agreement',exact:true});
    const box=main.getByRole('link',{name:'COFFEE-01',exact:true});
    const title=main.getByRole('heading',{name:'COFFEE-01',exact:true});
    const metric=main.locator('[data-analyse-metric="active_household"]').getByText('6',{exact:true});
    await direct(page,'/brand/analytics');
    await timed(page,metric,'Analytics');
    const health=main.getByRole('region',{name:'Brand setup'});
    await health.getByText(/Store domain/).waitFor();
    assert.doesNotMatch(await health.innerText(),/coupon/i);
    await timed(page,brand,'Setup',health.getByRole('link',{name:'Open Checklist'}));
    await timed(page,metric,'Analytics',nav('/brand/analytics'));
    await direct(page,setup);
    await timed(page,brand,'Setup');
    assert.match(await main.innerText(),/Optional features/i);
    assert.match(await main.innerText(),/Verify your store domain/);
    await main.getByRole('button',{name:'Retry automatic setup'}).first().click();
    await main.getByText('coffee.example',{exact:true}).first().waitFor();
    await main.getByRole('button',{name:'Confirm preview'}).click();
    await main.getByRole('button',{name:'Confirm sample test'}).click();
    assert.deepEqual(state.actions.map(x=>[x.task_id,x.revision]),[['preview','version'],['sample','version']]);
    await direct(page,batches);
    await timed(page,box,'Batches');
    await main.getByText('Partially registered',{exact:true}).waitFor();
    await main.getByText('Ready',{exact:true}).waitFor();
    assert.doesNotMatch(await main.innerText(),/Published|Nov 30/);
    await timed(page,title,'Detail',box);
    await main.getByText('Partially registered',{exact:true}).waitFor();
    await main.getByText('Ready',{exact:true}).waitFor();
    await direct(page,batches+'/'+id);
    await timed(page,title,'Detail');
    await timed(page,box,'Batches',nav(batches));
    await timed(page,brand,'Setup',main.getByRole('link',{name:'Open Checklist'}));
    await direct(page,community);
    await timed(page,review,'Community');
    assert.ok(await gate.isVisible());
    assert.ok(await review.isEnabled());
    assert.equal(await main.getByText('Awaiting written authorization',{exact:true}).count(),0);
    assert.equal(await main.locator('a[href^="mailto:"]').count(),0);
    assert.equal(await main.getByRole('button',{name:'Change Rules'}).count(),0);
    await timed(page,box,'Batches',nav(batches));
    await timed(page,review,'Community',nav(community));
    assert.ok(await gate.isVisible());
    assert.ok(await review.isEnabled());
    state.enabled=true;
    await page.reload();
    await main.getByRole('button',{name:'Change Rules'}).click();
    assert.equal(await gate.count(),0);
    assert.equal(await review.count(),0);
    await main.getByRole('button',{name:'Select platforms',exact:true}).click();
    await main.getByRole('group',{name:'Platforms',exact:true}).waitFor();
  } finally {await browser.close();}
});

test('Default Banner can reopen an unfinished draft, then report a blocked destination',async()=>{
  const browser=await chromium.launch();
  try{
    const {page}=await fixture(browser,1280,1);
    let draft;
    const live={imageUrl:'/api/consumer/banner-media/default-banner.webp',ctaLabel:'Live',updatedAt:null};
    await page.route('**/api/admin/campaigns/default-banner?*',route=>{
      if(route.request().method()==='GET')return route.fulfill({json:{defaultBanner:live,draft}});
      const input=route.request().postDataJSON();
      if(input.action==='draft'){
        draft=input;
        return route.fulfill({json:{draft}});
      }
      return route.fulfill({status:400,json:{error:'This domain is not verified for this store.'}});
    });
    await direct(page,'/brand/magnets/campaigns/default');
    const cta=page.getByRole('textbox',{name:'Button text'});
    const dest=page.getByRole('combobox',{name:'Banner type'});
    await timed(page,cta,'Default Banner');
    assert.equal(await cta.inputValue(),'Live');
    await dest.selectOption('activity');
    await cta.fill('Try it');
    const save=page.getByRole('button',{name:'Save',exact:true});
    assert.equal(await save.isDisabled(),true);
    await page.getByRole('button',{name:'Save draft',exact:true}).click();
    await page.getByText('Draft saved. The live Banner is unchanged.',{exact:true}).first().waitFor();
    await page.reload();
    await cta.waitFor();
    assert.equal(await cta.inputValue(),'Try it');
    assert.equal(await dest.inputValue(),'activity');
    await page.getByRole('textbox',{name:'Banner link'}).fill('https://wrong.example/sale');
    await save.click();
    await page.getByText(/domain is not verified/).first().waitFor();
    assert.equal(await cta.inputValue(),'Try it');
  }finally{await browser.close();}
});
