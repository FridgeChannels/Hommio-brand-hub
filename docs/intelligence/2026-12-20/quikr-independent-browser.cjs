const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {chromium} = require('playwright');
const ui = 'http://127.0.0.1:5173', hub = 'http://127.0.0.1:4180';
const sn = 'DEMO-P0A-PURPOSE-Q'+Date.now().toString(36).toUpperCase();
const previous = path.resolve(__dirname,'../2026-12-17');
const db = '/private/tmp/hommio-p0a-db';
const sql = q => execFileSync(db,['-c',q],{encoding:'utf8'}).trim();
(async()=>{
  for (const file of ['p0a-purpose-set-fixture.sql','p0a-quikr-session-fixture.sql'])
    execFileSync(db,['-v','card_sn='+sn],{input:fs.readFileSync(path.join(previous,file))});
  const browser = await chromium.launch({channel:'chrome'});
  try {
    async function localPage(origin){
      const page=await browser.newPage({serviceWorkers:'block'});
      await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
      return page;
    }
    const page=await localPage(ui), brand=await localPage(hub);
    const {runtime}=require(path.join(previous,'local-drill-result.json'));
    const login=JSON.parse(fs.readFileSync(path.join(runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
    await brand.goto(hub+'/login');
    await brand.locator('[type=email]').fill(login.email);await brand.locator('[type=password]').fill(login.password);
    await brand.locator('button[type=submit]').click(); await brand.waitForURL(hub+'/brand/**');
    await page.goto(ui+'/p/'+sn+'/quikr');
    await page.getByText('This test card saves submitted questions',{exact:false}).waitFor();
    let guides=0,models=0;
    page.on('request',req=>{if(req.method()==='POST'){const u=new URL(req.url());if(u.pathname.endsWith('/quikr')&&!u.search)guides++;if(u.pathname.endsWith('/intent'))models++}});
    for(const [words,intent,label] of [['Find my coupons.','view_wallet','Wants to view coupons'],['有没有香草口味？','check_flavor_availability','Checking flavor availability'],['Flibbertigibbet?',null,'Current need unknown']]){
      const field=page.getByRole('textbox',{name:'Ask Quikr'});
      if(!await field.isVisible())await page.getByRole('button',{name:'Type',exact:true}).click();
      const original=page.waitForResponse(r=>r.request().method()==='POST' && r.url().endsWith('view=original'));
      const reply=page.waitForResponse(r=>r.request().method()==='POST' && r.url().endsWith('/events') && r.request().postDataJSON()?.name==='quikr_turn_reply');
      const before=[guides,models];await field.fill(words);await page.getByRole('button',{name:'Search',exact:true}).click();
      const [raw,shown]=await Promise.all([original,reply]);assert.equal(raw.status(),200);assert.equal(shown.status(),200);
      const sent=raw.request().postDataJSON(),result=await raw.json(),action=shown.request().postDataJSON().properties;
      assert.ok(sent.handle);assert.equal(action.turn_id,sent.turn);assert.match(result.receiptId,/^[0-9a-f-]{36}$/);
      const replay=await page.request.post(raw.url(),{data:sent});assert.equal((await replay.json()).receiptId,result.receiptId);
      if(intent==='view_wallet')assert.equal(guides,before[0]);
      if(intent==='check_flavor_availability'){assert.equal(action.action,'language_notice');assert.deepEqual([guides,models],before);}
      const query="select jsonb_build_object('id',i.id,'state',i.state,'intent',i.payload->>'intent','version',v.version) from hi.interpretation i join hi.run v on (v.customer_id,v.channel,v.scope_id,v.id)=(i.customer_id,i.channel,i.scope_id,i.run_id) where i.customer_id=9017 and i.receipt_id='"+result.receiptId+"'";
      let row='';for(let n=0;n<25 && !row;n++){row=sql(query);if(!row)await page.waitForTimeout(600);}
      assert.ok(row,'missing independent interpretation');const own=JSON.parse(row);
      assert.equal(own.intent,intent);assert.equal(own.state,intent?'resolved':'unknown');assert.equal(own.version,'2');
      await brand.goto(hub+'/brand/analytics/card-evidence?sn='+sn+'&view=quikr');await brand.locator('[data-quikr-need]').getByText(label,{exact:true}).waitFor();
      console.log(JSON.stringify({sn,turn:sent.turn,receipt:result.receiptId,display:action.action,handler:action.handler,own,brandLabel:label}));
    }
  }finally{await browser.close();}
})().catch(e=>{console.error(e.stack);process.exitCode=1});
