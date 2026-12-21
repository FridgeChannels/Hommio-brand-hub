// Real local consumer and brand pages, isolated browser contexts, one fresh engineering card.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const { execFile, execFileSync } = require('node:child_process');
const { chromium } = require('playwright');
const run = promisify(execFile);
const root = __dirname;
const consumer = 'http://127.0.0.1:5173', brand = 'http://127.0.0.1:4180';
const card = 'DEMO-P0A-PURPOSE-Q' + Date.now().toString(36).toUpperCase();

async function evaluate(session) {
  const {stdout} = await run('python3', [path.join(root,'p0a-h08-worker.py'), card, session]);
  return JSON.parse(stdout);
}

(async () => {
  for (const f of ['p0a-purpose-set-fixture.sql','p0a-quikr-session-fixture.sql']) {
    execFileSync('/private/tmp/hommio-p0a-db',['-v','card_sn='+card], {input:fs.readFileSync(path.join(root,f))});
  }
  const browser = await chromium.launch({channel:'chrome'});
  try {
    async function page(origin) {
      const ctx = await browser.newContext({serviceWorkers:'block'});
      await ctx.route('**/*', r => new URL(r.request().url()).origin===origin ? r.continue() : r.abort());
      return ctx.newPage();
    }
    const [user,admin] = await Promise.all([page(consumer),page(brand)]);
    const login = JSON.parse(fs.readFileSync(path.join(require('./local-drill-result.json').runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
    await admin.goto(brand+'/login');
    await admin.locator('[type=email]').fill(login.email);
    await admin.locator('[type=password]').fill(login.password);
    await admin.locator('button[type=submit]').click();
    await admin.waitForURL(brand+'/brand/**');
    await user.goto(consumer+'/p/'+card+'/quikr');
    const results=[];
    async function turn(text,label) {
      const field = user.getByRole('textbox',{name:'Ask Quikr'});
      if (!await field.isVisible()) await user.getByRole('button',{name:'Type',exact:true}).click();
      await field.fill(text);
      const receipt = user.waitForResponse(r=>r.url().endsWith('/quikr?view=original') && r.request().method()==='POST');
      const reply = user.waitForResponse(r=>r.url().endsWith('/events') && r.request().method()==='POST' && r.request().postDataJSON().name==='quikr_turn_reply');
      await user.getByRole('button',{name:'Search',exact:true}).click();
      const [source,response] = await Promise.all([receipt,reply]);
      assert.equal(source.status(),200); assert.ok(response.ok());
      await admin.goto(brand+'/brand/analytics/card-evidence?sn='+card+'&view=quikr');
      await admin.locator('[data-quikr-need]').getByText(label,{exact:true}).first().waitFor({timeout:20000});
      const read = await admin.request.get(brand+'/api/admin/intelligence/evidence?channel=dtc&view=quikr&cardSn='+card);
      assert.equal(read.status(),200);
      const [session] = (await read.json()).sessions;
      const batch = JSON.parse((await run('python3',[path.join(root,'p0a-h08-worker.py'),'--drain'])).stdout);
      const match=await evaluate(session.sessionRef);
      if (match.trace) {
        execFileSync('/private/tmp/hommio-p0a-db',['-v','card='+card,'-v','session='+session.sessionRef,'-v','trace='+match.trace],
          {input:fs.readFileSync(path.join(root,'p0a-h08-live-check.sql'))});
        assert.ok(batch.some(r=>r.trace===match.trace));
        assert.equal((await evaluate(session.sessionRef)).trace,match.trace);
      }
      results.push({receipt:(await source.json()).receiptId,turn:source.request().postDataJSON().turn,
        reply:response.request().postDataJSON().id,brandRead:label,session:session.sessionRef,...match});
      return match;
    }
    let match=await turn('How should I prepare the vanilla oat bites?','Needs usage guidance');
    assert.equal(match.status,'shadow_catalog_match');
    assert.deepEqual(match.titles,['Vanilla overnight oats']);
    assert.deepEqual(match.applicableContent,[]);
    match=await turn('I want to buy the vanilla oat bites again.','Wants to buy again');
    assert.equal(match.titles[0],'Vanilla Oat Bites');
    match=await turn('I no longer want to reorder it.','Request closed');
    assert.equal(match.status,'no_current_authorized_need');
    assert.equal((await evaluate('00000000-0000-4000-8000-000000000000')).status,'no_current_authorized_need');
    fs.writeFileSync(path.join(root,'p0a-h08-browser.json'),JSON.stringify({testedAt:new Date().toISOString(),card,results},null,2)+'\n');
    console.log(card,results.map(r=>r.status).join(', '));
  } finally { await browser.close(); }
})().catch(error=>{console.error(card,error.message);process.exitCode=1;});
