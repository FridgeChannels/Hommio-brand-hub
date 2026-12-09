const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {pathToFileURL}=require('node:url');
const {join}=require('node:path');
const {readFile}=require('node:fs/promises');
const origin=process.env.HUB_PREVIEW_ORIGIN||'http://127.0.0.1:4178';
async function openLegacyHidden(page){
 const url=new URL(page.url());url.searchParams.set('tab','hidden');
 await page.goto(url.href);
}
test('Community proposal supports discovery, curation, undo, preview and analytics',async()=>{
 const browser=await chromium.launch();
 try{
  for(const width of [1161,390]){
   const context=await browser.newContext({viewport:{width,height:960}});
   const page=await context.newPage();page.setDefaultTimeout(3000);
   await page.goto(origin+'/brand/resources/community');
   await page.getByRole('heading',{name:'Community',exact:true}).waitFor();
   const start=page.getByRole('button',{name:'Start Discovery',exact:true});
   assert.equal(await start.isEnabled(),false);
   await page.getByRole('button',{name:'Instagram',exact:true}).click();
   await page.getByLabel('Keywords',{exact:true}).fill('coffee');
   await page.getByLabel('Keywords',{exact:true}).press('Enter');
   await page.getByRole('button',{name:'Remove coffee',exact:true}).waitFor();
   await start.click();
   await page.getByText('Your content is ready.',{exact:true}).waitFor();
   await page.getByRole('link',{name:'View Content Library',exact:true}).click();
   const first=page.locator('[data-community-card]').first();
   assert.equal(await first.getByRole('button',{name:/^Select(ed)?$/}).count(),0);
   await first.getByRole('button',{name:'不展示',exact:true}).click();
   await page.getByRole('button',{name:'Undo',exact:true}).click();
   await first.getByRole('button',{name:'不展示',exact:true}).waitFor();
   await first.getByRole('button',{name:/Open content/}).click();
   await page.getByRole('heading',{name:'AI Analysis',exact:true}).waitFor();
   assert.equal(await page.getByRole('dialog').locator('input,select,textarea').count(),0);
   await page.getByRole('button',{name:'Close',exact:true}).click();
   await page.getByRole('link',{name:'Consumer Preview',exact:true}).click();
   assert.ok(await page.locator('.community-phone [data-preview-post]').count()>0);
   await page.reload();assert.ok(await page.locator('.community-phone [data-preview-post]').count()>0);
   if(width===390)await page.getByRole('button',{name:'Open navigation',exact:true}).click();
   await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Analytics',exact:true}).click();
   await page.getByText('Content Collected',{exact:true}).waitFor();
   assert.ok(await page.locator('[data-community-metric]').count()===6);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await context.close();
  }
 }finally{await browser.close();}
});

test('Community preserves channels, saved states, error recovery and one-second entry',async()=>{
 const browser=await chromium.launch();
 try{
  for(const width of [1161,390]){
   const context=await browser.newContext({viewport:{width,height:960}});
   const page=await context.newPage();page.setDefaultTimeout(3000);
   await page.goto(origin+'/brand/resources/community?channel=amazon');
   await page.evaluate(()=>Hub.set('community-workspace',{posts:[{id:'AMAZON-ISOLATED',name:'Amazon review',author:'@amazon',status:'In review'}],states:{}}));
   await page.goto(origin+'/brand/resources/community?channel=dtc');
   await page.getByRole('button',{name:'Instagram',exact:true}).click();
   const entries=[
    ['discovery','[data-platform="Instagram"][aria-pressed="true"]','Discovery'],
    ['library','.community-creator strong','Content Library'],
    ['preview','.community-consumer-feed article h3','Consumer Preview']
   ];
   const paint=async selector=>{
    const target=page.locator(selector).first();await target.scrollIntoViewIfNeeded();
    return target.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));
   };
   for(const [slug,selector,label] of entries){
    await page.goto(origin+'/brand/resources/community/'+slug,{waitUntil:'domcontentloaded'});
    const direct=await paint(selector);
    await page.goto(origin+'/brand/resources/community/discovery');
    if(slug==='discovery')await page.goto(origin+'/brand/resources/community/library');
    await page.evaluate(()=>document.addEventListener('click',e=>window.communityStart=e.timeStamp,{once:true,capture:true}));
    await page.getByRole('navigation',{name:'Community workspaces'}).getByRole('link',{name:label,exact:true}).click();
    const switched=await paint(selector)-await page.evaluate(()=>window.communityStart);
    assert.ok(direct<1000&&switched>=0&&switched<1000);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    console.log(`${width}px ${slug} field direct ${Math.round(direct)}ms / click ${Math.round(switched)}ms`);
   }
   await page.goto(origin+'/brand/resources/community/library');
   const firstId=await page.locator('[data-community-card]').first().getAttribute('data-community-card');
   const hide=page.locator('[data-community-card]').first().getByRole('button',{name:'不展示',exact:true});
   await page.evaluate(()=>{window.originalCommunityStorage=Storage.prototype.setItem;Storage.prototype.setItem=()=>{throw Error('storage unavailable');};});
   await hide.click();
   await page.getByRole('alert').filter({hasText:'Could not save changes'}).waitFor();
   await hide.waitFor();
   await page.evaluate(()=>Storage.prototype.setItem=window.originalCommunityStorage);
   await hide.click();
   await page.reload();
   assert.equal(await page.locator('[data-community-card="'+firstId+'"]').count(),0);
   await page.getByLabel('Sales channel',{exact:true}).selectOption('amazon');
   await page.waitForURL(/channel=amazon/);
   await page.locator('[data-review-rating]').first().waitFor();
   assert.equal(await page.locator('[data-community-card="AMAZON-ISOLATED"]').count(),0,'Legacy social samples do not become Amazon reviews');
   assert.equal(await page.locator('[data-community-card="'+firstId+'"]').count(),0,'DTC posts stay isolated');
   await page.getByRole('navigation',{name:'Community workspaces'}).getByRole('link',{name:'Discovery',exact:true}).click();
   assert.equal(await page.getByRole('button',{name:'Amazon',exact:true}).getAttribute('aria-pressed'),'true');
   assert.equal(await page.getByLabel('Keywords',{exact:true}).count(),0);
   await page.getByLabel('Mockdata scenario',{exact:true}).selectOption('empty');
   await page.getByRole('heading',{name:'No eligible reviews found.',exact:true}).waitFor();
   await page.getByRole('link',{name:'Consumer Preview',exact:true}).click();
   await page.getByRole('heading',{name:'No visible reviews yet.',exact:true}).waitFor();
   await page.evaluate(()=>Hub.set('community-authorized',false));await page.reload();
   await page.getByRole('heading',{name:'Written authorization',exact:true}).waitFor();
   await context.close();
  }
 }finally{await browser.close();}
});

test('Community keeps successful platform results and supports Hidden and empty preview states',async()=>{
 const browser=await chromium.launch();
 try{
  const page=await browser.newPage();page.setDefaultTimeout(3000);
  await page.goto(origin+'/brand/resources/community');
  await page.evaluate(()=>Hub.set('community-sample-unavailable-platforms',['TikTok']));
  for(const name of ['Instagram','TikTok'])await page.getByRole('button',{name,exact:true}).click();
  await page.getByLabel('Keywords',{exact:true}).fill('coffee');
  await page.getByLabel('Keywords',{exact:true}).press('Enter');
  await page.getByRole('button',{name:'Start Discovery',exact:true}).click();
  await page.getByText('Your content is ready.',{exact:true}).waitFor();
  await page.getByRole('status').filter({hasText:'TikTok returned no sample results'}).waitFor();
  await page.getByRole('link',{name:'View Content Library',exact:true}).click();
  await page.locator('[data-community-card]').first().getByRole('button',{name:'不展示',exact:true}).click();
  await page.getByRole('button',{name:'Undo',exact:true}).waitFor();
  await openLegacyHidden(page);
  assert.equal(await page.locator('[data-community-card]').count(),1);
  await page.locator('[data-community-card]').getByRole('button',{name:'恢复显示',exact:true}).click();
  assert.equal(await page.locator('[data-community-card]').count(),0);
  await page.getByRole('link',{name:/^All Content/}).click();
  assert.ok(await page.locator('[data-community-card]').count()>0);
  while(await page.locator('[data-community-card]').count()){
   await page.locator('[data-community-card]').first().getByRole('button',{name:'不展示',exact:true}).click();
   await page.getByRole('button',{name:'Undo',exact:true}).waitFor();
  }
  await page.getByRole('link',{name:'Consumer Preview',exact:true}).click();
  await page.getByRole('heading',{name:'No visible content yet.',exact:true}).waitFor();
 }finally{await browser.close();}
});

