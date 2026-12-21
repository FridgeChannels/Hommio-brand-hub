// Offline design checks. No table creation, migration, business function or network call.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const here = new URL('./', import.meta.url)
const proof = JSON.parse(await readFile(new URL('list-transaction-catalog.json', here), 'utf8'))
const names = {
  card_context: 'hommio_card_context', list_read: 'hommio_card_shopping_list',
  edit_one: 'hommio_edit_list', edit_batch: 'hommio_edit_kitchen_batch',
}
for (const [key, name] of Object.entries(names)) {
  const file = new URL('../../../supabase/migrations/' + proof.local_migration_files[key], here)
  const sql = await readFile(file, 'utf8')
  const pattern = new RegExp('create(?: or replace)? function public\\.' + name +
    '\\s*\\([^;]*?\\bas\\s+\\$\\$(.*?)\\$\\$', 'is')
  const body = sql.match(pattern)?.[1]
  assert.ok(body, name)
  const hash = createHash('md5').update(body.trim()).digest('hex')
  assert.equal(hash, proof.catalog.result.functions[key].body_md5, name)
}
console.log('4 local function bodies matched the recorded target catalog')

const db = new PGlite('memory://')
// Compare only after the authenticated brand, store, SN and operation ID have selected a parent.
// The adapter supplies the trusted owner and request binding. The caller cannot set them.
const compareParent = `
  select case
    when saved->'proof'->>'protocol' is distinct from 'manual-v2' then 'unverified'
    when owner_ref is null or saved->'proof'->>'owner' is distinct from owner_ref then 'hidden'
    when incoming is null or frozen_digest is null or saved->'proof'->>'digest' is null then 'unverified'
    when (saved - 'proof') <> incoming
      or saved->'proof'->>'digest' is distinct from frozen_digest then 'key_conflict'
    else 'applied' end as result
  from (select $1::jsonb as saved, $2::jsonb as incoming, $3::text as owner_ref, $4::text as frozen_digest) s`
// Session settings are rollback-aware markers in this isolated instance.
const mark = (key, value) => db.query('select set_config($1, $2, false)', ['review.' + key, value])
async function check(expected) {
  for (const [key, value] of Object.entries(expected)) {
    const { rows } = await db.query('select current_setting($1, true) as value', ['review.' + key])
    assert.equal(rows[0].value, value, key)
  }
}
try {
  const request = { expected: { x: 1 }, changes: [{ id: 'x', action: 'edit' }, { id: 'y', action: 'add' }] }
  const proofV2 = { protocol: 'manual-v2', owner: 'session-A', digest: 's1', children: ['child-x', 'child-y'] }
  const parent = { ...request, proof: proofV2 }
  const comparisons = [
    [parent, request, 'session-A', 's1', 'applied'],
    [parent, { ...request, expected: { x: 2 } }, 'session-A', 's1', 'key_conflict'],
    [parent, { ...request, changes: [...request.changes].reverse() }, 'session-A', 's1', 'key_conflict'],
    [parent, request, 'session-A', 'other-raw-bytes', 'key_conflict'],
    [parent, request, 'session-B', 's1', 'hidden'],
    [request, request, 'session-A', 's1', 'unverified'],
    [parent, request, null, 's1', 'hidden'],
    [parent, request, 'session-A', null, 'unverified'],
    [{ ...request, proof: { ...proofV2, digest: null } }, request, 'session-A', 's1', 'unverified'],
  ]
  for (const [saved, incoming, owner, digest, expected] of comparisons) {
    const { rows } = await db.query(compareParent, [JSON.stringify(saved), JSON.stringify(incoming), owner, digest])
    assert.equal(rows[0].result, expected)
  }
  console.log(comparisons.length, 'synthetic versioned-parent comparisons passed')

  for (const key of ['original', 'item', 'child', 'parent', 'reward', 'capture', 'terminal']) await mark(key, '0')
  await db.exec('begin')
  await mark('original', '1')
  await db.exec('commit')

  await db.exec('begin')
  await db.exec('savepoint business')
  for (const key of ['child', 'item', 'reward']) await mark(key, '1')
  await assert.rejects(
    db.exec("do $$ begin raise exception 'list_changed' using errcode='40001'; end $$"),
    { code: '40001', message: 'list_changed' },
  )
  await db.exec('rollback to savepoint business')
  await mark('terminal', 'conflict')
  await db.exec('commit')
  await check({ original: '1', item: '0', child: '0', parent: '0', reward: '0', terminal: 'conflict' })
  console.log('A prior commit survived rollback of the entire business subtransaction')

  // Independent new submission. Public markers precede the optional capture savepoint.
  await db.exec('begin')
  for (const key of ['child', 'item', 'reward', 'parent']) await mark(key, '1')
  await db.exec('savepoint capture')
  await mark('capture', '1')
  await assert.rejects(db.query('select 1 / 0'), { code: '22012' })
  await db.exec('rollback to savepoint capture')
  await db.exec('commit')
  await check({ item: '1', parent: '1', child: '1', reward: '1', capture: '0' })
  console.log('Optional capture rollback preserved the committed business markers')

  await db.exec('begin')
  for (const key of ['child', 'item', 'reward', 'parent', 'capture']) await mark(key, '2')
  await db.exec('rollback')
  await check({ child: '1', item: '1', reward: '1', parent: '1', capture: '0', original: '1' })
  console.log('Outer rollback discarded every marker in that transaction')
} finally {
  await db.close()
}
