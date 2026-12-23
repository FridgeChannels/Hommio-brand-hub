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

test('lightweight survey headers count only real in-period cards and expose confirmed disabled Toki rules', async()=>{
  const db=new PGlite();
  try{
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table hommio_survey(id uuid primary key,customer_id bigint,channel text,title text,revision integer,
        lifecycle_state text,starts_at timestamptz,ends_at timestamptz,updated_at timestamptz,points integer,max_points integer,
        repeat_days integer,purpose text,sn_groups jsonb);
      create table hommio_survey_question(survey_id uuid);
      create table hommio_survey_response(survey_id uuid,sn text,created_at timestamptz);
      create table hommio_campaign_survey_completion(survey_id uuid,customer_id bigint,channel text);
      create table hommio_audience_rule(id uuid,customer_id bigint,owner_type text,owner_id uuid,kind text,box_id uuid,dimension_key text,value text,sn_filter jsonb);
      create table hommio_integration(customer_id bigint,provider text,status text,toki_shop_domain text);
      create table customer_shopify_config(customer_id bigint,shop_domain text,status text);
      create table hommio_toki_activity_rule(customer_id bigint,shop_domain text,rule_key text,sync_status text,
        version bigint,synced_version bigint,desired jsonb,external_id text);
      create function hommio_survey_reward_state(s hommio_survey,at_time timestamptz) returns table(phase text,editable boolean)
      language sql as $$ select case when s.lifecycle_state='paused' then 'Paused' else 'Active' end,true $$;
      create function hommio_points_survey_rewards(bigint) returns jsonb language sql as $$ select '[]'::jsonb $$;`);
    await db.exec(readFileSync(join(migrations,'20261223043631_hommio_survey_admin_read.sql'),'utf8'));
    for(const [n,brand,channel,phase] of [[1,1,'dtc','paused'],[2,1,'dtc','scheduled'],[3,2,'dtc','paused'],[4,1,'amazon','paused'],[5,1,'dtc','paused']]){
      await db.query(`insert into hommio_survey values($1,$2,$3,'Survey '||$4,1,$5,now()-interval '2 days',null,now(),30,null,0,null,null)`,[uuid(n),brand,channel,String(n),phase]);
    }
    await db.query(`insert into hommio_survey_question values($1),($1)` ,[uuid(1)]);
    await db.query(`insert into hommio_survey_response values($1,'A',now()),($1,'A',now()),($1,'B',now()-interval '3 days'),($1,'sample-a',now())`,[uuid(1)]);
    await db.query(`insert into hommio_campaign_survey_completion values($1,1,'dtc')`,[uuid(2)]);
    await db.exec(`insert into hommio_integration values(1,'toki','ready','same-shop'); insert into customer_shopify_config values(1,'same-shop','active');`);
    await db.query(`insert into hommio_toki_activity_rule values(1,'same-shop',$1,'ready',2,2,'{"enabled":false}','owned'),(1,'other-shop',$1,'ready',1,1,'{"enabled":true}','other'),(1,'same-shop',$2,'ready',3,2,'{"enabled":true}','active')`,['survey:'+uuid(1),'survey:'+uuid(2)]);
    const headers=(await db.query(`select hommio_admin_survey_headers(1,'dtc') as rows`)).rows[0].rows;
    assert.deepEqual(headers.map(r=>r.id).sort(),[1,2,5].map(uuid));
    assert.deepEqual(headers.find(r=>r.id===uuid(1)).summary,{filled:1,questions:[]});
    assert.equal(headers.find(r=>r.id===uuid(1)).questionCount,2);
    assert.equal(headers.find(r=>r.id===uuid(2)).hasHistory,true);
    assert.equal(headers.find(r=>r.id===uuid(5)).hasHistory,false);
    assert.deepEqual((await db.query(`select hommio_admin_survey_headers(1,'dtc',$1) as rows`,[uuid(3)])).rows[0].rows,[]);
    const rewards=(await db.query('select hommio_points_survey_rewards(1) as rows')).rows[0].rows;
    assert.equal(rewards.find(r=>r.id===uuid(1)).tokiEnabled,false);
    assert.equal(rewards.find(r=>r.id===uuid(1)).tokiMapped,true);
    assert.equal(rewards.find(r=>r.id===uuid(2)).tokiSync,'unknown');
    await db.exec('set role anon');
    await assert.rejects(db.query(`select hommio_admin_survey_headers(1,'dtc')`),{code:'42501'});
  }finally{await db.close();}
});
