// Runs SELECTs on synthetic inputs in a read-only transaction. Nothing is installed.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const read = name => readFile(new URL(name, import.meta.url), 'utf8')
const ddl = await read('candidate-foundation.sql')
assert.match(ddl, /sync_last_complete on hi.sync_batch\s+\(customer_id,channel,scope_id,connection_id,stream,filter_digest,generation desc\)\s+where coverage='complete' and to_watermark is not null/, 'connection-specific resumable watermark')
const [head, classify, fresh] = (await read('sync-progress-read.sql')).split(/^-- Q\d:[^\n]*\n/gm).slice(1)
const db = new PGlite('memory://')
const id = n => '00000000-0000-0000-0000-'+String(n).padStart(12,'0')
const batch = {customer_id:826,channel:'dtc',scope_id:id(1),connection_id:id(2),stream:'campaigns/email',
  filter_digest:'scope-v1',generation:1,coverage:'complete',to_watermark:{time:'W1'}}
const fixture = `with fixture as (select customer_id, channel,scope_id,connection_id,stream,
  convert_to(filter_digest,'UTF8') as filter_digest,generation,coverage,to_watermark
  from jsonb_to_recordset($7::jsonb) as b(customer_id bigint,channel text,scope_id uuid,connection_id uuid,
    stream text,filter_digest text,generation bigint,coverage text,to_watermark jsonb)) `
const query = fixture+head.replace('hi.sync_batch','fixture')
let cases=0
async function watermark(changes, expected, args = {}) {
  const ctx={...batch,...args}
  const {rows} = await db.query(query,[ctx.customer_id,ctx.channel,ctx.scope_id,ctx.connection_id,ctx.stream,
    new TextEncoder().encode(ctx.filter_digest),JSON.stringify(changes.map(c=>({...batch,...c})))])
  assert.deepEqual(rows.map(r=>r.to_watermark),expected)
  cases++
}
const obs = { usable:true, batch_clean:true, coverage:'complete', terminal:true, contiguous:true,
  base_matches:true, next_proven:true, current_generation:true, stream_addressable:true,
  ordering:'newer', has_item:true, item_verified:true, archived:false }
async function check(change,item_action,advance) {
  const {rows} = await db.query(classify,[JSON.stringify({...obs,...change})])
  assert.deepEqual(rows[0],{item_action,advance})
  cases++
}
try {
  await db.exec('begin read only')
  await watermark([{}, {generation:2,coverage:'partial',to_watermark:null}, {generation:3,to_watermark:null}], [batch.to_watermark])
  await watermark([{}, {generation:2,to_watermark:{time:'W2'}}], [{time:'W2'}])
  for(const field of [{connection_id:id(3)},{scope_id:id(4)},{customer_id:824},{filter_digest:'reconcile/id'},{stream:'templates'},{channel:'amazon'}])
    await watermark([field],[])
  await watermark([{coverage:'failed',to_watermark:null}],[])
  await check({},'adopt_verified',true)
  await check({coverage:'partial',terminal:false,archived:true},'apply_archive',false)
  await check({coverage:'partial',has_item:false},'no_item',false)
  await check({base_matches:false},'adopt_verified',false)
  await check({ordering:'older',archived:false},'historical_only',true)
  await check({ordering:'older',archived:true},'reconcile_archive_interval',false)
  await check({ordering:'same_revision_and_digest'},'replay',true)
  await check({ordering:'conflict'},'hold_and_reconcile',false)
  await check({ordering:'unknown'},'hold_and_reconcile',false)
  await check({usable:false},'hold_connection',false)
  await check({stream_addressable:false},'adopt_verified',false)
  await check({current_generation:false,ordering:'older'},'historical_only',false)
  await check({item_verified:false},'hold_and_reconcile',false)
  await check({has_item:false},'no_item',true)
  await check({terminal:false},'adopt_verified',false)
  await check({contiguous:false},'adopt_verified',false)
  await check({next_proven:false},'adopt_verified',false)
  await check({batch_clean:false},'adopt_verified',false)
  const now = '2026-12-17T07:00:00Z', soon = '2026-12-17T07:01:00Z'
  for(const [ends,ok,result] of [[[soon,soon,soon],true,true],[[soon,now,soon],true,false],
      [[null,soon,soon],true,false],[[soon,soon,soon],false,false],[[],true,false]]) {
    const {rows} = await db.query(fresh,[now,JSON.stringify(ends),ok])
    assert.equal(rows[0].usable_now,result)
    cases++
  }
  await db.exec('rollback')
  console.log(cases+' scoped watermark and item-order cases passed')
} finally { await db.close() }
