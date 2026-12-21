/** Only for the registered card on the two isolated local services. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { chromium } from 'playwright';

const origin = 'http://127.0.0.1:5173';
const path = '/p/SHARED-LOCAL/quikr';
const api = '/api/consumer/cards/SHARED-LOCAL';
const saved = new URL('./quikr-turn-live-result.json', import.meta.url);
const scope = "customer_id=1 and channel='dtc' and sn='SHARED-LOCAL'";
const uuid = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
function read(select) {
  const output = execFileSync('docker',['--host','unix:///Users/markbai/.colima/h02t/docker.sock',
    'exec','-i','supabase_db_h02t-handson','psql','-XqAt','-v','ON_ERROR_STOP=1','-U','supabase_admin','-d','postgres'],
    {input:'BEGIN READ ONLY;\n'+select+';\nROLLBACK;\n',encoding:'utf8'}).trim();
  return JSON.parse(output);
}
function readId(ids,field) {
  assert.ok(ids.length && ids.every(id=>uuid.test(id)));
  assert.ok(['id::text',"properties->>'turn_id'"].includes(field));
  return read("select coalesce(jsonb_agg(to_jsonb(r) order by occurred_at,id),'[]') from (select id,name,occurred_at,properties from public.hommio_event where "+
    scope+" and "+field+" in ("+ids.map(id=>"'"+id+"'").join(',')+")) r");
}
const original = JSON.parse(fs.readFileSync(new URL('./quikr-trial-audit.json',import.meta.url))).cases;
const oldIds = original.map(row=>row.searchId);
const before = readId(oldIds,'id::text');
assert.equal(before.length,16);
for (const row of before) assert.deepEqual(Object.keys(row.properties).sort(),['outcome','query','result_ids']);
const browser = await chromium.launch({channel:'chrome'});
const ctx = await browser.newContext({serviceWorkers:'block'});
const report = {isolatedProject:'h02t-handson',sn:'SHARED-LOCAL',brand:1,channel:'dtc',started:new Date().toISOString(),turns:[]};
let dropId;
const requests=[];
try {
  await ctx.route('**/*',async route=>{
    const req=route.request(), u=new URL(req.url());
    if (u.origin!==origin) return route.abort();
    if (u.pathname===api+'/events' && req.method()==='POST') {
      const data=req.postDataJSON();
      if (data.properties?.turn_id) requests.push(data);
      // Commit one event to the real local API and drop its HTTP acknowledgement.
      if (!dropId && data.name==='quikr_turn_input') {
        dropId=data.id;
        const res=await route.fetch();
        assert.equal(res.status(),200);
        return route.abort('failed');
      }
    }
    return route.continue();
  });
  const page=await ctx.newPage();
  page.setDefaultTimeout(8000);
  await page.goto(origin+path);
  await page.getByRole('button',{name:'Type',exact:true}).click();
  async function ask(query,branch,action,rule,model) {
    const last=requests.length;
    await page.getByRole('textbox',{name:'Ask Quikr'}).fill(query);
    await page.getByRole('button',{name:'Search',exact:true}).click();
    const row=page.locator('.quikr-turn').last();
    await row.locator('.quikr-reply:not([role=status])').waitFor();
    const answer=await row.locator('.quikr-reply').innerText();
    await waitFor(()=>requests.slice(last).some(e=>e.name==='quikr_turn_reply'));
    const input=requests.slice(last).find(e=>e.name==='quikr_turn_input');
    assert.equal(input.properties.branch,branch);
    report.turns.push({id:input.properties.turn_id,query,expectedAction:action,rule,model,visibleAnswer:answer});
  }
  async function waitFor(fn) {
    for(let tries=0;tries<50;tries++) {
      if(fn()) return;
      await new Promise(r=>setTimeout(r,100));
    }
    assert.fail('Timed out waiting for correlated local events');
  }
  await ask('cancel my subscription','server_search','server_answer','destination_unavailable','not_configured');
  await ask('order','server_search','server_answer','clarify','not_needed');
  await ask('order','server_search','server_answer','clarify','not_needed');
  await ask('do you have vanilla flavor','server_search','server_answer');
  await ask('show me your products','server_search','empty_catalog','offer_destination','not_needed');
  await ask('show me products','client_shortcut','empty_catalog');
  await ask('my subscription','client_shortcut','destination_unavailable');
  await ask('my coupons','client_shortcut','offer_destination');
  const coupon=report.turns.at(-1);
  await page.getByRole('link',{name:'View my coupons'}).click();
  await page.waitForURL('**/p/SHARED-LOCAL/coupons');
  await page.goto(origin+path);
  const menu=page.getByRole('list',{name:'Suggested requests'});
  const button=menu.getByRole('button',{name:/product|find a bar/i}).first();
  const buttonLabel=await button.innerText();
  await button.click();
  await waitFor(()=>requests.some(e=>e.name==='quikr_turn_input' && e.properties.input==='button'));
  const direct=requests.find(e=>e.name==='quikr_turn_input' && e.properties.input==='button').properties.turn_id;
  const title=await page.locator('.card-quikr-results h2').innerText();
  assert.equal(title,buttonLabel.trim());
  const menuNotice = await page.getByText('This brand has not published any products for this card yet.',{exact:true}).innerText();
  report.turns.push({id:direct,buttonLabel,menuNotice,expectedAction:'empty_catalog'});
  // Exercise the normal voice-submit callback using a deterministic final transcript, without a microphone or third party.
  const voicePage=await ctx.newPage();
  await voicePage.addInitScript(()=>{
    let delivered=false;
    class Recognition {
      start() {
        if (delivered) return;
        delivered=true;
        this.onresult?.({results:[Object.assign([{transcript:'order'}],{isFinal:true})]});
      }
      stop() { this.onend?.(); }
      abort() {}
    }
    Object.defineProperty(window,'SpeechRecognition',{value:Recognition});
  });
  await voicePage.goto(origin+path);
  await voicePage.getByRole('button',{name:'Speak',exact:true}).click();
  await waitFor(()=>requests.some(e=>e.name==='quikr_turn_input' && e.properties.input==='voice'));
  const voiceId=requests.find(e=>e.name==='quikr_turn_input' && e.properties.input==='voice').properties.turn_id;
  const spokenAnswer=await voicePage.locator('.quikr-turn .quikr-reply:not([role=status])').innerText();
  await voicePage.getByRole('button',{name:'End voice conversation'}).click();
  report.turns.push({id:voiceId,query:'order',inputFixture:'injected final transcript; no microphone or ASR service',
    expectedAction:'server_answer',rule:'clarify',model:'not_needed',visibleAnswer:spokenAnswer});
  const ids=report.turns.map(t=>t.id);
  assert.equal(new Set(ids).size,ids.length);
  let rows;
  await waitFor(()=>{
    rows=readId(ids,"properties->>'turn_id'");
    return rows.filter(r=>r.name==='quikr_turn_reply').length===ids.length && rows.some(r=>r.name==='quikr_open');
  });
  for (const turn of report.turns) {
    turn.events=rows.filter(r=>r.properties.turn_id===turn.id);
    const named=name=>turn.events.filter(r=>r.name===name);
    assert.equal(named('quikr_turn_input').length,1);
    assert.equal(named('quikr_turn_reply').length,1);
    const input=named('quikr_turn_input')[0].properties;
    const reply=named('quikr_turn_reply')[0].properties;
    assert.equal(reply.action,turn.expectedAction);
    if(turn.visibleAnswer) assert.equal(reply.answer,turn.visibleAnswer);
    const server=input.branch==='server_search';
    assert.equal(named('quikr_search').length,server?1:0);
    if(server){
      const search=named('quikr_search')[0];
      assert.equal(reply.search_id,search.id);
      assert.equal(search.properties.intent_trace.used,'rules');
      if(turn.rule) assert.equal(search.properties.intent_trace.ruleAction,turn.rule);
      if(turn.model) assert.equal(search.properties.intent_trace.model,turn.model);
    }
  }
  assert.equal(coupon.events.filter(r=>r.name==='quikr_open' && r.properties.candidate_id==='shortcut:coupons').length,1);
  const attempts=requests.filter(e=>e.id===dropId);
  assert.equal(attempts.length,2);
  assert.deepEqual(attempts[0],attempts[1]);
  assert.equal(rows.filter(r=>r.id===dropId).length,1);
  report.lostAcknowledgement={eventId:dropId,httpAttempts:2,databaseRows:1};
  assert.deepEqual(readId(oldIds,'id::text'),before);
  report.oldSearchesVerifiedUnchanged=before.length;
  report.finished=new Date().toISOString();
  fs.writeFileSync(saved,JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify({turns:ids.length,events:rows.length,...report.lostAcknowledgement,unchanged:before.length}));
} finally {await browser.close();}
