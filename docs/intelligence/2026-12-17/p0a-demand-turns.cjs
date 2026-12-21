const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const ui='http://127.0.0.1:5173',sn='DEMO-P0A-QA',root=ui+'/api/consumer/cards/'+sn,proof=[];
const cases=[['ready_to_reorder','I want to buy 1 more pack of the vanilla oat bites I tried before.'],['needs_guidance','How do I prepare 1 serving of vanilla overnight oats?'],['question_only','Are there 2 vanilla flavors?'],['ready_to_reorder','I want to buy the vanilla oat bites again.'],['needs_guidance','How should I prepare the vanilla overnight oats?'],['question_only','Do you have vanilla flavor?']];
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});try{
  const ctx=await browser.newContext({serviceWorkers:'block'});await ctx.route('**/*',r=>new URL(r.request().url()).origin===ui?r.continue():r.abort());
  const p=await ctx.newPage();p.setDefaultTimeout(10000);
  for(const [reference,question] of cases){
   await p.goto(ui+'/p/'+sn+'/quikr');await p.getByText('This test card saves submitted questions',{exact:false}).waitFor();
   const box=p.getByRole('textbox',{name:'Ask Quikr'});if(!await box.isVisible())await p.getByRole('button',{name:'Type',exact:true}).click();await box.fill(question);
   const original=p.waitForResponse(r=>r.url()===root+'/quikr?view=original'&&r.request().method()==='POST');
   const replied=p.waitForResponse(r=>r.url()===root+'/events'&&r.request().method()==='POST'&&r.request().postDataJSON().name==='quikr_turn_reply');
   await p.getByRole('button',{name:'Search',exact:true}).click();
   const [saved,answer]=await Promise.all([original,replied]);assert.ok(saved.ok()&&answer.ok());const {turn}=saved.request().postDataJSON(),{receiptId}=await saved.json(),reply=answer.request().postDataJSON();
   assert.equal(reply.properties.turn_id,turn);
   const events=JSON.parse(execFileSync('/private/tmp/hommio-p0a-db',['-v','turn='+turn,'-v','receipt='+receiptId],{input:`
select jsonb_build_object('events',(select jsonb_agg(jsonb_build_object('id',id,'name',name,'branch',properties->'branch','intent',properties->'intent','trace',properties->'intent_trace','action',properties->'action') order by occurred_at)
from public.hommio_event where customer_id=9017 and channel='dtc' and sn='DEMO-P0A-QA' and properties->>'turn_id'=:'turn'),
'uses',(select jsonb_agg(u.purpose order by u.purpose) from hi.receipt_use u join hi.receipt r on (r.customer_id,r.channel,r.scope_id,r.id)=(u.customer_id,u.channel,u.scope_id,u.receipt_id) where r.customer_id=9017 and r.channel='dtc' and r.id=:'receipt' and r.origin_action_ref=:'turn'),
'subject',(select s.kind from hi.receipt r join hi.subject s on (s.customer_id,s.channel,s.scope_id,s.id)=(r.customer_id,r.channel,r.scope_id,r.primary_subject) where r.customer_id=9017 and r.channel='dtc' and r.id=:'receipt'));
`,encoding:'utf8'}));assert.equal(events.subject,'card');assert.deepEqual(events.uses,['archive']);assert.ok(events.events.some(e=>e.id===reply.id));assert.ok(events.events.some(e=>e.name==='quikr_turn_input'));
   proof.push({reference,question,turn,receiptId,...events});
  }
  fs.writeFileSync(path.join(__dirname,'p0a-demand-turns.json'),JSON.stringify({at:new Date().toISOString(),sn,proof},null,2)+'\n');console.log(proof.map(p=>[p.reference,p.events.map(e=>e.name),p.uses]));
 }finally{await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1;});
