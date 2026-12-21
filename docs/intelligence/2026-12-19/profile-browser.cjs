const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 const hub='http://127.0.0.1:4180',ui='http://127.0.0.1:5173',sn='DEMO-P0A-COMMERCE',sc='81196562-ac21-40b1-a328-ab0d48025405';
 const browser=await chromium.launch({channel:'chrome'});
 try{
   const consumer=await browser.newPage(),brand=await browser.newPage({viewport:{width:1366,height:768}});
   for(const [page,origin] of [[consumer,ui],[brand,hub]]) await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
   const creds=JSON.parse(fs.readFileSync(path.join(require('../2026-12-17/local-drill-result.json').runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
   await brand.goto(hub+'/login');await brand.locator('[type=email]').fill(creds.email);await brand.locator('[type=password]').fill(creds.password);
   await brand.locator('button[type=submit]').click();await brand.waitForURL(hub+'/brand/**');
   const receipt=consumer.waitForResponse(r=>r.url().endsWith('/observation')&&r.request().method()==='POST'&&r.request().postDataJSON().name==='surface_open');
   await consumer.goto(ui+'/p/'+sn);const response=await receipt;assert.equal(response.status(),200,JSON.stringify(response.request().postDataJSON()));
   const eventId=response.request().postDataJSON().id;
   assert.match(eventId,/^[0-9a-f-]{36}$/);
   const event={eventId,receiptId:require('node:child_process').execFileSync('/private/tmp/hommio-p0a-db',['-c',
     "select receipt_id from hi.fact where customer_id=9017 and source_code='consumer_observation' and action_id='"+eventId+"'"],{encoding:'utf8'}).trim()};
   assert.match(event.receiptId,/^[0-9a-f-]{36}$/);
   const base=hub+'/brand/analytics/profiles',card=base+'?'+new URLSearchParams({store:sc,kind:'card',ref:sn});
   const start=Date.now();await brand.goto(card,{waitUntil:'commit'});await brand.getByText('Event '+event.eventId,{exact:true}).waitFor();
   const coldMs=Date.now()-start;await brand.locator('[name=kind]').selectOption('person');await brand.locator('[name=ref]').fill('90170000-0000-4000-8000-000000008801');
   await brand.getByRole('button',{name:'Open profile'}).click();await brand.getByText(/74001705/).first().waitFor();
   assert.equal(await brand.getByText('Event '+event.eventId,{exact:true}).count(),0);
   await brand.locator('[name=kind]').selectOption('product');await brand.locator('[name=ref]').fill('90170000-0000-4000-8000-000000000001');
   const switched=Date.now();await brand.getByRole('button',{name:'Open profile'}).click();await brand.getByText(/00017.*Vanilla/).waitFor();const productSwitchMs=Date.now()-switched;
   await consumer.goto(ui+'/p/'+sn+'/quikr');
   const field=consumer.getByRole('textbox',{name:'Ask Quikr'});
   if(!await field.isVisible())await consumer.getByRole('button',{name:'Type',exact:true}).click();
   const posted=name=>consumer.waitForResponse(r=>r.url().endsWith('/observation')&&r.request().method()==='POST'&&r.request().postDataJSON().name===name);
   const turns=Promise.all([posted('quikr_input'),posted('quikr_reply')]);
   await field.fill('Find my coupons.');await consumer.getByRole('button',{name:'Search',exact:true}).click();
   const [input,reply]=(await turns).map(r=>{assert.equal(r.status(),200,JSON.stringify(r.request().postDataJSON()));return r.request().postDataJSON()});
   assert.equal(input.properties.turn,reply.properties.turn);assert.equal(input.properties.intent,'coupons');
   await brand.goto(card);await brand.getByText('Event '+reply.id,{exact:true}).waitFor();
   assert.match(await brand.getByText('Event '+input.id,{exact:true}).locator('..').textContent(),/intent coupons/);
   const edits=[];
   await consumer.goto(ui+'/p/'+sn+'/shopping');
   const label='P0A trial '+Date.now();
   await consumer.getByRole('textbox',{name:'Add an item'}).fill(label);
   const added=posted('list_edit');await consumer.getByRole('button',{name:'Add item',exact:true}).click();
   edits.push((await added).request().postDataJSON().id);
   await consumer.getByRole('button',{name:'Edit '+label,exact:true}).click();
   const removed=posted('list_edit');await consumer.getByRole('button',{name:'Delete item',exact:true}).click();
   edits.push((await removed).request().postDataJSON().id);
   await consumer.goto(ui+'/p/'+sn+'/community');
   const bookmark=consumer.getByRole('button',{name:'Save post: Pantry vanilla tips'});
   const wasSaved=await bookmark.getAttribute('aria-pressed')==='true';
   const bookmarks=[];
   for (const next of [!wasSaved,wasSaved]) {
     const done=posted(next?'bookmark_save':'bookmark_remove');await bookmark.click();const response=await done;
     assert.equal(response.status(),200,JSON.stringify(response.request().postDataJSON()));bookmarks.push(response.request().postDataJSON().id);
   }
   await brand.goto(card);for(const id of [...edits,...bookmarks])await brand.getByText('Event '+id,{exact:true}).waitFor();
   for(const [id,operation] of [[edits[0],'add'],[edits[1],'remove']]){
     assert.ok((await brand.getByText('Event '+id,{exact:true}).locator('..').textContent()).includes('operation '+operation));
   }
   const widths=[];
   for(const width of [1024,1440,1920,800]){
     await brand.setViewportSize({width,height:768});
     await brand.goto(card);await brand.getByText('Event '+event.eventId,{exact:true}).waitFor();
     const button=await brand.getByRole('button',{name:'Open profile'}).boundingBox();
     assert.ok(button && button.x>=0 && button.x+button.width<=width,'Profile submit outside viewport '+width);
     widths.push(width);
   }
   console.log(JSON.stringify({widths,event,edits,bookmarks,turn:input.properties.turn,input:input.id,reply:reply.id,branch:reply.properties.branch,card:sn,cardColdMs:coldMs,productSwitchMs,personOrder:'74001705',productSku:'00017'}));
 }finally{await browser.close();}
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
