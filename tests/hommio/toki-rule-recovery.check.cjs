const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const migration=name=>readFileSync(join(__dirname,'../../supabase/migrations',name+'.sql'),'utf8');

test('an unconfirmed creation needs two complete absence checks and never clears an owned or sent rule',async()=>{
  const db=new PGlite();
  try{
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table customer(id bigint primary key);
      create table hommio_integration(customer_id bigint,provider text,status text,toki_shop_domain text,secret_ref text,toki_reauthorization_required boolean default false);
      create table customer_shopify_config(customer_id bigint,shop_domain text,status text);
      insert into customer values(836);
      insert into hommio_integration values(836,'toki','ready','qa.myshopify.com','fixture',false);
      insert into customer_shopify_config values(836,'qa.myshopify.com','active');`);
    const legacy=migration('20261205074237_hommio_toki_activity_events');
    await db.exec(legacy.slice(0,legacy.indexOf('create function public.hommio_toki_want_rule')));
    await db.exec(legacy.slice(legacy.indexOf('create function public.hommio_claim_toki_rule'),legacy.indexOf('create function public.hommio_toki_capture_event')));
    await db.exec(migration('20261223033940_hommio_toki_rule_recovery'));
    await db.exec(migration('20261223035142_hommio_toki_reconciliation_worker'));
    await db.exec(migration('20261223120200_hommio_open_card_readback'));
    const insert=async(key,external=null)=> (await db.query(`insert into hommio_toki_activity_rule(customer_id,shop_domain,rule_key,desired,version,attempted_version,attempted_desired,sync_status,external_id)
      values(836,'qa.myshopify.com',$1,'{"points":10}',2,1,'{"points":5}','verify',$2) returning id`,[key,external])).rows[0].id;
    const id=await insert('open_card');
    assert.equal((await db.query('select * from hommio_claim_toki_rule(836)')).rows.length,0,'legacy worker must leave unknown writes for recovery');
    const claim=async()=> (await db.query('select * from hommio_claim_toki_rule_reconciled(836)')).rows[0];
    const state=async(id)=> (await db.query('select * from hommio_toki_activity_rule where id=$1',[id])).rows[0];
    const finish=async(job,missing,error='ACTIVITY_NOT_FOUND',rejected=false,ok=false,external=null)=>db.query(
      'select hommio_finish_toki_rule_reconciled($1,$2,$3,$4,$5,$6,$7,$8)',[job.id,job.lease,job.version,external,ok,rejected,missing,error]);
    let job=await claim();
    assert.equal(job.verify_only,true);
    await finish(job,true);
    assert.equal((await state(id)).attempted_version,1);
    assert.equal((await state(id)).sync_status,'verify');
    assert.equal(await claim(),undefined);
    await db.query(`update hommio_toki_activity_rule set verification_missing_at=now()-interval '2 minutes', next_at=now() where id=$1`,[id]);
    job=await claim();
    assert.equal(job.version,1);
    await finish({...job,lease:'11111111-1111-4111-8111-111111111111'},true);
    assert.equal((await state(id)).attempted_version,1);
    await finish(job,true);
    assert.equal((await state(id)).attempted_version,null);
    assert.equal((await state(id)).sync_status,'pending');
    job=await claim();
    assert.equal(job.version,2);
    assert.equal(job.verify_only,false);
    assert.equal(job.desired.points,10);
    assert.equal((await db.query('select hommio_toki_rule_mark_write($1,$2,$3) as marked',[id,job.lease,job.version])).rows[0].marked,true);
    await finish(job,false,null,false,true,'new-activity');
    assert.equal((await state(id)).sync_status,'ready');
    assert.equal((await state(id)).synced_version,2);
    assert.equal((await state(id)).external_id,'new-activity');
    assert.equal((await state(id)).last_sync_error,null);

    await db.query("update hommio_toki_activity_rule set version=3,attempted_version=3,attempted_desired=desired,sync_status='verify',next_at=now() where id=$1",[id]);
    job=await claim();
    await finish(job,false,'MAPPED_SETTINGS_MISMATCH',false,false,'new-activity');
    assert.ok((await state(id)).verification_missing_at);
    assert.equal((await state(id)).attempted_version,3);
    await db.query("update hommio_toki_activity_rule set verification_missing_at=now()-interval '3 minutes',next_at=now() where id=$1",[id]);
    job=await claim();
    await finish(job,false,'MAPPED_SETTINGS_MISMATCH',false,false,'new-activity');
    assert.equal((await state(id)).sync_status,'pending');
    job=await claim();
    assert.equal(job.verify_only,false);
    assert.equal(job.external_id,'new-activity');
    await finish(job,false,null,false,true,'new-activity');

    const mapped=await insert('first_nfc_tap','owned');
    job=await claim();
    await finish(job,true);
    assert.equal((await state(mapped)).attempted_version,1);
    assert.equal((await state(mapped)).verification_missing_at,null);
    const sent=await insert('add_shopping_item');
    await db.query(`insert into hommio_toki_activity_event(rule_id,rule_version,rule_snapshot,operation_id,shopper,subject,occurred_at,state,activity_id)
      values($1,1,'{}',gen_random_uuid(),'customer','item',now(),'verify','unknown-activity')`,[sent]);
    job=await claim();
    assert.equal(job.id,sent);
    await finish(job,true);
    assert.equal((await state(sent)).attempted_version,1);
    assert.equal((await state(sent)).verification_missing_at,null);
    const denied=await insert('complete_recipe');
    job=await claim();
    assert.equal(job.id,denied);
    await finish(job,false,'BAD_USER_INPUT',true);
    assert.equal((await state(denied)).sync_status,'retry');
    assert.equal((await state(denied)).last_sync_error,'BAD_USER_INPUT');
    assert.equal((await state(denied)).attempted_version,null);
    assert.equal((await db.query(`select has_function_privilege('anon','hommio_finish_toki_rule_reconciled(uuid,uuid,bigint,text,boolean,boolean,boolean,text)','execute') as allowed`)).rows[0].allowed,false);
  }finally{await db.close();}
});

test('Toki native open rewards reserve once per Eastern day and first tap once per member',async()=>{
  const db=new PGlite();
  try{
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table hommio_action_def(key text,active boolean);
      create table hommio_integration(customer_id bigint,provider text,status text,toki_shop_domain text,toki_reauthorization_required boolean);
      create table hommio_brand_action(customer_id bigint,action_key text,enabled boolean,points integer,earning_points_published_at timestamptz,shopping_points_published_at timestamptz);
      create table hommio_toki_activity_rule(customer_id bigint,rule_key text,shop_domain text,desired jsonb,sync_status text,version bigint,synced_version bigint,external_id text);
      create table hommio_toki_action_once(customer_id bigint,action_key text,operation_id uuid,shopper text,subject text,created_at timestamptz default clock_timestamp(),primary key(customer_id,action_key,operation_id));
      create function hommio_toki_legacy_reserve(bigint,text,text,uuid,text) returns integer language sql as 'select 0';
      insert into hommio_action_def values('open_card',true),('first_nfc_tap',true);
      insert into hommio_integration values(836,'toki','ready','qa.myshopify.com',false);
      insert into hommio_brand_action values(836,'open_card',true,10,now(),null),(836,'first_nfc_tap',true,50,now(),null);
      insert into hommio_toki_activity_rule values(836,'open_card','qa.myshopify.com','{"enabled":true,"daily":null}','ready',2,2,'daily'),(836,'first_nfc_tap','qa.myshopify.com','{"enabled":true,"daily":null}','ready',1,1,'first');`);
    const earning=migration('20261207163000_hommio_earn_actions');
    const reserve=earning.slice(earning.indexOf('create or replace function public.hommio_toki_reserve('),earning.indexOf('create or replace function public.hommio_toki_card_action('));
    await db.exec(reserve.replaceAll("date_trunc('day',now(),'UTC')","date_trunc('day',now(),'America/New_York')"));
    await db.exec(migration('20261223034703_hommio_toki_open_daily_guard'));
    await db.exec("select set_config('hommio.toki_activity_delivery','native',false)");
    const award=async(member,key)=> (await db.query('select hommio_toki_reserve(836,$1,$2,gen_random_uuid(),\'\') as awarded',[member,key])).rows[0].awarded;
    assert.equal(await award('member-a','first_nfc_tap'),1);
    assert.equal(await award('member-a','first_nfc_tap'),0);
    assert.equal(await award('member-a','open_card'),1);
    assert.equal(await award('member-a','open_card'),0);
    assert.equal(await award('member-b','open_card'),1);
    await db.exec("update hommio_toki_action_once set created_at=date_trunc('day',now(),'America/New_York')-interval '1 second' where shopper='member-a'");
    assert.equal(await award('member-a','open_card'),1);
    assert.equal(await award('member-a','first_nfc_tap'),0);
  }finally{await db.close();}
});
