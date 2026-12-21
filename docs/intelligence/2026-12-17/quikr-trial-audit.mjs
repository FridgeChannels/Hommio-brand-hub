// Phase 0. Replay the matcher offline; the original search events are read-only.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { matchQuikrGuide } from '../../../src/hommio/quikr-interpret.ts';
import { renderGuide } from '../../../src/hommio/quikr-guide.ts';

const here = new URL('./', import.meta.url);
const baseline = JSON.parse(fs.readFileSync(new URL('handson-1904-readback.json', here)));
const {sinceExclusive, throughInclusive} = baseline;
for (const value of [sinceExclusive, throughInclusive]) assert.match(value, /^[0-9T:.Z-]+$/);
const project = 'h02t-handson';
const card = 'SHARED-LOCAL';
const query = `
begin isolation level repeatable read read only;
set local time zone 'UTC';
with events as (
  select id,occurred_at,properties from public.hommio_event
  where customer_id=1 and channel='dtc' and sn='SHARED-LOCAL' and name='quikr_search'
    and occurred_at > '${sinceExclusive}' and occurred_at <= '${throughInclusive}'
)
select jsonb_build_object(
  'guide',(select jsonb_build_object('body',body,'entries',entries,'updatedAt',updated_at)
    from public.hommio_quikr_document where customer_id=1 and channel='dtc'),
  'events',(select jsonb_agg(to_jsonb(e) order by occurred_at) from events e),
  'linkedReceipts',(select count(*) from hi.receipt r join events e on e.id=r.business_event
    where r.customer_id=1 and r.channel='dtc'),
  'linkedInterpretations',(select count(*) from hi.receipt r join events e on e.id=r.business_event
    join hi.interpretation i on (i.customer_id,i.channel,i.scope_id,i.receipt_id)=(r.customer_id,r.channel,r.scope_id,r.id)
    where r.customer_id=1 and r.channel='dtc'),
  'resultOpensInWindow',(select count(*) from public.hommio_event where customer_id=1 and channel='dtc'
    and sn='SHARED-LOCAL' and name='quikr_open' and occurred_at > '${sinceExclusive}' and occurred_at <= '${throughInclusive}')
);
rollback;`;
const input = JSON.parse(execFileSync('docker', ['--host','unix:///Users/markbai/.colima/h02t/docker.sock','exec','-i',
  'supabase_db_h02t-handson','psql','-XqAt','-v','ON_ERROR_STOP=1','-U','supabase_admin','-d','postgres'], {input:query,encoding:'utf8',timeout:12000}));
const {guide,events} = input;
assert.deepEqual(events.map(e=>e.id), baseline.events.filter(e=>e.name==='quikr_search').map(e=>e.id));
let externalCalls = 0;
const noNetwork = async () => { externalCalls++; throw new Error('Offline replay'); };
const replay = (body, entries, text) => matchQuikrGuide(body, entries, text, '', noNetwork);
const cases = [];
for (const event of events) {
  const result = await replay(guide.body, guide.entries, event.properties.query);
  const returnedIds = result.results.map(entry=>entry.id);
  assert.deepEqual(returnedIds,event.properties.result_ids);
  assert.equal(result.found,event.properties.outcome==='hit');
  cases.push({searchId:event.id, storedKeys:Object.keys(event.properties).sort(), storedOutcome:event.properties.outcome,
    replayExplanation:result.explanation, replayResultIds:returnedIds});
}
// Vary only the published subscription destination in memory, as a separate diagnostic.
const subscription = {id:'shortcut:subscription',title:'Manage subscription',source:'link',details:[],url:'https://example.invalid/subscription'};
assert(!guide.entries.some(e=>e.id===subscription.id));
const example = events.find(e=>e.properties.query==='cancel my subscription');
assert(example);
const control = await replay(guide.body+'\n\n'+renderGuide('dtc',[subscription]), [...guide.entries,subscription], example.properties.query);
assert.deepEqual(control.results.map(e=>e.id),[subscription.id]);
assert.equal(control.cancelApiCalled,false);
assert.equal(externalCalls,0);
const report={project,card,sinceExclusive,throughInclusive,guideUpdatedAt:guide.updatedAt,
  guideBodySha256:createHash('sha256').update(guide.body).digest('hex'),
  scope:'Offline matcher on the saved guide; explanations are replay output, not observed browser responses.',
  guideEntryIds:guide.entries.map(e=>e.id), cases, linkedReceipts:input.linkedReceipts,
  linkedInterpretations:input.linkedInterpretations, resultOpensInWindow:input.resultOpensInWindow, externalCalls,
  subscriptionControl:{sourceEvent:example.id,method:'in-memory guide change only',routedId:control.result.id,
    autoNavigate:control.autoNavigate,cancelApiCalled:control.cancelApiCalled}};
fs.writeFileSync(fileURLToPath(new URL('quikr-trial-audit.json',here)), JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({count:cases.length,explanations:[...new Set(cases.map(c=>c.replayExplanation))],
  linkedReceipts:input.linkedReceipts,linkedInterpretations:input.linkedInterpretations,externalCalls,control:control.result.id}));