test('Discovery accepts typed criteria without Enter and preserves pending input',async()=>{
 const browser=await chromium.launch();
 try{
  for(const width of [1161,390]){
   const context=await browser.newContext({viewport:{width,height:960}});
   const page=await context.newPage();page.setDefaultTimeout(3000);
   await page.goto(origin+'/brand/resources/community');
   const start=page.getByRole('button',{name:'Start Discovery',exact:true});
   const keywords=page.getByLabel('Keywords',{exact:true});
   const hashtags=page.getByLabel('Hashtags',{exact:true});
   const accounts=page.getByLabel('Accounts',{exact:true});
   await keywords.fill('coffee');assert.equal(await start.isEnabled(),false);
   await page.getByRole('button',{name:'Instagram',exact:true}).click();
   assert.equal(await keywords.inputValue(),'coffee');
   assert.equal(await start.isEnabled(),true,'typed text enables discovery without Enter');
   await keywords.fill('   ');assert.equal(await start.isEnabled(),false);
   await hashtags.fill('#');await accounts.fill('@');assert.equal(await start.isEnabled(),false);
   await hashtags.fill(' coffee ');assert.equal(await start.isEnabled(),true);
   await hashtags.fill('');await accounts.fill('fieldwork');assert.equal(await start.isEnabled(),true);
   await accounts.fill('');assert.equal(await start.isEnabled(),false);
   await keywords.fill('Coffee');await keywords.press('Enter');
   await keywords.fill('coffee');await hashtags.fill('coffee');await accounts.fill('@fieldwork');
   await page.getByRole('button',{name:'TikTok',exact:true}).click();
   assert.equal(await keywords.inputValue(),'coffee');
   await page.getByRole('button',{name:'Remove Coffee',exact:true}).click();
   assert.equal(await hashtags.inputValue(),'coffee');
   await keywords.press('Enter');await keywords.fill('COFFEE');
   await page.evaluate(()=>{window.beforeTypedStorage=Storage.prototype.setItem;Storage.prototype.setItem=()=>{throw Error('save failed');};});
   await start.click();
   await page.getByRole('alert').filter({hasText:'Could not save changes'}).waitFor();
   assert.equal(await keywords.inputValue(),'COFFEE');
   assert.equal(await hashtags.inputValue(),'coffee');
   await page.evaluate(()=>Storage.prototype.setItem=window.beforeTypedStorage);
   await start.click();
   await page.getByText('Your content is ready.',{exact:true}).waitFor();
   await page.getByRole('button',{name:'Remove coffee',exact:true}).waitFor();
   await page.getByRole('button',{name:'Remove #coffee',exact:true}).waitFor();
   await page.getByRole('button',{name:'Remove @fieldwork',exact:true}).waitFor();
   assert.equal(await keywords.inputValue(),'');
   await page.reload();
   assert.equal(await page.getByRole('button',{name:'Remove coffee',exact:true}).count(),1);
   await context.close();
  }
 }finally{await browser.close();}
});

test('Search fields display social prefixes consistently for input, chips and saved criteria',async()=>{
 const browser=await chromium.launch();
 try{
  for(const width of [1161,390]){
   const context=await browser.newContext({viewport:{width,height:960}});
   const page=await context.newPage();page.setDefaultTimeout(3000);
   await page.goto(origin+'/brand/resources/community');
   const field=label=>page.locator('.community-field').filter({has:page.getByLabel(label,{exact:true})});
   assert.equal(await field('Hashtags').locator('.community-input-prefix').innerText(),'#');
   assert.equal(await field('Accounts').locator('.community-input-prefix').innerText(),'@');
   assert.equal(await field('Keywords').locator('.community-input-prefix').count(),0);
   await page.getByLabel('Keywords',{exact:true}).fill('Protein Bar');
   await page.getByLabel('Keywords',{exact:true}).press('Enter');
   await page.getByLabel('Hashtags',{exact:true}).fill('##MoshProtein');
   assert.equal(await page.getByLabel('Hashtags',{exact:true}).inputValue(),'MoshProtein');
   await page.getByLabel('Hashtags',{exact:true}).press('Enter');
   await page.getByRole('button',{name:'Remove #MoshProtein',exact:true}).waitFor();
   await page.getByLabel('Accounts',{exact:true}).fill('@@mosh');
   assert.equal(await page.getByLabel('Accounts',{exact:true}).inputValue(),'mosh');
   await page.getByRole('button',{name:'Instagram',exact:true}).click();
   await page.getByRole('button',{name:'Start Discovery',exact:true}).click();
   await page.getByText('No relevant content found.',{exact:true}).waitFor();
   await page.getByRole('button',{name:'Remove @mosh',exact:true}).waitFor();
   await page.reload();
   await page.getByRole('button',{name:'Remove Protein Bar',exact:true}).waitFor();
   await page.getByRole('button',{name:'Remove #MoshProtein',exact:true}).waitFor();
   await page.getByRole('button',{name:'Remove @mosh',exact:true}).click();
   assert.equal(await page.getByRole('button',{name:'Remove @mosh',exact:true}).count(),0);
   await page.evaluate(()=>Hub.set('community-workspace',{criteria:{platforms:['Instagram'],keywords:[],hashtags:['legacy','##Coffee'],accounts:['@@legacy']}}));
   await page.reload();
   await page.getByRole('button',{name:'Remove #legacy',exact:true}).waitFor();
   await page.getByRole('button',{name:'Remove #Coffee',exact:true}).waitFor();
   await page.getByRole('button',{name:'Remove @legacy',exact:true}).waitFor();
   const paint=async()=>{
    const target=page.getByRole('button',{name:'Remove #legacy',exact:true});
    await target.scrollIntoViewIfNeeded();
    return target.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
     const box=el.getBoundingClientRect();
     resolve(box.width>0&&box.top>=0&&box.bottom<=innerHeight?performance.now():Infinity);
    }))));
   };
   const direct=await paint();
   await page.getByRole('link',{name:'Content Library',exact:true}).click();
   await page.evaluate(()=>document.addEventListener('click',e=>window.prefixEntryStart=e.timeStamp,{once:true,capture:true}));
   await page.getByRole('navigation',{name:'Community workspaces'}).getByRole('link',{name:'Discovery',exact:true}).click();
   const switched=await paint()-await page.evaluate(()=>window.prefixEntryStart);
   assert.ok(direct<1000&&switched>=0&&switched<1000);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   console.log(`${width}px saved #legacy direct ${Math.round(direct)}ms / click ${Math.round(switched)}ms`);
   await context.close();
  }
 }finally{await browser.close();}
});

