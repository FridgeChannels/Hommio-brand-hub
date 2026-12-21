// Explicit opt-in. Run only against a registered QA card. The normal tab is read-only.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const sn=process.env.SIM_QA_SN;
assert.match(sn??'',/^[A-Z0-9-]{4,80}$/);
const origin='https://tapnext.hommio.ai', card='/p/'+sn;
const prefix='qa-pair-'+randomUUID().slice(0,8);
const product='Volterra Sparkling Cherry Eclipse',recipe='Grape Blueberry Lime Sparkler';
const ctx={viewport:{width:390,height:844},isMobile:true,hasTouch:true};
const errors=[];
const byName=(p,role,name)=>p.getByRole(role,{name,exact:true}).first();
async function load(p,path){
 for(let i=0;i<3;i++)try{
  const result=await p.goto(origin+path,{waitUntil:'domcontentloaded',timeout:25000});
  assert.equal(result.status(),200);return;
 }catch(error){if(i===2)throw error;await p.waitForTimeout(1200)}
}
async function page(context,device){
 const p=await context.newPage();
 p.setDefaultTimeout(12000);
 const sim=device!=='live';
 const logs=[];
 const business=[],posts=[];
 p.on('pageerror',e=>errors.push(e.message.slice(0,90)));
 p.on('console',m=>{if(/content security policy/i.test(m.text()))console.log('CSP',m.text().split('?')[0].slice(0,135))});
 await p.route('**/*',route=>{
  const req=route.request(),u=new URL(req.url());
  if(req.method()==='POST'&&u.hostname.endsWith('.myshopify.com')&&u.pathname.startsWith('/api/')&&!/mutation/i.test(req.postData()||''))return route.continue();
  if(req.method()!=='GET'&&req.method()!=='HEAD'&&!(sim&&u.origin===origin&&u.pathname.startsWith('/sim/'))){
   if(sim)errors.push('blocked '+u.hostname+u.pathname.slice(-25));
   return route.abort();
  }
  if(sim&&u.origin===origin&&u.pathname.startsWith('/api/')){errors.push('ordinary API from sim');return route.abort()}
  return route.continue();
 });
 p.on('response',async r=>{
  const u=new URL(r.url()), req=r.request(), suffix=u.pathname.split('/').pop();
  if(!u.pathname.includes('/api/consumer/'))return;
  const op=req.method()+' '+(suffix===sn?'home':suffix)+(u.searchParams.get('view')?' '+u.searchParams.get('view'):'');
  if(sim&&!r.ok())errors.push(op+' '+r.status());
  logs.push(op+' '+r.status());
  if(suffix==='community'&&r.ok()&&req.method()==='GET'){
   const feed=await r.json().catch(()=>null);if(feed)posts.push(...feed.posts);
  }
  if(suffix==='shopping'&&r.ok()){
   const list=await r.json().catch(()=>null);if(list)business.push({method:req.method(),items:list.items});
  }
 });
 const nav=byName(p,'navigation','Main navigation');
 const link=name=>byName(nav,'link',name).click();
 const field=async(label,locator,start)=>{
  await locator.first().waitFor({state:'visible',timeout:18000});
  console.log(device,label,Date.now()-start+'ms',logs.splice(0).join(','));
 };
 const first=p.getByText(product,{exact:false}).first();
 if(sim){
  const opened=Date.now();await load(p,'/sim'+card);
  await field('entry form',p.getByLabel('Device ID'),opened);
  await p.getByLabel('Simulated time').fill(device==='A'?'2026-03-15 08:30:00':'2026-04-15 10:00:00');
  await p.getByLabel('Device ID').fill(prefix+'-'+device);
 }
 const start=Date.now();
 if(sim)await byName(p,'button','Open card').click();
 else await load(p,card);
 await field('product title',first,start);
 assert.equal(new URL(p.url()).pathname,(sim?'/sim/app':'')+card);
 const step=async(label,run)=>{
  try{await run();assert.ok(new URL(p.url()).pathname.startsWith((sim?'/sim/app':'')+card))}
  catch(e){
   errors.push(device+' '+label+' '+e.message.slice(0,520));
   console.log('failed',device,label,(await p.locator('body').innerText().catch(()=>'')).slice(0,170),logs.splice(0));
   await load(p,(sim?'/sim/app':'')+card);
   await first.waitFor();
  }
 };
 return {p,link,first,step,field,business,logs,posts};
}
(async()=>{
 console.log(prefix);
 const b=await chromium.launch({channel:'chrome',args:['--disable-quic']});
 try{
 const c=await b.newContext(ctx);
 const a=await page(c,'A');
 const {p,link,first,step,field,business}=a;
 const live=await page(c,'live');
 await p.bringToFront();
 for(const x of [a,live]){
  await x.p.bringToFront();
  await x.step('product',async()=>{
   const start=Date.now();await x.first.click();
   await x.field('product ready',x.p.locator('.store-product[data-state=ready]'),start);
   await byName(x.p,'button','Back').click();await x.first.waitFor();
  });
 }
 await p.bringToFront();
 await step('community',async()=>{
  const start=Date.now();await link('Community');
  const title=p.locator('.community-card h2').first();
  await field('post title',title,start);
  const save=p.locator('.community-card .save-dot').first();
  const before=await save.getAttribute('aria-pressed');
  const receipt=p.waitForResponse(r=>r.url().endsWith('/community')&&r.request().method()==='POST');
  await save.click();assert.equal((await receipt).status(),200);
  await p.locator('.community-card .save-dot[aria-pressed="'+(before!=='true')+'"]').first().waitFor();
  const awaitTitle=await title.innerText();
  const id=a.posts.find(post=>post.title===awaitTitle)?.id;
  assert.ok(id);
  await load(p,'/sim/app'+card+'/community?post='+id);
  await p.locator('.story-byline').first().waitFor();
  await byName(p,'button','Back to Community').click();await title.waitFor();
 });
 await step('Quikr',async()=>{
  const start=Date.now();await link('Quikr');
  const q=p.getByRole('textbox',{name:/Ask Quikr|Type your request/}).first();
  await field('Quikr',q,start);await p.waitForTimeout(800);await q.fill(product);
  await byName(p,'button','Search').click();
  await p.locator('.quikr-turn').first().waitFor();
  await p.locator('.quikr-pending').first().waitFor({state:'hidden'});
  const result=await p.locator('.quikr-turn').first().innerText();console.log('Quikr',result.slice(0,190));
  assert.ok(result.includes('Cherry Eclipse')&&result.trim()!==product);
 });
 await step('coupons',async()=>{
  const start=Date.now();const loaded=p.waitForResponse(r=>r.url().includes('/records')&&r.ok(),{timeout:6500}).catch(()=>null);
  await link('Coupons');await loaded;await p.waitForTimeout(350);
  const text=await p.locator('body').innerText();console.log('wallet',text.slice(0,155),Date.now()-start,a.logs.splice(0));
  assert.match(text,/Earn|Unlock|points/i);
  await p.locator('.coupon-tabs').getByRole('button',{name:'Earn points'}).click();
  await p.locator('[data-offer-id]').first().waitFor();
  await p.waitForTimeout(1650);console.log('offers',await p.locator('[data-offer-id]').count());
 });
 let added=[];
 await step('shopping',async()=>{
  const start=Date.now();await link('Shopping List');await byName(p,'link','Recipes').click();
  const dish=p.getByText(recipe,{exact:true}).first();
  await field('recipe title',dish,start);await p.getByRole('button',{name:/Grape Blueberry Lime Sparkler/i}).first().click();
  await p.getByLabel('Servings',{exact:true}).selectOption('4');
  await p.waitForTimeout(6200);
  if(await p.getByText('All ingredients on your list').isVisible()){
   added=business.flatMap(res=>res.items.filter(item=>item.kitchen?.sources?.some(s=>s.selectedServings===4)).map(i=>i.id));
   added=[...new Set(added)].sort();
   assert.ok(added.length>0);console.log('previously committed',added.length);return;
  }
  await byName(p,'button','Add ingredients to list').click();
  const add=p.getByRole('button',{name:/Add \d+ items? to list/}).first();
  await add.waitFor();
  if(process.env.SIM_ADD_INGREDIENTS==='1'){
   const committed=p.waitForResponse(r=>r.url().includes('/shopping')&&r.request().method()==='POST');
   await add.click();const response=await committed;assert.equal(response.status(),200);
   const result=await response.json();
   added=result.items.filter(item=>item.kitchen?.sources?.some(s=>s.selectedServings===4)).map(i=>i.id).sort();
   console.log('4 portions',added.length,'total',result.items.length, a.logs.splice(0));
   assert.ok(added.length>0);
  }
 });
 await p.waitForTimeout(1200);
 await step('reload',async()=>{
  await p.reload({waitUntil:'domcontentloaded'});
  await byName(p,'navigation','Main navigation').waitFor();
  assert.ok(new URL(p.url()).pathname.startsWith('/sim/app'+card));
  assert.equal(new URL(live.p.url()).pathname,card);
  console.log('reload',a.logs.splice(0));
 });
 if(added.length){
  const other=await page(await b.newContext(ctx),'B');
  await other.link('Shopping List');await other.p.getByRole('checkbox').first().waitFor();
  await other.p.waitForTimeout(1300);
  assert.ok(other.business.some(res=>added.every(id=>res.items.some(i=>i.id===id&&i.kitchen?.sources?.some(s=>s.selectedServings===4)))));
  console.log('B read',added.length,other.logs.splice(0));
 }
 await live.p.bringToFront();
 await live.step('ordinary community',async()=>{
  await live.link('Community');
  const title=live.p.locator('.community-card h2').first();await title.waitFor();
  const heading=await title.innerText();
  const id=live.posts.find(post=>post.title===heading)?.id;
  assert.ok(id&&a.posts.some(post=>post.id===id));
  await load(live.p,card+'/community?post='+id);
  await live.p.locator('.story-byline').first().waitFor();
  await byName(live.p,'button','Back to Community').click();
 });
 await live.step('ordinary recipes',async()=>{
  await live.link('Shopping List');await byName(live.p,'link','Recipes').click();
  await live.p.getByRole('button',{name:/Grape Blueberry Lime Sparkler/i}).first().click();
  await live.p.getByLabel('Servings',{exact:true}).selectOption('4');
  await byName(live.p,'button','Add ingredients to list').click();
  await live.p.getByRole('button',{name:/Add \d+ items? to list/}).first().waitFor();
  console.log('live read-only',live.logs);
 });
 console.log('failures',errors);assert.equal(errors.length,0);
 }finally{await b.close()}
})().catch(e=>{console.error(e.message,errors);process.exitCode=1});
