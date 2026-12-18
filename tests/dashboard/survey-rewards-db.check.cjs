const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {PGlite} = require('@electric-sql/pglite');

const migrations = join(__dirname,'../../supabase/migrations');
const uuid = n => '10000000-0000-4000-8000-'+String(n).padStart(12,'0');

test('survey rewards preserve lifecycle, ownership, historical submissions and atomic earning rule saves', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table hommio_survey(id uuid primary key,customer_id bigint,channel text,title text,revision integer default 0,
        lifecycle_state text,starts_at timestamptz,ends_at timestamptz,updated_at timestamptz,points integer,max_points integer);
      create table hommio_survey_response(survey_id uuid);
      create table hommio_campaign_survey_completion(survey_id uuid,customer_id bigint,channel text);
      create table hommio_integration(customer_id bigint,provider text,status text,toki_shop_domain text);
      create table customer_shopify_config(customer_id bigint,shop_domain text,status text);
      create table hommio_toki_activity_rule(customer_id bigint,shop_domain text,rule_key text,sync_status text);
      create table applied_actions(customer_id bigint,actions jsonb);
      create function hommio_toki_program(bigint,text) returns boolean language sql as $f$ select $1=3 and $2='dtc' $f$;
      create function hommio_publish_points(bigint,jsonb,jsonb) returns integer language plpgsql as $f$
      begin
        if $2->0->>'key'='invalid' then raise exception 'An earning rule changed.' using errcode='55000'; end if;
        insert into public.applied_actions values($1,$2); return jsonb_array_length($2);
      end $f$;
      create function hommio_publish_program_points(bigint,jsonb,jsonb,boolean) returns integer language sql as $f$
        select public.hommio_publish_points($1,$2,$3) $f$;
    `);
    const touch = readFileSync(join(migrations,'20261203024343_hommio_survey_lifecycle.sql'),'utf8')
      .match(/create function public\.hommio_touch_survey[\s\S]+?execute function public\.hommio_touch_survey\(\);/)[0];
    await db.exec(touch);
    await db.exec(readFileSync(join(migrations,'20261209074417_hommio_points_survey_rewards.sql'),'utf8'));
    await db.exec(readFileSync(join(migrations,'20261218054803_hommio_edit_unanswered_active_survey_rewards.sql'),'utf8'));
    for (const [n,brand,channel,state,start,end,points] of [
      [1,1,'dtc','draft',null,null,null],[2,1,'dtc','scheduled','1 day',null,5],
      [3,1,'dtc','scheduled','-1 day',null,6],[4,1,'dtc','paused','-1 day',null,7],
      [5,1,'dtc','paused','-2 days',null,8],[6,1,'dtc','scheduled','-2 days','-1 day',9],
      [7,2,'dtc','draft',null,null,null],[8,1,'amazon','draft',null,null,null],
      [9,1,'dtc','draft',null,null,0],[10,3,'dtc','scheduled','1 day',null,4],
      [11,1,'dtc','scheduled','-1 day',null,null],[12,1,'dtc','scheduled','-1 day',null,null],
    ]) {
      await db.query(`insert into hommio_survey(id,customer_id,channel,lifecycle_state,title,starts_at,ends_at,points)
        values ($1,$2,$3,$4,$5,now()+$6::interval,now()+$7::interval,$8)`,[uuid(n),brand,channel,state,'Survey '+n,start,end,points]);
    }
    await db.query('insert into hommio_survey_response values($1)',[uuid(5)]);
    await db.query('insert into hommio_campaign_survey_completion values($1,1,\'dtc\')',[uuid(9)]);
    await db.query('insert into hommio_survey_response values($1)',[uuid(11)]);
    await db.query('insert into hommio_campaign_survey_completion values($1,1,\'dtc\')',[uuid(12)]);
    await db.exec("insert into hommio_integration values (3,'toki','ready','current-shop'); insert into customer_shopify_config values (3,'current-shop','active');");
    await db.query("insert into hommio_toki_activity_rule values (3,'current-shop',$1,'ready'),(3,'old-shop',$1,'retry')",['survey:'+uuid(10)]);
    const read = async brand => (await db.query('select hommio_points_survey_rewards($1) as rewards',[brand])).rows[0].rewards;
    const save = async (rewards,actions=[],brand=1,toki=false) => (await db.query(
      'select hommio_save_points_survey_rewards($1,$2,$3,$4) as saved',[brand,JSON.stringify(actions),JSON.stringify(rewards),toki]
    )).rows[0].saved;
    const change = (n,points,maxPoints=null,revision=0) => ({id:uuid(n),revision,points,maxPoints});
    const rows = new Map((await read(1)).map(row=>[row.id,row]));
    assert.deepEqual([...rows.keys()].sort(),[1,2,3,4,5,6,9,11,12].map(uuid));
    assert.deepEqual([1,2,3,4,5,6,9].map(n=>[rows.get(uuid(n)).phase,rows.get(uuid(n)).editable]),
      [['Draft',true],['Upcoming',true],['Active',true],['Paused',true],['Paused',false],['Ended',false],['Draft',false]]);
    assert.equal((await read(3))[0].tokiSync,'ready');
    for (const n of [5,6,7,8,9,11,12]) await assert.rejects(save([change(n,12)]),{code:'55000'});
    const active = await save([change(3,12)]);
    assert.deepEqual(active.surveyRewards.find(row=>row.id===uuid(3)),{
      ...rows.get(uuid(3)),revision:1,points:12,
    });
    assert.equal((await db.query('select lifecycle_state from hommio_survey where id=$1',[uuid(3)])).rows[0].lifecycle_state,'scheduled');
    await db.query('insert into hommio_survey_response values($1)',[uuid(3)]);
    await assert.rejects(save([change(3,13,null,1)]),{code:'55000'});
    await assert.rejects(save([change(10,4,7)],[],3,true),{code:'22023'});
    await assert.rejects(save([change(1,7),change(5,7)]),{code:'55000'});
    await assert.rejects(save([change(1,7)],[{key:'invalid'}]),{code:'55000'});
    assert.equal((await read(1)).find(row=>row.id===uuid(1)).points,null);
    const combined = await save([change(1,7),change(2,10,20)],[{key:'open_card'}]);
    assert.equal(combined.updated,3);
    assert.deepEqual(combined.surveyRewards.filter(row=>[uuid(1),uuid(2)].includes(row.id)).map(row=>[row.points,row.revision]).sort(),[[10,1],[7,1]]);
    assert.equal((await db.query('select lifecycle_state from hommio_survey where id=$1',[uuid(2)])).rows[0].lifecycle_state,'scheduled');
    assert.equal((await save([change(1,7)])).surveyRewards.find(row=>row.id===uuid(1)).revision,1);
    await assert.rejects(save([change(1,8)]),{code:'55000'});
    const cleared = await save([change(1,null,null,1)]);
    assert.equal(cleared.surveyRewards.find(row=>row.id===uuid(1)).points,null);
    await db.exec('set role anon;');
    await assert.rejects(read(1),{code:'42501'});
  } finally {await db.close();}
});