test('Community analytics live in the main Belonging region and legacy links retain channel',async()=>{
 const browser=await chromium.launch();
 try{
  for(const width of [1161,390]){
   const context=await browser.newContext({viewport:{width,height:960}});
   const page=await context.newPage();page.setDefaultTimeout(3000);
   await page.goto(origin+'/brand/resources/community');
   const nav=page.getByRole('navigation',{name:'Community workspaces'});
   assert.equal(await nav.getByRole('link',{name:'Analytics',exact:true}).count(),0);
   assert.equal(await nav.getByRole('link').count(),3);
   await page.goto(origin+'/brand/analytics?section=belonging&channel=dtc');
   const belonging=page.getByRole('region',{name:'Community',exact:true});
   const count=belonging.locator('[data-community-metric]').filter({hasText:'Content Collected'}).locator('strong');
   const paint=async()=>{
    await count.scrollIntoViewIfNeeded();
    return count.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
     const box=el.getBoundingClientRect();resolve(box.top>=0&&box.bottom<=innerHeight?performance.now():Infinity);
    }))));
   };
   assert.equal(await count.innerText(),'2');
   assert.equal(await belonging.locator('[data-community-metric]').count(),6);
   await belonging.getByRole('heading',{name:'Content Performance',exact:true}).waitFor();
   await belonging.getByRole('heading',{name:'Product Performance',exact:true}).waitFor();
   const direct=await paint();
   await page.goto(origin+'/brand/resources/community');
   if(width===390)await page.getByRole('button',{name:'Open navigation',exact:true}).click();
   await page.evaluate(()=>document.addEventListener('click',e=>window.belongingClicked=e.timeStamp,{capture:true,once:true}));
   await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Analytics',exact:true}).click();
   const switched=await paint()-await page.evaluate(()=>window.belongingClicked);
   assert.ok(direct<1000&&switched>=0&&switched<1000);
   console.log(`${width}px Belonging Content Collected 2 direct ${Math.round(direct)}ms / sidebar ${Math.round(switched)}ms`);
   await page.evaluate(()=>Hub.set('community-workspace',{posts:[],states:{}}));
   await page.goto(origin+'/brand/resources/community/analytics?channel=dtc');
   await page.waitForURL(/\/brand\/analytics\?/);
   assert.equal(new URL(page.url()).searchParams.get('section'),'belonging');
   assert.equal(await count.innerText(),'0');
   await page.getByLabel('Sales channel',{exact:true}).selectOption('amazon');
   await page.waitForURL(/channel=amazon/);
   assert.equal(await count.innerText(),'0','Amazon has no sample reviews until Community first syncs');
   await page.goto(origin+'/brand/resources/community?channel=amazon');
   await page.getByRole('heading',{name:'Sample reviews are ready.',exact:true}).waitFor();
   await page.goto(origin+'/brand/resources/community/analytics?channel=amazon');
   await page.waitForURL(/\/brand\/analytics\?/);
   assert.equal(new URL(page.url()).searchParams.get('channel'),'amazon');
   assert.equal(await count.innerText(),'8');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await context.close();
  }
 }finally{await browser.close();}
});

test('Load mockdata demonstrates successful discovery and six media cards with related products',async()=>{
 const browser=await chromium.launch();
 try{
  for(const width of [1161,390]){
   const context=await browser.newContext({viewport:{width,height:960}});
   const page=await context.newPage();page.setDefaultTimeout(3000);
   await page.goto(origin+'/brand/resources/community');
   await page.getByRole('button',{name:'Instagram',exact:true}).click();
   await page.getByLabel('Keywords',{exact:true}).fill('unmatched-demo-1111');
   await page.getByRole('button',{name:'Start Discovery',exact:true}).click();
   await page.getByText('No relevant content found.',{exact:true}).waitFor();
   await page.getByRole('button',{name:'Load mockdata',exact:true}).click();
   await page.getByRole('heading',{name:'Your content is ready.',exact:true}).waitFor();
   await page.getByText('Loaded 6 sample posts for preview.',{exact:true}).waitFor();
   await page.getByRole('link',{name:'View Content Library',exact:true}).click();
   assert.equal(await page.locator('[data-community-card]').count(),6);
   assert.equal(await page.locator('[data-community-card]').getByRole('button',{name:/^Select(ed)?$/}).count(),0);
   const first=page.locator('[data-community-card]').first();
   await first.getByText('Peanut Butter Cup',{exact:true}).waitFor();
   const images=page.locator('[data-community-card] .community-media>img');
   for(const image of await images.all()){await image.scrollIntoViewIfNeeded();await image.evaluate(el=>el.decode());}
   assert.ok(await images.evaluateAll(elements=>elements.every(el=>el.naturalWidth>0)));
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   const author=first.locator('.community-creator strong');
   const paint=async()=>{await author.scrollIntoViewIfNeeded();return author.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));};
   await page.goto(origin+'/brand/resources/community/library',{waitUntil:'domcontentloaded'});
   const direct=await paint();
   await page.getByRole('link',{name:'Discovery',exact:true}).click();
   await page.evaluate(()=>document.addEventListener('click',e=>window.mockLibraryStart=e.timeStamp,{once:true,capture:true}));
   await page.getByRole('link',{name:'Content Library',exact:true}).click();
   const clicked=await paint()-await page.evaluate(()=>window.mockLibraryStart);
   assert.ok(direct<1000&&clicked>=0&&clicked<1000);
   console.log(`${width}px sample first author direct ${Math.round(direct)}ms / library click ${Math.round(clicked)}ms`);
   await page.getByRole('link',{name:'Consumer Preview',exact:true}).click();
   assert.equal(await page.locator('[data-preview-post]').count(),6);
   await page.reload();assert.equal(await page.locator('[data-preview-post]').count(),6);
   await page.goto(origin+'/brand/analytics?section=belonging');
   const belonging=page.getByRole('region',{name:'Community',exact:true});
   assert.equal(await belonging.locator('[data-community-metric]').filter({hasText:'Content Collected'}).locator('strong').innerText(),'6');
   assert.equal(await belonging.locator('meter').count(),3);
   await page.goto(origin+'/brand/resources/community/preview');
   await page.getByLabel('Sales channel',{exact:true}).selectOption('amazon');await page.waitForURL(/channel=amazon/);
   await page.getByRole('link',{name:'Content Library',exact:true}).click();
   await page.locator('[data-review-rating]').first().waitFor();
   assert.equal(await page.locator('[data-community-card]').count(),6,'Amazon reviews paginate independently of the DTC sample');
   assert.equal(await page.locator('.community-media').count(),0,'Amazon text reviews do not reuse DTC social covers');
   await context.close();
  }
 }finally{await browser.close();}
});

test('Standalone Belonging keeps the community report and omits legacy cards despite a saved layout',async()=>{
 const browser=await chromium.launch();
 const shell=pathToFileURL(join(__dirname,'index.html')).href;
 try{
  for(const width of [1161,390]){
   const context=await browser.newContext({viewport:{width,height:960}});
   const page=await context.newPage();page.setDefaultTimeout(3000);
   for(const channel of ['dtc','amazon']){
    await page.goto('about:blank');
    await page.goto(shell+'#/brand/analytics?section=belonging&channel='+channel);
    await page.evaluate(()=>Hub.set('overview-metric-layout',['active_household','related_product_clicks','synced_posts']));
    await page.reload();
    assert.equal(await page.locator('[data-analyse-metric="related_product_clicks"], [data-analyse-metric="synced_posts"]').count(),0);
    assert.equal(await page.getByRole('button',{name:'Metric library',exact:true}).count(),0);
    const belonging=page.getByRole('region',{name:'Community',exact:true});
    assert.equal(await belonging.getByRole('heading',{name:'Related product clicks',exact:true}).count(),0);
    assert.equal(await belonging.getByRole('heading',{name:'Synced posts',exact:true}).count(),0);
    assert.equal(await belonging.locator('[data-community-metric]').count(),6);
    await page.reload();
    assert.equal(await belonging.locator('[data-analyse-metric="synced_posts"], [data-analyse-metric="related_product_clicks"]').count(),0);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   }
   await context.close();
  }
 }finally{await browser.close();}
});

