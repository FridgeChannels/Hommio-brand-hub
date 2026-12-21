const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const audioSession=process.argv.includes('--audio-session');
const quikrNeed=process.argv.includes('--quikr-need'),quikr=audioSession||quikrNeed||process.argv.includes('--quikr');
const quikrCard=audioSession?require('./p0a-quikr-audio-session.json').sn:quikrNeed?process.env.HOMMIO_MEASURE_CARD:quikr && require('./p0a-quikr-session-browser.json').sn;
if(quikr)assert.match(quikrCard,/^DEMO-P0A-PURPOSE-Q[A-Z0-9]{1,15}$/);
const ingredients=process.argv.includes('--ingredients');
const purpose=process.argv.includes('--purpose');
const recipes=purpose || process.argv.includes('--recipes');
const purposeCard=purpose && require('./p0a-purpose-set-browser.json').sn;
if(purpose) assert.match(purposeCard,/^DEMO-P0A-PURPOSE-[0-9A-Z]{1,16}$/);
const stock=process.argv.includes('--stock'),bookmarks=process.argv.includes('--bookmarks'),survey=stock||process.argv.includes('--survey');
const stockCard=stock && require('./p0a-stock-browser.json').sn;
if(stock)assert.match(stockCard,/^DEMO-P0A-STOCK-[A-Z0-9]{1,14}$/);
const commerce=process.argv.includes('--commerce'),opens=process.argv.includes('--opens');
const origin='http://127.0.0.1:4180',view=origin+'/brand/analytics/card-evidence',sn=quikr?quikrCard:purpose?purposeCard:ingredients?'DEMO-P0A-INGREDIENT-V2':recipes?'DEMO-P0A-RECIPE':bookmarks?'DEMO-P0A-SAVED':stock?stockCard:survey?'DEMO-P0A-DECLARED':opens?'DEMO-P0A-OPEN':commerce?'DEMO-P0A-COMMERCE':'DEMO-P0A-QA';
const lookup=quikrNeed ? `select case public.hommio_quikr_sessions_by_sn(9017,'dtc','${sn}')#>>'{sessions,0,need}' when 'ready_to_reorder' then 'Wants to buy again' end` : quikr ? `select public.hommio_quikr_sessions_by_sn(9017,'dtc','${sn}')#>>'{sessions,0,turnCount}'` : stock ? `select case public.hommio_survey_declarations_by_sn(9017,'dtc','${sn}',null)#>>'{stock,0,state}' when 'ready_to_restock' then 'Ready to restock' when 'still_have_stock' then 'Still have stock' end` : ingredients ? "select case public.hommio_demo_recipe_list_report(9017,'dtc','DEMO-P0A-INGREDIENT-V2')#>>'{items,0,currentPending}' when 'true' then 'Yes' when 'false' then 'No' else 'Unknown' end" : recipes ? `select public.hommio_demo_recipe_report(9017,'dtc','${sn}')#>>'{recipes,0,qualified}'` : bookmarks ? "select case public.hommio_community_save_report(9017,'dtc','DEMO-P0A-SAVED')#>>'{posts,0,currentSaved}' when 'true' then 'Saved' when 'false' then 'Not saved' end" : survey ? "select public.hommio_survey_declarations_by_sn(9017,'dtc','DEMO-P0A-DECLARED')#>>'{statements,0,value}'" : opens ? "select count(*) from hi.receipt where customer_id=9017 and source_kind='registered_open' and environment='demo' and primary_subject=(select id from hi.subject where customer_id=9017 and sn='DEMO-P0A-OPEN' and kind='card')" : commerce
  ? "select count(*) from hi.usable_commerce_fact f join hi.subject s on s.id=f.card_subject where f.customer_id=9017 and s.sn='DEMO-P0A-COMMERCE' and f.event_name='product_impression' and f.source_at>statement_timestamp()-interval '720 hours'"
  : "select count(*) from public.hommio_list_item where customer_id=9017 and sn='DEMO-P0A-QA' and not purchased";
