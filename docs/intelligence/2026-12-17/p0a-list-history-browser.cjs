const {chromium}=require('playwright'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'),{randomUUID}=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const hub='http://127.0.0.1:4180',consumer='http://127.0.0.1:5173',sn='DEMO-P0A-QA',shop='hommio-p0a-demo.myshopify.com';
const vanilla='90170000-0000-4000-8000-000000000001',cocoa='90170000-0000-4000-8000-000000000002';
const cook=q=>execFileSync('/private/tmp/hommio-p0a-db',['-c',q],{encoding:'utf8'}).trim();
const now=()=>cook("select to_char(clock_timestamp() at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"')");
const job=process.env.HOMMIO_LOCAL_CHECKPOINT || randomUUID(),key='qa vanilla sample '+job.slice(0,8),typed=key.replace('vanilla sample','VANILLA   SAMPLE');
const query=p=>'?'+new URLSearchParams({shop,product:p});
const target=p=>hub+'/brand/analytics/list-demand'+query(p),api=p=>hub+'/api/admin/intelligence/list-demand'+query(p);
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});try{
 const owner=await browser.newContext(),buyer=await browser.newContext();
 for(const ctx of [owner,buyer]){ctx.setDefaultTimeout(8000);await ctx.route('**/*',r=>[hub,consumer].includes(new URL(r.request().url()).origin)?r.continue():r.abort());}
 const page=await owner.newPage(),card=await buyer.newPage(),creds=JSON.parse(fs.readFileSync(path.join(require('./local-drill-result.json').runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
 await page.goto(hub+'/login');await page.locator('input[type=email]').fill(creds.email);await page.locator('input[type=password]').fill(creds.password);
 await page.locator('button[type=submit]').click();await page.waitForURL(hub+'/brand/**');
 const results=[],actions=[];
 async function frame(step,time,expected){
  await page.goto(target(vanilla));const form=page.locator('#demand-history');
  await form.locator('[name=cardSn]').fill(sn);await form.locator('[name=asOf]').fill(time);
  const read=page.waitForResponse(r=>r.url().includes('cardSn=')&&r.url().includes('/intelligence/list-demand'));
  await form.getByRole('button').click();const response=await read;assert.equal(response.status(),200);
  const v=await response.json();const visible='Confirmed product items: '+(v.productItems??'Unknown');
  await page.locator('#demand-history-result').filter({hasText:visible}).waitFor();
  for(const [field,val] of Object.entries(expected))assert.equal(v[field],val,step+'/'+field+' '+JSON.stringify(v));
  results.push({step,time,...v});return v;
 }
 async function review(p,state){
  await page.goto(target(p));await page.locator('#demand-review').waitFor();
  const saved=page.waitForResponse(r=>r.request().method()==='POST'&&r.url()===api(p));
  if(state==='approved'){
   await page.getByLabel('List name',{exact:true}).fill(key);await page.getByRole('button',{name:'Approve name'}).click();
  }else await page.locator('li').filter({hasText:key}).getByRole('button',{name:'Withdraw'}).click();
  assert.equal((await saved).status(),200);await page.getByText('Review saved.',{exact:true}).waitFor();
 }
 async function action(execute){
  const req=card.waitForResponse(r=>r.url()===consumer+'/api/consumer/cards/'+sn+'/shopping'&&r.request().method()==='POST');
  await execute();const reply=await req,body=await reply.json();assert.equal(reply.status(),200);assert.equal(body.captured,true);
  const op=reply.request().postDataJSON().operationId;assert.match(op,/^[0-9a-f-]{36}$/);
  const record=JSON.parse(cook("select row_to_json(v) from (select item_id,receipt_id,card_sequence,action,after_open,encode(after_label_key_v1,'hex') as name_key from hi.list_delta where customer_id=9017 and sn='DEMO-P0A-QA' and batch_id='"+op+"') v"));
  const horizon=Date.now()+20000;let current;
  do{const at=now();const r=await owner.request.get(api(vanilla)+'&'+new URLSearchParams({cardSn:sn,asOf:at}));current=await r.json();
    if(current.watermark===record.card_sequence)break;
    await page.waitForTimeout(300);
  }while(Date.now()<horizon);
  assert.equal(current.watermark,record.card_sequence,JSON.stringify(current));actions.push({operation:op,...record});return record;
 }
 assert.match(job,/^[0-9a-f-]{36}$/);
 const old=cook("select to_char(f.available_at at time zone 'UTC','YYYY-MM-DD\"T\"HH24:MI:SS.US\"Z\"') from hi.feature f join hi.subject s on (s.customer_id,s.channel,s.scope_id,s.id)=(f.customer_id,f.channel,f.scope_id,f.subject_id) where f.customer_id=9017 and s.sn='DEMO-P0A-QA' and f.watermark=96");await frame('before new checkpoint',old,{coverage:'partial',productItems:null});
 for(const [step,state] of [['prepare','prepared'],['reserve','reserved'],['fill','complete']]){
  const status=JSON.parse(cook("select hi.list_checkpoint(9017,'DEMO-P0A-QA','"+job+"','"+step+"')"));
  assert.ok(status.state===state || (process.env.HOMMIO_LOCAL_CHECKPOINT && status.state==='complete'));assert.ok(!('label_keys_v1' in status));
 }
 const refresh=JSON.parse(cook("select hi.refresh_list_count(customer_id,scope_id,id) from hi.subject s where customer_id=9017 and sn='DEMO-P0A-QA' and (hi.list_analysis_permission(s)).id is not null"));
 assert.equal(refresh.state,'published');const base=await frame('new verified baseline',now(),{coverage:'published',missingNameKeys:0});
 const n=base.productItems;assert.equal(n,1);
 await review(vanilla,'approved');
 await card.goto(consumer+'/p/'+sn+'/shopping');
 const x=await action(async()=>{await card.getByRole('textbox',{name:'Add an item'}).fill(typed);await card.getByRole('button',{name:'Add item',exact:true}).click();});
 const digest=require('node:crypto').createHash('sha256').update(key).digest('hex');assert.equal(x.name_key,digest);
 const distinctAt=now();await frame('different spelling',distinctAt,{productItems:n+1,ambiguousItems:0});
 await review(cocoa,'approved');const ambiguousAt=now();await frame('two approved products',ambiguousAt,{productItems:n,ambiguousItems:1});
 await review(cocoa,'rejected');await frame('competing approval withdrawn',now(),{productItems:n+1,ambiguousItems:0});
 const row=card.locator('#shopping-item-'+x.item_id);
 const checked=await action(()=>row.getByRole('checkbox').click());assert.equal(checked.name_key,digest);
 await frame('checked',now(),{productItems:n,ambiguousItems:0});
 await frame('replay while both approvals held',ambiguousAt,{productItems:n,ambiguousItems:1});
 await frame('replay before competing approval',distinctAt,{productItems:n+1,ambiguousItems:0});
 await frame('old coverage retained',old,{coverage:'partial',productItems:null});
 await review(vanilla,'rejected');
 fs.writeFileSync(path.join(__dirname,'p0a-list-history-browser.json'),JSON.stringify({job,actions,results},null,2)+'\n');
 console.log(results.map(r=>[r.step,r.watermark,r.productItems,r.ambiguousItems]));
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message);process.exitCode=1});
