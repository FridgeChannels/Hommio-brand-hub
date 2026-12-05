const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync,readdirSync} = require('node:fs');
const path = require('node:path');
const {PGlite} = require(process.env.AUDIENCE_PGLITE_MODULE || '@electric-sql/pglite');
const dir=path.join(__dirname,'../../supabase/migrations');
const sql=file=>readFileSync(path.join(dir,file),'utf8');
const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');

test('two logged-in shoppers share one card submission window, with per-shopper credit and retry',async()=>{
  const db=new PGlite();
  try{
    await db.exec(`
      create table hommio_survey(id uuid primary key,customer_id bigint,channel text,title text,points int,max_points int,repeat_days int,lifecycle_state text,starts_at timestamptz,ends_at timestamptz);
      create table hommio_survey_response(survey_id uuid,question_id uuid,sn text,answer text,created_at timestamptz default now(),submission_id uuid,toki_shopper text);
      create table hommio_event(customer_id bigint,channel text,sn text,name text,occurred_at timestamptz,properties jsonb);
      create table hommio_survey_question(id uuid,survey_id uuid,prompt text,required boolean,options text[],position int);
      create table hommio_content_block(customer_id bigint,owner_id uuid,owner_type text,block_type text,payload jsonb);
      create table hommio_campaign(id uuid,customer_id bigint,channel text,starts_at timestamptz,ends_at timestamptz,status text);
      create function hommio_card_program_context(text) returns table(customer_id bigint,sn text,channel text,box_id uuid,toki boolean)
      language sql as $f$ select 1::bigint,$1,'dtc'::text,null::uuid,true $f$;
      create function hommio_toki_identity(bigint,text,text) returns jsonb language sql as $f$ select jsonb_build_object('shopper',$3) $f$;
      create function hommio_sn_survey_rules(bigint,text,text,uuid,uuid,text) returns boolean language sql as $f$ select true $f$;
    `);
    let list=sql('20261204063654_hommio_sn_audience.sql').match(/create or replace function public\.hommio_toki_earn_surveys\([\s\S]+?\$\$;/)[0];
    let submit=sql('20261203125656_hommio_toki_activation_release.sql').match(/create function public\.hommio_submit_toki_survey\([\s\S]+?\$\$;/)[0];
    await db.exec(list); await db.exec(submit);
    const patch=readdirSync(dir).find(f=>f.endsWith('_hommio_survey_card_window.sql'));
    if(patch)await db.exec(sql(patch));
    await db.query("insert into hommio_survey values ($1,1,'dtc','Tea',4,null,0,'scheduled',now()-interval '10 days',now()+interval '10 days')",[uuid(1)]);
    await db.query("insert into hommio_survey_question values ($1,$2,'Which?',true,array['Tea','Coffee'],1)",[uuid(2),uuid(1)]);
    const available=async (sn,who)=>(await db.query("select hommio_toki_earn_surveys($1,$2,$3,null) items",[sn,uuid(1),who])).rows[0].items.length;
    const send=async(sn,who,operation)=>(await db.query("select hommio_submit_toki_survey($1,$2,$3,$4,$5,$5,null) result",[sn,uuid(1),uuid(operation),JSON.stringify([{questionId:uuid(2),option:'Tea'}]),who])).rows[0].result;
    await db.exec('update hommio_survey set max_points=0');
    const terms=(await db.query("select hommio_toki_earn_surveys('A',$1,'alice',null) items",[uuid(1)])).rows[0].items;
    assert.equal(terms[0].points,4,'publishes the configured earning rate; TOKI owns completion caps');
    assert.equal(await available('A','alice'),1);
    assert.equal((await send('LEGACY','old-client',8)).requested,0);
    await db.exec("select set_config('hommio.toki_activity_delivery','native',false)");
    assert.equal((await send('A',null,3)).state,'membership_required');
    assert.equal((await send('A','alice',4)).requested,4);
    assert.equal(await available('A','bob'),0);
    assert.equal((await send('A','bob',5)).state,'unavailable');
    assert.equal((await send('A','alice',4)).requested,undefined);
    assert.equal(await available('B','alice'),1);
    await db.exec("update hommio_survey set repeat_days=2; update hommio_survey_response set created_at=now()-interval '1 day'");
    assert.equal(await available('A','bob'),0);
    await db.exec("update hommio_survey_response set created_at=now()-interval '2 days'");
    assert.equal((await send('A','bob',6)).requested,4);
    assert.deepEqual((await db.query("select properties->>'toki_shopper' as who from hommio_event where sn='A' order by occurred_at")).rows.map(r=>r.who),['alice','bob']);
  }finally{await db.close();}
});

test('survey and banner match the same group, including confirmed empty memberships and unknown exclusions',async()=>{
  const db=new PGlite();
  try{
    const groups=[{name:'VIP',type:'custom',cardScope:'all',batchIds:[],filters:[[{filter:'klaviyo_segment',operator:'none',values:['vip']}]],exclusions:[]},
      {name:'Gold',type:'custom',cardScope:'batches',batchIds:[uuid(3)],filters:[[{filter:'toki_tier',operator:'is',values:['gold']}]],exclusions:[]}];
    await db.exec(`
      create table hommio_survey(id uuid primary key,customer_id bigint,channel text,sn_groups jsonb);
      create table hommio_sn_registered(customer_id bigint,channel text,sn text,box_id uuid);
      create table hommio_audience_rule(customer_id bigint,owner_type text,owner_id uuid,dimension_key text,kind text,operator text,value text,box_id uuid,sn_filter jsonb);
      create table hommio_sn_dimension(key text); create table hommio_dimension_def(key text,filterable boolean,channels text[],requires text);
      create table hommio_dimension_value(customer_id bigint,sn text,dimension_key text,value text);
      create function hommio_sn_facts(bigint,text,text) returns jsonb language sql as $f$ select case $3 when 'empty' then '{"klaviyo_segment":[]}' when 'member' then '{"klaviyo_segment":["vip"],"toki_tier":["gold"]}' else '{}' end::jsonb $f$;
    `);
    const original=sql('20261204063654_hommio_sn_audience.sql');
    const fn=(source,name)=>source.match(new RegExp('create (?:or replace )?function public\\.'+name+'\\([\\s\\S]+?\\$\\$;'))[0];
    await db.exec(fn(original,'hommio_sn_matches'));
    await db.exec(fn(sql('20261204103352_hommio_audience_batch_scope.sql'),'hommio_sn_group_match'));
    await db.exec(fn(original,'hommio_sn_survey_rules'));
    const migration=readdirSync(dir).find(f=>f.endsWith('_hommio_survey_audience_groups.sql'));
    if(migration){
      await db.exec('alter function hommio_sn_survey_rules(bigint,text,text,uuid,uuid,text) rename to hommio_legacy_survey_rules');
      await db.exec(fn(sql(migration),'hommio_sn_matches'));
      await db.exec(fn(sql(migration),'hommio_sn_survey_rules'));
    }
    await db.query("insert into hommio_survey values ($1,1,'dtc',$2)",[uuid(1),JSON.stringify(groups)]);
    for(const [sn,box,expected] of [['guest',uuid(3),false],['empty',uuid(4),true],['member',uuid(4),false],['member',uuid(3),true]]){
      await db.query("insert into hommio_sn_registered values (1,'dtc',$1,$2)",[sn,box]);
      const result=(await db.query("select hommio_sn_survey_rules(1,'dtc',$1,$2,$3,null) pass, exists(select from jsonb_array_elements($4::jsonb) g where hommio_sn_group_match(hommio_sn_facts(1,'dtc',$1),g,$2)) banner",[sn,box,uuid(1),JSON.stringify(groups)])).rows[0];
      assert.deepEqual(result,{pass:expected,banner:expected},sn);
    }
    await db.query("update hommio_survey set sn_groups=$1",[JSON.stringify([{type:'custom',cardScope:'all',filters:[],exclusions:[]}])]);
    assert.equal((await db.query("select hommio_sn_survey_rules(1,'dtc','unregistered',null,$1,null) pass",[uuid(1)])).rows[0].pass,false);
  }finally{await db.close();}
});

test('personal delivery isolates sessions, shops and missing values; revoked IDs and empty membership differ',async()=>{
  const db=new PGlite();
  const fn=(file,name)=>sql(file).match(new RegExp('create (?:or replace )?function public\\.'+name+'\\([\\s\\S]+?\\$\\$;'))[0];
  try{
    await db.exec(`
      create role anon;create role authenticated;create role service_role;
      create table hommio_dimension_def(key text primary key,label text,channels text[],grain text,filterable boolean);
      create table hommio_sn_dimension(key text,position int,choices text[],multiple boolean,source text);
      create table hommio_toki_membership(customer_id bigint,shop_domain text,tier_id text,name text,is_active boolean);
      create table hommio_integration(customer_id bigint,provider text,status text,toki_shop_domain text);
      create table customer_shopify_config(customer_id bigint,shop_domain text,status text);
      create table hommio_device_session(customer_id bigint,sn text,token_hash text,shop_domain text,expires_at timestamptz);
      create table hommio_campaign(id uuid,customer_id bigint,channel text,status text,sn_groups jsonb,starts_at timestamptz,ends_at timestamptz);
      create table hommio_survey(id uuid,customer_id bigint,channel text,title text,repeat_days int,sn_groups jsonb,starts_at timestamptz,ends_at timestamptz,lifecycle_state text);
      create table hommio_audience_rule(customer_id bigint,owner_id uuid,owner_type text,kind text,box_id uuid,dimension_key text,sn_filter jsonb,value text);
      create table hommio_content_block(customer_id bigint,owner_id uuid,owner_type text,block_type text,payload jsonb);
      create table hommio_survey_question(survey_id uuid);
      create function hommio_klaviyo_audience_catalog(bigint) returns table(segment_id text,name text) language sql as $f$ select 'vip','VIP' where $1=1 $f$;
      create function hommio_sn_catalog(bigint,text) returns jsonb language sql as $f$ select '[{"key":"klaviyo_segment","multiple":true},{"key":"toki_tier","multiple":false},{"key":"household_size"}]'::jsonb $f$;
      create function hommio_sn_facts(bigint,text,text) returns jsonb language sql as $f$ select '{"household_size":["2"]}'::jsonb $f$;
      create function hommio_sn_count_groups(bigint,text,jsonb) returns jsonb language sql as $f$ select jsonb_build_object('eligible',3,'groups',(select jsonb_agg(jsonb_build_object('id',g->>'id','final',0)) from jsonb_array_elements($3) g)) $f$;
      create function hommio_sn_validate_scope(bigint,text,jsonb,boolean) returns void language plpgsql as $f$ begin end $f$;
      create function hommio_card_program_context(text) returns table(customer_id bigint,sn text,channel text,toki boolean,tier_targeted boolean)
       language sql as $f$ select 1::bigint,$1,'dtc'::text,$1<>'C',false $f$;
      create function hommio_earn_surveys(text,uuid) returns jsonb language sql as $f$ select '[]'::jsonb $f$;
      create function hommio_toki_storefront_home(text,text,text) returns jsonb language sql as $f$ select public.hommio_sn_facts(1,'dtc',$1) $f$;
      create function hommio_storefront_home(text) returns jsonb language sql as $f$ select '{}'::jsonb $f$;
      create function hommio_card_coupon_offers(bigint,text) returns table(id uuid) language sql as $f$
        select '00000000-0000-4000-8000-000000000001'::uuid where (public.hommio_sn_facts($1,'dtc',$2)->'klaviyo_segment')?'vip' $f$;
      create function hommio_claim_card_coupon(bigint,text,uuid) returns text language sql as $f$
        select case when exists(select from public.hommio_card_coupon_offers($1,$2) where id=$3) then 'claimed' else 'missing' end $f$;
      create function hommio_home(text) returns jsonb language sql as $f$ select jsonb_build_object('campaignIds',
        case when (public.hommio_sn_facts(1,'dtc',$1)->'klaviyo_segment')?'vip' then '["vip-banner"]'::jsonb else '[]'::jsonb end) $f$;
      create function hommio_sn_reward_surveys(bigint,text,text,uuid[]) returns setof uuid language sql as $f$ select unnest($4) $f$;
    `);
    const base='20261204063654_hommio_sn_audience.sql',batch='20261204103352_hommio_audience_batch_scope.sql';
    await db.exec(fn('20261205074233_hommio_survey_audience_groups.sql','hommio_sn_matches'));
    await db.exec(fn(batch,'hommio_sn_group_match'));
    await db.exec(sql('20261205074243_hommio_personal_audience.sql'));
    await db.exec("insert into customer_shopify_config values(1,'right.shop','active');insert into hommio_integration values(1,'toki','ready','right.shop');insert into hommio_toki_membership values(1,'right.shop','g','Gold',true),(1,'old.shop','stale','Platinum',true);insert into hommio_device_session values(1,'A','alice','right.shop',now()+interval '1 day'),(1,'A','bob','old.shop',now()+interval '1 day')");
    const get=async(sql,args=[])=>Object.values((await db.query(sql,args)).rows[0])[0];
    const catalog=await get("select hommio_sn_catalog(1,'dtc')");
    assert.deepEqual(catalog.find(r=>r.key==='toki_tier').options,[{label:'Gold',value:'g'}]);
    assert.deepEqual(await get("select hommio_sn_catalog(1,'amazon')"),[{key:'household_size'}]);
    const group={id:uuid(7),type:'custom',name:'Known non-VIP',cardScope:'all',batchIds:[],filters:[[{filter:'klaviyo_segment',operator:'none',values:['vip']}]],exclusions:[]};
    const home=(sn,hash)=>get("select hommio_card_personal_action('home',$1,$2,$3)",[sn,hash,JSON.stringify({toki_tier:['g'],klaviyo_segment:[]})]);
    const facts=await home('A','alice');
    assert.deepEqual(facts.klaviyo_segment,[]);
    for(const [sn,who] of [['A','bob'],['B','alice'],['A',null]])assert.equal((await home(sn,who)).klaviyo_segment,undefined);
    assert.equal((await get("select hommio_sn_facts(1,'dtc','A')")).klaviyo_segment,undefined);
    await db.exec("insert into hommio_device_session values(1,'C','buyer','right.shop',now()+interval '1 day')");
    const offerAction=(verb,sn,hash)=>get("select hommio_card_personal_action($1,$2,$3,$4,p_id=>$5)",[verb,sn,hash,JSON.stringify({klaviyo_segment:['vip']}),uuid(1)]);
    assert.deepEqual(await offerAction('offers','C','buyer'),[{id:uuid(1)}]);
    assert.deepEqual(await offerAction('offers','C','alice'),[]);
    assert.equal(await offerAction('claim','C','buyer'),'claimed');
    assert.equal(await offerAction('claim','C','alice'),'missing');
    assert.deepEqual(await offerAction('offers','A','alice'),[]);
    assert.equal(await offerAction('claim','A','alice'),'unavailable');
    const rewards=(hash)=>get("select hommio_card_personal_action('reward_options','C',$1,$2,p_ids=>$3)",[hash,JSON.stringify({klaviyo_segment:['vip']}),[uuid(3)]]);
    assert.deepEqual(await rewards('buyer'),{campaigns:['vip-banner'],surveys:[uuid(3)]});
    assert.deepEqual(await rewards(null),{campaigns:[],surveys:[uuid(3)]});
    const matches=(facts,g)=>get("select hommio_sn_group_match($1,$2,null)",[JSON.stringify(facts),JSON.stringify(g)]);
    assert.equal(await matches(facts,group),true);
    assert.equal(await matches({},group),false);
    const either={...group,filters:[...group.filters,[{filter:'household_size',operator:'is',values:['2']}]]};
    assert.equal(await matches({household_size:['2']},either),true);
    const retired={...group,filters:[],exclusions:[[{filter:'klaviyo_segment',operator:'any',values:['retired']}]]};
    assert.equal(await matches(facts,retired),false);
    await assert.rejects(get("select hommio_sn_validate_scope(1,'dtc',$1,false)",[JSON.stringify([retired])]));
    assert.equal((await get("select hommio_sn_count_groups(1,'dtc',$1)",[JSON.stringify([group])])).unique,null);
    await db.query("insert into hommio_survey values ($1,1,'dtc','Returning member',0,$2,now()-interval '1 day',now()+interval '1 day','scheduled')",[uuid(5),JSON.stringify([group])]);
    await db.query('insert into hommio_survey_question values ($1)',[uuid(5)]);
    const surveys=async f=>get("select hommio_profile_surveys(1,null,$1,now())",[JSON.stringify(f)]);
    assert.equal((await surveys(facts))[0].reason,null);
    assert.equal((await surveys({}))[0].reason,'Audience conditions do not match');
    await db.exec(`create function hommio_profile_for_you_read(bigint,text,uuid,jsonb,timestamptz,jsonb) returns jsonb language sql as $f$
       select jsonb_build_object('surveys',public.hommio_profile_surveys($1,$3,$4,$5)) $f$;`);
    const previous=async date=>get("select hommio_profile_for_you_history(1,'dtc',null,$1,now(),null,jsonb_build_object('surveyId',$2::uuid,'at',now()-$3::interval))",[JSON.stringify(facts),uuid(5),date]);
    assert.equal((await previous('12 hours')).surveys[0].reason,'Already submitted on this card');
    await db.exec('update hommio_survey set repeat_days=1');
    assert.equal((await previous('12 hours')).surveys[0].reason,'Waiting for the next submission window');
    assert.equal((await previous('24 hours')).surveys[0].reason,null);
    assert.deepEqual((await get("select hommio_card_earn_page('A')")).needs,{klaviyo_segment:true});
    assert.deepEqual(await get("select hommio_card_audience_needs(1,'dtc','reward')"),{klaviyo_segment:true});
    assert.equal(await get("select has_function_privilege('anon','hommio_card_personal_action(text,text,text,jsonb,text,text,uuid,uuid,jsonb,uuid[],jsonb)','execute')"),false);
  }finally{await db.close();}
});

test('publish, retry, duplicate and protect answered grouped surveys using the production SQL writers',async()=>{
  const db=new PGlite();
  const fn=(source,name)=>source.match(new RegExp('create (?:or replace )?function public\\.'+name+'\\([\\s\\S]+?\\$\\$;'))[0];
  const source=sql('20261204063654_hommio_sn_audience.sql'),batch=sql('20261204103352_hommio_audience_batch_scope.sql'),migration=sql('20261205074233_hommio_survey_audience_groups.sql');
  try{
    await db.exec(`
      create table hommio_survey(id uuid primary key default gen_random_uuid(),customer_id bigint,channel text,title text,points int,max_points int,repeat_days int,lifecycle_state text,
        starts_at timestamptz,ends_at timestamptz,revision int default 0,creation_key uuid,purpose text,internal_notes text,updated_at timestamptz,sn_groups jsonb,unique(customer_id,channel,creation_key));
      create table hommio_audience_rule(customer_id bigint,owner_type text,owner_id uuid,kind text,box_id uuid,dimension_key text,operator text,value text,sn_filter jsonb);
      create table hommio_survey_question(id uuid primary key default gen_random_uuid(),survey_id uuid,prompt text,required boolean,position int,options text[],audience_key text);
      create table hommio_survey_response(survey_id uuid);
      create table hommio_sn_dimension(key text,multiple boolean,choices text[]);
      create table hommio_dimension_def(key text,filterable boolean,grain text,requires text,channels text[]);
      create table hommio_toki_tier(customer_id bigint,name text);
      create function hommio_toki_program(bigint,text) returns boolean language sql as $f$ select false $f$;
      create table hommio_box(id uuid,customer_id bigint,order_id int,box_code text);
      create table hommio_order_channel(customer_id bigint,order_id int,channel text);
    `);
    for(const [data,name] of [[source,'hommio_save_survey'],[batch,'hommio_sn_validate_scope'],[batch,'hommio_sn_validate_groups'],
      [migration,'hommio_change_survey'],[migration,'hommio_change_grouped_survey'],[source,'hommio_sn_edit_survey']])await db.exec(fn(data,name));
    const groups=[{name:'All households',id:uuid(1),type:'custom',cardScope:'all',batchIds:[],filters:[],exclusions:[]}];
    const payload={state:'draft',creationKey:uuid(2),title:'Drinks',startsAt:'2024-01-01',endsAt:'2099-01-01',audience:[],audienceGroups:groups,
      questions:[{prompt:'Coffee?',required:true,options:['Yes','No']}]};
    const call=async(name,action,id,revision,data)=>(await db.query('select '+name+"(1,'dtc',$1,$2,$3,$4) value",[action,id,revision,JSON.stringify(data)])).rows[0].value;
    const save=()=>call('hommio_change_grouped_survey','save',null,null,payload);
    const saved=await save();
    assert.equal((await save()).id,saved.id);
    const read=async id=>(await db.query('select * from hommio_survey where id=$1',[id])).rows[0];
    assert.deepEqual((await read(saved.id)).sn_groups,groups);
    const copy=await call('hommio_sn_edit_survey','copy',saved.id,saved.revision,{creationKey:uuid(3)});
    assert.deepEqual((await read(copy.id)).sn_groups,groups);
    await assert.rejects(call('hommio_change_grouped_survey','save',copy.id,copy.revision,{...payload,audienceGroups:[{...groups[0],cardScope:'batches',batchIds:[uuid(8)]}]}));
    assert.deepEqual((await read(copy.id)).sn_groups,groups);
    await db.query('insert into hommio_survey_response values ($1)',[copy.id]);
    await assert.rejects(call('hommio_change_grouped_survey','save',copy.id,copy.revision,{...payload,title:'Other'}),/has responses/);
    await call('hommio_change_survey','publish',saved.id,saved.revision,{});
    assert.equal((await read(saved.id)).lifecycle_state,'scheduled');
  }finally{await db.close();}
});

test('consumer and brand browsers must use the tenant-scoped server for audience and survey data',async()=>{
  const db=new PGlite();
  const tables=['hommio_card','hommio_box','hommio_order_channel','hommio_campaign','hommio_content_block','hommio_survey',
    'hommio_survey_question','hommio_survey_response','hommio_audience_rule','hommio_dimension_def','hommio_dimension_value','hommio_list_item','hommio_product'];
  try{
    await db.exec('create role anon;create role authenticated;create role service_role bypassrls;');
    for(const name of tables)await db.exec('create table '+name+'(id int); grant all on '+name+' to anon,authenticated,service_role');
    const patch=readdirSync(dir).find(f=>f.endsWith('_hommio_audience_server_access.sql'));
    if(patch)await db.exec(sql(patch));
    for(const name of tables){
      const {rows}=await db.query("select relrowsecurity as rls,has_table_privilege('anon',$1,'SELECT') as public_read,has_table_privilege('authenticated',$1,'UPDATE') as public_update from pg_class where relname=$1",[name]);
      assert.deepEqual(rows[0],{rls:true,public_read:false,public_update:false},name);
    }
    await db.exec('set role service_role;insert into hommio_survey_response values (1);reset role;');
    await db.exec('set role authenticated');
    await assert.rejects(db.query('select * from hommio_survey_response'),/permission denied/);
    await assert.rejects(db.query('update hommio_campaign set id=2'),/permission denied/);
    await db.exec('reset role;set role service_role;');
    assert.equal((await db.query('select count(*)::int n from hommio_survey_response')).rows[0].n,1);
  }finally{await db.close();}
});
