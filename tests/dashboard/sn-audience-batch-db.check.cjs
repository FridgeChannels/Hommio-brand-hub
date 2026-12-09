const assert = require('node:assert/strict');
const {readFileSync,readdirSync} = require('node:fs');
const path = require('node:path');
const {test} = require('node:test');
const {PGlite} = require(process.env.AUDIENCE_PGLITE_MODULE || '@electric-sql/pglite');
const dir = path.join(__dirname,'../../supabase/migrations');
const original = readFileSync(path.join(dir,'20261204063654_hommio_sn_audience.sql'),'utf8');
const id = n => '00000000-0000-4000-8000-'+String(n).padStart(12,'0');

test('registered card ranges, label intersections and published experiences share the same scope', async () => {
  const db = new PGlite();
  const lookup = async (sql,args=[]) => (await db.query(sql,args)).rows;
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table hommio_box(id uuid primary key,customer_id bigint,order_id int,box_code text);
      create table hommio_order_channel(customer_id bigint,order_id int,channel text);
      create table hommio_card(customer_id bigint,box_id uuid,sn text,created_at timestamptz,magnet_id int);
      create table hommio_card_import(customer_id bigint,box_id uuid,serials text[]);
      create table hommio_sn_dimension(key text,multiple boolean,choices text[]);
      create table hommio_campaign(id uuid,customer_id bigint,channel text,status text,sn_groups jsonb,starts_at timestamptz,ends_at timestamptz,draft_payload jsonb);
      create function hommio_sn_facts(bigint,text,text) returns jsonb language sql as $f$ select case when $3 in ('A','C') then '{"household_size":["2"]}'::jsonb else '{}'::jsonb end $f$;
      create function hommio_sn_catalog(bigint,text) returns jsonb language sql as $f$ select '[]'::jsonb $f$;
      insert into hommio_sn_dimension values ('household_size',false,array['2']);
      insert into hommio_order_channel values (1,1,'dtc'),(1,2,'amazon'),(2,3,'dtc');
    `);
    await db.exec(original.match(/create view public.hommio_sn_registered[\s\S]+?;/)[0]);
    for (const name of ['matches','group_match','count_groups','validate_groups','preview','preview_card','memberships']) {
      await db.exec(original.match(new RegExp('create function public.hommio_sn_'+name+'\\([\\s\\S]+?\\$\\$;'))[0]);
    }
    const patch = readdirSync(dir).find(n=>n.endsWith('_hommio_audience_batch_scope.sql'));
    if (patch) await db.exec(readFileSync(path.join(dir,patch),'utf8'));
    for (const [i,owner,order,sn] of [[1,1,1,'A'],[2,1,1,'B'],[3,1,1,'C'],[4,1,2,'X'],[5,2,3,'Y']]) {
      await db.query('insert into hommio_box values ($1,$2,$3,$4)',[id(i),owner,order,'Box '+i]);
      await db.query('insert into hommio_card values ($1,$2,$3,now(),1)',[owner,id(i),sn]);
      await db.query('insert into hommio_card_import values ($1,$2,array[$3])',[owner,id(i),sn]);
    }
    const group = (i,scope,batches,filters=[])=>({id:id(100+i),name:'Audience '+i,type:'custom',cardScope:scope,batchIds:batches,filters,exclusions:[],experience:{title:'Experience '+i}});
    const rule = [[{filter:'household_size',operator:'is',values:['2']}]];
    const groups = [group(1,'all',[]),group(2,'batches',[id(1),id(2)],rule),group(3,'batches',[id(2),id(3)])];
    const preview = async gs=>(await lookup("select hommio_sn_preview(1,'dtc',$1) report",[JSON.stringify(gs)]))[0].report;
    const report=await preview(groups);
    assert.deepEqual(report.groups.map(g=>g.final),[3,1,2]);
    assert.deepEqual([report.eligible,report.matching,report.unique,report.overlapping],[3,6,3,3]);
    const editor=(await lookup("select hommio_sn_group_editor(1,'dtc') editor"))[0].editor;
    assert.deepEqual(editor.batches.map(x=>x.id),[id(1),id(2),id(3)]);
    await db.query("insert into hommio_campaign values ($1,1,'dtc','published',$2,now()-interval '1 hour',now()+interval '1 hour')",[id(999),JSON.stringify(groups)]);
    for (const [sn,indices] of [['A',[0,1]],['B',[0,2]],['C',[0,2]],['X',[]],['Y',[]],['unknown',[]]]) {
      const rows=await lookup("select hommio_sn_preview_card(1,'dtc',$1,$2) hits",[sn,JSON.stringify(groups)]);
      const hits=await lookup("select group_id from hommio_sn_memberships(1,'dtc',$1) order by group_position",[sn]);
      assert.deepEqual(rows[0].hits.map(x=>x.id),indices.map(i=>groups[i].id));
      assert.deepEqual(hits.map(x=>x.group_id),indices.map(i=>groups[i].id));
    }
    const saveDraft = g => db.query("update hommio_campaign set draft_payload=$1 where id=$2",[JSON.stringify({audienceMode:'groups',audienceVersion:'sn-v1',audienceGroups:[g]}),id(999)]);
    await saveDraft(group(4,'batches',[]));
    await assert.rejects(saveDraft(group(4,'batches',[id(4)])));
    const legacy={...groups[1]}; delete legacy.cardScope; delete legacy.batchIds;
    assert.equal((await preview([legacy])).unique,2);
    await assert.rejects(preview([{...legacy,filters:[]}]));
    for (const ids of [[],[id(4)],[id(5)],[id(99)],['bad'],[id(1),id(1)]]) await assert.rejects(preview([group(4,'batches',ids)]));
    await assert.rejects(preview([group(4,'typo',[])]));
    await assert.rejects(preview([group(4,'all',[id(1)])]));
    assert.equal((await preview([{...groups[0],exclusions:rule}])).unique,0);

    await db.exec(`
      create table hommio_event(customer_id bigint,channel text,sn text,name text,occurred_at timestamptz,properties jsonb);
      create table hommio_list_item(customer_id bigint,sn text,label text,purchased boolean,created_at timestamptz);
      create table hommio_product(id uuid,external_id text,customer_id bigint,channel text,title text,status text,product_type text,product_types text[]);
      create table hommio_recipe_channel(customer_id bigint,channel text,recipe_id uuid,enabled boolean,audience_meals text[]);
      create table hommio_recipe_ingredient(recipe_id uuid,name text,aliases text[]);
      create table hommio_survey(id uuid,customer_id bigint,channel text);
      create table hommio_survey_response(id uuid,survey_id uuid,question_id uuid,sn text,created_at timestamptz,answer text);
      create table hommio_survey_question(id uuid,survey_id uuid,audience_key text,options text[]);
      create table hommio_community_save(customer_id bigint,sn text,post_id uuid,saved_at timestamptz);
      create table hommio_visible_community_post(id uuid,customer_id bigint,channel text,topics text[],source text);
      create table hommio_dimension_def(key text,label text);
      alter table hommio_sn_dimension add column position int,add column source text;
      insert into hommio_sn_dimension values ('shopping_list_interest',true,null,2,'Shopping'),('engagement_level',false,array['Occasional'],3,'Activity');
      insert into hommio_dimension_def select key,key from hommio_sn_dimension;
      update hommio_card set created_at=now()-interval '10 days';
      alter function hommio_sn_count_groups(bigint,text,jsonb) rename to hommio_count_household_groups;
      insert into hommio_event values (1,'dtc','A','open_card',now()-interval '1 day','{}'),
        (1,'dtc','A','claim_coupon',now()-interval '1 day','{"coupon_id":"test"}'),
        (1,'dtc','B','open_card',now()-interval '1 day','{"demo":true}'),
        (2,'dtc','C','open_card',now()-interval '1 day','{}');
      insert into hommio_list_item values (1,'A','Oats',false,now()-interval '1 day'),
        (1,'B','Oats',true,now()-interval '1 day'),(1,'C','Coffee',false,now()-interval '11 days');
      insert into hommio_product values ('${id(80)}','sku',1,'dtc','Oats','active','Pantry',array['Breakfast']);
      insert into hommio_recipe_channel values (1,'dtc','${id(81)}',true,array['Breakfast']);
      insert into hommio_recipe_ingredient values ('${id(81)}','Rolled oats',array['Oats']);
      insert into hommio_event values (1,'dtc','A','complete_recipe',now()-interval '1 day','{"recipe_id":"${id(81)}"}'),
        (1,'dtc','A','purchase_cta_click',now()-interval '1 day','{"product_id":"sku"}');
      insert into hommio_visible_community_post values ('${id(82)}',1,'dtc',array['Fitness'],'product_review');
      insert into hommio_community_save values (1,'A','${id(82)}',now()-interval '1 day');
      insert into hommio_survey values ('${id(83)}',1,'dtc');
      insert into hommio_survey_question values ('${id(84)}','${id(83)}','household_size',array['1','2']);
      insert into hommio_survey_response values ('${id(85)}','${id(83)}','${id(84)}','A',now()-interval '1 day','2');
      insert into hommio_card_import values (1,'${id(1)}',array['A','A','C']);
      insert into hommio_card values (1,'${id(1)}','U',now(),1),(1,'${id(1)}','V',now(),null);
      insert into hommio_card_import values (1,'${id(1)}',array['V']);
    `);
    const baselineFacts = original.match(/create function public.hommio_sn_facts\([\s\S]+?\$\$;/)[0]
      .replace('hommio_sn_facts','baseline_audience_facts');
    await db.exec(baselineFacts);
    const baselineCatalog = original.match(/create function public.hommio_sn_catalog\([\s\S]+?\$\$;/)[0]
      .replace('hommio_sn_catalog','baseline_audience_catalog').replace('hommio_sn_facts','baseline_audience_facts');
    await db.exec(baselineCatalog);
    const migration=readdirSync(dir).find(name=>name.endsWith('_hommio_bulk_audience_evidence.sql'));
    await db.exec(readFileSync(path.join(dir,migration),'utf8'));
    const expected=await lookup("select sn,box_id,baseline_audience_facts(1,'dtc',sn) tags from hommio_sn_registered where customer_id=1 and channel='dtc' order by sn");
    assert.deepEqual(await lookup("select * from hommio_bulk_audience_cards(1,'dtc',true) order by sn"),expected);
    assert.deepEqual(expected.map(card=>card.sn),['A','B','C']);
    assert.equal(expected[0].tags.purchase_intent[0],'High');
    assert.deepEqual((await lookup("select sn from hommio_bulk_audience_cards(1,'amazon',false)")),[{sn:'X'}]);
    const readCount=groups=>lookup("select hommio_count_household_groups(1,'dtc',$1) value",[JSON.stringify(groups)]).then(rows=>rows[0].value);
    assert.equal((await readCount(groups)).unique,3);
    assert.equal((await readCount([groups[1]])).unique,1);
    assert.equal((await readCount([{...groups[0],exclusions:rule}])).unique,0,'unknown household size cannot pass a size exclusion');
    const [{catalog:bulkCatalog}]=await lookup("select hommio_card_dimension_catalog(1,'dtc') catalog");
    const [{catalog:oldCatalog}]=await lookup("select baseline_audience_catalog(1,'dtc') catalog");
    assert.deepEqual(bulkCatalog,oldCatalog);
    assert.equal(bulkCatalog.find(d=>d.key==='shopping_list_interest').options.find(o=>o.value==='item:rolled oats').cards,1);

    await db.exec(`
      create function public.hommio_personal_filters(jsonb) returns table(key text) language sql immutable as $f$
        select 'toki_tier' where $1 @? '$[*].filters[*][*] ? (@.filter == "toki_tier")'
      $f$;
      create function public.hommio_personal_options(bigint,text) returns table(key text,id text,label text)
        language sql stable as $f$ select 'toki_tier','level-1','Silver' where $2='dtc' $f$;
      insert into hommio_sn_dimension values
        ('recipe_interest',true,array['Breakfast','Dinner'],4,'Recipes'),
        ('toki_tier',false,null,5,'Membership');
      insert into hommio_dimension_def values ('recipe_interest','Recipe Interest'),('toki_tier','TOKI');
      update hommio_sn_dimension set choices=array['1','2'] where key='household_size';
      create table hommio_device_session(customer_id bigint,sn text,expires_at timestamptz);
    `);
    const snapshotMigration=readdirSync(dir).find(name=>name.endsWith('_hommio_banner_audience_estimates.sql'));
    await db.exec(readFileSync(path.join(dir,snapshotMigration),'utf8'));
    const estimate=async (gs,snapshot=null,channel='dtc')=>(await lookup(
      'select hommio_banner_audience_estimate(1,$1,$2,$3) result',[channel,JSON.stringify(gs),snapshot],
    ))[0].result;
    assert.deepEqual(await estimate(groups),{pending:true});
    const refresh=async channel=>(await lookup('select hommio_refresh_banner_audience_snapshot(1,$1) id',[channel]))[0].id;
    const dtc=await refresh('dtc'),amazon=await refresh('amazon');
    const recipes=[[{filter:'recipe_interest',operator:'all',values:['Breakfast','Dinner']}]];
    const includeBreakfast=[[{filter:'recipe_interest',operator:'any',values:['Breakfast','Dinner']}]];
    const negative=[[{filter:'recipe_interest',operator:'none',values:['Dinner']}]];
    const scalarNegative=[[{filter:'household_size',operator:'is_not',values:['1']}]];
    for(const selected of [groups,[group(4,'all',[],recipes)],[group(4,'all',[],includeBreakfast)],
      [group(4,'batches',[id(1)],negative)],[group(4,'all',[],scalarNegative)],
      [{...groups[0],exclusions:rule}],
      [group(4,'all',[],[...rule,...includeBreakfast])],
      [group(4,'all',[],[[...rule[0],...includeBreakfast[0]]])]]) {
      const actual=await estimate(selected,dtc), reference=await readCount(selected);
      assert.equal(actual.snapshotId,dtc);
      for(const field of ['eligible','matching','unique','overlapping','groups'])assert.deepEqual(actual[field],reference[field]);
    }
    assert.equal((await estimate(groups,amazon)).snapshotId,dtc,'a foreign-channel version cannot be used');
    const tokiMigration=readdirSync(dir).find(name=>name.endsWith('_hommio_banner_toki_zero_estimate.sql'));
    await db.exec(readFileSync(path.join(dir,tokiMigration),'utf8'));
    const tierRule=[[{filter:'toki_tier',operator:'is',values:['level-1']}]];
    const tokiBatch=group(4,'batches',[id(2)],tierRule);
    const zero=await estimate([tokiBatch]);
    assert.equal(zero.unique,0);
    assert.deepEqual(zero.groups[0],{id:tokiBatch.id,matching:0,final:0,excluded:0});
    assert.equal((await estimate([tokiBatch,groups[0]])).unique,3);
    await db.exec("insert into hommio_device_session values (1,'A',now()+interval '1 hour'),(1,'B',now()-interval '1 hour')");
    assert.equal((await estimate([tokiBatch])).unique,0,'a different batch and an expired session do not count');
    const needsLogin=await estimate([group(4,'all',[],tierRule)]);
    assert.equal(needsLogin.unique,null);
    assert.equal(needsLogin.groups[0].requiresLogin,true);
    assert.equal((await estimate([{...tokiBatch,filters:[...tierRule,...rule]}])).unique,null,
      'a rule that can match without TOKI must not be forced to zero');

    await db.exec(`
      create table customer(id bigint primary key);
      insert into customer values (1),(2);
      create table customer_shopify_config(customer_id bigint,shop_domain text,status text);
      create table customer_klaviyo_config(customer_id bigint,segment_shop_domain text,segment_account_id text,oauth_token_ref text,segment_synced_at timestamptz);
      create table hommio_klaviyo_member_cache(customer_id bigint,shop_domain text,account_id text,token_ref text,shopper text,email_hash text,segments text[],fetched_at timestamptz);
      create table hommio_integration(customer_id bigint,provider text,toki_shop_domain text,status text,toki_reauthorization_required boolean,checked_at timestamptz,secret_ref text);
      create table hommio_toki_membership(customer_id bigint,shop_domain text,tier_id text,is_active boolean);
      alter table hommio_device_session add column shop_domain text, add column shopify_customer_id text, add column email text, add column token_hash text;
      update hommio_device_session set shop_domain='qa.example',shopify_customer_id=sn,email='test@example.test',token_hash='hash-'||sn;
      create function hommio_toki_identity(bigint,text,text) returns jsonb language sql stable as $f$
        select jsonb_build_object('shop',shop_domain,'shopper',shopify_customer_id,'secretRef','token')
        from public.hommio_device_session where customer_id=$1 and sn=$2 and token_hash=$3 and expires_at>now()
      $f$;
      insert into customer_shopify_config values (1, 'qa.example', 'active');
      insert into hommio_integration values (1,'toki','qa.example','ready',false,now()-interval '1 hour','token');
      insert into hommio_toki_membership values (1,'qa.example','level-1',true);
      insert into hommio_sn_dimension values ('klaviyo_segment',true,null,6,'Segments');
      create or replace function public.hommio_personal_options(bigint,text) returns table(key text,id text,label text)
        language sql stable as $f$ select * from (values ('toki_tier','level-1','Silver'),('klaviyo_segment','segment-a','Segment A')) v where $2='dtc' $f$;
      create or replace function public.hommio_personal_filters(jsonb) returns table(key text) language sql immutable as $f$
        select r->>'filter' from jsonb_array_elements($1) g
        cross join lateral jsonb_array_elements((g->'filters')||(g->'exclusions')) clause
        cross join lateral jsonb_array_elements(clause) r
        where r->>'filter' in ('toki_tier','klaviyo_segment')
      $f$;
      insert into customer_klaviyo_config values (1,'qa.example','account','grant',now());
      insert into hommio_klaviyo_member_cache values
        (1,'qa.example','account','grant','A',encode(sha256(convert_to('test@example.test','UTF8')),'hex'),array['segment-a'],now());
    `);
    const memberMigration=readdirSync(dir).find(name=>name.endsWith('_hommio_verified_banner_personal_labels.sql'));
    await db.exec(readFileSync(path.join(dir,memberMigration),'utf8'));
    const remember=async (hash='hash-A',shop='qa.example',tier='level-1')=>lookup(
      "select hommio_save_toki_tier_observation(1,'A',$1,$2,'A','token',now(),$3)",[hash,shop,tier]);
    await remember('unknown');
    await remember('hash-A','other.example');
    assert.equal((await lookup('select count(*) as n from hommio_toki_tier_observation'))[0].n,0);
    await remember();
    const personalSnapshot=await refresh('dtc');
    assert.equal((await estimate([group(4,'all',[],tierRule)],dtc)).snapshotId,personalSnapshot);
    assert.equal((await estimate([group(4,'all',[],tierRule)])).unique,1);
    assert.equal((await estimate([tokiBatch])).unique,0);
    const segments=[[{filter:'klaviyo_segment',operator:'any',values:['segment-a']}]];
    assert.equal((await estimate([group(4,'batches',[id(1)],segments)])).unique,1);
    assert.equal((await estimate([group(4,'all',[],[[...tierRule[0],...segments[0]]])])).unique,1);
    await db.exec("update hommio_device_session set expires_at=now()-interval '1 hour' where sn='A'");
    await refresh('dtc');
    assert.equal((await estimate([group(4,'all',[],tierRule)])).unique,0);
    assert.equal((await estimate([group(4,'all',[],segments)])).unique,0);

    await db.exec(`
      alter table hommio_card add unique(customer_id,sn);
      update hommio_device_session set expires_at=now()+interval '1 hour' where sn='A';
    `);
    const bindingMigration=readdirSync(dir).find(name=>name.endsWith('_hommio_card_binding_klaviyo_sync.sql'));
    await db.exec(readFileSync(path.join(dir,bindingMigration),'utf8'));
    const lockingMigration=readdirSync(dir).find(name=>name.endsWith('_hommio_serialize_klaviyo_card_binding.sql'));
    if (lockingMigration) await db.exec(readFileSync(path.join(dir,lockingMigration),'utf8'));
    assert.equal((await lookup("select count(*) as n from hommio_klaviyo_card_binding where customer_id=1"))[0].n,1);
    const capture=async hash=>(await lookup("select hommio_capture_klaviyo_card_binding(1,'A',$1) as saved",[hash]))[0].saved;
    assert.equal(await capture('wrong-token'),false);
    assert.equal(await capture('hash-A'),true);
    assert.equal((await lookup("select has_function_privilege('anon','hommio_capture_klaviyo_card_binding(bigint,text,text)','execute') as allowed"))[0].allowed,false);
    await db.exec("update hommio_device_session set expires_at=now()-interval '1 hour' where sn='A'");
    await refresh('dtc');
    assert.equal((await estimate([group(4,'all',[],segments)])).unique,1,'ordinary session expiry preserves the binding');
    assert.equal((await estimate([group(4,'all',[],tierRule)])).unique,0,'TOKI retains its original active session rule');
    await db.exec(`
      update hommio_device_session set expires_at=now()+interval '1 hour' where sn='A';
      insert into hommio_device_session(customer_id,sn,expires_at,shop_domain,shopify_customer_id,email,token_hash)
        values (1,'A',now()+interval '2 hours','qa.example','B','changed@example.test','hash-new');
    `);
    assert.equal(await capture('hash-new'),true);
    assert.equal(await capture('hash-A'),false,'an older login cannot replace a new shopper');
    await db.exec("select hommio_disconnect_card_session(1,'A','hash-A')");
    assert.equal((await lookup("select count(*) as n from hommio_klaviyo_card_binding where customer_id=1"))[0].n,1);
    await refresh('dtc');
    assert.equal((await estimate([group(4,'all',[],segments)])).unique,0,'a change of shopper cannot reuse the old segment');
    await db.exec(`insert into hommio_device_session(customer_id,sn,expires_at,shop_domain,shopify_customer_id,email,token_hash)
      values (1,'A',now()+interval '2 hours','qa.example','B','changed@example.test','hash-other-browser')`);
    await db.exec('begin');
    try {
      assert.equal(await capture('hash-new'),true);
      const locks="select count(*) as n from pg_locks where pid=pg_backend_pid() and locktype='advisory' and granted";
      assert.equal((await lookup(locks))[0].n,1,'binding capture serializes updates for this card');
      await db.exec("select hommio_disconnect_card_session(1,'A','hash-new')");
      assert.equal((await lookup(locks))[0].n,1,'disconnect uses the same card lock as capture');
      await db.exec('commit');
    } catch (error) {
      await db.exec('rollback');
      throw error;
    }
    assert.equal((await lookup("select count(*) as n from hommio_klaviyo_card_binding where customer_id=1"))[0].n,1);
    await db.exec('begin');
    try {
      await db.exec("select hommio_disconnect_card_session(1,'A','hash-other-browser')");
      assert.equal((await lookup("select count(*) as n from pg_locks where pid=pg_backend_pid() and locktype='advisory' and granted"))[0].n,1,'parallel disconnects serialize even without capture');
      await db.exec('commit');
    } catch (error) {
      await db.exec('rollback');
      throw error;
    }
    assert.equal((await lookup("select count(*) as n from hommio_klaviyo_card_binding where customer_id=1"))[0].n,0);
    const options=(await lookup("select hommio_banner_audience_options(1,'dtc') result"))[0].result;
    assert.equal(options.filters.find(row=>row.key==='toki_tier').options[0].label,'Silver');
    assert.deepEqual((await lookup("select hommio_sn_audience_batches(1,'dtc') result"))[0].result.map(row=>row.id),[id(1),id(2),id(3)]);

    // A larger generation exercises multiple chunks while an open editor still reads its original version.
    await db.exec(`
      insert into hommio_card select 1,'${id(1)}','QA-'||n,now(),1 from generate_series(1,3000) n;
      insert into hommio_card_import select 1,'${id(1)}',array_agg('QA-'||n) from generate_series(1,3000) n;
    `);
    await refresh('dtc');
    assert.equal((await estimate([group(4,'batches',[id(1)])])).unique,3001);
    assert.equal((await estimate([group(4,'batches',[id(1)])],dtc)).unique,1);
    assert.equal((await estimate([group(4,'batches',[id(1)],includeBreakfast)])).unique,1);
    assert.equal((await estimate([group(4,'all',[])])).unique,3003);
    const privileges=(await lookup(`select
      has_function_privilege('anon','public.hommio_banner_audience_estimate(bigint,text,jsonb,integer)','EXECUTE') as anon,
      has_function_privilege('service_role','public.hommio_banner_audience_estimate(bigint,text,jsonb,integer)','EXECUTE') as service,
      has_function_privilege('service_role','public.hommio_refresh_banner_audience_snapshot(bigint,text)','EXECUTE') as refresh`))[0];
    assert.deepEqual(privileges,{anon:false,service:true,refresh:false});
  } finally { await db.close(); }
});

test('single Campaign reads retain the list contract and isolate the brand and channel',async()=>{
  const db=new PGlite();
  try{
    await db.exec(`
      create role anon;create role authenticated;create role service_role;
      create table hommio_campaign(id uuid, customer_id bigint, channel text,name text,description text,priority int,status text,
        revision int,updated_at timestamptz,starts_at timestamptz,ends_at timestamptz,draft_payload jsonb,sn_groups jsonb,sn_publish_summary jsonb);
      create table hommio_content_block(id uuid,customer_id bigint,owner_type text,owner_id uuid,block_type text,payload jsonb,sort int);
      create table hommio_audience_rule(id uuid,customer_id bigint,owner_type text,owner_id uuid,kind text,box_id uuid,dimension_key text,value text);
    `);
    const listSql=original.match(/create or replace function public.hommio_campaign_v11_list\([\s\S]+?\$\$;/)[0];
    await db.exec(listSql);
    for(const [n,owner,channel] of [[1,1,'dtc'],[2,1,'dtc'],[3,2,'dtc'],[4,1,'amazon']]){
      await db.query('insert into hommio_campaign(id,customer_id,channel,name,draft_payload) values($1,$2,$3,$4,$5)',[id(n),owner,channel,'Campaign '+n,JSON.stringify({audienceMode:'groups'})]);
    }
    const list=async()=>(await db.query("select hommio_campaign_v11_list(1,'dtc') result")).rows[0].result;
    const before=await list();
    const file=readdirSync(dir).find(n=>n.endsWith('_hommio_campaign_audience_detail.sql'));
    if(file)await db.exec(readFileSync(path.join(dir,file),'utf8'));
    assert.deepEqual(await list(),before);
    for(const n of [1,2,3,4,5]){
      const rows=(await db.query("select hommio_campaign_v11_rows(1,'dtc',$1) result",[id(n)])).rows;
      assert.deepEqual(rows[0].result,before.filter(r=>r.id===id(n)));
    }
  }finally{await db.close();}
});
