const test = require('node:test');
const assert = require('node:assert/strict');
test('New York local and explicit instants agree, including the two autumn instants', async () => {
  const { easternInstant } = await import('../../deploy/simulation/time.mjs');
  assert.equal(easternInstant('2026-03-15 08:30:00'), '2026-03-15T12:30:00.000Z');
  assert.equal(easternInstant('2026-03-15T08:30:00-04:00'), '2026-03-15T12:30:00.000Z');
  assert.equal(easternInstant('2026-11-01T01:30:00-04:00'), '2026-11-01T05:30:00.000Z');
  assert.equal(easternInstant('2026-11-01T01:30:00-05:00'), '2026-11-01T06:30:00.000Z');
  for (const value of ['2026-11-01T01:30:00','2026-03-08T02:30:00','2026-03-15T08:30:00-05:00','2026-02-30T14:00:00']) assert.throws(() => easternInstant(value));
});
