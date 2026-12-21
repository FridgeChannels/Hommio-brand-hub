const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {chromium} = require('playwright');
const origin = 'http://127.0.0.1:5173';
const sql = q => execFileSync('/private/tmp/hommio-p0a-db',['-c',q],{encoding:'utf8'}).trim();
const checkedUuid = id => {assert.match(id,/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);return id;};
(async()=>{
  const browser=await chromium.launch({channel:'chrome'});
  try {
    const page=await browser.newPage({serviceWorkers:'block'});
    await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    let guide=0,interpreter=0;
    page.on('request',r=>{
      if(r.method()!=='POST')return;
      const url=new URL(r.url());
      if(url.pathname.endsWith('/quikr/intent'))interpreter++;
      if(url.pathname.endsWith('/quikr') && !url.search)guide++;
    });
    async function ask(words){
      const field=page.getByRole('textbox',{name:'Ask Quikr'});
      if(!await field.isVisible())await page.getByRole('button',{name:'Type',exact:true}).click();
      await field.fill(words);await page.getByRole('button',{name:'Search',exact:true}).click();
    }
    await page.goto(origin+'/p/DEMO-P0A-COMMERCE/quikr');
    for(const [words,expected,expectedCalls] of [['Find my coupons.','product_context',0],["What are your opening hours?",'hommio_guide',1]]){
      const before=guide;
      const done=page.waitForResponse(r=>r.request().method()==='POST' && r.url().endsWith('/observation') && r.request().postDataJSON().name==='quikr_reply');
      await ask(words);const response=await done;assert.equal(response.status(),200);
      const event=response.request().postDataJSON();
      const id=checkedUuid(event.id),turn=checkedUuid(event.properties.turn);
      assert.equal(sql("select properties->>'handler' from hi.fact where customer_id=9017 and action_id='"+id+"'"),expected);
      assert.equal(guide-before,expectedCalls);
      await page.waitForFunction(()=>!document.querySelector('.quikr-round[type=submit]:disabled'));
      console.log(JSON.stringify({turn,id,handler:expected,detail:event.properties.intentDetail,guideCalls:guide-before}));
    }
    await page.goto(origin+'/p/DEMO-P0A-PURPOSE-QMXU5H9XT/quikr');
    await page.getByText('This test card saves submitted questions',{exact:false}).waitFor();
    const before={guide,interpreter};
    const saved=page.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('view=original'));
    await ask('有没有香草口味？');const raw=await saved;assert.equal(raw.status(),200);
    const receipt=checkedUuid((await raw.json()).receiptId);
    await page.getByText(/please.*english|english.*request/i).first().waitFor({timeout:3000});
    assert.deepEqual({guide,interpreter},before);
    assert.equal(sql("select count(*) from hi.utterance_source where receipt_id='"+receipt+"' and kind='text' and state='ready'"),'1');
    console.log(JSON.stringify({rejectedLanguageOriginal:receipt,guideCalls:0,interpreterCalls:0}));
  }finally{await browser.close();}
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
