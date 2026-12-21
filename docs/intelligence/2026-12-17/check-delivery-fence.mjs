import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const source = await readFile(new URL('./delivery-fence-read.sql', import.meta.url), 'utf8')
const [guard, observe] = source.replace(/^--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean)
const db = new PGlite('memory://')
let cases = 0
async function check(query, input, expected) {
  const {rows} = await db.query(query, [JSON.stringify(input)])
  assert.deepEqual(rows, [{result: expected}])
  cases++
}
const base = {current_generation: 4, worker_generation: 4, lease_live: true, route_active: true,
  purpose_ok: true, destination_ok: true, digest_ok: true, approved_revision_ok: true, actor_ok: true,
  identity_ok: true, already_accepted: false, already_verified: false, conflict: false}
const ack = {same_attempt: true, same_destination: true, matching_digest: true, kind: 'send', status: 202}
const proof = {...ack, kind: 'verify', status: 200, complete: true, matching_ids: 1,
  conflicting: false, identity_and_fields_match: true, remote_id: 'remote-1'}
try {
  await db.exec('begin read only')
  await check(guard, base, 'start_attempt')
  for (const field of ['route_active','purpose_ok','destination_ok','digest_ok','approved_revision_ok','actor_ok','identity_ok']) {
    for (const value of [false, null]) await check(guard, {...base,[field]:value}, 'blocked')
  }
  for (const item of [{current_generation:5},{worker_generation:null},{lease_live:false}])
    await check(guard,{...base,...item},'lost_lease')
  for (const field of ['already_accepted','already_verified']) {
    await check(guard,{...base,[field]:true},'no_post')
    await check(guard,{...base,[field]:null},'blocked')
  }
  await check(guard,{...base,conflict:true},'blocked')
  await check(observe,ack,'record_acceptance')
  await check(observe,{...ack,status:null},'keep_observation')
  await check(observe,proof,'record_verification')
  await check(observe,{...proof,conflicting:true},'review_conflict')
  for (const item of [{status:500},{status:null},{complete:false},{conflicting:null},{matching_ids:2},{identity_and_fields_match:false},{remote_id:'  '}])
    await check(observe,{...proof,...item},'keep_observation')
  for (const field of ['same_attempt','same_destination','matching_digest'])
    await check(observe,{...ack,[field]:false},'reject_evidence')
  await db.exec('rollback')
  console.log(cases+' offline send-fence and evidence cases passed')
} finally { await db.close() }
