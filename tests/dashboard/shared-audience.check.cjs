const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const {randomUUID}=require('node:crypto');

test('draft audiences persist atomically, can be reused across owners and cannot be overwritten',async t=>{
  const db=new PGlite();t.after(()=>db.close());
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table hommio_saved_audience(id uuid primary key, customer_id bigint, channel text, name text, rules jsonb, updated_at timestamptz default now());
    create table hommio_campaign(id uuid primary key, customer_id bigint, channel text,name text,status text,creation_key uuid,draft_payload jsonb,sn_groups jsonb,updated_at timestamptz default now());
    create table hommio_survey(id uuid primary key,customer_id bigint,channel text,title text,sn_groups jsonb,updated_at timestamptz default now());
    create table hommio_klaviyo_banner_source(campaign_id uuid); create table hommio_audience_rule(owner_type text,owner_id uuid);
    create table hommio_box(id uuid primary key,customer_id bigint,order_id bigint);
    create table hommio_order_channel(customer_id bigint,order_id bigint,channel text);
    create table hommio_sn_dimension(key text,multiple boolean,choices text[]);`);
  function installFunction(file,name){
    const migration=readFileSync('supabase/migrations/'+file,'utf8');
    const declaration=migration.indexOf('function public.'+name+'(');
    return db.exec(migration.slice(migration.lastIndexOf('create ',declaration),migration.indexOf('$$;',declaration)+3));
  }
  await installFunction('20261204103352_hommio_audience_batch_scope.sql','hommio_sn_validate_scope');
  await installFunction('20261205074243_hommio_personal_audience.sql','hommio_sn_validate_groups');
  await installFunction('20261214000200_hommio_banner_saved_audiences.sql','hommio_banner_save_audience');
  const historical={id:randomUUID(),type:'custom',name:'Original',cardScope:'all',batchIds:[],filters:[],exclusions:[]};
  const historyId=randomUUID(),importId=randomUUID();
  const putLegacy=(id,group)=>db.query("insert into hommio_campaign(id,customer_id,channel,name,status,draft_payload,sn_groups) values($1,1,'dtc','History','published',$2,$3)",[id,
    JSON.stringify({audienceVersion:'sn-v1',audienceGroups:[group]}),JSON.stringify([group])]);
  await putLegacy(historyId,historical);
  await putLegacy(importId,{...historical,id:randomUUID(),name:'Protected import'});
  await db.query("insert into hommio_klaviyo_banner_source values($1)",[importId]);
  await db.query("insert into hommio_survey(id,customer_id,channel,title,sn_groups) values($1,1,'amazon','Old survey',$2)",
    [randomUUID(),JSON.stringify([{...historical,name:'Old survey'}])]);
  await db.exec(readFileSync('supabase/migrations/20261222150215_hommio_shared_audiences.sql','utf8'));
  const migrated=(await db.query("select sn_groups->0->>'audienceId' as live,draft_payload->'audienceGroups'->0->>'audienceId' as draft from hommio_campaign where id=$1",[historyId])).rows[0];
  assert.ok(migrated.live);
  assert.equal(migrated.live,migrated.draft);
  assert.equal((await db.query("select count(*)::int as n from hommio_saved_audience where name='Protected import'")).rows[0].n,0);
  assert.equal((await db.query("select count(*)::int as n from hommio_saved_audience where channel='amazon'")).rows[0].n,1);
  const cardRange={libraryCandidate:true,type:'custom',cardScope:'all',batchIds:[],filters:[],exclusions:[]};
  const a={...cardRange,id:randomUUID(),name:'A'}, banner=randomUUID(), survey=randomUUID();
  const write=(id,group)=>db.query("insert into hommio_campaign(id,customer_id,channel,name,status,draft_payload) values($1,1,'dtc','Test','draft',$2) on conflict(id) do update set draft_payload=excluded.draft_payload",[id,JSON.stringify({audienceVersion:'sn-v1',audienceGroups:[group]})]);
  await write(banner,a);
  const original=(await db.query("select draft_payload->'audienceGroups'->0 as g from hommio_campaign where id=$1",[banner])).rows[0].g;
  assert.ok(original.audienceId);
  const use={...original,id:randomUUID()};
  const validateName=group=>db.query("select hommio_validate_banner_audience_names(1,'dtc',null,$1)",[JSON.stringify({audienceGroups:[group]})]);
  await validateName(use);
  await assert.rejects(validateName({...use,audienceId:randomUUID()}),{code:'23505'});
  await write(randomUUID(),use);
  await db.query("insert into hommio_survey values($1,1,'dtc','Survey',$2,now())",[survey,JSON.stringify([use])]);
  await assert.rejects(write(banner,{...original,name:'Changed'}),{code:'22023'});
  await assert.rejects(write(banner,{...original,duplicatePending:{}}),{code:'22023'});
  await assert.rejects(db.query("update hommio_saved_audience set name='Changed' where id=$1",[original.audienceId]),{code:'22023'});
  await assert.rejects(db.query("update hommio_survey set channel='amazon' where id=$1",[survey]));
  const b={...cardRange,id:randomUUID(),name:'B'};
  await db.query("update hommio_survey set sn_groups=$1 where id=$2",[JSON.stringify([b]),survey]);
  assert.deepEqual((await db.query("select name from hommio_saved_audience where name in ('A','B') order by name")).rows.map(x=>x.name),['A','B']);
  assert.deepEqual((await db.query("select draft_payload->'audienceGroups'->0 as g from hommio_campaign where id=$1",[banner])).rows[0].g,original);
});
