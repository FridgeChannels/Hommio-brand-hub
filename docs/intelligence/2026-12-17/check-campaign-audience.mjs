// Design-only. Synthetic arguments, two SELECTs, no schema installation or network.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const file = new URL('campaign-audience-read.sql', import.meta.url)
const [classify, decide] = (await readFile(file, 'utf8')).split(/^-- Q\d:[^\n]*\n/gm).slice(1)
const db = new PGlite('memory://')
const now = '2026-12-17T01:00:00Z'
const observation = { coverage: 'complete', mode: 'reconcile', signal: 'not_listed', attributable: true,
  applies: true, requested_pair: true, item_verified: false, explicit_negative_supported: false,
  terminal_page: true, absence_proven: false, consistency: 'unproven', source_as_of: null, validation_ref: null }
const negative = { signal: 'negative_statement', item_verified: true, explicit_negative_supported: true, validation_ref: 'statement/1' }
const certified = { absence_proven: true, consistency: 'confirmed_scope', source_as_of: now, validation_ref: 'pair/1' }
const tests = { observations: 0, chenDecisions: 0, combinations: 0, boundaries: 0 }
async function row(query, args) {
  const { rows } = await db.query(query, [JSON.stringify(args)])
  assert.equal(rows.length, 1)
  return rows[0]
}
async function checkObservation(label, change, basis, result) {
  assert.deepEqual(await row(classify, { ...observation, ...change }), { basis, result }, label)
  tests.observations++
}
const context = { brand: 'brand1', store: 'shop1', channel: 'dtc', account: 'account1', subject: 'chen',
  purpose: 'onsite', audience_version: 'audience1', at: now }