test('Discovery uses six local brand logos and preserves mouse and keyboard selection',async()=>{
 const browser=await chromium.launch();
 try{
  for(const width of [1161,390]){
   const context=await browser.newContext({viewport:{width,height:960}});
   const page=await context.newPage();page.setDefaultTimeout(3000);
   await page.goto(origin+'/brand/resources/community');
   const icons=page.locator('.community-platform-mark img');
   assert.equal(await icons.count(),6,'each platform uses a brand image');
   for(const icon of await icons.all()){
    await icon.evaluate(el=>el.decode());
    assert.ok(await icon.evaluate(el=>el.naturalWidth>0&&new URL(el.currentSrc).origin===location.origin));
   }
   const instagram=page.getByRole('button',{name:'Instagram',exact:true});
   const keywords=page.getByLabel('Keywords',{exact:true});
   await keywords.fill('mosh');await instagram.click();
   assert.equal(await instagram.getAttribute('aria-pressed'),'true');
   await page.getByRole('button',{name:'TikTok',exact:true}).focus();await page.keyboard.press('Space');
   assert.equal(await page.getByRole('button',{name:'TikTok',exact:true}).getAttribute('aria-pressed'),'true');
   await instagram.click();await instagram.click();
   assert.equal(await keywords.inputValue(),'mosh');
   await page.reload();
   const paint=async()=>{
    await instagram.scrollIntoViewIfNeeded();
    return instagram.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
     const box=el.getBoundingClientRect();resolve(box.width>0&&box.top>=0&&box.bottom<=innerHeight?performance.now():Infinity);
    }))));
   };
   const direct=await paint();
   assert.equal(await instagram.getAttribute('aria-pressed'),'true');
   await page.goto(origin+'/brand/resources/products');
   if(width===390)await page.getByRole('button',{name:'Open navigation',exact:true}).click();
   await page.evaluate(()=>document.addEventListener('click',e=>window.brandIconEntry=e.timeStamp,{once:true,capture:true}));
   await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Community',exact:true}).click();
   const switched=await paint()-await page.evaluate(()=>window.brandIconEntry);
   assert.ok(direct<1000&&switched>=0&&switched<1000);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   console.log(`${width}px saved Instagram selection direct ${Math.round(direct)}ms / sidebar ${Math.round(switched)}ms`);
   await context.close();
  }
 }finally{await browser.close();}
});


test('Discovered content is visible by default and brands only hide or restore it',async()=>{
 const browser=await chromium.launch();
 try{
  for(const width of [1161,390]){
   const context=await browser.newContext({viewport:{width,height:960}});
   const page=await context.newPage();page.setDefaultTimeout(3000);
   await page.goto(origin+'/brand/resources/community');
   await page.evaluate(()=>Hub.set('community-workspace',{posts:[
    {id:'DEFAULT-NEW',name:'New story',author:'@new',status:'In review'},
    {id:'LEGACY-SELECTED',name:'Previously selected',author:'@legacy',status:'Visible'},
    {id:'EXPLICIT-HIDDEN',name:'Hidden story',author:'@hidden',status:'Visible'},
    {id:'STATUS-HIDDEN',name:'Status hidden',author:'@status',status:'Hidden'}
   ],states:{'DEFAULT-NEW':'new','LEGACY-SELECTED':'selected','EXPLICIT-HIDDEN':'hidden'}}));
   await page.goto(origin+'/brand/resources/community/library?tab=selected');
   assert.equal(await page.locator('[data-community-card]').count(),2,'all non-hidden legacy records are visible');
   assert.equal(await page.getByRole('navigation',{name:'Content platforms'}).getByRole('link').count(),7);
   assert.equal(await page.getByRole('button',{name:/^Select(ed)?$/}).count(),0);
   assert.equal(new URL(page.url()).searchParams.get('tab'),'all');
   await page.getByRole('link',{name:'Consumer Preview',exact:true}).click();
   assert.equal(await page.locator('[data-preview-post]').count(),2);
   await page.getByRole('link',{name:'Content Library',exact:true}).click();
   await page.locator('[data-community-card="DEFAULT-NEW"]').getByRole('button',{name:'不展示',exact:true}).click();
   await page.getByRole('button',{name:'Undo',exact:true}).click();
   assert.equal(await page.locator('[data-community-card]').count(),2);
   await page.locator('[data-community-card="DEFAULT-NEW"]').getByRole('button',{name:'不展示',exact:true}).click();
   await page.getByRole('button',{name:'Undo',exact:true}).waitFor();
   await page.reload();assert.equal(await page.locator('[data-community-card]').count(),1);
   await openLegacyHidden(page);
   assert.equal(await page.locator('[data-community-card]').count(),3);
   await page.locator('[data-community-card="DEFAULT-NEW"]').getByRole('button',{name:'恢复显示',exact:true}).click();
   await page.getByRole('link',{name:'Consumer Preview',exact:true}).click();
   assert.equal(await page.locator('[data-preview-post]').count(),2);
   await page.reload();assert.equal(await page.locator('[data-preview-post]').count(),2);
   await page.goto(origin+'/brand/analytics?section=belonging',{waitUntil:'domcontentloaded'});
   const metric=page.locator('[data-community-metric]').filter({hasText:'Visible Content'}).locator('strong');
   const metricPaint=async()=>{await metric.scrollIntoViewIfNeeded();return metric.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));};
   const direct=await metricPaint();
   assert.equal(await metric.innerText(),'2');
   assert.equal(await page.getByText('Selected Content',{exact:true}).count(),0);
   if(width===390)await page.getByRole('button',{name:'Open navigation',exact:true}).click();
   await page.getByRole('link',{name:'Community',exact:true}).click();
   if(width===390)await page.getByRole('button',{name:'Open navigation',exact:true}).click();
   await page.evaluate(()=>document.addEventListener('click',event=>window.visibleMetricStart=event.timeStamp,{once:true,capture:true}));
   await page.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Analytics',exact:true}).click();
   const clicked=await metricPaint()-await page.evaluate(()=>window.visibleMetricStart);
   assert.equal(await metric.innerText(),'2');
   assert.ok(direct<1000&&clicked>=0&&clicked<1000);
   console.log(`${width}px Visible Content 2 direct ${Math.round(direct)}ms / sidebar ${Math.round(clicked)}ms`);
   await context.close();
  }
 }finally{await browser.close();}
});


test('Content Library filters by platform without changing customer visibility',async()=>{
 const browser=await chromium.launch();
 try{
  for(const width of [1161,390]){
   const context=await browser.newContext({viewport:{width,height:960}});
   const page=await context.newPage();page.setDefaultTimeout(3000);
   await page.goto(origin+'/brand/resources/community/library');
   await page.evaluate(()=>Hub.set('community-workspace',{posts:[
    ...['Instagram','TikTok','YouTube','X','Facebook','Instagram'].map((platform,i)=>({id:'FILTER-'+i,name:platform+' story '+i,author:'@author'+i,platform})),
    {id:'FILTER-HIDDEN',name:'Hidden TikTok',author:'@hidden',platform:'TikTok',status:'Hidden'}
   ],states:{}}));
   await page.reload();
   const filters=page.getByRole('navigation',{name:'Content platforms',exact:true});
   await filters.waitFor();
   assert.equal(await filters.getByRole('link').count(),7);
   assert.equal(await filters.locator('img').count(),6);
   assert.equal(await page.locator('[data-community-card]').count(),6);
   await filters.getByRole('link',{name:'Instagram 2',exact:true}).click();
   assert.equal(await page.locator('[data-community-card]').count(),2);
   assert.ok(await page.locator('.community-source').evaluateAll(elements=>elements.every(el=>el.getAttribute('aria-label')==='Instagram')));
   assert.equal(new URL(page.url()).searchParams.get('platform'),'Instagram');
   await page.reload();
   assert.equal(await filters.getByRole('link',{name:'Instagram 2',exact:true}).getAttribute('aria-current'),'page');
   await filters.getByRole('link',{name:'TikTok 1',exact:true}).press('Enter');
   assert.equal(await page.locator('[data-community-card]').count(),1);
   await page.goBack();
   await page.locator('[data-community-card="FILTER-0"]').waitFor();
   assert.equal(await page.locator('[data-community-card]').count(),2);
   await page.locator('[data-community-card="FILTER-0"]').getByRole('button',{name:'不展示',exact:true}).click();
   await page.getByRole('button',{name:'Undo',exact:true}).click();
   assert.equal(await filters.getByRole('link',{name:'Instagram 2',exact:true}).getAttribute('aria-current'),'page');
   await page.locator('[data-community-card="FILTER-0"]').getByRole('button',{name:'不展示',exact:true}).click();
   await page.getByRole('button',{name:'Undo',exact:true}).waitFor();
   await openLegacyHidden(page);
   assert.equal(await page.locator('[data-community-card]').count(),1);
   assert.equal(await page.locator('.community-source').getAttribute('aria-label'),'Instagram');
   await page.getByRole('button',{name:'恢复显示',exact:true}).click();
   await page.getByRole('link',{name:/^All Content/}).click();
   assert.equal(await page.locator('[data-community-card]').count(),2);
   await filters.getByRole('link',{name:'Reddit 0',exact:true}).click();
   await page.getByRole('heading',{name:'No content from Reddit yet.',exact:true}).waitFor();
   await page.getByRole('link',{name:'Clear platform filter',exact:true}).click();
   assert.equal(await page.locator('[data-community-card]').count(),6);
   await page.goto(origin+'/brand/resources/community/library?platform=Instagram',{waitUntil:'domcontentloaded'});
   const author=page.locator('.community-creator strong').first();
   const paint=async()=>{await author.scrollIntoViewIfNeeded();return author.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));};
   const direct=await paint();
   await page.evaluate(()=>document.addEventListener('click',event=>window.platformFilterStart=event.timeStamp,{once:true,capture:true}));
   await filters.getByRole('link',{name:'TikTok 1',exact:true}).click();
   const clicked=await paint()-await page.evaluate(()=>window.platformFilterStart);
   assert.equal(await author.innerText(),'@author1');
   assert.ok(direct<1000&&clicked>=0&&clicked<1000);
   console.log(`${width}px platform author direct ${Math.round(direct)}ms / filter click ${Math.round(clicked)}ms`);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.getByRole('link',{name:'Consumer Preview',exact:true}).click();
   assert.equal(await page.locator('[data-preview-post]').count(),6,'filtering does not change published visibility');
   await page.goto(origin+'/brand/resources/community/library?channel=amazon&platform=TikTok');
   await page.evaluate(()=>Hub.set('community-workspace',{posts:[
    {id:'CHANNEL-TIKTOK',name:'Amazon channel social post',author:'@amazon-tiktok',platform:'TikTok'},
    {id:'CHANNEL-AMAZON',name:'Amazon review',author:'@amazon-review',platform:'Amazon'}
   ],states:{}}));
   await page.reload();
   await page.locator('[data-review-rating]').first().waitFor();
   assert.equal(await filters.count(),0,'Amazon uses products instead of social platform filters');
   assert.equal(await page.locator('[data-community-card^="CHANNEL-"]').count(),0);
   await page.getByLabel('Product',{exact:true}).selectOption('AMAZON-MOCK-BROWNIE');
   assert.equal(new URL(page.url()).searchParams.get('channel'),'amazon');
   assert.ok(await page.locator('[data-community-card]').evaluateAll(els=>els.every(el=>el.dataset.product==='AMAZON-MOCK-BROWNIE')));
   await page.getByLabel('Sales channel',{exact:true}).selectOption('dtc');
   await page.locator('[data-community-card="FILTER-1"]').waitFor();
   assert.equal(await page.locator('[data-community-card]').count(),1);
   assert.equal(new URL(page.url()).searchParams.get('platform'),'TikTok');
   await context.close();
  }
 }finally{await browser.close();}
});


