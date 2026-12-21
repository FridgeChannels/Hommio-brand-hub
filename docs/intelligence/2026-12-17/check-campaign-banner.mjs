// Offline acceptance model. No network, database installation, application code or writes.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const sql = await readFile(new URL('campaign-banner-gate.sql', import.meta.url), 'utf8')
const db = new PGlite('memory://')
const scope = 'brand-a/store-a/dtc/account-a/campaign-a'
const observed = (seq, audience_id, archived = false, scope_key = scope) =>
  ({ seq, audience_id, archived, scope_key })
const original = observed(1, 'vip')
const narrower = observed(2, 'vip-except-buyers')
const reopened = observed(3, 'vip')
const at = '2026-12-17T09:00:00Z'
const base = { scope_key: scope, approved_seq: 1, source_head: 1, approved_audience: 'vip',
  at, valid_until: '2026-12-17T09:05:00Z', source_usable: true, history_reconciled: true,
  approved_creative_usable: true, local_eligibility: true, local_active: true,
  observations: [original], audience_results: { vip: 'yes' } }
let count = 0
async function check(label, edit, reason, until) {
  const input = { ...base, ...edit }
  const { rows } = await db.query(sql, [JSON.stringify(input)])
  assert.equal(rows.length, 1, label)
  assert.equal(rows[0].reason, reason, label)
  if (reason === 'eligible') {
    assert.equal(new Date(rows[0].display_until).toISOString(), until ?? '2026-12-17T09:01:00.000Z', label)
  } else assert.equal(rows[0].display_until, null, label)
  count++
}
const narrow = { source_head: 2, observations: [original, narrower] }
const widen = { source_head: 3, observations: [original, narrower, reopened] }
const archive = observed(2, 'vip', true)
const restored = { source_head: 3, observations: [reopened, archive, original] }
try {
  await db.exec('begin read only')
  await check('original approved Banner', {}, 'eligible')
  await check('new exclusion matches buyer', { ...narrow, audience_results: {vip:'yes','vip-except-buyers':'no'} }, 'audience_not_proven')
  await check('new exclusion unknown', narrow, 'audience_not_proven')
  await check('still qualifies under both', { ...narrow, audience_results: {vip:'yes','vip-except-buyers':'yes'} }, 'eligible')
  await check('removing an exclusion cannot reopen', widen, 'audience_not_proven')
  await check('wider only / no original approval', { source_head:2, observations:[original,observed(2,'all-buyers')],
    audience_results:{vip:'no','all-buyers':'yes'} }, 'audience_not_proven')
  await check('brand explicitly approves new baseline', { ...widen, approved_seq:3 }, 'eligible')
  await check('local approval cannot bypass latest restriction', { ...narrow, approved_seq:2, approved_audience:'vip-except-buyers' }, 'audience_not_proven')
  await check('old creative still safe during review', { ...narrow, audience_results:{vip:'yes','vip-except-buyers':'yes'} }, 'eligible')
  await check('withdrawn rights / invalid old promise', { approved_creative_usable:false }, 'creative_unusable')
  await check('unknown rights', { approved_creative_usable:null }, 'creative_unusable')
  await check('source archived while template incomplete', { source_head:2, observations:[original,archive], source_usable:false }, 'archived_since_approval')
  await check('later unarchive, no approval', restored, 'archived_since_approval')
  await check('later brand re-approves restored source', { ...restored, approved_seq:3 }, 'eligible')
  await check('old inactive local release', {local_active:false}, 'local_inactive')
  await check('another market or account archive', {observations:[original,observed(1,'vip',true,scope+'/other')]}, 'eligible')
  await check('wrong scope cannot establish active head', { observations:[observed(1,'vip',false,scope+'/other')] }, 'source_unverified')
  await check('duplicate identical replay', {observations:[original,original]}, 'eligible')
  await check('same revision contradicts audience', {observations:[original,observed(1,'new')]}, 'source_unverified')
  await check('source newer than adapter projection', {source_head:2}, 'source_unverified')
  await check('approval/source mismatch', {approved_audience:'other'}, 'source_unverified')
  await check('known age limit reached', {valid_until:at}, 'source_unverified')
  await check('nearer evidence expiry wins', {valid_until:'2026-12-17T09:00:03Z'}, 'eligible','2026-12-17T09:00:03.000Z')
  await check('absent expiry', {valid_until:null}, 'source_unverified')
  await check('new head lacks archive proof', {source_head:2, observations:[original,observed(2,'vip',null)]}, 'source_unverified')
  await check('unreconciled versions', {history_reconciled:false}, 'source_unverified')
  await check('membership no longer proved', {audience_results:{vip:'unknown'}}, 'audience_not_proven')
  await check('scope or consent invalid for subject', {local_eligibility:false}, 'local_ineligible')
  await check('permission lost', {source_usable:false}, 'source_unverified')
  await check('missing audience cannot widen', {source_head:2,observations:[original,observed(2,null)]}, 'audience_not_proven')
  await db.exec('rollback')
  console.log(`${count} local Banner gate checks passed`)
} finally {
  await db.close()
}
