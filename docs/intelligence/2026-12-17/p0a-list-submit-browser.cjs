const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process'),{randomUUID,createHash}=require('node:crypto');
const {chromium}=require('playwright');
const sn='DEMO-P0A-QA',origin='http://127.0.0.1:5173',hub='http://127.0.0.1:4180';
const url=origin+'/api/consumer/cards/'+sn+'/shopping',route=origin+'/p/'+sn+'/shopping';
const sql=q=>execFileSync('/private/tmp/hommio-p0a-db',['-c',q],{encoding:'utf8'}).trim();
const identity=id=>{assert.match(id,/^[0-9a-f-]{36}$/);return id};
async function shopping(p){
 await p.goto(route);await p.getByRole('textbox',{name:'Add an item'}).waitFor();
}
async function add(p,text){
 const posted=p.waitForResponse(r=>r.request().method()==='POST'&&r.url()===url);
 await p.getByRole('textbox',{name:'Add an item'}).fill(text);
 await p.getByRole('button',{name:'Add item',exact:true}).click();
 const res=await posted;
 assert.equal(res.request().postDataJSON().action,'manual_submit');
 return {status:res.status(),body:await res.json(),request:res.request().postDataJSON()};
}
(async()=>{
const browser=await chromium.launch({channel:'chrome'});
try{
 const A=await browser.newContext(),B=await browser.newContext(),brand=await browser.newContext();
 for(const ctx of [A,B,brand])await ctx.route('**/*',r=>[origin,hub].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
 const a=await A.newPage(),b=await B.newPage(),admin=await brand.newPage();a.setDefaultTimeout(9000);b.setDefaultTimeout(9000);
 await Promise.all([shopping(a),shopping(b)]);
 const label='Vanilla oats '+randomUUID().slice(0,8),raw='  '+label+'  ';
 const applied=await add(a,raw);assert.equal(applied.status,200);assert.equal(applied.body.state,'applied');assert.equal(applied.body.captured,true);
 const first=identity(applied.request.operationId),item=identity(applied.request.target);
 const replay=await A.request.post(url,{data:applied.request});assert.equal((await replay.json()).receipt,applied.body.receipt);
 const mismatch=await A.request.post(url,{data:{...applied.request,original:raw+' '}});assert.equal(mismatch.status(),409);
 const stranger=await B.request.post(url,{data:{action:'manual_status',operationId:first}});assert.equal(stranger.status(),403);
 await shopping(b);
 const dup=await add(b,raw);assert.equal(dup.body.state,'unchanged');assert.notEqual(dup.body.receipt,applied.body.receipt);
 await shopping(b);
 const edit=b.locator('#shopping-item-'+item);
 await edit.getByRole('button',{name:'Edit '+label,exact:true}).click();
 const renamed='Vanilla';
 const editor=b.getByRole('textbox',{name:'Item text'});await editor.fill('  '+renamed+'  ');
 const edited=b.waitForResponse(r=>r.request().method()==='POST'&&r.url()===url);
 await editor.press('Enter');const change=await edited;assert.equal((await change.json()).state,'applied');
 // A still has the old whole-list revision when it submits another typed item.
 const stale=await add(a,label+' stale');assert.equal(stale.status,409);assert.equal(stale.body.state,'conflict');
 const rows=JSON.parse(sql(`select json_agg(q) from (
  select r.origin_action_ref as operation,f.properties->>'result' as result,encode(s.digest,'hex') as digest,
    (select count(*) from hi.receipt_use u where u.receipt_id=r.id) as uses,
    (select count(*) from hi.list_delta d join public.hommio_list_operation child on (child.customer_id,child.sn,child.operation_id)=(d.customer_id,d.sn,d.operation_id)
     join public.hommio_list_operation parent on (parent.customer_id,parent.sn,parent.operation_id)=(d.customer_id,d.sn,d.batch_id)
     where d.receipt_id=r.id and parent.request#>>'{proof,children,0,operation_id}'=child.operation_id::text) as children
  from hi.receipt r join hi.utterance_source s on s.receipt_id=r.id join hi.fact f on f.receipt_id=r.id and f.received_at=r.received_at
  where r.customer_id=9017 and r.origin_action_ref in (${[first,dup.request.operationId,change.request().postDataJSON().operationId,stale.request.operationId].map(id=>"'"+identity(id)+"'").join(',')})
 )q`));
 assert.equal(rows.length,4);assert.deepEqual(rows.map(r=>r.children).sort(),[0,0,1,1]);
 assert.equal(rows.find(r=>r.operation===first).digest,createHash('sha256').update(raw).digest('hex'));
 const creds=JSON.parse(fs.readFileSync(path.join(JSON.parse(fs.readFileSync(path.join(__dirname,'local-drill-result.json'))).runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
 await admin.goto(hub+'/login?redirectedFrom=/brand/analytics');await admin.locator('input[type=email]').fill(creds.email);
 await admin.locator('input[type=password]').fill(creds.password);await admin.locator('button[type=submit]').click();await admin.waitForURL(hub+'/brand/analytics');
 const report=await brand.request.get(hub+'/api/admin/campaigns/audience?view=live&source=sn&channel=dtc');
 assert.equal(report.status(),200);
 const options=(await report.json()).find(f=>f.key==='shopping_list_interest').options;
 const hit=options.find(o=>o.value==='item:vanilla');
 assert.ok(hit);
 const fromCards=Number(sql("select count(*) from public.hommio_bulk_audience_cards(9017,'dtc',true) where tags->'shopping_list_interest' ? 'item:vanilla'"));
 assert.equal(hit.cards,fromCards);assert.ok(fromCards>0);
 assert.equal(sql("select coalesce(tags->'shopping_list_interest' ? 'item:vanilla',false) from public.hommio_bulk_audience_cards(9017,'dtc',true) where sn='DEMO-P0A-QA'"),'t');
 assert.ok(!options.some(o=>o.value==='item:'+label.toLowerCase()));
 await admin.goto(hub+'/brand/magnets/campaigns/new?step=audience');
 await admin.getByLabel('Targeting method').first().waitFor();
 await admin.getByRole('button',{name:'Add Filter',exact:true}).click();
 await admin.locator('[data-key="filter"]').first().selectOption('shopping_list_interest');
 const option=admin.locator('input[data-key="value"][value="item:vanilla"]');
 const estimate=admin.waitForResponse(r=>r.url().includes('/audience/preview')&&r.request().method()==='POST'&&JSON.stringify(r.request().postDataJSON()).includes('item:vanilla'));
 await option.check();const previewResponse=await estimate;
 const estimated=await previewResponse.json();
 console.log('Brand preview HTTP',previewResponse.status(),'matched',estimated.unique??null,'state',estimated.state??null,'message',estimated.error??null,
   'summary',await admin.locator('.ab-summary-total dd').allTextContents());
 assert.equal(previewResponse.status(),200);
 await admin.waitForFunction(n=>document.querySelector('.ab-summary-total dd')?.textContent===String(n),estimated.unique);
 assert.equal(estimated.unique,fromCards);
 // Let B commit successfully but drop the HTTP response before it reaches the page.
 await shopping(b);
 const lostLabel=label+' receipt';
 let lostOp;
 await b.route(url,async intercepted=>{
   const req=intercepted.request();
   if(req.method()==='POST' && req.postDataJSON()?.action==='manual_submit' && !lostOp) {
     lostOp=identity(req.postDataJSON().operationId);
     const committed=await intercepted.fetch();
     assert.equal((await committed.json()).state,'applied');
     return intercepted.abort('failed');
   }
   return intercepted.continue();
 });
 const recovered=b.waitForResponse(r=>r.url()===url && r.request().method()==='POST' && r.request().postDataJSON().action==='manual_status');
 await b.getByRole('textbox',{name:'Add an item'}).fill(lostLabel);
 await b.getByRole('button',{name:'Add item',exact:true}).click();
 const recovery=await (await recovered).json();assert.equal(recovery.state,'applied');
 await b.getByRole('button',{name:'Edit '+lostLabel,exact:true}).waitFor();
 assert.equal(sql(`select count(*) from hi.list_delta where batch_id='${lostOp}' and customer_id=9017`),'1');
 const result={time:new Date().toISOString(),sn,rows,lostResponse:{operation:lostOp,recovered:recovery.state,changes:1},otherSessionStatus:stranger.status(),changedBytesHTTP:mismatch.status(),staleHTTP:stale.status,brandRead:{value:hit.value,cards:hit.cards,engineeringCardMatched:true,freeTextListed:false,visibleMatchedMagnets:estimated.unique,snapshotId:estimated.snapshotId}};
 fs.writeFileSync(path.join(__dirname,'p0a-list-submit-result.json'),JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify(result));
}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