test('Brands edit related products from their channel catalog with save, cancel and retry',async()=>{
 const browser=await chromium.launch();
 try{
  for(const width of [1161,390]){
   const context=await browser.newContext({viewport:{width,height:960}});
   const page=await context.newPage();page.setDefaultTimeout(3000);
   await page.goto(origin+'/brand/resources/community/library');
   await page.evaluate(()=>{
    Hub.set('resource-products',[
     {id:'EDIT-A',name:'Peanut Butter Cup',sku:'SKU-PEANUT'},
     {id:'EDIT-B',name:'Blueberry Almond Crunch',sku:'SKU-BLUE'},
     {id:'EDIT-C',name:'Chocolate Brownie Crunch',sku:'SKU-BROWNIE'}
    ]);
    Hub.set('community-workspace',{posts:[
     {id:'EDIT-POST',name:'Snack story',author:'@snack',platform:'Instagram',product:'EDIT-A',productIds:['EDIT-A','EDIT-C']},
     {id:'EDIT-OTHER',name:'Other story',author:'@other',platform:'Instagram',product:'EDIT-A'},
     {id:'EDIT-HIDDEN',name:'Hidden story',author:'@hidden',platform:'Instagram',product:'EDIT-A',status:'Hidden'}
    ],states:{}});
   });
   await page.goto(origin+'/brand/resources/community/library?platform=Instagram');
   const card=page.locator('[data-community-card="EDIT-POST"]');
   const edit=card.getByRole('button',{name:'Edit related products for Snack story',exact:true});
   await edit.click();
   const dialog=page.getByRole('dialog',{name:'Edit related products',exact:true});
   assert.ok(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth),'product picker fits the viewport');
   assert.equal(await dialog.getByRole('checkbox',{name:'Peanut Butter Cup SKU-PEANUT',exact:true}).isChecked(),true);
   assert.equal(await dialog.getByRole('checkbox',{name:'Chocolate Brownie Crunch SKU-BROWNIE',exact:true}).isChecked(),true);
   await dialog.getByRole('checkbox',{name:'Blueberry Almond Crunch SKU-BLUE',exact:true}).check();
   await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
   assert.equal(await card.locator('.community-related strong').first().innerText(),'Peanut Butter Cup');
   await edit.click();
   assert.equal(await dialog.getByRole('checkbox',{name:'Blueberry Almond Crunch SKU-BLUE',exact:true}).isChecked(),false);
   await dialog.getByRole('checkbox',{name:'Peanut Butter Cup SKU-PEANUT',exact:true}).uncheck();
   await dialog.getByRole('checkbox',{name:'Chocolate Brownie Crunch SKU-BROWNIE',exact:true}).uncheck();
   await dialog.getByRole('searchbox',{name:'Search products',exact:true}).fill('no-product-match');
   await dialog.getByText('No matching products.',{exact:true}).waitFor();
   await dialog.getByRole('searchbox',{name:'Search products',exact:true}).fill('sku-blue');
   assert.equal(await dialog.locator('[data-filter-value]:visible').count(),1);
   await dialog.getByRole('checkbox',{name:'Blueberry Almond Crunch SKU-BLUE',exact:true}).check();
   await dialog.getByRole('searchbox',{name:'Search products',exact:true}).fill('sku-brownie');
   await dialog.getByRole('checkbox',{name:'Chocolate Brownie Crunch SKU-BROWNIE',exact:true}).check();
   await dialog.getByRole('button',{name:'Save changes',exact:true}).click();
   assert.equal(await card.locator('.community-related strong').first().innerText(),'Blueberry Almond Crunch');
   assert.deepEqual(await card.locator('.community-related strong').allTextContents(),['Blueberry Almond Crunch','Chocolate Brownie Crunch']);
   assert.equal(await page.locator('[data-community-card="EDIT-OTHER"] .community-related strong').innerText(),'Peanut Butter Cup');
   assert.equal(new URL(page.url()).searchParams.get('platform'),'Instagram');
   await page.goto(origin+'/brand/resources/community/library?platform=Instagram',{waitUntil:'domcontentloaded'});
   const related=card.locator('.community-related strong').first();
   const paint=async()=>{await related.scrollIntoViewIfNeeded();return related.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));};
   const direct=await paint();assert.equal(await related.innerText(),'Blueberry Almond Crunch');
   await page.getByRole('link',{name:'Discovery',exact:true}).click();
   await page.evaluate(()=>document.addEventListener('click',event=>window.relatedStart=event.timeStamp,{once:true,capture:true}));
   await page.getByRole('link',{name:'Content Library',exact:true}).click();
   const clicked=await paint()-await page.evaluate(()=>window.relatedStart);
   await page.evaluate(()=>document.addEventListener('click',event=>window.relatedEditorStart=event.timeStamp,{once:true,capture:true}));
   await edit.click();
   const checked=dialog.getByRole('checkbox',{name:'Blueberry Almond Crunch SKU-BLUE',exact:true});
   await checked.scrollIntoViewIfNeeded();
   const opened=await checked.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))))-await page.evaluate(()=>window.relatedEditorStart);
   assert.equal(await checked.isChecked(),true);
   assert.equal(await dialog.getByRole('checkbox',{name:'Chocolate Brownie Crunch SKU-BROWNIE',exact:true}).isChecked(),true);
   assert.ok(direct<1000&&clicked>=0&&clicked<1000&&opened>=0&&opened<1000);
   console.log(`${width}px saved related product direct ${Math.round(direct)}ms / library ${Math.round(clicked)}ms / editor ${Math.round(opened)}ms`);
   await checked.uncheck();
   await dialog.getByRole('checkbox',{name:'Chocolate Brownie Crunch SKU-BROWNIE',exact:true}).check();
   await page.evaluate(()=>{window.relatedStorage=Storage.prototype.setItem;Storage.prototype.setItem=()=>{throw Error('save failed');};});
   await dialog.getByRole('button',{name:'Save changes',exact:true}).click();
   await dialog.getByRole('alert').filter({hasText:'Could not save changes'}).waitFor();
   assert.equal(await card.locator('.community-related strong').first().innerText(),'Blueberry Almond Crunch');
   assert.equal(await dialog.getByRole('checkbox',{name:'Chocolate Brownie Crunch SKU-BROWNIE',exact:true}).isChecked(),true);
   await page.evaluate(()=>Storage.prototype.setItem=window.relatedStorage);
   await dialog.getByRole('button',{name:'Save changes',exact:true}).click();
   await page.reload();assert.equal(await card.locator('.community-related strong').first().innerText(),'Chocolate Brownie Crunch');
   await card.getByRole('button',{name:'Open content Snack story',exact:true}).click();
   const detail=page.getByRole('dialog',{name:'Snack story',exact:true});
   assert.equal(await detail.locator('.community-related strong').innerText(),'Chocolate Brownie Crunch');
   assert.equal(await detail.locator('input,select,textarea').count(),0);
   await detail.getByRole('button',{name:'Close',exact:true}).click();
   await page.goto(origin+'/brand/analytics?section=belonging');
   const reportRow=page.locator('.community-analytics table tbody tr').filter({hasText:'Snack story'});
   assert.equal(await reportRow.locator('td').nth(1).innerText(),'Chocolate Brownie Crunch');
   await page.goto(origin+'/brand/resources/community/library');
   await page.getByRole('link',{name:'Consumer Preview',exact:true}).click();
   assert.equal(await page.locator('[data-preview-post]').first().locator('.community-related strong').innerText(),'Chocolate Brownie Crunch');
   assert.equal(await page.locator('[data-preview-post]').count(),2);
   await page.getByRole('link',{name:'Content Library',exact:true}).click();
   await edit.click();
   await dialog.getByRole('checkbox',{name:'Chocolate Brownie Crunch SKU-BROWNIE',exact:true}).uncheck();
   await dialog.getByRole('button',{name:'Save changes',exact:true}).click();
   await card.getByText('No product matched',{exact:true}).waitFor();
   await page.reload();await card.getByText('No product matched',{exact:true}).waitFor();
   await openLegacyHidden(page);
   await page.locator('[data-community-card="EDIT-HIDDEN"]').getByRole('button',{name:'Edit related products for Hidden story',exact:true}).click();
   await dialog.getByRole('checkbox',{name:'Blueberry Almond Crunch SKU-BLUE',exact:true}).check();
   await dialog.getByRole('button',{name:'Save changes',exact:true}).click();
   assert.equal(await page.locator('[data-community-card="EDIT-HIDDEN"]').count(),1,'editing keeps hidden state');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   const storedCatalog=await page.evaluate(()=>Hub.get('resource-products'));
   assert.equal(storedCatalog.length,3);
   await page.goto(origin+'/brand/resources/community/library?channel=amazon');
   await page.evaluate(()=>{Hub.set('amazon-catalog',[]);Hub.set('community-workspace',{posts:[{id:'EDIT-POST',name:'Amazon story',author:'@amazon',platform:'TikTok'}],states:{}});});
   await page.reload();
   await page.locator('[data-review-rating]').first().waitFor();
   assert.equal(await page.getByRole('button',{name:/Edit related products/}).count(),0,'Amazon original reviewed products are locked');
   assert.ok(await page.locator('.amazon-review-product').count()>0);
   await page.goto(origin+'/brand/resources/community/library?channel=dtc');
   await card.getByText('No product matched',{exact:true}).waitFor();
   await context.close();
  }
 }finally{await browser.close();}
});


