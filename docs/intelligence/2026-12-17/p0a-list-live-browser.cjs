const { chromium } = require('playwright');
const { strict: assert } = require('node:assert');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
const hub='http://127.0.0.1:4180', front='http://127.0.0.1:5173', sn='DEMO-P0A-QA';
const db=q=>execFileSync('/private/tmp/hommio-p0a-db',['-c',q],{encoding:'utf8'}).trim();
const subject=db("select id from hi.subject where customer_id=9017 and sn='DEMO-P0A-QA' and kind='card' and revoked_at is null");
assert.match(subject,/^[a-f0-9-]{36}$/);
const scheduled=process.argv.includes('--scheduled');
const endpoint=hub+'/api/admin/intelligence/evidence?channel=dtc&subjectRef='+subject;
const localCard=front+'/p/'+sn+'/shopping';
const count=()=>Number(db("select count(*) from public.hommio_list_item where customer_id=9017 and sn='DEMO-P0A-QA' and not purchased"));
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try {
  const [shopper,owner]=await Promise.all([browser.newContext(),browser.newContext()]);
  for(const ctx of [shopper,owner]) await ctx.route('**/*',r=>[front,hub].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
  assert.equal((await shopper.request.get(endpoint)).status(),401);
  const runtime=JSON.parse(fs.readFileSync(path.join(__dirname,'local-drill-result.json'))).runtime;
  const creds=JSON.parse(fs.readFileSync(path.join(runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
  const a=await shopper.newPage(),o=await owner.newPage();
  await o.goto(hub+'/login?redirectedFrom=/brand/analytics');
  await o.locator('input[type=email]').fill(creds.email);await o.locator('input[type=password]').fill(creds.password);
  await o.locator('button[type=submit]').click();await o.waitForURL(hub+'/brand/analytics');
  async function read(url=endpoint){
    const resp=await owner.request.get(url);assert.equal(resp.status(),200,await resp.text());
    assert.match(resp.headers()['cache-control'],/no-store/);return resp.json();
  }
  assert.equal((await owner.request.get(endpoint+'&customerId=1')).status(),400);
  assert.equal((await owner.request.get(endpoint.replace(subject,randomUUID()))).status(),404);
  const before=await read();assert.equal(before.result,count());assert.equal(before.coverage,'known');
  const historical=await read(endpoint+'&asOf='+encodeURIComponent(before.availableAt));
  assert.equal(historical.result,before.result);
  await a.goto(localCard);const text=a.getByRole('textbox',{name:'Add an item'});
  const label='Worker oats '+randomUUID().slice(0,8);await text.fill(label);
  const pending=a.waitForResponse(r=>r.url().endsWith('/shopping')&&r.request().method()==='POST');
  await a.getByRole('button',{name:'Add item',exact:true}).click();const saved=await pending;
  const body=await saved.json();assert.equal(body.captured,true);const op=saved.request().postDataJSON().operationId;
  assert.match(op,/^[a-f0-9-]{36}$/);
  const stale=await read();
  if(!scheduled || stale.coverage==='unknown'){
    assert.equal(stale.coverage,'unknown');assert.equal(stale.result,null);assert.equal(stale.reason,'updates_pending');
  } else {assert.equal(stale.result,before.result+1);}
  const previous=await read(endpoint+'&asOf='+encodeURIComponent(before.availableAt));assert.equal(previous.result,before.result);
  const started=Date.now();
  let feature;
  if(!scheduled) {
    const refreshed=JSON.parse(db("select hi.process_list_count_queue()"));assert.equal(refreshed.state,'published');feature=refreshed.feature;
  }
  let after=await read();
  while(scheduled && after.coverage==='unknown' && Date.now()-started<25000) {
    await new Promise(done=>setTimeout(done,350));after=await read();
  }
  if(scheduled) feature=db("select id from hi.feature where customer_id=9017 and subject_id='"+subject+"' and is_current and watermark="+Number(after.watermark));
  assert.match(feature,/^[a-f0-9-]{36}$/);assert.equal(after.result,before.result+1);assert.equal(after.result,count());
  const proof=JSON.parse(db(`select jsonb_build_object('action',d.operation_id,'batch',d.batch_id,'sequence',d.card_sequence,
   'receipt',d.receipt_id,'feature',l.feature_id,'subject',d.card_subject,'jobStatus',j.status) from hi.list_delta d
   join hi.list_proof lp on (lp.customer_id,lp.scope_id,lp.receipt_id)=(d.customer_id,d.scope_id,d.receipt_id)
   join hi.lineage l on (l.customer_id,l.scope_id,l.evidence_id)=(lp.customer_id,lp.scope_id,lp.evidence_id)
   join hi.job j on (j.customer_id,j.scope_id,j.input_rev,j.dedupe_key,j.job_type)=(d.customer_id,d.scope_id,d.card_sequence,d.card_subject::text,'shopping_list_features')
   where d.customer_id=9017 and d.batch_id='${op}' and l.feature_id='${feature}'`));
  assert.equal(proof.sequence,after.watermark);assert.equal(proof.jobStatus,'done');assert.equal(proof.subject,subject);
  const report={date:new Date().toISOString(),before,stale,after,previous,proof,workerAndReadMs:Date.now()-started};
  fs.writeFileSync(path.join(__dirname,scheduled?'p0a-list-scheduled-result.json':'p0a-list-live-result.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({before:before.result,stale:stale.reason,after:after.result,sequence:proof.sequence}));
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
