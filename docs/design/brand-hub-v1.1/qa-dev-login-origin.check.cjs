const { test } = require('node:test');
const assert = require('node:assert/strict');

test('4180 accepts the configured HTTPS QA login origin and rejects a different origin', async () => {
  const qaOrigin = process.env.HOMMIO_DEV_LOGIN_ORIGIN;
  assert.ok(qaOrigin, 'Set HOMMIO_DEV_LOGIN_ORIGIN to the origin configured on the dev server');
  const responseFor = (origin) => fetch('http://127.0.0.1:4180/api/auth/login', {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: '{}',
  });

  assert.equal((await responseFor('http://127.0.0.1:4180')).status, 400);
  assert.equal((await responseFor(qaOrigin)).status, 400);
  assert.equal((await responseFor('https://other-origin.example')).status, 403);
});
