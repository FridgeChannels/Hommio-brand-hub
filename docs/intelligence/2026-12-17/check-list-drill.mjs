// Execute the observer SELECTs on typed JSON records in memory. No catalog installation.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const read = name => readFile(new URL(name, import.meta.url), 'utf8')
const [publicSql, privateSql, rolesSql, constraintsSql] = (await read('list-drill-read.sql')).split(/^-- Q\d[^\n]*\n/gm).slice(1)
const ddl = await read('candidate-foundation.sql')
const tenant = 'customer_id bigint, channel text, scope_id uuid'
const relations = {
  'public.hommio_list_operation': 'customer_id bigint, sn text, operation_id uuid, request jsonb',
  'public.hommio_list_item': 'customer_id bigint, sn text, id uuid, revision integer, purchased boolean, label text',
  'public.hommio_dimension_value': 'customer_id bigint, sn text, dimension_key text, value text',
  'public.hommio_point_ledger': 'customer_id bigint, sn text, action_key text, points integer, operation_id uuid',
  'public.hommio_event': 'customer_id bigint, sn text, channel text, name text, properties jsonb',
  'hi.receipt': tenant + ', id uuid, source_key text, source_revision bigint, source_kind text, environment text, session_id uuid, actor_epoch bigint, primary_subject uuid, received_at timestamptz',
  'hi.receipt_use': tenant + ', id uuid, receipt_id uuid, source_subject_id uuid, purpose text, permission_id uuid',
  'hi.utterance_source': tenant + ', receipt_id uuid, archive_use_id uuid, slot text, kind text, state text, verified_at timestamptz, byte_count bigint, digest bytea',
  'hi.fact': tenant + ', receipt_id uuid, received_at timestamptz, event_name text, properties jsonb',
  'hi.list_delta': tenant + ', receipt_id uuid, sn text, batch_id uuid, item_id uuid, operation_id uuid, child_ordinal integer, action text, card_subject uuid, receipt_use_id uuid, permission_id uuid',
  'hi.job': tenant + ', receipt_id uuid, job_type text, dedupe_key text, processor_version text, input_rev bigint',
}
function fixtureQuery(sql) {
  const ctes = []
  for (const [table, columns] of Object.entries(relations)) {
    if (!sql.includes(table + ' ')) continue
    const local = table.replace('.', '_')
    if (table.startsWith('hi.')) {
      const tableBody = ddl.split('create table ' + table + ' (')[1].split('\n)')[0]
      for (const column of columns.split(', ')) assert.ok(tableBody.includes('\n  ' + column), table + ' ' + column)
    }
    ctes.push(`${local} as (select * from jsonb_to_recordset($2::jsonb->'${table}') as t(${columns}))`)
    sql = sql.replaceAll(table + ' ', local + ' ')
  }
  return sql.replace('with args as', 'with ' + ctes.join(',\n') + ', args as')
}
const q1 = fixtureQuery(publicSql)
const q2 = fixtureQuery(privateSql)
const uuid = n => '00000000-0000-0000-0000-' + String(n).padStart(12, '0')
const scope = { customer_id: 1, channel: 'dtc', scope_id: uuid(1) }
const card = { customer_id: 1, sn: 'fixture-card' }
const parent = uuid(2), child = uuid(3), item = uuid(4), receipt = uuid(5)
const subject = uuid(6), session = uuid(7), archive = uuid(8), analysis = uuid(9)
const raw = ' Cold Brew ', at = '2026-12-17T00:00:00Z'
const digest = createHash('sha256').update(raw).digest('hex')
const frozen = { expected: {}, changes: [{ id: item, action: 'add', label: raw.trim() }] }
const proof = { protocol: 'manual-v2', owner: 'test-owner', digest: 'test-envelope', scope_id: scope.scope_id,
  channel: 'dtc', environment: 'test', submission_id: parent, fingerprint_version: 'fixture-v1',
  children: [{ ordinal: 0, item_id: item, action: 'add', operation_id: child }] }
