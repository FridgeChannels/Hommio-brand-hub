const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

const migration = name => readFileSync(resolve(__dirname,'../../supabase/migrations',name+'.sql'),'utf8');

test('shopping rewards follow the magnet across device operations, reset at Eastern midnight and honor overrides',async()=>{
  const db=new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table customer(id bigint primary key,nickname text);
      create table hommio_card(customer_id bigint,sn text,box_id uuid,primary key(customer_id,sn));
      create table magnet(customer_id bigint,sn text);
      create table hommio_box(id uuid default gen_random_uuid(),customer_id bigint,order_id uuid default gen_random_uuid());
      create table hommio_order_channel(order_id uuid,customer_id bigint,channel text);
      create table hommio_list_item(id uuid primary key,customer_id bigint,sn text,label text,created_at timestamptz default now());
      create table hommio_dimension_value(customer_id bigint,sn text,dimension_key text,value text);
      create table hommio_action_def(key text,active boolean);
      create table hommio_brand_action(customer_id bigint,action_key text,points int,enabled boolean,max_points int);
      create table hommio_point_ledger(customer_id bigint,sn text,action_key text,points int,created_at timestamptz);
      create table hommio_event(customer_id bigint,sn text,channel text,name text,occurred_at timestamptz,properties jsonb);
      create table hommio_sn_dimension(key text,source text);
      create function hommio_toki_program(bigint,text) returns boolean language sql as 'select false';
      insert into customer values (7,'Test shop');
      insert into hommio_box(customer_id) values(7);
      insert into hommio_order_channel select order_id,customer_id,'dtc' from hommio_box;
      insert into magnet values(7,'A'),(7,'B');
      insert into hommio_card select m.customer_id,m.sn,b.id from magnet m join hommio_box b using(customer_id);
    `);
    await db.exec(migration('20261202140000_hommio_device_sessions'));
    await db.exec(migration('20261203060927_hommio_shopping_points'));
    const earning=migration('20261207163000_hommio_earn_actions');
    await db.exec(earning.slice(earning.indexOf('create function public.hommio_earning_item_label('),
      earning.indexOf('create or replace function public.hommio_toki_reserve(')));
    await db.exec(migration('20261209040000_hommio_eastern_workspace_time'));
    // Control only the operation timestamp. Keep the production list RPC, trigger, and day boundaries.
    await db.exec(`
      alter table hommio_list_operation alter column created_at set default current_setting('test.operation_time')::timestamptz;
      insert into hommio_action_def values('add_shopping_item',true);
      insert into hommio_brand_action(customer_id,action_key,points,enabled,shopping_points_published_at)
        values(7,'add_shopping_item',5,true,'2026-12-01');
    `);
    const at=iso=>db.query("select set_config('test.operation_time',$1,false)",[iso]);
    const balance=async sn=>(await db.query("select coalesce(sum(points),0)::int as total from hommio_point_ledger where sn=$1 and action_key='add_shopping_item'",[sn])).rows[0].total;
    // The edit RPC accepts a magnet SN and independent operation IDs, not a device ID.
    const client=sn=>({
      add: (label,id=randomUUID(),op=randomUUID())=>db.query("select hommio_edit_list(7,$1,$2,$3,'add',$4,null,null)",[sn,op,id,label]),
      remove: id=>db.query("select hommio_edit_list(7,$1,$2,$3,'remove',null,null,1)",[sn,randomUUID(),id]),
    });
    const first=client('A'),second=client('A'),other=client('B');
    const item=randomUUID(),op=randomUUID();
    await at('2027-03-14T05:00:00Z');
    await first.add('Milk',item,op);
    await first.add('Milk',item,op);
    assert.equal(await balance('A'),5);
    await first.remove(item);
    await second.add('Milk');
    await first.add('Milk');
    await second.add('Bread');
    assert.equal(await balance('A'),5);
    await other.add('Milk');
    assert.equal(await balance('B'),5);
    // Spring DST transition makes this a 23-hour day.
    await at('2027-03-15T03:59:59Z');
    await second.add('Pears');
    assert.equal(await balance('A'),5);
    await at('2027-03-15T04:00:00Z');
    await second.add('Milk');
    assert.equal(await balance('A'),10);
    await db.exec('update hommio_brand_action set max_completions_per_day=2');
    await first.add('  MILK  ');
    assert.equal(await balance('A'),10);
    await first.add('Bread');
    await second.add('Pears');
    assert.equal(await balance('A'),15);
    assert.equal((await db.query("select count(*)::int as n from hommio_event where sn='A' and name='add_shopping_item'")).rows[0].n,9);
  } finally {await db.close();}
});