test('Content cards use platform logos without visible source text',async()=>{
 const browser=await chromium.launch();
 try{
  for(const width of [1161,390]){
   const context=await browser.newContext({viewport:{width,height:960}});
   const page=await context.newPage();page.setDefaultTimeout(3000);
   await page.goto(origin+'/brand/resources/community/library');
   const names=['Instagram','TikTok','YouTube','X','Facebook','Reddit'];
   await page.evaluate(names=>Hub.set('community-workspace',{posts:names.map((platform,i)=>({id:'LOGO-'+i,name:platform+' story',author:'@logo'+i,platform,video:platform==='TikTok'||platform==='YouTube'})),states:{}}),names);
   await page.reload();
   const badges=page.locator('.community-source');
   assert.equal(await badges.locator('img').count(),6);
   for(let i=0;i<names.length;i++){
    const badge=badges.nth(i);
    assert.equal(await badge.innerText(),'');
    assert.equal(await badge.getAttribute('aria-label'),names[i]);
    const img=badge.locator('img');
    assert.equal(await img.getAttribute('src'),'./platform-icons/'+names[i].toLowerCase()+'.svg');
    await img.scrollIntoViewIfNeeded();await img.evaluate(el=>el.decode());
    assert.ok(await img.evaluate(el=>el.naturalWidth>0&&el.getBoundingClientRect().width===20&&el.getBoundingClientRect().height===20));
   }
   await badges.first().click();
   await page.getByRole('heading',{name:'Original Content',exact:true}).waitFor();
   await page.getByRole('button',{name:'Close',exact:true}).click();
   await page.getByRole('navigation',{name:'Content platforms'}).getByRole('link',{name:'TikTok 1',exact:true}).click();
   assert.equal(await badges.getAttribute('aria-label'),'TikTok');
   assert.equal(await page.locator('[data-community-card]').count(),1);
   assert.equal(await page.locator('.community-video').count(),1);
   await page.getByRole('button',{name:'不展示',exact:true}).click();
   await page.getByRole('button',{name:'Undo',exact:true}).click();
   assert.equal(await badges.getAttribute('aria-label'),'TikTok');
   await page.goto(origin+'/brand/resources/community/library',{waitUntil:'domcontentloaded'});
   const author=page.locator('.community-creator strong').first();
   const paint=async()=>{await author.scrollIntoViewIfNeeded();return author.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));};
   const direct=await paint();assert.equal(await author.innerText(),'@logo0');
   await page.getByRole('link',{name:'Discovery',exact:true}).click();
   await page.evaluate(()=>document.addEventListener('click',event=>window.cardLogoStart=event.timeStamp,{once:true,capture:true}));
   await page.getByRole('link',{name:'Content Library',exact:true}).click();
   const clicked=await paint()-await page.evaluate(()=>window.cardLogoStart);
   assert.ok(direct<1000&&clicked>=0&&clicked<1000);
   console.log(`${width}px logo card author direct ${Math.round(direct)}ms / library ${Math.round(clicked)}ms`);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await context.close();
  }
 }finally{await browser.close();}
});


