const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');

const migration = resolve(__dirname, '../../supabase/migrations/20261204045046_hommio_shopify_privacy.sql');
const pgliteModule = process.env.SHOPIFY_PRIVACY_PGLITE_MODULE || '@electric-sql/pglite';

test('privacy intake deduplicates per app, shop, topic and event and hides queued customer data', async () => {
  const { PGlite } = require(pgliteModule);
  const db = new PGlite();
  const storeRequest = `
    insert into public.hommio_shopify_privacy_request
      (app_client_id, shop_id, shop_domain, topic, event_id, subject_email, order_ids)
    values ($1, $2, $3, 'customers/redact', $4, 'test@example.test', array['708'])
    on conflict (app_client_id, shop_id, topic, event_id) do nothing`;
  try {
    await db.exec('create role anon; create role authenticated; create role service_role bypassrls;');
    await db.exec(readFileSync(migration, 'utf8'));
    await db.exec('set role service_role;');
    const first = ['hommio-app', '901', 'shop-one.myshopify.com', 'event-one'];
    assert.equal((await db.query(storeRequest, first)).affectedRows, 1);
    assert.equal((await db.query(storeRequest, first)).affectedRows, 0);
    assert.equal((await db.query(storeRequest, ['another-app', ...first.slice(1)])).affectedRows, 1);
    assert.equal((await db.query(storeRequest, [first[0], '902', 'shop-two.myshopify.com', first[3]])).affectedRows, 1);
    await db.exec(`
      insert into public.hommio_shopify_privacy_request
        (app_client_id, shop_id, shop_domain, topic, event_id)
      values ('hommio-app', '901', 'shop-one.myshopify.com', 'shop/redact', 'event-one');`);

    const filter = `where app_client_id = 'hommio-app' and shop_id = '901' and topic = 'customers/redact'`;
    await assert.rejects(db.exec(`update public.hommio_shopify_privacy_request
      set status = 'no_app_data', resolved_at = now(), resolution_reference = 'test-check' ${filter};`),
    { code: '23514' });
    await assert.rejects(db.exec(`update public.hommio_shopify_privacy_request
      set customer_id = 123 ${filter};`), { code: '23514' });
    await assert.rejects(db.exec(`update public.hommio_shopify_privacy_request
      set status = 'fulfilled', resolved_at = now(), resolution_reference = 'test-check',
        subject_email = null, order_ids = '{}'
      ${filter};`), { code: '23514' });
    await db.exec(`update public.hommio_shopify_privacy_request
      set status = 'no_app_data', resolved_at = now(), resolution_reference = 'test-check',
        subject_email = null, order_ids = '{}'
      ${filter};`);
    assert.equal((await db.query(storeRequest, first)).affectedRows, 0);
    const { rows } = await db.query(`select status, subject_email, order_ids
      from public.hommio_shopify_privacy_request ${filter};`);
    assert.deepEqual(rows, [{ status: 'no_app_data', subject_email: null, order_ids: [] }]);
    await db.exec(`update public.hommio_shopify_privacy_request
      set status = 'fulfilled', resolved_at = now(), resolution_reference = 'test-fulfilment',
        customer_id = 123, installation_reference = 'test-installation', ownership_verified_at = now(),
        subject_email = null, order_ids = '{}'
      where app_client_id = 'hommio-app' and shop_id = '902';`);

    for (const role of ['anon', 'authenticated']) {
      await db.exec(`set role ${role};`);
      await assert.rejects(db.query('select * from public.hommio_shopify_privacy_request;'), { code: '42501' });
      await assert.rejects(db.query(storeRequest, first), { code: '42501' });
    }
  } finally {
    await db.close();
  }
});
