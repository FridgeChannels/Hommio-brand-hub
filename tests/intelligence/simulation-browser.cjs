const {chromium}=require('playwright');
const {randomUUID}=require('node:crypto');
const assert=require('node:assert/strict');
const origin=process.env.SIM_TEST_ORIGIN;
if(!origin || !['https://sim.hommio.ai','http://127.0.0.1:5173'].includes(origin))throw Error('Choose the isolated simulation origin.');
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const sn='SIM-HOME-0002',uid=randomUUID().slice(0,8);
  const log={trial:uid,steps:[],requests:[]};let retry;
  async function open(device,time){
   const ctx=await browser.newContext({viewport:{width:390,height:844}});
   const page=await ctx.newPage();page.setDefaultTimeout(10000);
   // Chrome's debugging protocol sometimes discards keepalive response bodies.
   // Read the actual server acknowledgement in the page, leaving the response untouched.
   await page.addInitScript(()=>{
     const original=window.fetch.bind(window);
     window.fetch=async(input,init)=>{
       const reply=await original(input,init);
       if(init?.method==='POST' && String(input).endsWith('/observation')){
         const body=JSON.parse(init.body);
         if(body.name==='surface_open'){
           const ack=await reply.clone().json();
           window.simQAReceipt=ack.receiptId;
         }
       }
       return reply;
     };
   });
   page.on('response',async r=>{
    if(r.request().method()!=='POST'||!r.url().includes('/api/consumer/cards/'))return;
    const p=r.request().postDataJSON();let data;try{data=await r.json();}catch{}
    log.requests.push({device,route:new URL(r.url()).pathname.split('/').pop(),name:p.name??p.action,id:p.id??p.operationId,status:r.status(),receipt:data?.receiptId});
    if (device.endsWith('-A') && !retry && p.name==='surface_open' && data?.receiptId)retry={request:r.request(),receipt:data.receiptId};
   });
   await page.goto(origin+'/sim/p/'+sn);
   await page.getByLabel('Simulated time').fill(time);await page.getByLabel('Device ID').fill(device);
   const arrival=page.waitForResponse(r=>r.url().endsWith('/observation') && r.request().method()==='POST' && r.request().postDataJSON()?.name==='surface_open',{timeout:20000});
   await page.getByRole('button',{name:'Open card'}).click();
   const original=await arrival;
   await page.waitForFunction(()=>typeof window.simQAReceipt==='string');
   const receipt=await page.evaluate(()=>window.simQAReceipt);
   if(device.endsWith('-A'))retry={request:original.request(),receipt};
   await page.waitForURL(origin+'/p/'+sn);
   await page.getByRole('navigation',{name:'Main navigation'}).waitFor();
   return page;
  }
  const a=await open('qa-'+uid+'-A','2026-03-15T23:59:58-04:00');
  const state=()=>JSON.parse(sessionStorage.getItem('hommio.simulation.visit')).visit;
  log.visitA=await a.evaluate(state);
  const banner=a.getByRole('link',{name:/Explore vanilla/i});
  async function waitElapsed(ms){const age=await a.evaluate(()=>performance.timeOrigin+performance.now()-JSON.parse(sessionStorage.getItem('hommio.simulation.visit')).clientStart);if(age<ms)await new Promise(done=>setTimeout(done,ms-age));}
  await waitElapsed(12000);
  await banner.click();log.steps.push('clicked real banner');
  await a.goto(origin+'/p/'+sn+'/shopping');
  await a.getByRole('textbox',{name:'Add an item'}).fill('Vanilla QA '+uid);
  await waitElapsed(35000);
  await a.getByRole('button',{name:'Add item',exact:true}).click();
  await a.getByText('Vanilla QA '+uid,{exact:true}).first().waitFor();
  await a.reload();
  await a.getByText('Vanilla QA '+uid,{exact:true}).first().waitFor();
  assert.equal(await a.evaluate(state),log.visitA);
  const b=await open('qa-'+uid+'-B','2026-11-01T01:30:00-05:00');
  log.visitB=await b.evaluate(state);assert.notEqual(log.visitA,log.visitB);
  await b.goto(origin+'/p/'+sn+'/shopping');
  await b.getByText('Vanilla QA '+uid,{exact:true}).first().waitFor();
  log.steps.push('same-card list on second device; reload retains visit');
  assert.ok(retry,'observation receipt missing');
  const replay=await a.request.fetch(retry.request);
  assert.equal(replay.status(),200);assert.equal((await replay.json()).receiptId,retry.receipt);
  log.steps.push('replayed original observation and received same receipt');
  console.log(JSON.stringify(log));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
