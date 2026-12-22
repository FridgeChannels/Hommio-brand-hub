const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {PGlite} = require('@electric-sql/pglite');

test('team grants require an existing verified account, are brand-scoped and revocable', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      create table auth.users(id uuid primary key, email text, email_confirmed_at timestamptz);
      create table customer(id bigint primary key, auth_user_id uuid, status int, nickname text, avatar_url text, product_line text);
      insert into auth.users select md5(i::text)::uuid, 'user'||i||'@example.test',
        case when i <> 5 then now() end from generate_series(1,5) i;
      insert into customer select i,md5(i::text)::uuid,case when i=4 then 4 else 1 end,'Store '||i,null,'dtc'
        from generate_series(1,5) i;
    `);
    await db.exec(readFileSync('supabase/migrations/20261221152000_hommio_brand_member.sql','utf8'));
    async function team(actor, action, email=null, membership=null) {
      return (await db.query('select hommio_brand_team(md5($1)::uuid,$2,$3,$4) as result',
        [String(actor),action,email,membership])).rows[0].result;
    }
    for (const email of ['user1','user4','user5','missing']) {
      assert.equal(await team(1,'add',email+'@example.test'),null);
    }
    assert.equal(await team(4,'add','user2@example.test'),null);
    const added = await team(1,'add','USER2@example.test');
    const id = added.members[0].id;
    assert.deepEqual(await team(1,'add','user2@example.test'),added);
    assert.deepEqual((await team(2,'list')).workspaces,[{id,name:'Store 1'}]);
    assert.equal((await team(2,'open',null,id)).id,1);
    assert.equal(await team(3,'open',null,id),null);
    assert.equal(await team(3,'remove',null,id),null);
    assert.equal((await team(1,'remove',null,id)).members.length,0);
    assert.equal(await team(2,'open',null,id),null);
    const fresh = (await team(1,'add','user2@example.test')).members[0].id;
    assert.notEqual(fresh,id);
    await db.exec('update customer set status=4 where id=2');
    assert.equal(await team(2,'open',null,fresh),null);
    await db.exec('set role authenticated');
    await assert.rejects(team(1,'list'),/permission denied/);
    await assert.rejects(db.query('select * from hommio_brand_member'),/permission denied/);
  } finally { await db.close(); }
});
