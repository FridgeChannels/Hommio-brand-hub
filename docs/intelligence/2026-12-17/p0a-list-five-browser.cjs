const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const base = 'http://127.0.0.1:5173', hub = 'http://127.0.0.1:4180', card = 'DEMO-P0A-QA';
const pageUrl = base + '/p/' + card + '/shopping';
const api = base + '/api/consumer/cards/' + card + '/shopping';
const query = q => execFileSync('/private/tmp/hommio-p0a-db', ['-c', q], {encoding:'utf8'}).trim();
const count = () => Number(query("select count(*) from public.hommio_list_item where customer_id=9017 and sn='DEMO-P0A-QA' and not purchased and label='Cold Brew'"));
async function open(page) {
  await page.goto(pageUrl);
  await page.getByRole('textbox', {name:'Add an item'}).waitFor();
}
async function operate(page, action) {
  const response = page.waitForResponse(r => r.url() === api && r.request().method() === 'POST');
  await action();
  const result = await response;
  assert.equal(result.status(), 200);
  const v = await result.json();
  assert.equal(v.state, 'applied');
  assert.equal(v.captured, true);
  const op = result.request().postDataJSON().operationId;
  assert.match(op, /^[a-f0-9-]{36}$/);
  return JSON.parse(query(`select row_to_json(q) from (select item_id, operation_id, batch_id, card_sequence, row_revision, action, receipt_id, receipt_kind
    from hi.list_delta where customer_id=9017 and sn='DEMO-P0A-QA' and batch_id='${op}') q`));
}
const add = (page, name) => operate(page, async () => {
  await page.getByRole('textbox', {name:'Add an item'}).fill(name);
  await page.getByRole('button', {name:'Add item', exact:true}).click();
});
(async () => {
  const withCatalog = process.argv.includes('--with-catalog');
  const browser = await chromium.launch({channel:'chrome'});
  try {
    const [A,B,owner] = await Promise.all([browser.newContext(),browser.newContext(),browser.newContext()]);
    for (const ctx of [A,B,owner]) await ctx.route('**/*', r => [base,hub].includes(new URL(r.request().url()).origin) ? r.continue() : r.abort());
    const [a,b,o] = await Promise.all([A.newPage(),B.newPage(),owner.newPage()]);
    const runtime = JSON.parse(fs.readFileSync(path.join(__dirname,'local-drill-result.json'))).runtime;
    const creds = JSON.parse(fs.readFileSync(path.join(runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
    await o.goto(hub+'/login?redirectedFrom=/brand/analytics');
    await o.locator('input[type=email]').fill(creds.email);
    await o.locator('input[type=password]').fill(creds.password);
    await o.locator('button[type=submit]').click();
    await o.waitForURL(hub+'/brand/analytics');
    await open(a);
    if (withCatalog && count() === 1) {
      // Retire only the row created by the prior run, through the shopper's UI, leaving its full history.
      const latest = path.join(__dirname,'p0a-list-five-catalog-result.json');
      const previous = JSON.parse(fs.readFileSync(fs.existsSync(latest) ? latest : path.join(__dirname,'p0a-list-five-result.json')));
      const rowId = previous.steps[0].item_id;
      assert.match(rowId,/^[a-f0-9-]{36}$/);
      const row = a.locator('#shopping-item-'+rowId);
      await operate(a,async()=>{
        await row.getByRole('button',{name:'Edit Cold Brew',exact:true}).click();
        const text = a.getByRole('textbox',{name:'Item text'});
        await text.fill('Previous drill '+rowId.slice(0,8)); await text.press('Enter');
      });
    }
    assert.equal(count(),0,'A clean Cold Brew starting state is required');
    const seedName = 'Note paper ' + randomUUID().slice(0,8);
    const y = (await add(a, seedName)).item_id;
    const batch = randomUUID();
    for (const [step, state] of [['prepare','prepared'],['reserve','reserved'],['fill','complete']]) {
      const snap = JSON.parse(query(`begin; set local statement_timeout='200ms'; select hi.list_checkpoint(9017,'DEMO-P0A-QA','${batch}','${step}'); commit;`));
      assert.equal(snap.state, state);
    }
    const steps = [];
    async function record(d, expected) {
      const active = count();
      assert.equal(active, expected);
      // Read the registered brand endpoint independently. A missing option has no numeric value.
      const res = await owner.request.get(hub+'/api/admin/campaigns/audience?view=live&source=sn&channel=dtc');
      assert.equal(res.status(), 200);
      const field = (await res.json()).find(f => f.key === 'shopping_list_interest');
      assert.ok(field);
      const option = field.options.find(x => String(x.value).toLowerCase() === 'item:cold brew');
      if (withCatalog) assert.equal(option?.cards,Number(expected>0));
      steps.push({...d,openRows:active,brandMatchedCards:option?.cards ?? null});
    }
    const newItem = await add(a, 'Cold Brew');
    const x = newItem.item_id;
    assert.notEqual(x,y);
    await record(newItem, 1);
    await open(b);
    const row = (p,id) => p.locator('#shopping-item-'+id);
    await record(await operate(b, async () => {
      await row(b,y).getByRole('button',{name:'Edit '+seedName,exact:true}).click();
      const text = b.getByRole('textbox',{name:'Item text'});
      await text.fill('Cold Brew'); await text.press('Enter');
    }),2);
    await open(a);
    await record(await operate(a,()=>row(a,x).getByRole('checkbox').click()),1);
    await open(b);
    await record(await operate(b,async()=>{
      await row(b,y).getByRole('button',{name:'Edit Cold Brew',exact:true}).click();
      await b.getByRole('button',{name:'Delete item'}).click();
    }),0);
    await open(a); await a.getByRole('button',{name:/Purchased \(/}).click();
    await record(await operate(a,()=>row(a,x).getByRole('checkbox').click()),1);
    assert.deepEqual(steps.map(d=>d.item_id),[x,y,x,y,x]);
    assert.equal(new Set(steps.map(d=>d.receipt_id)).size, 5);
    const result = {date:new Date().toISOString(),card,checkpointJob:batch,steps};
    fs.writeFileSync(path.join(__dirname,withCatalog?'p0a-list-five-catalog-result.json':'p0a-list-five-result.json'),JSON.stringify(result,null,2)+'\n');
    console.log(JSON.stringify(steps.map(d=>[d.card_sequence,d.openRows,d.brandMatchedCards])));
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1});
