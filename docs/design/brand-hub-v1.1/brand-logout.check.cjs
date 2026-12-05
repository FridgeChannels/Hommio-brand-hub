const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { chromium } = require('playwright');

test('Account keeps the Log out control recoverable after a failed request and re-render', async () => {
  const origin = 'http://127.0.0.1:4180';
  const account = '/brand/settings/account';
  const target = '/login?next=' + encodeURIComponent(account);
  const shell = readFileSync(join(__dirname, 'index.html'), 'utf8')
    .replace('<head>', '<head><base href="/brand-ui-assets/">');
  const browser = await chromium.launch({ channel: process.env.HUB_CHROME_CHANNEL || 'chrome' });
  const response = Promise.withResolvers();
  let attempts = 0;
  try {
    const page = await browser.newPage({ viewport: { width: 809, height: 900 } });
    await page.route(origin + account, route => route.fulfill({ contentType: 'text/html', body: shell }));
    await page.route(origin + '/login?*', route => route.fulfill({ contentType: 'text/html', body: '<h1>Brand sign in</h1>' }));
    await page.route(origin + '/api/**', route => route.fulfill({ json: {} }));
    await page.route(origin + '/api/auth/me?*', route => route.fulfill({ json: {
      customer: { nickname: 'QA Brand' }, authUser: { email: 'qa-reader@example.test' }, access: { canWriteConfig: false },
    } }));
    await page.route(origin + '/api/auth/logout', async route => {
      assert.equal(route.request().method(), 'POST');
      if (++attempts === 1) {
        await response.promise;
        return route.fulfill({ status: 503, json: { error: 'Could not sign out. Try again.' } });
      }
      return route.fulfill({ json: { ok: true } });
    });

    await page.goto(origin + account);
    const button = page.getByRole('button', { name: 'Log out', exact: true });
    await button.click();
    await page.evaluate(() => window.Hub.render());
    const pending = page.locator('[data-do="in-logout"][aria-busy="true"]');
    await pending.waitFor();
    assert.equal(await button.isEnabled(), false);

    response.resolve();
    const alert = page.getByRole('alert').filter({ hasText: 'Could not sign out. Try again.' });
    await alert.waitFor();
    assert.equal(page.url(), origin + account);
    assert.equal(attempts, 1);
    assert.equal(await button.isEnabled(), true);
    await page.setViewportSize({ width: 1150, height: 900 });
    await page.evaluate(() => { document.body.style.zoom = '1.5'; });
    assert.equal(await alert.isVisible(), true);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));

    await button.click();
    await page.waitForURL(origin + target);
    assert.equal(attempts, 2);
  } finally {
    response.resolve();
    await browser.close();
  }
});
