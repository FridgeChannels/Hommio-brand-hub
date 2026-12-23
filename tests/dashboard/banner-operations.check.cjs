const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {readFileSync}=require('node:fs');
const base='http://127.0.0.1:4180/brand/magnets/campaigns';
const id=n=>'87000000-0000-4000-8000-'+String(n).padStart(12,'0');
async function setup(t,write=true) {
 const browser=await chromium.launch({channel:'chrome'}); t.after(()=>browser.close());
 const p=await browser.newPage(); p.setDefaultTimeout(3200);
 const account={customer:{id:824},authUser:{id:'fixture'},channels:['dtc'],access:{canWriteConfig:write}};
 const html=readFileSync('docs/design/brand-hub-v1.1/index.html','utf8').replace('<head>','<head><base href="/brand-ui-assets/"><script id="brand-account" type="application/json">'+JSON.stringify(account)+'</script>');
 const catalog=[{key:'klaviyo_segment',label:'Klaviyo segment',multiple:true,options:[{value:'Y2DFM9',label:'VIP Customers (Shopify)'}]},{key:'toki_tier',label:'TOKI membership tier',options:[{value:id(8),label:'Flavor Sipper Pro'}]}];
 const products=[{id:id(3),title:'Raspberry Drift'},{id:id(4),title:'Cherry Eclipse'}];
 const group={id:id(5),audienceId:id(6),name:'Berry fans',type:'custom',cardScope:'all',batchIds:[],filters:[[{filter:'klaviyo_segment',operator:'any',values:['Y2DFM9']}]],exclusions:[[{filter:'toki_tier',operator:'is_not',values:[id(8)]}]],experience:{destinationType:'product',productId:id(3)}};
 const audienceSummary={unique:2,groups:[{id:id(5),matching:2,final:2}]};
 const banner={...group.experience,imageUrl:'https://example.test/berry.png',ctaLabel:'Shop flavors'};
 const fields={name:'Berry Restock',priority:3,startsAt:'2025-01-01T00:00:00Z',endsAt:'2099-01-01T00:00:00Z',audienceGroups:[group],audienceVersion:'sn-v1',audienceMode:'groups',audienceSummary};
 const rows=[1,2].map(n=>({...fields,id:id(n),revision:1,name:n===1?fields.name:'Other',blocks:[{block_type:'hero',payload:banner}],status:'published'}));
 const writes=[];
 await p.route('**/brand/**',r=>r.fulfill({contentType:'text/html',body:html}));
 await p.route('**/api/**',r=>{
  const q=r.request(),url=new URL(q.url()),path=url.pathname;
  let json={};
  if(path.endsWith('/me'))json=account;
  if(path.endsWith('/audience'))json={filters:catalog,batches:[]};
  if(path.endsWith('/audience/preview'))json=audienceSummary;
  if(path.endsWith('/banner-products'))json={products};
  if(path.endsWith('/banner-page'))json={page:products.find(v=>v.id===url.searchParams.get('productId'))};
  if(path.endsWith('/integration-status'))json={status:'connected'};
  if(path.endsWith('/campaigns')){
   json={campaigns:rows.filter(v=>(!url.searchParams.get('id')||v.id===url.searchParams.get('id')))};
   if(q.method()==='POST'){
    const body=q.postDataJSON(); writes.push(body);
    if(body.action==='priorities'){for(const c of body.changes)rows.find(v=>v.id===c.id).priority=c.priority;json={};}
    else {json={id:body.id||id(9),status:'draft',revision:2};rows.unshift({...json,...body.data,draft:body.data,blocks:[]});}
   }
  }
  return r.fulfill({json});
 });
 const button=name=>p.getByRole('button',{name,exact:true});
 return {p,rows,catalog,group,writes,button};
}
test('Banners and Orders expose their respective list region names', async t => {
 const {p} = await setup(t);
 await p.route('**/api/admin/batches*', route => route.fulfill({json: {defaultCapacity:1000, orders:[]}}));
 await p.route('**/api/admin/orders*', route => route.fulfill({json: {
  orders: [{id:'ORDER-1', template:'QA magnet', quantity:6, stage:'delivered'}],
 }}));
 const banner = p.getByRole('link', {name:'Berry Restock', exact:true});
 const banners = p.getByRole('region', {name:'Banners', exact:true});
 const paintedAt = () => banner.evaluate(() => new Promise(resolve =>
  requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())))));
 await p.goto(base, {waitUntil:'domcontentloaded'});
 await banner.waitFor();
 const direct = await paintedAt();
 assert.ok(await banners.getByRole('link', {name:'Berry Restock', exact:true}).isVisible());
 await p.goto(new URL('/brand/orders?channel=dtc', base).href);
 await p.getByRole('region', {name:'Fulfillment records', exact:true}).getByRole('cell', {name:'6', exact:true}).waitFor();
 const back = p.getByRole('navigation', {name:'Main navigation'}).getByRole('link', {name:'Banner', exact:true});
 await back.evaluate(el => el.addEventListener('click', () => performance.mark('back-to-banners'), {once:true}));
 await back.click();
 await banner.waitFor();
 const switched = await paintedAt() - await p.evaluate(() => performance.getEntriesByName('back-to-banners')[0].startTime);
 console.log('Banner name direct/return (ms)', Math.round(direct), Math.round(switched));
 assert.ok(await banners.getByRole('link', {name:'Berry Restock', exact:true}).isVisible());
});
test('Review resolves labels and never renders a missing member ID',async t=>{
 const {p,catalog,group}=await setup(t);
 group.filters[0][0].values.push('gone123');
 const start=Date.now(); await p.goto(base+'/'+id(1)); const rules=p.locator('.ab-review-segments');
 await rules.getByText(/VIP Customers/).waitFor();console.log('Review direct',Date.now()-start);
 assert.match(await rules.innerText(),/Flavor Sipper Pro/);
 assert.doesNotMatch(await rules.innerText(),/gone123|Y2DFM9|87000000/);
 assert.match(await rules.innerText(),/Segment unavailable/);
 catalog[1].options=[];await p.reload();await rules.getByText(/Tier unavailable/).waitFor();
});
test('list edit and independent copy with a new schedule and shared audience',async t=>{
 const {p,writes,button}=await setup(t);
 for(const width of [809,1280,1440,1920]){
  const start=Date.now();await p.setViewportSize({width,height:800});await p.goto(base);
  await button('Edit').first().waitFor();console.log(width,'list direct',Date.now()-start);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 }
 const start=Date.now();await button('Edit').first().click();await p.locator('input[value="Berry Restock"]').waitFor();console.log('Edit switch',Date.now()-start);
 await p.goto(base);await button('Duplicate').first().click();await p.locator('input[value="Berry Restock (Copy)"]').waitFor();
 assert.equal(writes.length,0);
 await button('Save draft').click();await p.waitForURL('**/'+id(9));
 assert.equal(writes[0].id,null);assert.equal(writes[0].data.audienceGroups[0].audienceId,id(6));
 assert.notEqual(writes[0].data.endsAt,'2099-01-01T00:00:00Z');
});
test('Manage priority previews batch before committing and supports drag',async t=>{
 const {p,button,writes}=await setup(t);await p.goto(base);await button('Manage priority').click();
 const board=p.locator('[data-priority-board]');
 await board.getByRole('checkbox').first().check();await board.getByRole('checkbox').last().check();
 await board.getByRole('combobox').selectOption('5');await button('Set priority').click();
 await button('Review changes').click();assert.equal(writes.length,0);
 await button('Save changes').click();await button('Manage priority').waitFor();
 assert.deepEqual(writes[0].changes.map(c=>c.priority),[5,5]);
 await button('Manage priority').click();await board.locator('[draggable=true]').first().dragTo(board.locator('[data-priority-level="2"]'));
 await button('Review changes').click();await button('Save changes').click();await button('Manage priority').waitFor();
 assert.equal(writes[1].changes[0].priority,2);
});
test('read-only list hides writes',async t=>{
 const {p,button}=await setup(t,false);await p.goto(base);await p.getByText('Berry Restock',{exact:true}).first().waitFor();
 for(const label of ['Edit','Duplicate','Manage priority'])assert.equal(await button(label).count(),0);
});
test('copy version picker, cancel, source restrictions and draft isolation',async t=>{
 const {p,rows,writes,button}=await setup(t);
 rows[0].draft={...rows[0],name:'Next launch',banner:rows[0].blocks[0].payload,priority:4};
 rows[1].sourceRestricted=true;
 await p.goto(base);await button('Duplicate').waitFor();
 await button('Duplicate').click();await button('Use draft').click();
 await p.locator('input[value="Next launch (Copy)"]').waitFor();
 await p.getByRole('link',{name:'Back to banners'}).click();
 await button('Duplicate').click();await button('Use published version').click();
 await p.locator('input[value="Berry Restock (Copy)"]').waitFor();
 await p.getByRole('link',{name:'Back to banners'}).click();
 await p.getByRole('link',{name:'Create Banner'}).click();
 assert.equal(await p.getByRole('textbox',{name:'Banner name',exact:true}).inputValue(),'');
 assert.equal(writes.length,0);
});
test('managed draft versions, reset, keyboard selection and stale save',async t=>{
 const {p,rows,button,writes}=await setup(t);
 rows[0].draft={...rows[0],name:'Live edits'};
 rows[1].draft={...rows[1],name:'Saved draft',priority:2};
 rows[1].status='draft';
 await p.route('**/api/admin/campaigns?*',r=>r.request().method()==='POST'?r.fulfill({status:409,json:{error:'A banner changed.'}}):r.fallback());
 await p.goto(base);await button('Manage priority').click();
 const board=p.locator('[data-priority-board]');await board.getByText('Saved draft',{exact:true}).waitFor();
 assert.equal(await board.getByRole('checkbox').count(),1);
 await board.getByRole('checkbox').press('Space');await button('Set priority').click();await button('Reset').click();
 assert.equal(await button('Review changes').isDisabled(),true);
 await board.getByRole('checkbox').press('Space');await button('Set priority').click();await button('Review changes').click();
 await p.getByRole('dialog').getByText(/Draft only/).waitFor();await button('Save changes').click();
 await board.getByRole('alert').getByText(/banner changed/i).first().waitFor();
 await button('Refresh').click();await board.locator('[data-priority-level="2"]').getByText('Saved draft').waitFor();
 assert.equal(writes.length,0);
});
test('readable tier and segment names after rename, refresh and edit with an unavailable option',async t=>{
 const {p,catalog,group,button,writes}=await setup(t);
 catalog[0].options.push({value:'segment-private',label:'segment-private'});
 group.filters[0][0].values.push('segment-private');
 const desc=p.locator('.ab-review-segments');
 await p.goto(base+'/'+id(1));await desc.getByText(/Segment unavailable/).waitFor();
 assert.doesNotMatch(await desc.innerText(),/segment-private/);
 await button('Edit audience').click();
 await p.getByText(/Segment unavailable/).first().waitFor();
 await button('Save draft').click();await p.getByText('Draft saved.',{exact:true}).waitFor();
 assert.deepEqual(writes[0].data.audienceGroups[0].filters,group.filters);
 catalog[0].options[0].label='New VIP name';
 await p.goto(base+'/'+id(2));await desc.getByText(/New VIP name/).waitFor();
 assert.doesNotMatch(await desc.innerText(),/VIP Customers/);
});
test('cold and in-app saved fields paint within 1 second, including zoom and narrow windows',async t=>{
 const {p,button}=await setup(t);
 const paint=loc=>loc.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
   const rect=el.getBoundingClientRect();
   resolve(rect.width&&rect.height&&rect.bottom>0&&rect.top<innerHeight?performance.now():Infinity);
 }))));
 const times={};
 const record=async(key,loc,from)=>{
   if(from){
     await from.evaluate(el=>el.addEventListener('click',()=>performance.mark('nav-start'),{once:true}));
     await from.click();
   }
   await loc.waitFor();
   const elapsed=await paint(loc)-(from?await p.evaluate(()=>performance.getEntriesByName('nav-start').at(-1).startTime):0);
   times[key]=Math.round(elapsed);assert.ok(elapsed>=0&&elapsed<1000,key+' '+elapsed);
 };
 const name=p.getByRole('link',{name:'Berry Restock',exact:true});
 const edit=p.locator('input[value="Berry Restock"]');
 const review=p.locator('.ab-review-segments').getByText(/VIP Customers/);
 const weight=p.locator('[data-priority-level="3"]').getByText('Berry Restock',{exact:true});
 await p.goto(base);await record('list',name);await record('reviewSwitch',review,name);
 await p.goto(base+'/'+id(1));await record('review',review);
 await record('listSwitch',name,p.getByRole('navigation',{name:'Main navigation'}).getByRole('link',{name:'Banner',exact:true}));
 await record('editSwitch',edit,button('Edit').first());
 await p.goto(base+'/'+id(1)+'?edit=1');await record('edit',edit);
 await p.goto(base);await record('prioritySwitch',weight,button('Manage priority'));
 await p.goto(base+'?manage=priority');await record('priority',weight);
 console.log('Controlled Chrome paint (ms)',times);
 for(const [width,zoom] of [[809,1],[1280,1],[1920,1],[1152,1.5]]){
   await p.setViewportSize({width,height:850});await p.evaluate(z=>document.body.style.zoom=z,zoom);
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'priority overflow '+width);
   await p.locator('[data-priority-board]').getByRole('checkbox').first().check();
   await button('Set priority').click();await button('Review changes').click();
   await p.getByRole('dialog').getByRole('button',{name:'Cancel'}).click();await button('Reset').click();
 }
});
test('missing provider directories keep readable rule names and retry restores labels',async t=>{
 const {p,catalog,button}=await setup(t);
 let fail=true;
 await p.route('**/api/admin/campaigns/audience?*',r=>fail?r.fulfill({status:503,json:{error:'Directory unavailable'}}):r.fallback());
 await p.goto(base+'/'+id(1));await button('Try again').first().waitFor();
 fail=false;catalog.length=0;await button('Try again').first().click();
 const rules=p.locator('.ab-review-segments');
 await rules.waitFor();
 assert.match(await rules.innerText(),/Klaviyo segment Is any of Segment unavailable/);
 assert.match(await rules.innerText(),/TOKI membership tier Is not Tier unavailable/);
 assert.doesNotMatch(await rules.innerText(),/klaviyo_segment|toki_tier|Y2DFM9|87000000/);
});
test('priority management protects local edits while updating a different banner',async t=>{
 const {p,button}=await setup(t);
 await p.goto(base);await button('Edit').first().click();
 const name=p.getByRole('textbox',{name:'Banner name',exact:true});
 await name.fill('Unsubmitted edit');
 await p.getByRole('link',{name:'Back to banners'}).click();
 await button('Manage priority').click();
 const board=p.locator('[data-priority-board]');
 await board.getByText('Other',{exact:true}).waitFor();
 assert.equal(await board.getByRole('checkbox').count(),1);
 await button('Cancel').click();await button('Edit').first().click();
 assert.equal(await name.inputValue(),'Unsubmitted edit');
});
test('priority page requests only ranking data, edit from list reuses the saved configuration',async t=>{
 const {p,button}=await setup(t);
 const reads=[];
 p.on('request',req=>{if(req.url().includes('/api/admin/campaigns'))reads.push(new URL(req.url()))});
 await p.goto(base+'?manage=priority');await p.locator('[data-priority-board]').getByText('Berry Restock').waitFor();
 assert.deepEqual(reads.map(u=>u.searchParams.get('scope')),['priority']);
 await button('Cancel').click();await button('Edit').first().waitFor();
 assert.equal(reads.filter(u=>u.searchParams.get('scope')==='banner-list').length,1);
 await button('Edit').first().click();await p.locator('input[value="Berry Restock"]').waitFor();
 assert.equal(reads.filter(u=>u.searchParams.has('id')).length,0);
});