test('Content Library removes the Hidden entry while preserving hiding and Undo',async()=>{
 const browser=await chromium.launch();
 try{
  for(const width of [1161,390]){
   const context=await browser.newContext({viewport:{width,height:960}});
   const page=await context.newPage();page.setDefaultTimeout(3000);
   await page.goto(origin+'/brand/resources/community/library');
   await page.evaluate(()=>Hub.set('community-workspace',{posts:[
    {id:'REMOVE-HIDDEN-1',name:'First story',author:'@first',platform:'Instagram'},
    {id:'REMOVE-HIDDEN-2',name:'Second story',author:'@second',platform:'TikTok'}
   ],states:{}}));
   await page.reload();
   const hiddenEntry=page.getByRole('link',{name:/^Hidden(?:\s|$)/});
   assert.equal(await hiddenEntry.count(),0,'zero hidden count has no entry');
   assert.equal(await page.locator('.community-library-management').count(),0,'no empty management placeholder');
   await page.locator('[data-community-card="REMOVE-HIDDEN-1"]').getByRole('button',{name:'不展示',exact:true}).click();
   await page.getByRole('button',{name:'Undo',exact:true}).waitFor();
   assert.equal(await hiddenEntry.count(),0,'a nonzero hidden count has no entry');
   assert.equal(await page.locator('[data-community-card]').count(),1);
   await page.getByRole('button',{name:'Undo',exact:true}).click();
   assert.equal(await page.locator('[data-community-card]').count(),2);
   await page.locator('[data-community-card="REMOVE-HIDDEN-1"]').getByRole('button',{name:'不展示',exact:true}).click();
   await page.getByRole('button',{name:'Undo',exact:true}).waitFor();
   await page.reload();
   assert.equal(await page.locator('[data-community-card]').count(),1);
   assert.equal(await hiddenEntry.count(),0);
   await page.getByRole('link',{name:'Consumer Preview',exact:true}).click();
   assert.equal(await page.locator('[data-preview-post]').count(),1);
   await page.goto(origin+'/brand/resources/community/library?tab=hidden');
   assert.equal(await hiddenEntry.count(),0);
   await page.getByRole('button',{name:'恢复显示',exact:true}).click();
   await page.getByRole('link',{name:'All Content',exact:true}).click();
   assert.equal(await page.locator('[data-community-card]').count(),2);
   const author=page.locator('.community-creator strong').first();
   const paint=async()=>{await author.scrollIntoViewIfNeeded();return author.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));};
   await page.goto(origin+'/brand/resources/community/library',{waitUntil:'domcontentloaded'});
   const direct=await paint();assert.equal(await author.innerText(),'@first');
   await page.getByRole('link',{name:'Discovery',exact:true}).click();
   await page.evaluate(()=>document.addEventListener('click',event=>window.noHiddenStart=event.timeStamp,{once:true,capture:true}));
   await page.getByRole('link',{name:'Content Library',exact:true}).click();
   const clicked=await paint()-await page.evaluate(()=>window.noHiddenStart);
   assert.ok(direct<1000&&clicked>=0&&clicked<1000);
   console.log(`${width}px no-Hidden first author direct ${Math.round(direct)}ms / library ${Math.round(clicked)}ms`);
   await page.getByRole('navigation',{name:'Content platforms'}).getByRole('link',{name:'TikTok 1',exact:true}).click();
   assert.equal(await author.innerText(),'@second');
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await context.close();
  }
 }finally{await browser.close();}
});


test('Hide control sits at the cover top right beside the platform logo',async()=>{
 const browser=await chromium.launch();
 try{
  for(const width of [1161,390]){
   const context=await browser.newContext({viewport:{width,height:960}});
   const page=await context.newPage();page.setDefaultTimeout(3000);
   await page.goto(origin+'/brand/resources/community/library');
   await page.evaluate(()=>Hub.set('community-workspace',{posts:[
    {id:'TOP-PHOTO',name:'Photo story',author:'@photo',platform:'Instagram'},
    {id:'TOP-VIDEO',name:'Video story',author:'@video',platform:'TikTok',video:true}
   ],states:{}}));
   await page.reload();
   const card=page.locator('[data-community-card="TOP-VIDEO"]');
   const hide=card.getByRole('button',{name:'不展示',exact:true});
   const cover=card.locator('.community-media');
   await hide.scrollIntoViewIfNeeded();
   const a=await hide.boundingBox(),b=await card.locator('.community-source').boundingBox(),c=await cover.boundingBox(),v=await card.locator('.community-video').boundingBox();
   assert.ok(a.y>=c.y&&a.y+a.height<=c.y+64,'hide control is on top of the cover');
   assert.ok(Math.abs((a.y+a.height/2)-(b.y+b.height/2))<=2,'control and logo share a row');
   assert.ok(a.x>b.x+b.width&&a.x+a.width<=c.x+c.width,'control is on the right');
   assert.ok(a.height>=44);
   assert.ok(v.y>=a.y+a.height,'video marker does not overlap the hide control');
   assert.equal(await card.locator('.community-card-body .community-card-actions').count(),0);
   assert.equal(await card.locator('button button').count(),0);
   await hide.press('Enter');
   await page.getByRole('button',{name:'Undo',exact:true}).waitFor();
   assert.equal(await page.getByRole('dialog').count(),0,'hide does not open details');
   assert.equal(await page.locator('[data-community-card="TOP-VIDEO"]').count(),0);
   await page.getByRole('button',{name:'Undo',exact:true}).click();
   await card.getByRole('button',{name:'Open content Video story',exact:true}).click();
   await page.getByRole('heading',{name:'Original Content',exact:true}).waitFor();
   await page.getByRole('button',{name:'Close',exact:true}).click();
   await hide.click();await page.getByRole('button',{name:'Undo',exact:true}).waitFor();
   await page.reload();assert.equal(await card.count(),0);
   await page.getByRole('link',{name:'Consumer Preview',exact:true}).click();
   assert.equal(await page.locator('[data-preview-post]').count(),1);
   await page.goto(origin+'/brand/resources/community/library?tab=hidden');
   const restore=card.getByRole('button',{name:'恢复显示',exact:true});
   await restore.scrollIntoViewIfNeeded();
   const r=await restore.boundingBox(),m=await cover.boundingBox();
   assert.ok(r.y>=m.y&&r.y+r.height<=m.y+64);
   await restore.click();
   await page.getByRole('link',{name:'All Content',exact:true}).click();
   assert.equal(await page.locator('[data-community-card]').count(),2);
   const author=page.locator('.community-creator strong').first();
   const paint=async()=>{await author.scrollIntoViewIfNeeded();return author.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));};
   await page.goto(origin+'/brand/resources/community/library',{waitUntil:'domcontentloaded'});
   const direct=await paint();assert.equal(await author.innerText(),'@photo');
   await page.getByRole('link',{name:'Discovery',exact:true}).click();
   await page.evaluate(()=>document.addEventListener('click',event=>window.hidePositionStart=event.timeStamp,{once:true,capture:true}));
   await page.getByRole('link',{name:'Content Library',exact:true}).click();
   const clicked=await paint()-await page.evaluate(()=>window.hidePositionStart);
   assert.ok(direct<1000&&clicked>=0&&clicked<1000);
   console.log(`${width}px top hide author direct ${Math.round(direct)}ms / library ${Math.round(clicked)}ms`);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await context.close();
  }
 }finally{await browser.close();}
});