function campaign(includes, excludes) {
  const p = { context, context_ok: true, local_publishable: true, audience_current_complete: true,
    audiences: { included: [], excluded: [] }, references: [], members: [] }
  for (const [role, values] of [['include', includes], ['exclude', excludes]]) {
    values.forEach((value, ordinal) => {
      const id = role + ordinal
      p.audiences[role === 'include' ? 'included' : 'excluded'].push(id)
      const ref = { ...context, role, ordinal, remote_id: id, kind: 'segment', group_id: 'g' + id, group_version: 'v1' }
      p.references.push(ref)
      p.members.push({ ...ref, current_result: value, usable_until: '2026-12-17T01:05:00Z' })
    })
  }
  return p
}
async function checkGate(label, alter, expected) {
  const p = campaign(['yes'], ['no'])
  alter(p)
  assert.equal((await row(decide,p)).decision, expected, label)
  tests.boundaries++
}
try {
  await db.exec('begin read only')
  await checkObservation('trusted scoped statement', negative, 'explicit_nonmember', 'no')
  await checkObservation('unconfirmed statement source', { ...negative, explicit_negative_supported: false }, 'unresolved', 'unknown')
  await checkObservation('unverified statement', { ...negative, item_verified: false }, 'unresolved', 'unknown')
  await checkObservation('no per-pair proof', { ...negative, validation_ref: ' ' }, 'unresolved', 'unknown')
  await checkObservation('page complete, consistency unproven', {}, 'unresolved', 'unknown')
  await checkObservation('targeted complete scope', certified, 'absent_in_scope', 'no')
  await checkObservation('certified whole group snapshot', { ...certified, consistency: 'stable_snapshot' }, 'absent_in_scope', 'no')
  for (const change of [{coverage:'partial'}, {coverage:'failed'}, {mode:'incremental'}, {terminal_page:false},
    {source_as_of:null}, {consistency:'unproven'}, {absence_proven:false}, {validation_ref:null}]) {
    await checkObservation('incomplete absence proof', { ...certified,...change }, 'unresolved','unknown')
  }
  await checkObservation('no fanout on omission', { ...certified, requested_pair:false }, null,null)
  await checkObservation('wrong target', { ...certified, applies:false }, null,null)
  await checkObservation('unknown person', { ...negative, attributable:false }, null,null)
  await checkObservation('still running', { ...negative, coverage:'running' }, null,null)
  await checkObservation('partial observed pair', { coverage:'partial',signal:'listed',item_verified:true,validation_ref:'page/1' },'listed','yes')
  await checkObservation('failed observation cannot certify positive', { coverage:'failed',signal:'listed',item_verified:true,validation_ref:'page/1' },'unresolved','unknown')
  await checkObservation('partial without named person', { coverage:'partial',requested_pair:false },null,null)

  for (const [label, change, includeDecision, excludeDecision] of [
    ['explicit nonmember', negative, 'not_included', 'eligible'],
    ['ordinary omission', {}, 'inclusion_unknown','exclusion_unknown'],
    ['page interrupted', {coverage:'partial',terminal_page:false}, 'inclusion_unknown','exclusion_unknown'],
    ['certified absence', certified,'not_included','eligible'],
    ['on verified page', {coverage:'partial',signal:'listed',item_verified:true,validation_ref:'page/1'},'eligible','excluded'],
  ]) {
    const { result } = await row(classify,{ ...observation,...change })
    assert.equal((await row(decide,campaign([result],[]))).decision,includeDecision,label)
    assert.equal((await row(decide,campaign(['yes'],[result]))).decision,excludeDecision,label)
    tests.chenDecisions+=2
  }
  const states = ['yes','no','unknown']
  for (const a of states) for (const b of states) for (const x of states) for (const y of states) {
    const display = [a,b].includes('yes') && [x,y].every(v => v==='no')
    assert.equal((await row(decide,campaign([a,b],[x,y]))).decision==='eligible', display, [a,b,x,y].join('/'))
    tests.combinations++
  }
  await checkGate('valid local approval', () => {}, 'eligible')
  await checkGate('no included group', p => { p.audiences.included=[] }, 'no_inclusion')
  await checkGate('empty but known exclusions', p => { p.audiences.excluded=[] }, 'eligible')
  await checkGate('excluded key missing', p => { delete p.audiences.excluded }, 'audience_unknown')
  await checkGate('campaign audience not readable', p => { p.audience_current_complete=false }, 'audience_unknown')
  await checkGate('not published', p => { p.local_publishable=false }, 'unavailable')
  await checkGate('shop session no longer valid', p => { p.context_ok=false }, 'unavailable')
  await checkGate('unresolved exclusion', p => { p.references.pop() }, 'exclusion_unknown')
  await checkGate('missing excluded membership', p => { p.members.pop() }, 'exclusion_unknown')
  await checkGate('ambiguous active resolution', p => { p.references.push(p.references[1]) }, 'exclusion_unknown')
  await checkGate('partial inclusion plus another positive', p => { p.audiences.included.push('second') }, 'eligible')
  await checkGate('positive member of both', p => {
    p.audiences.excluded[0]=p.audiences.included[0]
    p.references[1]={ ...p.references[0],role:'exclude' }
  }, 'excluded')
  for (const field of ['account','brand','store','channel','audience_version','role','remote_id','kind','group_version']) {
    await checkGate('wrong exclusion reference '+field, p => { p.references[1][field]='wrong' }, 'exclusion_unknown')
  }
  for (const field of ['brand','channel','store','account','subject','purpose','kind','group_id','group_version']) {
    await checkGate('wrong membership '+field, p => { p.members[1][field]='wrong' }, 'exclusion_unknown')
  }
  await checkGate('expired at exact boundary', p => { p.members[1].usable_until=now }, 'exclusion_unknown')
  await checkGate('last confirmation cannot qualify', p => {
    p.members[1].current_result='unknown'
    p.members[1].last_confirmed_result='no'
  }, 'exclusion_unknown')
  await checkGate('evidence conflict', p => { p.members.push({ ...p.members[1],current_result:'yes' }) }, 'exclusion_unknown')
  await db.exec('rollback')
  console.log(JSON.stringify(tests))
} finally {
  await db.close()
}