const inputs = { ...scope, ...card, parent_id: parent, child_id: child, ordinal: 0, action: 'add',
  item_id: item, submission_id: parent, owner_ref: proof.owner, frozen_digest: proof.digest, fingerprint_version: proof.fingerprint_version,
  frozen_request: frozen, expected_label: raw, environment: 'test', source_key: 'fixture/manual/1', source_revision: 1,
  subject_id: subject, session_id: session, actor_epoch: 1, slot: 'fixture-label', byte_count: Buffer.byteLength(raw), raw_digest_hex: digest,
  job_type: 'list', dedupe_key: 'fixture-card', processor_version: 'fixture-v1', input_rev: 1 }
const privateKey = { ...scope, receipt_id: receipt }
const publicRows = {
  'public.hommio_list_operation': [{ ...card, operation_id: parent, request: { ...frozen, proof } },
    { ...card, operation_id: child, request: [item, 'add', raw.trim(), false, null] }],
  'public.hommio_list_item': [{ ...card, id: item, purchased: false, revision: 1, label: raw.trim() }],
  'public.hommio_dimension_value': [{ ...card, dimension_key: 'shopping_ingredient', value: raw.trim().toLowerCase() }],
  'public.hommio_event': [{ ...card, channel: 'dtc', name: 'add_shopping_item', properties: { operation_id: child } }],
  'public.hommio_point_ledger': [{ ...card, action_key: 'add_shopping_item', operation_id: child, points: 3 }],
}
const privateRows = {
  'hi.receipt': [{ ...scope, id: receipt, source_kind: 'list_manual_submit', source_key: inputs.source_key,
    source_revision: 1, environment: 'test', actor_epoch: 1, primary_subject: subject, session_id: session, received_at: at }],
  'hi.receipt_use': [archive, analysis].map((id,i) => ({ ...privateKey, id, source_subject_id: subject,
    purpose: i ? 'analysis' : 'archive', permission_id: i ? uuid(11) : uuid(10) })),
  'hi.utterance_source': [{ ...privateKey, archive_use_id: archive, slot: inputs.slot, kind: 'text', state: 'ready',
    verified_at: at, byte_count: inputs.byte_count, digest: '\\x' + digest }],
  'hi.fact': [{ ...privateKey, received_at: at, event_name: 'item_added', properties: {} }],
  'hi.list_delta': [{ ...privateKey, ...card, batch_id: parent, item_id: item, operation_id: child, child_ordinal: 0,
    action: 'add', card_subject: subject, receipt_use_id: analysis, permission_id: uuid(11) }],
}
const db = new PGlite('memory://')
let checked = 0
async function verify(name, sql, inputs, records, expected) {
  const args = [JSON.stringify(inputs)]
  if (records !== null) args.push(JSON.stringify(records))
  const { rows } = await db.query(sql, args)
  assert.equal(rows.length, 1, name)
  for (const [key,value] of Object.entries(expected)) assert.equal(rows[0][key], value, name + '.' + key)
  checked++
}
try {
  await verify('empty', q1, inputs, {}, { parent_rows: 0, item_rows: 0, item_revision: null, card_points: 0 })
  await verify('one paid add', q1, inputs, publicRows, { parent_rows: 1, binding_matches: true, mapped_children: 1,
    verified_children: 1, item_revision: 1, item_purchased: false, item_label_matches: true, label_dimension_rows: 1,
    card_child_ops: 1, card_parent_ops: 1, card_add_events: 1, card_reward_rows: 1, card_points: 3, mapped_add_events: 1, mapped_reward_rows: 1 })
  for (const change of [{ owner_ref: 'other' }, { scope_id: uuid(20) }, { frozen_digest: 'other' }, { submission_id: uuid(21) },
    { environment: 'preview' }, { fingerprint_version: 'other' }, { frozen_request: { expected: {}, changes: [] } }]) {
    await verify('different envelope', q1, { ...inputs, ...change }, publicRows, { binding_matches: false })
  }
  const operations = publicRows['public.hommio_list_operation']
  await verify('legacy parent', q1, inputs, { ...publicRows, 'public.hommio_list_operation': [{ ...operations[0], request: frozen }, operations[1]] },
    { parent_rows: 1, binding_matches: false, verified_children: 0, card_child_ops: 1 })
  await verify('lost child', q1, inputs, { ...publicRows, 'public.hommio_list_operation': [operations[0]] },
    { mapped_children: 1, verified_children: 0, mapped_reward_rows: 0 })
  await verify('wrong item', q1, inputs, { ...publicRows, 'public.hommio_list_operation': [operations[0], { ...operations[1], request: [uuid(33),'add'] }] },
    { verified_children: 0, card_child_ops: 1 })
  await verify('duplicate unmapped side effect', q1, inputs, { ...publicRows,
    'public.hommio_point_ledger': [...publicRows['public.hommio_point_ledger'], { ...card, action_key: 'add_shopping_item', points: 3, operation_id: uuid(55) }] },
    { mapped_reward_rows: 1, card_reward_rows: 2, card_points: 6 })
  await verify('reward cap', q1, inputs, { ...publicRows, 'public.hommio_point_ledger': [] }, { card_add_events: 1, mapped_reward_rows: 0, card_points: 0 })
  await verify('different card', q1, { ...inputs, sn: 'other' }, publicRows, { parent_rows: 0, card_child_ops: 0, card_reward_rows: 0 })
  await verify('manual capture', q2, inputs, privateRows, { receipts: 1, text_slots: 1, archive_uses: 1,
    analysis_uses: 1, archived_digest_matches: true, captured_changes: 1, captured_child_matches: true, facts: 1, service_result: null })
  for (const change of [{ scope_id: uuid(20) }, { session_id: uuid(22) }, { actor_epoch: 2 }, { environment: 'preview' }, { source_revision: 0 }]) {
    await verify('wrong receipt scope', q2, { ...inputs, ...change }, privateRows, { receipts: 0, captured_changes: 0, archived_digest_matches: false })
  }
  await verify('normalized digest', q2, { ...inputs, raw_digest_hex: createHash('sha256').update(raw.trim()).digest('hex') },
    privateRows, { text_slots: 1, archived_digest_matches: false })
  await verify('wrong child id', q2, { ...inputs, child_id: uuid(34) }, privateRows, { captured_changes: 1, captured_child_matches: false })
  await verify('unknown', q2, inputs, {}, { receipts: 0, captured_changes: 0, facts: 0, service_result: null })
  for (const result of ['unchanged','conflict']) {
    await verify(result, q2, inputs, { ...privateRows, 'hi.list_delta': [],
      'hi.fact': [{ ...privateKey, received_at: at, event_name: 'list_submission_result', properties: { result } }] },
    { archived_digest_matches: true, facts: 1, service_result: result, captured_changes: 0 })
  }
  await verify('capture failed', q2, inputs, { ...privateRows, 'hi.list_delta': [], 'hi.fact': [] },
    { receipts: 1, archived_digest_matches: true, captured_changes: 0, facts: 0 })
  await verify('archive pending', q2, inputs, { ...privateRows, 'hi.utterance_source': [] },
    { captured_child_matches: true, text_slots: 0, archived_digest_matches: false })
  const job = { ...scope, job_type: inputs.job_type, dedupe_key: inputs.dedupe_key, processor_version: inputs.processor_version, input_rev: 1 }
  await verify('receipt job', q2, inputs, { ...privateRows, 'hi.job': [{ ...job, receipt_id: receipt }] },
    { direct_jobs: 1, jobs_at_input: 1 })
  await verify('coalesced job', q2, inputs, { ...privateRows, 'hi.job': [{ ...job, receipt_id: null }] },
    { direct_jobs: 0, jobs_at_input: 1 })
  await verify('no analysis basis', q2, inputs, { ...privateRows, 'hi.receipt_use': [privateRows['hi.receipt_use'][0]], 'hi.fact': [], 'hi.list_delta': [] },
    { archive_uses: 1, analysis_uses: 0, captured_changes: 0 })
  await verify('catalog missing objects', rolesSql, { role_name: 'no_such_fixture_role', relation_name: 'pg_catalog.no_fixture',
    routine_signature: 'pg_catalog.no_fixture()' }, null, { role_present: false, routine_present: false, table_present: false, can_execute: null })
  const { rows } = await db.query(constraintsSql)
  assert.deepEqual(rows.map(r => r.label), ['child','initial_use','parent'])
  for (const r of rows) {
    assert.equal(r.matches, 0)
    assert.equal(r.usable, false)
  }
  console.log(checked + ' offline evidence cases passed; Q4 identified all 3 missing constraint witnesses')
} finally {
  await db.close()
}
