// Phase 0: synthetic evidence, no external HTTP, no DDL. Run with node from the brand repo.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const read = name => readFile(new URL(name, import.meta.url), 'utf8')
const [dispatch, verify, project] = (await read('click-delivery-read.sql')).split(/^-- Q\d:[^\n]*\n/gm).slice(1)
const sample = JSON.parse((await read('klaviyo-banner-click.md')).match(/```json\n([\s\S]*?)\n```/)[1])
const a = sample.data.attributes
assert.deepEqual(Object.keys(a.profile.data).sort(), ['attributes','id','type'])
assert.deepEqual(a.profile.data.attributes,{})
assert.equal(a.backfill,true)
assert.equal(a.unique_id,a.properties.hommio_event_ref)
const expected = {account:'A',profile:a.profile.data.id,metric:'metric1',ref:a.unique_id,
  publication:a.properties.hommio_publication_ref, placement:a.properties.hommio_placement,
  origin:a.properties.hommio_origin, occurred:a.time}
const send = {live_click:true, attributable:true, export_use:true, route_on:true, write_ok:true,
  first_party:true, identity_same:true, request_frozen:true, accepted:false, verified:false, conflict:false,
  lease_free:true, due:true, retryable:true, within_budget:true}
const event = {id:'provider-event-17',profile:expected.profile,metric:expected.metric,occurred:a.time,
  properties:{...a.properties}}
const lookup = { scope_ok:true, read_allowed:true, read_account:'A', profile_filter:expected.profile,
  expected, attempted:true, complete:true, events:[event] }
const db = new PGlite('memory://')
let count = 0
async function check(sql,input,result) {
  const {rows} = await db.query(sql,[JSON.stringify(input)])
  assert.deepEqual(rows,[{result}],JSON.stringify(input))
  count++
}
try {
  await db.exec('begin read only')
  await check(dispatch,send,'claim')
  for (const k of ['live_click','attributable','export_use','route_on','write_ok','first_party','identity_same','request_frozen']) {
    await check(dispatch,{...send,[k]:false},'blocked')
    await check(dispatch,{...send,[k]:null},'blocked')
  }
  for (const k of ['lease_free','due','retryable','within_budget']) await check(dispatch,{...send,[k]:false},'hold')
  for (const k of ['accepted','verified']) await check(dispatch,{...send,[k]:true},'no_post')
  await check(dispatch,{...send,conflict:true},'review')
  await check(verify,lookup,'match')
  await check(verify,{...lookup,events:[event,event]},'match')
  await check(verify,{...lookup,events:[event,{...event,id:'another'}]},'conflict')
  await check(verify,{...lookup,events:[{...event,profile:'other'}]},'conflict')
  await check(verify,{...lookup,events:[{...event,metric:'other'}]},'conflict')
  await check(verify,{...lookup,events:[{...event,occurred:'2026-12-16T09:00:00Z'}]},'conflict')
  await check(verify,{...lookup,events:[{...event,properties:{...event.properties,hommio_publication_ref:'other'}}]},'conflict')
  await check(verify,{...lookup,events:[{...event,properties:{...event.properties,hommio_event_ref:'different'}}]},'unseen')
  await check(verify,{...lookup,events:[]},'unseen')
  await check(verify,{...lookup,complete:false},'incomplete')
  await check(verify,{...lookup,attempted:false},'unproven')
  await check(verify,{...lookup,read_allowed:false},'unavailable')
  await check(verify,{...lookup,read_account:'B'},'unproven')
  await check(verify,{...lookup,profile_filter:null},'unproven')
  await check(verify,{...lookup,expected:{...expected,metric:null}},'unproven')
  await check(project,{accepted:true,lookup:'unseen'},'accepted_pending')
  await check(project,{accepted:true,lookup:'unavailable'},'accepted_unreadable')
  await check(project,{accepted:false,attempted:true,lookup:'incomplete'},'send_unknown')
  await check(project,{accepted:false,attempted:true,lookup:'match'},'verified')
  await check(project,{accepted:true,lookup:'match'},'verified')
  await check(project,{verified_before:true,lookup:'unseen'},'verified')
  await check(project,{verified_before:true,lookup:'conflict'},'review')
  await check(verify,{...lookup,scope_ok:false},'unproven')
  await check(project,{attempted:true,definitive_rejection:true},'rejected')
  await check(project,{attempted:true,definitive_rejection:true,prior_unknown:true},'send_unknown')
  await check(project,{attempted:false},'not_sent')
  await check(verify,{...lookup,events:null},'incomplete')
  await check(verify,{...lookup,events:[{...event,occurred:'malformed'}]},'conflict')
  await check(project,{accepted:true,lookup:'unseen',verify_deadline_reached:true},'accepted_unverified')
  // In-memory model of the documented first-processed rule, including a lost response.
  const sink = new Map(), attempts = []
  const frozen = JSON.stringify(sample)
  function submit(bytes, loseAck) {
    attempts.push(bytes)
    const e = JSON.parse(bytes).data.attributes
    const key = JSON.stringify([expected.account,e.profile.data.id,e.metric.data.attributes.name,e.unique_id])
    if (!sink.has(key)) sink.set(key,bytes)
    return loseAck ? null : 202
  }
  assert.equal(submit(frozen,true),null)
  assert.equal(submit(frozen,false),202)
  assert.equal(attempts[0],attempts[1])
  assert.equal(sink.size,1)
  const next = JSON.parse(frozen)
  const second = 'aa13003a-bd52-4cbf-b813-de9370e6db68'
  next.data.attributes.unique_id=second
  next.data.attributes.properties.hommio_event_ref=second
  submit(JSON.stringify(next),false)
  assert.equal(sink.size,2)
  await db.exec('rollback')
  console.log(count+' offline send, read-back and Brand Hub status cases passed; synthetic lost-ACK replay = 1 event, second gesture = 2')
} finally { await db.close() }
