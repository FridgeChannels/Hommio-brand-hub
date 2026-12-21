const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync}=require('node:child_process'),{randomUUID}=require('node:crypto');
const hub='http://127.0.0.1:4180',base='http://127.0.0.1:5173',sn='DEMO-P0A-QA';
const shop='hommio-p0a-demo.myshopify.com',product='90170000-0000-4000-8000-000000000001';
const params=new URLSearchParams({shop,product}),url=hub+'/api/admin/intelligence/list-demand?'+params;
const target=hub+'/brand/analytics/list-demand?'+params, pageUrl=base+'/p/'+sn+'/shopping';
const input=base+'/api/consumer/cards/'+sn+'/shopping';
const db=q=>execFileSync('/private/tmp/hommio-p0a-db',['-c',q],{encoding:'utf8'}).trim();
const alias='Vanilla oat bites single pack',ingredient='Vanilla oat bite crumbs';
(async()=>{
 const browser=await chromium.launch({channel:'chrome'});try{
 const [owner,A,B]=await Promise.all([browser.newContext(),browser.newContext(),browser.newContext()]);
 for(const ctx of [owner,A,B]) await ctx.route('**/*',r=>[hub,base].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
 for(const ctx of [owner,A,B]) ctx.setDefaultTimeout(8000);
 const [admin,a,b]=await Promise.all([owner.newPage(),A.newPage(),B.newPage()]);
 const runtime=JSON.parse(fs.readFileSync(path.join(__dirname,'local-drill-result.json'))).runtime;
 const creds=JSON.parse(fs.readFileSync(path.join(runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
 await admin.goto(hub+'/login');await admin.locator('input[type=email]').fill(creds.email);
 await admin.locator('input[type=password]').fill(creds.password);await admin.locator('button[type=submit]').click();await admin.waitForURL(hub+'/brand/**');
 await admin.goto(target);await admin.getByRole('heading',{name:'Vanilla Oat Bites'}).waitFor();
 const updates=[],changes=[];
 async function action(page,act){
   const pending=page.waitForResponse(r=>r.url()===input && r.request().method()==='POST');await act();
   const r=await pending,v=await r.json();assert.equal(r.status(),200);assert.equal(v.state,'applied');assert.equal(v.captured,true);
   const batch=r.request().postDataJSON().operationId;assert.match(batch,/^[0-9a-f-]{36}$/);
   const item=JSON.parse(db(`select row_to_json(x) from (select item_id,card_sequence,receipt_id,after_open from hi.list_delta where customer_id=9017 and sn='DEMO-P0A-QA' and batch_id='${batch}') x`));
   changes.push({...item,batch});return item.item_id;
 }
 async function open(page){await page.goto(pageUrl);await page.getByRole('textbox',{name:'Add an item'}).waitFor();}
 async function add(page,name){return action(page,async()=>{await page.getByRole('textbox',{name:'Add an item'}).fill(name);
  await page.getByRole('button',{name:'Add item',exact:true}).click();});}
 async function approve(label,relation){
  await admin.getByLabel('List name',{exact:true}).fill(label);await admin.locator('select[name=relation]').selectOption(relation);
  const req=admin.waitForResponse(r=>r.url()===url && r.request().method()==='POST');
  await admin.getByRole('button',{name:'Approve name'}).click();const r=await req;assert.equal(r.status(),200);
  await admin.getByText('Review saved.',{exact:true}).waitFor();return (await (await owner.request.get(url)).json()).reviews.find(r=>r.label===label && r.relation===relation);
 }
 async function check(step,cards,items,needs){
  let data;const end=Date.now()+18000;
  do{data=await (await owner.request.get(url)).json();
   if(data.verifiedCards===1 && data.waitingCards===0 && data.productCards===cards && data.productItems===items && data.ingredientCards===needs)break;
   await admin.waitForTimeout(350);
  }while(Date.now()<end);
  assert.equal(data.verifiedCards,1);assert.deepEqual([data.productCards,data.productItems,data.ingredientCards],[cards,items,needs],step+': '+JSON.stringify(data));
  const read=admin.waitForResponse(r=>r.url()===url && r.request().method()==='GET');
  await admin.getByRole('button',{name:'Refresh counts'}).click();await read;
  for(const [key,value] of [['productCards',cards],['productItems',items],['ingredientCards',needs]]){
   await admin.locator('[data-count='+key+']').filter({hasText:new RegExp('^'+(value??'Unknown')+'$')}).waitFor();
  }
  console.log(step,cards,items,needs);
  updates.push({step,productCards:cards,productItems:items,ingredientCards:needs,unresolvedCards:data.unresolvedCards});
 }
 const first=await (await owner.request.get(url)).json();
 // Resume only the one already verified first action if an interrupted browser run left it open.
 const prior=JSON.parse(db("select coalesce(jsonb_agg(to_jsonb(q)),'[]') from (select i.id as item_id,d.batch_id as batch,d.receipt_id,d.card_sequence,d.after_open from public.hommio_list_item i join hi.list_delta d on d.item_id=i.id and d.row_revision=i.revision where i.customer_id=9017 and i.sn='DEMO-P0A-QA' and i.label='Vanilla oat bites single pack' and not i.purchased and i.revision=1) q"));
 let x;
 if(prior.length===1 && first.reviews.some(r=>r.label===alias && r.revision<=2)){
   changes.push(prior[0]);x=prior[0].item_id;
   if(first.reviews.some(r=>r.label===alias && r.state==='approved')) {
   await admin.locator('li').filter({hasText:alias}).getByRole('button',{name:'Withdraw'}).click();
   await admin.getByText('Review saved.',{exact:true}).waitFor();
   }
 }else{
   assert.ok(!first.reviews.some(r=>r.state==='approved' && [alias,ingredient].includes(r.label)),'This drill requires the initial or interrupted fixture');
   await open(a);x=await add(a,alias);
 }
 await check('name has no approval',null,null,null);
 const productReview=await approve(alias,'product_name');await check('brand approved product name',1,1,null);
 await open(b);const seed='Shopping note '+randomUUID().slice(0,7),y=await add(b,seed);
 await action(b,async()=>{await b.locator('#shopping-item-'+y).getByRole('button',{name:'Edit '+seed,exact:true}).click();
  const field=b.getByRole('textbox',{name:'Item text'});await field.fill(alias);await field.press('Enter');});
 await check('two open lines on one card',1,2,null);
 await open(a);await add(a,ingredient);const ingredientReview=await approve(ingredient,'ingredient_need');
 await check('separate ingredient need',1,2,1);
 const withdrawn=admin.waitForResponse(r=>r.url()===url && r.request().method()==='POST');
 await admin.locator('li').filter({hasText:alias}).getByRole('button',{name:'Withdraw'}).click();assert.equal((await withdrawn).status(),200);
 await check('approval withdrawn',null,null,1);
 await approve(alias,'product_name');await check('approval restored',1,2,1);
 await open(a);await action(a,()=>a.locator('#shopping-item-'+x).getByRole('checkbox').click());await check('one checked',1,1,1);
 await open(b);await action(b,()=>b.locator('#shopping-item-'+y).getByRole('checkbox').click());await check('both checked',0,0,1);
 await open(a);await a.getByRole('button',{name:/Purchased \(/}).click();
 await action(a,()=>a.locator('#shopping-item-'+x).getByRole('checkbox').click());await check('one reopened',1,1,1);
 assert.notEqual(x,y);assert.equal(new Set(changes.map(c=>c.receipt_id)).size,changes.length);
 fs.writeFileSync(path.join(__dirname,'p0a-list-product-browser.json'),JSON.stringify({at:new Date().toISOString(),sn,product,shop,productReview,ingredientReview,updates,changes},null,2)+'\n');
 console.log(updates.map(s=>[s.step,s.productCards,s.productItems,s.ingredientCards]));
 }finally{await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1});
