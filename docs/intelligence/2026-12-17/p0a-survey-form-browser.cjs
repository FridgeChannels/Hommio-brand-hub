const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {chromium} = require('playwright');
const declared = process.argv.includes('--declared');
const card = declared ? 'DEMO-P0A-DECLARED' : 'DEMO-P0A-SURVEY', ui = 'http://127.0.0.1:5173', hub = 'http://127.0.0.1:4180';
const api = ui + '/api/consumer/cards/' + card + '/earn-surveys';
const db = sql => execFileSync('/private/tmp/hommio-p0a-db',['-c',sql],{encoding:'utf8'}).trim();
const runtime = require('./local-drill-result.json').runtime;
const creds = JSON.parse(fs.readFileSync(path.join(runtime,'stack-runtime/manual-card/demo-p0a-login.json')));
(async()=>{
 const browser = await chromium.launch({channel:'chrome'});
 try {
  const ctx = await browser.newContext({serviceWorkers:'block'});
  await ctx.route('**/*',r=>[hub,ui].includes(new URL(r.request().url()).origin)?r.continue():r.abort());
  const page = await ctx.newPage(), brand = await ctx.newPage();
  await brand.goto(hub+'/login');await brand.locator('[type=email]').fill(creds.email);
  await brand.locator('[type=password]').fill(creds.password);await brand.locator('button[type=submit]').click();
  await brand.waitForURL(hub+'/brand/**');
  async function countCards(){
   await brand.goto(hub+'/brand/resources/surveys');
   const row = brand.getByRole('row').filter({hasText:'Pick a pantry flavor'});
   await row.waitFor();const header = await brand.getByRole('columnheader').allTextContents();
   const col = header.findIndex(h=>h.includes('Magnets with survey submissions'));assert.ok(col>=0,header);
   const n=Number((await row.getByRole('cell').nth(col).innerText()).trim());assert.ok(Number.isInteger(n));return n;
  }
  const before=await countCards();
  await page.goto(ui+'/p/'+card+'/coupons?tab=earn');
  await page.getByRole('button',{name:/Get coupon.*Pantry 10% voucher/}).click();
  await page.getByRole('button',{name:/Pick a pantry flavor/}).click();
  const prompt=await page.locator('#earn-survey-question').innerText();
  const radios=await page.getByRole('radio').evaluateAll(nodes=>nodes.map(n=>n.value));
  await page.getByLabel('Vanilla',{exact:true}).check();
  const wait=page.waitForResponse(r=>r.url().startsWith(api+'/')&&r.request().method()==='POST');
  await page.getByRole('button',{name:'Submit answers'}).click();
  const response=await wait;assert.equal(response.status(),200);
  const posted=response.request().postDataJSON(), awarded=await response.json();
  assert.match(posted.formVersion,/^[0-9a-f]{64}$/);
  assert.match(posted.operationId,/^[0-9a-f-]{36}$/);
  await page.getByText(/Survey submitted/).first().waitFor();
  const repeated=await ctx.request.post(response.url(),{data:posted});
  assert.equal(repeated.status(),200);assert.deepEqual(await repeated.json(),awarded);
  const rows=JSON.parse(db(`select jsonb_agg(jsonb_build_object('event',e.id,'response',r.id,'submission',r.submission_id,'version',b.form_version,
     'revision',b.survey_revision,'prompt',f.questions->0->>'prompt','options',f.questions->0->'options','answer',r.answer)) from
     public.hommio_event e join hi.survey_submission_form b on (b.customer_id,b.channel,b.event_id)=(e.customer_id,e.channel,e.id)
     join hi.survey_form_version f on (f.customer_id,f.channel,f.survey_id,f.form_version)=(b.customer_id,b.channel,b.survey_id,b.form_version)
     join public.hommio_survey_response r on (r.sn,r.survey_id,r.submission_id)=(e.sn,b.survey_id,b.submission_id)
     where e.customer_id=9017 and e.channel='dtc' and e.sn='${card}' and e.properties->>'operation_id'='${posted.operationId}'`));
  assert.equal(rows.length,1);assert.equal(rows[0].prompt,prompt);assert.deepEqual(rows[0].options,radios);
  assert.equal(rows[0].version,posted.formVersion);assert.equal(rows[0].answer,'Vanilla');
  const after=await countCards();assert.equal(after,before+1);
  const result={at:new Date().toISOString(),card,operation:posted.operationId,receipt:awarded,brandCardCount:{before,after},rows};
  fs.writeFileSync(path.join(__dirname,declared?'p0a-survey-declared-result.json':'p0a-survey-form-result.json'),JSON.stringify(result,null,2)+'\n');console.log(result);
 } finally {await browser.close();}
})().catch(e=>{console.error(e.message);process.exitCode=1});