test('Community keeps candidate products white at the selection limit',async t=>{
 const browser=await chromium.launch();
 try{
  const workspace='http://127.0.0.1:4180';
  const library=workspace+'/brand/resources/community/library';
  const shell=(await readFile(join(__dirname,'index.html'),'utf8')).replace('<head>','<head><base href="/community-test-assets/">');
  const page=await browser.newPage({viewport:{width:1259,height:886}});
  await page.route(workspace+'/brand/**',route=>route.fulfill({body:shell,contentType:'text/html'}));
  await page.route(workspace+'/community-test-assets/**',async route=>{
   const url=route.request().url().replace('/community-test-assets/','/brand-ui-assets/');
   await route.fulfill({response:await route.fetch({url})});
  });
  await page.goto(library);
  await page.evaluate(()=>{
   Hub.set('resource-products',['Peanut','Blueberry','Brownie','Lemon'].map((name,i)=>({id:'WHITE-'+i,name:name+' bar',sku:'SKU-'+i})));
   Hub.set('community-workspace',{posts:[{id:'WHITE-POST',name:'Snack collection',author:'@snacks',platform:'Instagram',
    productIds:['WHITE-0','WHITE-1','WHITE-2']}],states:{}});
  });
  await page.reload({waitUntil:'commit'});
  const first=page.locator('[data-community-card="WHITE-POST"] .community-related strong').first();
  const paint=() => first.evaluate(() => new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));
  const direct = await paint();
  assert.equal(await first.innerText(),'Peanut bar');
  await page.getByRole('link',{name:'Discovery',exact:true}).click();
  await page.evaluate(()=>document.addEventListener('click',()=>performance.mark('open-library'),{once:true,capture:true}));
  await page.getByRole('link',{name:'Content Library',exact:true}).click();
  const switched = await paint() - await page.evaluate(()=>performance.getEntriesByName('open-library')[0].startTime);
  t.diagnostic(`Saved related product direct ${Math.round(direct)} ms / library ${Math.round(switched)} ms`);
  await page.getByRole('button',{name:'Edit related products for Snack collection',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Edit related products',exact:true});
  const blueberry=dialog.getByRole('checkbox',{name:'Blueberry bar SKU-1',exact:true});
  const lemon=dialog.getByRole('checkbox',{name:'Lemon bar SKU-3',exact:true});
  const background = choice => choice.evaluate(input=>getComputedStyle(input.closest('label')).backgroundColor);
  assert.equal(await lemon.isDisabled(),true);
  assert.equal(await background(lemon),'rgb(255, 255, 255)');
  await blueberry.uncheck();
  assert.equal(await lemon.isEnabled(),true);
  assert.equal(await background(lemon),'rgb(255, 255, 255)');
  await lemon.check();
  assert.equal(await blueberry.isDisabled(),true);
  assert.equal(await background(blueberry),'rgb(255, 255, 255)');
  await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
  assert.equal(await first.innerText(),'Peanut bar');
 }finally{await browser.close();}
});

test('Related products scroll horizontally and selection is limited to three',async()=>{
 const browser=await chromium.launch();
 try{
  for(const width of [1161,390]){
   const context=await browser.newContext({viewport:{width,height:960}});
   const page=await context.newPage();page.setDefaultTimeout(3000);
   await page.goto(origin+'/brand/resources/community/library');
   await page.evaluate(()=>{
    Hub.set('resource-products',['Peanut','Blueberry','Brownie','Lemon'].map((name,i)=>({id:'SLIDE-'+i,name:name+' bar',sku:'SKU-'+i})));
    Hub.set('community-workspace',{posts:[{id:'SLIDE-POST',name:'Snack collection',author:'@snacks',platform:'Instagram',product:'SLIDE-0',productIds:['SLIDE-0','SLIDE-1','SLIDE-2','SLIDE-3']}],states:{}});
   });
   await page.reload();
   const card=page.locator('[data-community-card="SLIDE-POST"]');
   const strip=card.getByRole('list',{name:'Related products for Snack collection',exact:true});
   assert.equal(await strip.getByRole('listitem').count(),3,'legacy overflow is capped at three');
   assert.deepEqual(await strip.locator('strong').allTextContents(),['Peanut bar','Blueberry bar','Brownie bar']);
   assert.equal(await card.getByText('+2',{exact:true}).count(),0);
   assert.equal(await page.evaluate(()=>Hub.get('community-workspace').posts[0].productIds.length),4,'reading does not rewrite legacy data');
   await strip.scrollIntoViewIfNeeded();await strip.focus();await strip.press('ArrowRight');
   await page.waitForFunction(()=>document.querySelector('.community-related-products').scrollLeft>0);
   await strip.hover();await page.mouse.wheel(1400,0);
   await page.waitForFunction(()=>{const el=document.querySelector('.community-related-products');return el.scrollLeft+el.clientWidth>=el.scrollWidth-2;});
   const last=await strip.getByRole('listitem').last().boundingBox(),box=await strip.boundingBox();
   assert.ok(last.x>=box.x-2&&last.x+last.width<=box.x+box.width+2,'last product can be scrolled fully into view');
   await card.getByRole('button',{name:'Edit related products for Snack collection',exact:true}).click();
   const dialog=page.getByRole('dialog',{name:'Edit related products',exact:true});
   const peanut=dialog.getByRole('checkbox',{name:'Peanut bar SKU-0',exact:true});
   const blueberry=dialog.getByRole('checkbox',{name:'Blueberry bar SKU-1',exact:true});
   const brownie=dialog.getByRole('checkbox',{name:'Brownie bar SKU-2',exact:true});
   const lemon=dialog.getByRole('checkbox',{name:'Lemon bar SKU-3',exact:true});
   assert.equal(await dialog.getByRole('checkbox').filter({visible:true}).count(),4);
   assert.equal(await lemon.isDisabled(),true);
   await dialog.getByRole('status').filter({hasText:'3 of 3 products selected'}).waitFor();
   await blueberry.uncheck();assert.equal(await lemon.isEnabled(),true);
   await lemon.check();assert.equal(await blueberry.isDisabled(),true);
   await dialog.getByRole('button',{name:'Cancel',exact:true}).click();
   assert.deepEqual(await strip.locator('strong').allTextContents(),['Peanut bar','Blueberry bar','Brownie bar']);
   await card.getByRole('button',{name:'Edit related products for Snack collection',exact:true}).click();
   await blueberry.uncheck();await lemon.check();
   await dialog.getByRole('button',{name:'Save changes',exact:true}).click();
   assert.deepEqual(await strip.locator('strong').allTextContents(),['Peanut bar','Brownie bar','Lemon bar']);
   assert.deepEqual(await page.evaluate(()=>Hub.get('community-workspace').productOverrides['SLIDE-POST']),['SLIDE-0','SLIDE-2','SLIDE-3']);
   await page.goto(origin+'/brand/resources/community/library',{waitUntil:'domcontentloaded'});
   const first=strip.locator('strong').first();
   const paint=async()=>{await first.scrollIntoViewIfNeeded();return first.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(performance.now())))));};
   const direct=await paint();assert.equal(await first.innerText(),'Peanut bar');
   await page.getByRole('link',{name:'Discovery',exact:true}).click();
   await page.evaluate(()=>document.addEventListener('click',event=>window.relatedStripStart=event.timeStamp,{once:true,capture:true}));
   await page.getByRole('link',{name:'Content Library',exact:true}).click();
   const clicked=await paint()-await page.evaluate(()=>window.relatedStripStart);
   assert.ok(direct<1000&&clicked>=0&&clicked<1000);
   console.log(`${width}px related strip product direct ${Math.round(direct)}ms / library ${Math.round(clicked)}ms`);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.getByRole('link',{name:'Consumer Preview',exact:true}).click();
   assert.deepEqual(await page.locator('[data-preview-post] .community-related strong').allTextContents(),['Peanut bar','Brownie bar','Lemon bar']);
   const previewStrip=page.locator('[data-preview-post] .community-related-products');
   assert.ok(await previewStrip.evaluate(el=>el.scrollWidth>el.clientWidth));
   await previewStrip.scrollIntoViewIfNeeded();await previewStrip.press('ArrowRight');
   await page.waitForFunction(()=>document.querySelector('[data-preview-post] .community-related-products').scrollLeft>0);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.getByRole('link',{name:'Content Library',exact:true}).click();
   await card.getByRole('button',{name:'Open content Snack collection',exact:true}).click();
   const detail=page.getByRole('dialog',{name:'Snack collection',exact:true});
   assert.deepEqual(await detail.locator('.community-related strong').allTextContents(),['Peanut bar','Brownie bar','Lemon bar']);
   assert.equal(await detail.locator('input,select,textarea').count(),0);
   await detail.getByRole('button',{name:'Close',exact:true}).click();
   await card.getByRole('button',{name:'Edit related products for Snack collection',exact:true}).click();
   await brownie.uncheck();await lemon.uncheck();
   await dialog.getByRole('button',{name:'Save changes',exact:true}).click();
   assert.equal(await strip.getByRole('listitem').count(),1);
   assert.equal(await strip.evaluate(el=>el.scrollWidth),await strip.evaluate(el=>el.clientWidth));
   await card.getByRole('button',{name:'Edit related products for Snack collection',exact:true}).click();
   await peanut.uncheck();await dialog.getByRole('button',{name:'Save changes',exact:true}).click();
   await card.getByText('No product matched',{exact:true}).waitFor();
   await context.close();
  }
 }finally{await browser.close();}
});


test('Standalone Community module preserves the hosted live Community route',()=>{
 const fs=require('node:fs'),vm=require('node:vm');
 const registered=[];
 const Hub={h:String,get:(_key,value)=>value,page:(path)=>registered.push(path),action:()=>{},afterRender:()=>{},render:()=>{},ctx:{path:'/brand/resources/community'}};
 const sandbox={URL,URLSearchParams,document:{baseURI:'https://brand.example/brand-ui-assets/',addEventListener:()=>{}},window:{Hub},Map,Set};
 vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname,'community.js'),'utf8'),sandbox);
 assert.deepEqual(registered,[]);
 assert.equal(Hub.communityAnalytics,undefined);
});
