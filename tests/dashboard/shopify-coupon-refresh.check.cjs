const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { PGlite } = require('@electric-sql/pglite');

test('Shopify refresh updates only matched coupons, preserves claim policy and rolls back as one unit',async()=>{
  const db=new PGlite();
  const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const gid=n=>'gid://shopify/DiscountCodeNode/'+n;
  const refresh=rows=>db.query('select public.hommio_refresh_shopify_coupons(1,$1::jsonb)',[JSON.stringify(rows)]);
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table customer(id bigint primary key);
      insert into customer values(1),(2);
      create table fc_coupon_campaign(campaign_id uuid primary key,customer_id bigint,shopify_discount_node_id text,
        status text,starts_at timestamptz,ends_at timestamptz,updated_at timestamptz);
    `);
    for(const file of ['20261201200000_hommio_coupon.sql','20261204063000_hommio_shopify_coupon_display.sql',
      '20261218043234_hommio_refresh_shopify_coupons.sql']){
      await db.exec(readFileSync(resolve('supabase/migrations',file),'utf8'));
    }
    for(const [n,customer,external] of [[1,1,gid(1)],[2,1,gid(2)],[3,2,gid(1)],[4,1,'excel:local'],[5,1,gid(5)]]){
      await db.query("insert into fc_coupon_campaign values ($1,$2,$3,'paused',null,'2026-12-08',null)",[id(n),customer,external]);
      if(n!==5)await db.query(`insert into hommio_coupon(id,customer_id,channel,source,external_id,title,status,ends_at,enabled,claim_limit,campaign_id)
        values ($1,$2,'dtc','shopify',$3,'Welcome','paused','2026-12-08',false,3,$4)`,[id(n),customer,external,id(n)]);
    }
    const row={coupon_id:id(1),external_id:gid(1),status:'active',starts_at:'2026-12-04T01:30:32Z',
      ends_at:'2026-12-31T08:29:00Z',display:{details:['Active from 2026-12-04 to 2026-12-31']}};
    const scheduled={...row,coupon_id:id(2),external_id:gid(2),status:'scheduled',starts_at:'2027-01-01T00:00:00Z',ends_at:null,display:{details:['Active from 2027-01-01']}};
    const read=async()=> (await db.query(`select c.status, c.enabled,c.claim_limit, c.ends_at::date::text as ends,
      f.status as issuer, c.starts_at is not distinct from f.starts_at and c.ends_at is not distinct from f.ends_at as aligned,
      d.display, c.synced_at::text as synced from hommio_coupon c join fc_coupon_campaign f on c.campaign_id=f.campaign_id
      left join hommio_shopify_coupon_display d on d.coupon_id=c.id order by c.id`)).rows;
    const initial=await read();
    await refresh([row,scheduled,{...row,coupon_id:id(3)},{...row,coupon_id:id(4),external_id:'excel:local'},
      {...row,coupon_id:id(5),external_id:gid(5)}]);
    const saved=await read();
    assert.deepEqual(saved.slice(2),initial.slice(2));
    assert.deepEqual(saved[0],{status:'active',enabled:false,claim_limit:3,ends:'2026-12-31',issuer:'active',aligned:true,display:row.display,synced:saved[0].synced});
    assert.deepEqual(saved[1],{status:'scheduled',enabled:false,claim_limit:3,ends:null,issuer:'paused',aligned:true,display:scheduled.display,synced:saved[1].synced});
    await refresh([row,scheduled]);
    assert.deepEqual(await read(),saved);
    await assert.rejects(refresh([{...row,status:'expired'},{...scheduled,display:[]}]));
    assert.deepEqual(await read(),saved);
    await refresh([{...row,status:'expired'}]);
    assert.equal((await read())[0].issuer,'paused');
    assert.equal((await read())[0].status,'expired');
    assert.equal((await db.query("select has_function_privilege('authenticated','public.hommio_refresh_shopify_coupons(bigint,jsonb)','execute') as allowed")).rows[0].allowed,false);
  } finally {await db.close();}
});
