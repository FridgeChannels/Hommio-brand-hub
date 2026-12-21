// No migrations. Run the candidate source check on immutable rows via a read-only CTE.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const read = name => readFile(new URL(name, import.meta.url), 'utf8')
const ddl = await read('candidate-foundation.sql')
assert.match(ddl.match(/source_archived boolean[^,;\n]*/)?.[0] ?? '', /^source_archived boolean$/, 'nullable source archive flag without a default')
assert.ok(ddl.includes('create table hi.content_publication ('), 'publication mapping')
const [lock, gate] = (await read('publication-race-read.sql')).split(/^-- Q\d:[^\n]*\n/gm).slice(1)
assert.match(lock, /revision = 1\s+for update/i)
const fixture = `with fixture as (
  select * from jsonb_to_recordset($9::jsonb) as v(customer_id bigint,channel text,scope_id uuid,
    platform text,account_ref text,campaign_ref text,id uuid,revision bigint,source_archived boolean)
),`
const query = gate.trim().replace(/^with /i, fixture+' ').replaceAll('hi.external_campaign_version','fixture')
const id = n => '00000000-0000-0000-0000-'+String(n).padStart(12,'0')
const key = [826, 'dtc', id(90), 'klaviyo', 'store-A', 'vanilla']
const version = (revision, source_archived, extra={}) => ({ customer_id:826, channel:'dtc', scope_id:id(90),
  platform:'klaviyo', account_ref:'store-A', campaign_ref:'vanilla', id:id(revision), revision, source_archived, ...extra })
const db = new PGlite('memory://')
let checks = 0
async function check(rows, baseline, mode, expected) {
  const r = await db.query(query, [...key, baseline, mode, JSON.stringify(rows)])
  assert.deepEqual(r.rows.map(row=>row.reason), [expected])
  checks++
  return r.rows[0].reason
}
const v1 = version(1,false), v2 = version(2,true), v3 = version(3,false)
try {
  await db.exec('begin read only')
  // Serialized commit order P then A. Create an in-memory receipt only on accepted P.
  const history = [v1], publications = []
  if (await check(history,v1.id,'publish','pass') === 'pass') publications.push(v1.id)
  await check(history,publications[0],'serve','pass')
  history.push(v2)
  await check(history,publications[0],'serve','source_archived')
  assert.equal(publications.length,1)
  // A then P; the losing operation leaves no new publication.
  const other = []
  if (await check([v1,v2],v1.id,'publish','source_archived') === 'pass') other.push(v1.id)
  assert.equal(other.length,0)
  await check([v1,v2,v3],v1.id,'serve','archived_since_approval')
  await check([v1,v2,v3],v1.id,'publish','archived_since_approval')
  await check([v1,v2,v3],v3.id,'publish','pass')
  await check([v1,v2,v3],v3.id,'serve','pass')
  await check([v1,version(2,null)],v1.id,'publish','archive_unknown')
  await check([v1,version(2,null)],v1.id,'serve','archive_unknown')
  await check([version(1,null)],v1.id,'publish','archive_unknown')
  await check([v1,version(2,false)],v1.id,'publish','preview_stale')
  await check([v1,version(2,false)],v1.id,'serve','pass')
  await check([],v1.id,'publish','source_missing')
  await check([v1],id(29),'serve','baseline_invalid')
  await check([v1,v2,v3],v2.id,'serve','baseline_invalid')
  await check([v1,version(2,true,{account_ref:'store-B'})],v1.id,'serve','pass')
  await check([v1,version(2,true,{scope_id:id(80)})],v1.id,'serve','pass')
  await check([v1,version(2,true,{customer_id:923})],v1.id,'serve','pass')
  await check([v1,version(2,true,{campaign_ref:'other'})],v1.id,'serve','pass')
  await check([v2,v3,v1],v1.id,'serve','archived_since_approval')
  await check([v1],v1.id,'other','invalid_mode')
  await db.exec('rollback')
  console.log(checks+' source-gate cases; publication count P→A = 1, A→P = 0 (serialized model)')
} finally { await db.close() }
