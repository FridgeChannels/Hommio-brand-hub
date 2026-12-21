const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process'),{randomUUID}=require('node:crypto');
const consumer='http://127.0.0.1:5173',hub='http://127.0.0.1:4180',sn='DEMO-P0A-QA',pageUrl=consumer+'/p/'+sn+'/shopping',api=consumer+'/api/consumer/cards/'+sn+'/shopping';
const sql=q=>execFileSync('/private/tmp/hommio-p0a-db',['-c',q],{encoding:'utf8'}).trim();
const uid=id=>{assert.match(id,/^[a-f0-9-]{36}$/);return id};
const paid=()=>JSON.parse(sql("select json_build_object('paidEvents',(select count(*) from public.hommio_event where customer_id=9017 and sn='DEMO-P0A-QA' and name='order_paid'),'confirmedIntents',(select count(*) from public.hommio_purchase_intent where customer_id=9017 and sn='DEMO-P0A-QA' and order_id is not null))"));
async function open(p){await p.goto(pageUrl);await p.getByRole('textbox',{name:'Add an item'}).waitFor();}
async function post(p,action){
 const reply=p.waitForResponse(r=>r.url()===api&&r.request().method()==='POST');
 await action();const r=await reply;return {status:r.status(),body:await r.json(),request:r.request().postDataJSON()};
}
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});
 try{
  const [A,B,brand]=await Promise.all([browser.newContext(),browser.newContext(),browser.newContext()]);
  for(const ctx of [A,B,brand])await ctx.route('**/*',r=>[consumer,hub].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
  const [a,b,owner]=await Promise.all([A.newPage(),B.newPage(),brand.newPage()]);
  const creds=JSON.parse(fs.readFileSync(path.join(JSON.parse(fs.readFileSync(path.join(__dirname,'local-drill-result.json'))).runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
  await owner.goto(hub+'/login?redirectedFrom=/brand/analytics');
  await owner.locator('input[type=email]').fill(creds.email);await owner.locator('input[type=password]').fill(creds.password);
  await owner.locator('button[type=submit]').click();await owner.waitForURL(hub+'/brand/analytics');
  const firstPaid=paid(),steps=[],label='Batch oats '+randomUUID().slice(0,8);
  await open(a);
  const add=await post(a,async()=>{await a.getByRole('textbox',{name:'Add an item'}).fill(label);await a.getByRole('button',{name:'Add item',exact:true}).click();});
  assert.equal(add.body.state,'applied');const id=uid(add.request.target),row=p=>p.locator('#shopping-item-'+id);
  // Switch this fixture row to an actual catalog ingredient. Other rows with Vanilla must still count.
  const rename=await post(a,async()=>{await row(a).getByRole('button',{name:'Edit '+label,exact:true}).click();
    const edit=a.getByRole('textbox',{name:'Item text'});await edit.fill('Vanilla');await edit.press('Enter');});
  assert.equal(rename.body.state,'applied');
  await open(b);
  const run=async(p,ctx,action,expected,before,after,revision)=>{
    const change=await post(p,action);assert.equal(change.request.action,'list_batch');assert.equal(change.status,200);assert.equal(change.body.captured,true);
    const batch=uid(change.request.operationId);const replay=await ctx.request.post(api,{data:change.request});assert.equal((await replay.json()).receipt,change.body.receipt);
    const data=JSON.parse(sql(`select row_to_json(q) from (select d.action,d.before_open,d.after_open,d.row_revision,d.card_sequence,
      d.operation_id,d.batch_id,d.receipt_id,s.kind, p.request#>>'{proof,children,0,operation_id}'=d.operation_id::text as mapped,
      (select count(*) from hi.fact f where (f.customer_id,f.channel,f.scope_id,f.receipt_id,f.action_id)=(d.customer_id,d.channel,d.scope_id,d.receipt_id,d.operation_id)
       and f.event_name='list_item_changed' and f.parent_receipt='${uid(change.body.receipt)}') as child_facts,
      (select count(*) from hi.job j where j.receipt_id='${uid(change.body.receipt)}') as jobs
      from hi.list_delta d join hi.subject s on d.card_subject=s.id join public.hommio_list_operation p on
      (p.customer_id,p.sn,p.operation_id)=(d.customer_id,d.sn,d.batch_id)
      join public.hommio_list_operation c on (c.customer_id,c.sn,c.operation_id)=(d.customer_id,d.sn,d.operation_id) and c.request->>0=d.item_id::text
      where d.customer_id=9017 and d.batch_id='${batch}' and d.item_id='${id}') q`));
    assert.deepEqual([data.action,data.before_open,data.after_open,data.row_revision,data.kind,data.mapped,data.jobs,data.child_facts],[expected,before,after,revision,'card',true,1,1]);
    const r=await brand.request.get(hub+'/api/admin/campaigns/audience?view=live&source=sn&channel=dtc');
    assert.equal(r.status(),200);const option=(await r.json()).find(f=>f.key==='shopping_list_interest').options.find(x=>x.value==='item:vanilla');
    const source=Number(sql("select count(distinct sn) from public.hommio_list_item where customer_id=9017 and not purchased and lower(trim(label))='vanilla'"));
    assert.equal(option.cards,source);assert.deepEqual(paid(),firstPaid);
    steps.push({...data,brandMatchedCards:option.cards,paid:paid()});
  };
  await run(b,B,()=>row(b).getByRole('checkbox').click(),'item_checked',true,false,3);
  await open(a);
  const purchased=a.getByRole('button',{name:/Purchased \(\d+\)/});
  if(await purchased.getAttribute('aria-expanded')!=='true')await purchased.click();
  await run(a,A,()=>row(a).getByRole('checkbox').click(),'item_unchecked',false,true,4);
  await open(b);
  await run(b,B,async()=>{await row(b).getByRole('button',{name:'Edit Vanilla',exact:true}).click();await b.getByRole('button',{name:'Delete item'}).click();},'remove',true,null,4);
  await open(a);assert.equal(await row(a).count(),0);
  const evidence={checkedAt:new Date().toISOString(),item:id,initialPaid:firstPaid,steps};
  fs.writeFileSync(path.join(__dirname,process.argv.includes('--facts')?'p0a-list-facts-result.json':process.argv.includes('--checkpoint')?'p0a-list-checkpoint-browser-result.json':'p0a-list-batch-result.json'),JSON.stringify(evidence,null,2)+'\n');console.log(JSON.stringify(evidence));
 } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
