const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const origin = 'http://127.0.0.1:4180';

test('Setup Status authenticates, refreshes and reloads the selected channel without any other tenant facts', async () => {
  const requests = [];
  let published = true;
  let unauthorized = false;
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const account = { customer: { id: 824 }, authUser: { id: 'setup-status-fixture' }, access: { canWriteConfig: false } };
    const shell = readFileSync(join(__dirname,'index.html'),'utf8').replace('<head>',
      `<head><base href="/brand-ui-assets/"><script id="brand-account" type="application/json">${JSON.stringify(account)}</script>`);
    await page.route(url => url.origin === origin && url.pathname.startsWith('/brand/'), route =>
      route.request().resourceType() === 'document' ? route.fulfill({ contentType:'text/html',body:shell }) : route.continue());
    await page.route('**/api/auth/me?*', route => route.fulfill({ json:account }));
    await page.route('**/api/admin/setup-status?**', route => {
      const url = new URL(route.request().url());
      const channel = url.searchParams.get('channel');
      requests.push([route.request().method(), channel, url.searchParams.get('view')]);
      const amazon = channel === 'amazon';
      const statuses = { shopify: 'Not Connected', products: amazon ? 'Not Started' : 'Synced',
        coupons: 'Not Started', subscription: 'Not Configured', loyalty: 'Not Connected',
        batch: 'Draft', publish: published ? 'Published' : 'Not Ready' };
      const paths = { shopify: '/brand/settings/integrations/'+(amazon?'amazon':'shopify'), products: '/brand/resources/products',
        coupons: '/brand/resources/rewards', subscription: '/brand/resources/quikr', loyalty: '/brand/settings/integrations/toki',
        batch: '/brand/magnets/batches', publish: '/brand/magnets/publications' };
      const tasks = Object.entries(statuses).filter(([id]) => !amazon || !['subscription', 'loyalty'].includes(id))
        .map(([id,status]) => ({id,status,destination:paths[id],applicable:true,complete:status==='Synced'||status==='Published'}));
      return route.fulfill({ status: unauthorized ? 401 : 200, json: unauthorized ? { error: 'Unauthorized' } :
        { tasks, canWrite: false, core: { completed: amazon ? 0 : 1, total: 3 }, additional: { completed: 0, total: 2 },
          launch: statuses.publish, next: { ...tasks[0], label: amazon ? 'Amazon Connection' : 'Shopify Connection' } } });
    });
    const row = id => page.locator('[data-setup-task="'+id+'"]');
    const expectStatus = (id, status) => row(id).getByText(status, { exact: true }).waitFor({ timeout: 3500 });
    await page.goto(origin + '/brand/setup-status?channel=dtc');
    await expectStatus('products', 'Synced');
    await expectStatus('shopify', 'Not Connected');
    await expectStatus('batch', 'Draft');
    await expectStatus('coupons', 'Not Started');
    await expectStatus('subscription', 'Not Configured');
    assert.deepEqual(requests, [['GET', 'dtc', 'checklist']]);
    assert.equal(await page.locator('[data-setup-task]').count(), 7);
    assert.equal(await row('products').getByRole('link', { name: 'Product Sync', exact: true }).getAttribute('href'), '/brand/resources/products');
    assert.equal(await row('shopify').getByRole('link', { name: 'Shopify Connection', exact: true }).getAttribute('href'), '/brand/settings/integrations/shopify');

    await row('products').getByRole('link', { name: 'Product Sync', exact: true }).click();
    await page.goBack();
    await expectStatus('publish', 'Published');
    assert.deepEqual(requests[1], ['GET', 'dtc', 'checklist']);

    published = false;
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    await expectStatus('publish', 'Not Ready');
    assert.deepEqual(requests[2], ['GET', 'dtc', 'checklist']);

    await page.getByLabel('Sales channel').selectOption('amazon');
    await expectStatus('products', 'Not Started');
    assert.deepEqual(requests[3], ['GET', 'amazon', 'checklist']);
    assert.equal(await page.locator('[data-setup-task]').count(), 5);
    assert.equal(await page.getByRole('link', { name: 'Shopify Connection', exact: true }).count(), 0);

    unauthorized = true;
    await page.getByRole('button', { name: 'Refresh', exact: true }).click();
    const signIn = page.getByRole('link', { name: 'Sign in', exact: true });
    await signIn.waitFor({ timeout: 3500 });
    const signInTarget = new URL(await signIn.getAttribute('href'), origin);
    assert.equal(signInTarget.pathname, '/login');
    assert.equal(signInTarget.searchParams.get('redirectedFrom'), '/brand/setup-status');
    assert.equal(await page.locator('[data-setup-task]').count(), 0);
    assert.equal(await page.getByRole('heading', { name: 'Next Step', exact: true }).count(), 0);
  } finally {
    await browser.close();
  }
});
