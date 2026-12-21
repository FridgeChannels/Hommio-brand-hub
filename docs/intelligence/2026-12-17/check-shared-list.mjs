// Run from Brand Hub with node --import tsx. No HTTP requests or database migrations.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { addManual, addToPickUp, editItem } from '../../../../HommioUserExperience/src/features/shopping/list.ts'

const state = { id: 'review-card', version: 1, items: [] }
const openColdBrew = () => state.items.filter(row => !row.purchased && row.name === 'Cold Brew').length
const counts = []
addManual(state, '便签纸')
const second = state.items[0]
assert.equal(addManual(state, 'Cold Brew').status, 'added')
const first = state.items[1]
counts.push(openColdBrew())
const beforeRepeat = structuredClone(state.items)
assert.equal(addManual(state, 'Cold Brew').status, 'exists')
assert.deepEqual(state.items, beforeRepeat)
editItem(second, 'Cold Brew')
assert.notEqual(first.id, second.id)
counts.push(openColdBrew())
first.purchased = true
counts.push(openColdBrew())
state.items.splice(state.items.findIndex(row => row.id === second.id), 1)
counts.push(openColdBrew())
addToPickUp(state, first)
counts.push(openColdBrew())
assert.deepEqual(counts, [1, 2, 1, 0, 1])
assert.deepEqual(state.items.map(row => row.id), [first.id])
console.log('Consumer list operations in memory:', counts.join(' -> '), '(duplicate add reused its row)')

const db = new PGlite('memory://')
try {
  for (const [name, expected] of [['list-replay', 26], ['baseline-check', 12]]) {
    const file = new URL('../2026-12-16/phase0/' + name + '.sql', import.meta.url)
    const sql = (await readFile(file, 'utf8')).replace(/^--.*$/gm, '').trim()
    assert.match(sql, /^with\s/i)
    assert.doesNotMatch(sql, /\b(create|alter|drop|insert|delete|update|merge|truncate|grant|revoke|copy|call|do)\b/i)
    const { rows } = await db.query(sql)
    assert.equal(rows.length, expected)
    assert.deepEqual(rows.filter(row => row.ok !== true), [])
    console.log(name, rows.length, 'synthetic query cases passed')
  }
} finally {
  await db.close()
}