const expected=execFileSync('/private/tmp/hommio-p0a-db',['-c',lookup],{encoding:'utf8'}).trim();
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});try{
  const auth=await browser.newContext();const login=await auth.newPage();
  const runtime=JSON.parse(fs.readFileSync(path.join(__dirname,'local-drill-result.json'))).runtime;
  const creds=JSON.parse(fs.readFileSync(path.join(runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
  await login.goto(origin+'/login');await login.locator('input[type=email]').fill(creds.email);await login.locator('input[type=password]').fill(creds.password);
  await login.locator('button[type=submit]').click();await login.waitForURL(origin+'/brand/**');
  const measured=[];
  for(const [width,zoom] of [[1280,1],[1440,1],[1920,1],[1000,1],[1280,1.25]]){
   const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});await ctx.addCookies(await auth.cookies());
   await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
   const p=await ctx.newPage();await p.addInitScript(({expected,zoom,commerce,opens,survey,bookmarks,recipes,ingredients,stock,quikr,quikrNeed})=>{
    document.addEventListener('DOMContentLoaded',()=>{document.documentElement.style.zoom=String(zoom)});
    document.addEventListener('submit',e=>{if(e.target.id==='card-evidence-form'){window.started=performance.now();window.painted=null}},true);
    function frame(){
     const el=document.querySelector(quikrNeed?'[data-quikr-need]':quikr?'[data-quikr-count]':stock?'[data-stock-state]':ingredients?'[data-ingredient-state]':recipes?'[data-recipe-qualified]':bookmarks?'[data-bookmark-state]':survey?'[data-survey-choice]':opens?'[data-event=open_card]':commerce?'[data-event=product_impression]':'#card-evidence-count'),detail=document.querySelector(quikr||commerce||opens||survey||bookmarks||recipes||ingredients?'#card-evidence-result p':'#card-evidence-source');
     if(!window.painted && el?.checkVisibility() && el.textContent===expected && detail?.checkVisibility() && ((quikr||ingredients||recipes||bookmarks||survey)?detail.textContent.includes('Shared card'):opens?detail.textContent.includes('Eastern calendar days'):commerce?detail.textContent.includes('Shared card · Last 30 days'):detail.textContent.includes('Shopping list') && detail.querySelector('time'))){
      const current=el;requestAnimationFrame(()=>{if(current.isConnected && !window.painted)window.painted=performance.now()});
     }requestAnimationFrame(frame);
    }requestAnimationFrame(frame);
   },{expected,zoom,commerce,opens,survey,bookmarks,recipes,ingredients,stock,quikr,quikrNeed});
   await p.goto(view+'?sn='+sn+(quikr?'&view=quikr':ingredients?'&view=ingredients':recipes?'&view=recipes':bookmarks?'&view=bookmarks':survey?'&view=survey':opens?'&view=opens':commerce?'&view=commerce':''),{waitUntil:'commit'});await p.waitForFunction(()=>!!window.painted,null,{timeout:5000});
   const cold=Math.round(await p.evaluate(()=>window.painted));
   const phases=audioSession?await p.evaluate(()=>{
    const nav=performance.getEntriesByType('navigation')[0];
    const requests=performance.getEntriesByType('resource').filter(row=>new URL(row.name).pathname==='/api/admin/intelligence/evidence');
    const evidence=requests[0];
    return {evidenceRequests:requests.length,documentFirstByte:Math.round(nav.responseStart),domReady:Math.round(nav.domContentLoadedEventEnd),
     evidenceStarted:evidence?Math.round(evidence.startTime):null,evidenceFinished:evidence?Math.round(evidence.responseEnd):null};
   }):undefined;
   await p.goto(origin+'/brand/analytics');
   await p.getByRole('link',{name:'Card evidence',exact:true}).click();await p.getByLabel('Card number').fill(sn);
   if(quikr||commerce||opens||survey||bookmarks||recipes||ingredients) await p.getByLabel('Evidence',{exact:true}).selectOption(quikr?'quikr':ingredients?'ingredients':recipes?'recipes':bookmarks?'bookmarks':survey?'survey':opens?'opens':'commerce');
   await p.getByRole('button',{name:'View card'}).click();await p.waitForFunction(()=>window.painted>window.started,null,{timeout:5000});
   const switched=Math.round(await p.evaluate(()=>window.painted-window.started));
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   measured.push({width,zoom,cold,switched,...(phases&&{phases})});
   if(commerce && width===1440){
     const url=origin+'/api/admin/intelligence/evidence?channel=dtc&view=commerce&cardSn=';
     const resp=await ctx.request.get(url+sn);assert.equal(resp.status(),200);
     const result=await resp.json();assert.ok(result.counts.cart_add>=1 && result.counts.cart_remove>=1);
     await p.getByLabel('Card number').fill('DEMO-P0A-QA');await p.getByRole('button',{name:'View card'}).click();
     await p.getByText('No verified product activity available for this card.',{exact:true}).waitFor();
     const signedOut=await browser.newContext();try{assert.equal((await signedOut.request.get(url+sn)).status(),401);}finally{await signedOut.close();}
   }
   await ctx.close();
  }
  fs.writeFileSync(path.join(__dirname,audioSession?'p0a-quikr-audio-session-paint.json':quikrNeed?'p0a-quikr-needs-paint.json':quikr?'p0a-quikr-session-paint.json':stock?'p0a-stock-paint.json':purpose?'p0a-purpose-set-paint.json':ingredients?'p0a-recipe-list-paint.json':recipes?'p0a-recipe-read-paint.json':bookmarks?'p0a-community-save-paint.json':survey?'p0a-survey-declaration-paint.json':opens?'p0a-open-origin-paint.json':commerce?'p0a-commerce-evidence-paint.json':'p0a-card-evidence-paint.json'),JSON.stringify({at:new Date().toISOString(),sn,expected,measured},null,2)+'\n');
  if(audioSession)assert.ok(measured.every(m=>m.phases.evidenceRequests===1 && m.phases.evidenceStarted<m.phases.domReady),'Expected one early read per cold navigation');
  console.log(JSON.stringify(measured));assert.ok(measured.every(m=>m.cold<=1000&&m.switched<=1000));
 }finally{await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1});
