const {test} = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {PGlite} = require('@electric-sql/pglite');

const dir = join(__dirname,'../../supabase/migrations');
const sql = name => readFileSync(join(dir,name),'utf8');
const fn = (name,file) => sql(file).match(new RegExp('create (?:or replace )?function public\\.'+name+'\\([\\s\\S]+?\\$\\$;'))[0];
const audience = '20261204063654_hommio_sn_audience.sql';
const lifecycle = '20261205074233_hommio_survey_audience_groups.sql';
const wallet = '20261203023000_hommio_earn_surveys.sql';
const toki = '20261205074117_hommio_survey_card_window.sql';
const typed = '20261207120000_hommio_survey_question_types.sql';
const upcomingEdit = '20261209043439_hommio_edit_upcoming_survey.sql';
const openEnd = '20261209044919_hommio_survey_open_end.sql';
const uuid = n => '10000000-0000-4000-8000-'+String(n).padStart(12,'0');

test('save, publish, copy and submit mixed surveys through the production SQL entry points', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table hommio_survey(id uuid primary key default gen_random_uuid(),customer_id bigint,channel text,title text,points int,max_points int,repeat_days int,lifecycle_state text,
        starts_at timestamptz,ends_at timestamptz,revision int default 0,creation_key uuid,purpose text,internal_notes text,updated_at timestamptz,sn_groups jsonb,unique(customer_id,channel,creation_key));
      create table hommio_survey_question(id uuid primary key default gen_random_uuid(),survey_id uuid,prompt text,required boolean,position int,options text[],audience_key text);
      create table hommio_survey_response(survey_id uuid,question_id uuid,sn text,answer text not null,created_at timestamptz default now(),submission_id uuid,toki_shopper text);
      create table hommio_audience_rule(customer_id bigint,owner_type text,owner_id uuid,kind text,box_id uuid,dimension_key text,operator text,value text,sn_filter jsonb);
      create table hommio_sn_dimension(key text,multiple boolean,choices text[]);
      create table hommio_dimension_def(key text,filterable boolean,grain text,requires text,channels text[]);
      create table hommio_toki_tier(customer_id bigint,name text);
      create table hommio_box(id uuid,customer_id bigint,order_id int);
      create table hommio_order_channel(customer_id bigint,order_id int,channel text);
      create table hommio_event(customer_id bigint,channel text,sn text,name text,occurred_at timestamptz,properties jsonb);
      create table hommio_point_ledger(customer_id bigint,sn text,action_key text,points int);
      create table hommio_content_block(customer_id bigint,owner_id uuid,owner_type text,block_type text,payload jsonb);
      create table hommio_campaign(id uuid,customer_id bigint,channel text,starts_at timestamptz,ends_at timestamptz,status text,sn_groups jsonb);
      create table hommio_integration(customer_id bigint,provider text,status text);
      create table fc_user_identity(fc_user_id text,magnet_id bigint,customer_id bigint,shopify_customer_id text);
      create table hommio_coupon(id uuid,customer_id bigint,channel text,title text,campaign_id uuid,external_id text,source text,
        enabled boolean,claim_limit int,starts_at timestamptz,ends_at timestamptz);
      create table fc_coupon_campaign(campaign_id uuid,customer_id bigint,shopify_discount_node_id text,status text,
        starts_at timestamptz,ends_at timestamptz,distribution_mode text);
      create table fc_coupon_code(coupon_code_id uuid,expires_at timestamptz,status text);
      create table fc_coupon_assignment(assignment_id uuid,coupon_code_id uuid,customer_id bigint,campaign_id uuid,
        magnet_id bigint,fc_user_id text,assigned_at timestamptz default now());
      create table hommio_campaign_survey_completion(customer_id bigint,channel text,sn text,survey_id uuid,campaign_id uuid,
        coupon_id uuid,fc_user_id text,submission_id uuid default gen_random_uuid(),submitted_at timestamptz default now(),
        issue_state text default 'pending', assignment_id uuid,coupon_title text);
      create function hommio_toki_program(bigint,text) returns boolean language sql as $f$ select false $f$;
      create function hommio_sn_validate_groups(jsonb) returns void language plpgsql as $f$ begin end $f$;
      create function hommio_sn_validate_scope(bigint,text,jsonb,boolean) returns void language plpgsql as $f$ begin end $f$;
      create function hommio_card_context(text) returns table(customer_id bigint,sn text,channel text,box_id uuid)
        language sql as $f$ select 1::bigint,$1,'dtc'::text,null::uuid $f$;
      create function hommio_card_program_context(text) returns table(customer_id bigint,sn text,channel text,box_id uuid,toki boolean)
        language sql as $f$ select 1::bigint,$1,'dtc'::text,null::uuid,true $f$;
      create function hommio_toki_identity(bigint,text,text) returns jsonb language sql as $f$ select jsonb_build_object('shopper',$3) $f$;
      create function hommio_sn_survey_rules(bigint,text,text,uuid,uuid,text) returns boolean language sql as $f$ select true $f$;
      create function hommio_sn_group_match(jsonb,jsonb,uuid) returns boolean language sql as $f$ select true $f$;
      create function hommio_sn_matches(jsonb,jsonb) returns boolean language sql as $f$ select true $f$;
      create function hommio_personal_options(bigint,text) returns table(key text,id text,label text) language sql as $f$ select null::text,null::text,null::text where false $f$;
      create function hommio_personal_filters(jsonb) returns table(key text) language sql as $f$ select $1->0->>'name' where $1 is not null $f$;
      create function hommio_home(text) returns jsonb language sql as $f$ select '{"campaignIds":["10000000-0000-4000-8000-000000000090"]}'::jsonb $f$;
    `);
    for(const [name,file] of [['hommio_save_survey',audience],['hommio_change_survey',lifecycle],
      ['hommio_sn_edit_survey',audience],['hommio_earn_surveys',audience],['hommio_submit_earn_survey',wallet],
      ['hommio_toki_earn_surveys',toki],['hommio_submit_toki_survey',toki],['hommio_submit_campaign_survey',audience]]) {
      await db.exec(fn(name,file));
    }
    await db.query("insert into hommio_survey_question values ($1,$2,'Legacy',true,0,array['Yes','No'],null)",[uuid(12),uuid(11)]);
    await db.query("insert into hommio_survey_response (survey_id,question_id,sn,answer) values ($1,$2,'LEGACY','Yes')",[uuid(11),uuid(12)]);
    await db.exec(sql(typed));
    for(const name of ['hommio_profile_surveys','hommio_card_audience_needs']) {
      await db.exec(fn(name,'20261205074243_hommio_personal_audience.sql'));
    }
    await db.exec(fn('hommio_change_campaign_config','20261207180000_hommio_dtc_product_destination.sql'));
    await db.exec(sql(openEnd));
    assert.deepEqual((await db.query("select answer,selected_options from hommio_survey_response where sn='LEGACY'")).rows,[{answer:'Yes',selected_options:null}]);
    const group = {id:uuid(1),name:'All households',type:'custom',cardScope:'all',batchIds:[],filters:[],exclusions:[]};
    const payload = {state:'draft',creationKey:uuid(2),title:'Drinks',startsAt:'2024-01-01',endsAt:null,points:4,
      audience:[],audienceGroups:[group],questions:[
        {prompt:'Choose one',required:true,options:['Tea','Coffee']},
        {prompt:'Choose several',questionType:'multiple_choice',required:true,options:['Recipes','Offers']},
        {prompt:'Feedback',questionType:'text_input',required:false,options:[]},
        {prompt:'Rating',questionType:'rating',ratingScale:7,required:true,options:[]},
      ]};
    const get = async (query,args=[]) => Object.values((await db.query(query,args)).rows[0])[0];
    const change = (action,id,revision,data) => get("select hommio_change_survey(1,'dtc',$1,$2,$3,$4)",[action,id,revision,JSON.stringify(data)]);
    const saveTyped = (id, revision, data) => get("select hommio_change_typed_survey(1,'dtc','save',$1,$2,$3)",
      [id,revision,JSON.stringify(data)]);
    const upcoming = {...payload, title:'Upcoming survey', state:'scheduled', creationKey:uuid(30),endsAt:null,
      startsAt:new Date(Date.now()+86400000).toISOString()};
    const scheduled = await saveTyped(null,null,upcoming);
    await assert.rejects(saveTyped(scheduled.id,scheduled.revision,upcoming),/read-only/);
    await db.exec(sql(upcomingEdit));
    const edited = await saveTyped(scheduled.id,scheduled.revision,{...upcoming,title:'Edited upcoming survey',
      questions:[{...upcoming.questions[1],prompt:'Which offers would you like?'}]});
    assert.equal(edited.id,scheduled.id);
    assert.deepEqual(await get('select jsonb_build_array(title,lifecycle_state,starts_at>now()) from hommio_survey where id=$1',[edited.id]),
      ['Edited upcoming survey','scheduled',true]);
    assert.equal(await get('select prompt from hommio_survey_question where survey_id=$1',[edited.id]),'Which offers would you like?');
    assert.deepEqual(await get("select hommio_earn_surveys('WALLET',$1)",[edited.id]),[]);
    assert.equal(await get('select ends_at from hommio_survey where id=$1',[edited.id]),null);
    assert.equal(await get("select r->>'reason' from jsonb_array_elements(hommio_profile_surveys(1,null,'{}',now())) r where r->>'id'=$1",[edited.id]),'Not started');
    await assert.rejects(saveTyped(edited.id,edited.revision,{...upcoming,endsAt:upcoming.startsAt}),/schedule/);
    const historyQuestion = await get('select id from hommio_survey_question where survey_id=$1',[edited.id]);
    await db.query("insert into hommio_survey_response (survey_id,question_id,sn,answer) values ($1,$2,'DTC-HISTORY','Offers')",
      [edited.id,historyQuestion]);
    await assert.rejects(saveTyped(edited.id,edited.revision,upcoming),/has responses/);
    await db.query("delete from hommio_survey_response where survey_id=$1 and sn='DTC-HISTORY'",[edited.id]);
    await db.query("update hommio_survey set starts_at=now()-interval '1 minute' where id=$1",[edited.id]);
    await assert.rejects(saveTyped(edited.id,edited.revision,upcoming),/read-only/);
    assert.equal(await get('select title from hommio_survey where id=$1',[edited.id]),'Edited upcoming survey');
    const saved = await get("select hommio_change_typed_survey(1,'dtc','save',null,null,$1)",[JSON.stringify(payload)]);
    const questions = id => db.query('select id,question_type,options,rating_scale from hommio_survey_question where survey_id=$1 order by position',[id]);
    const {rows} = await questions(saved.id);
    assert.deepEqual(rows.map(q=>[q.question_type,q.rating_scale]),[
      ['single_choice',null],['multiple_choice',null],['text_input',null],['rating',7],
    ]);
    assert.equal(await get('select question_type from hommio_survey_question where id=$1',[uuid(12)]),'single_choice');
    await assert.rejects(change('save',null,null,{...payload,creationKey:uuid(3),questions:[
      {...payload.questions[1],audienceKey:'not-a-single-choice'},
    ]}),/question|dimension/i);
    const copy = await get("select hommio_sn_edit_survey(1,'dtc','copy',$1,$2,$3)",
      [saved.id,saved.revision,JSON.stringify({creationKey:uuid(4)})]);
    assert.deepEqual((await questions(copy.id)).rows.map(({id,...q})=>q),rows.map(({id,...q})=>q));
    const activated = await change('publish',saved.id,saved.revision,{});
    assert.equal(await get('select ends_at from hommio_survey where id=$1',[saved.id]),null);
    assert.equal(await get("select r->>'reason' from jsonb_array_elements(hommio_profile_surveys(1,null,'{}',now())) r where r->>'id'=$1",[saved.id]),null);
    assert.deepEqual(await get("select hommio_card_audience_needs(1,'dtc','survey')"),{'All households':true});
    const paused = await change('pause',saved.id,activated.revision,{});
    assert.deepEqual(await get("select hommio_earn_surveys('WALLET',$1)",[saved.id]),[]);
    await change('resume',saved.id,paused.revision,{});
    const finite = await saveTyped(null,null,{...payload,state:'scheduled',creationKey:uuid(31),endsAt:'2099-01-01'});
    assert.equal((await get("select hommio_earn_surveys('WALLET',$1)",[finite.id])).length,1);
    await db.query("update hommio_survey set ends_at=now()-interval '1 second' where id=$1",[finite.id]);
    assert.deepEqual(await get("select hommio_earn_surveys('WALLET',$1)",[finite.id]),[]);
    const delivered = await get("select hommio_earn_surveys('WALLET',$1)",[saved.id]);
    assert.deepEqual(delivered[0].questions.map(q=>q.questionType??'single_choice'),rows.map(q=>q.question_type));
    assert.equal(delivered[0].questions[3].ratingScale,7);
    const [single,multi,text,rating] = rows.map(q=>q.id);
    const answers = [{questionId:single,option:'Tea'},{questionId:multi,options:['Recipes','Offers']},
      {questionId:text,text:' Better lids '},{questionId:rating,rating:7}];
    const send = (sn,operation,answers) => get("select hommio_submit_earn_survey($1,$2,$3,$4)",[sn,saved.id,uuid(operation),JSON.stringify(answers)]);
    for (const bad of [
      [answers[0],answers[3]],
      [answers[0],{...answers[1],options:['Offers','Offers']},answers[3]],
      [answers[0],{...answers[1],options:['Unknown']},answers[3]],
      [answers[0],answers[1],{...answers[2],text:' \t '},answers[3]],
      [answers[0],answers[1],{...answers[3],rating:8}],
      [...answers,answers[1]],
    ]) assert.equal((await send('WALLET',20,bad)).state,'invalid');
    assert.equal(await get("select count(*)::int from hommio_survey_response where sn='WALLET'"),0);
    assert.deepEqual(await send('WALLET',20,answers),{state:'completed',points:4});
    assert.deepEqual(await send('WALLET',20,answers),{state:'completed',points:4});
    assert.equal(await get('select count(*)::int from hommio_point_ledger'),1);
    assert.deepEqual((await db.query("select answer,selected_options from hommio_survey_response where sn='WALLET' order by question_id")).rows
      .map(r=>r.selected_options??r.answer).sort((a,b)=>String(a).localeCompare(String(b))),['7','Better lids',['Recipes','Offers'],'Tea']);
    const tokiResult = await get("select hommio_submit_toki_survey('TOKI',$1,$2,$3,'member','member',null)",
      [saved.id,uuid(22),JSON.stringify(answers)]);
    assert.equal(tokiResult.state,'completed');
    assert.equal(await get("select count(*)::int from hommio_survey_response where sn='TOKI'"),4);
    await db.query("insert into hommio_campaign (id,customer_id,channel,starts_at,ends_at,status) values ($1,1,'dtc',now()-interval '1 day',now()+interval '1 day','published')",[uuid(90)]);
    await db.query("insert into hommio_content_block values (1,$1,'campaign','survey_coupon_reward',jsonb_build_object('surveyId',$2::text,'couponId',$3::text))",
      [uuid(90),saved.id,uuid(91)]);
    await db.query("insert into hommio_coupon values ($1,1,'dtc','Coffee voucher',$2,'shopify-discount','shopify',true,1,null,null)",[uuid(91),uuid(92)]);
    await db.query("insert into fc_coupon_campaign values ($1,1,'shopify-discount','active',null,null,'shared_code')",[uuid(92)]);
    await db.query("insert into fc_coupon_code values ($1,null,'assigned')",[uuid(93)]);
    await db.query("insert into fc_coupon_assignment values ($1,$2,1,$3,1,'member',now())",[uuid(94),uuid(93),uuid(92)]);
    await db.exec("insert into fc_user_identity values ('member',1,1,'shopify-member')");
    const submitReward = entries => get("select hommio_submit_campaign_survey(1,'dtc','COUPON',$1,$2,$3,'member',1,$4)",
      [saved.id,uuid(90),uuid(91),entries===null ? null : JSON.stringify(entries)]);
    await assert.rejects(submitReward([answers[0],answers[3]]),/answers are invalid/);
    assert.equal(await get("select count(*)::int from hommio_survey_response where sn='COUPON'"),0);
    const reward = await submitReward(answers);
    assert.equal(reward.state,'issued');
    assert.deepEqual(await submitReward(null),reward);
    assert.equal(await get("select count(*)::int from hommio_survey_response where sn='COUPON'"),4);
    assert.equal(await get("select has_function_privilege('anon','public.hommio_change_typed_survey(bigint,text,text,uuid,integer,jsonb)','execute')"),false);
    await change('pause',saved.id,saved.revision,{});
    await assert.rejects(change('save',saved.id,saved.revision,payload),/has responses|changed/);
    await db.exec(`
      alter table hommio_survey add column reward_coupon_id uuid;
      update hommio_survey set reward_coupon_id='${uuid(91)}' where id='${saved.id}';
      alter table hommio_campaign add column draft_payload jsonb;
      create table hommio_toki_activity_rule(customer_id bigint,rule_key text);
      ${fn('hommio_touch_survey','20261203024343_hommio_survey_lifecycle.sql')}
      create trigger touch_revision before update on hommio_survey for each row execute function hommio_touch_survey();
    `);
    const migration='20261223035742_hommio_survey_operations.sql';
    await db.exec(sql(migration));
    await db.exec(sql('20261223100100_hommio_survey_publish_now.sql'));
    const instant = await saveTyped(null,null,{...payload,creationKey:uuid(160),startsAt:null});
    await assert.rejects(change('publish',instant.id,instant.revision,{}),/valid start time/);
    await change('publish',instant.id,instant.revision,{startImmediately:true});
    assert.equal(await get("select lifecycle_state='scheduled' and starts_at between now()-interval '5 seconds' and now() from hommio_survey where id=$1",[instant.id]),true);
    const future = await saveTyped(null,null,{...payload,creationKey:uuid(161),startsAt:upcoming.startsAt});
    await change('publish',future.id,future.revision,{startImmediately:true});
    assert.equal(await get("select starts_at=$2::timestamptz from hommio_survey where id=$1",[future.id,upcoming.startsAt]),true);
    await assert.rejects(saveTyped(edited.id,edited.revision,upcoming),/valid start time/);
    const activeEdit=await saveTyped(edited.id,edited.revision,{...payload,state:'scheduled',title:'Live correction',creationKey:undefined});
    assert.equal(activeEdit.id,edited.id);
    assert.equal(await get("select lifecycle_state from hommio_survey where id=$1",[edited.id]),'scheduled');
    const operate=(action,id,revision,data={},brand=1)=>get("select hommio_manage_survey($1,'dtc',$2,$3,$4,$5)",[brand,action,id,revision,JSON.stringify(data)]);
    const fix={...payload,rewardCouponId:uuid(91),title:'New drinks',questions:payload.questions.map((q,i)=>({...q,id:rows[i].id})),repeatDays:0};
    fix.questions[0].options=['Green tea','Coffee'];
    fix.questions[0].prompt='Choose one drink';
    const before=await get("select jsonb_agg(to_jsonb(r) order by sn,question_id) from hommio_survey_response r where survey_id=$1",[saved.id]);
    for(const bad of [{points:9},{rewardCouponId:uuid(99)},{rewardCouponId:null},{repeatDays:2},{questions:fix.questions.slice(1)},
      {questions:[...fix.questions].reverse()},{questions:fix.questions.map((q,i)=>i? q:{...q,required:false})}]){
      await assert.rejects(operate('revise',saved.id,0,{...fix,...bad}),/locked|structure|protected/i);
    }
    const revised=await operate('revise',saved.id,0,fix);
    assert.equal(await get("select lifecycle_state from hommio_survey where id=$1",[saved.id]),'paused');
    assert.deepEqual(await get("select jsonb_agg(to_jsonb(r) order by sn,question_id) from hommio_survey_response r where survey_id=$1",[saved.id]),before);
    assert.equal(await get("select wording_history->0->'questions'->0->'options'->>0 from hommio_survey where id=$1",[saved.id]),'Tea');
    assert.deepEqual(await submitReward(null),reward);
    await assert.rejects(operate('end',saved.id,0),/changed/);
    // An active Campaign reward reserves this form. End that fixture before exercising ordinary card delivery.
    await db.query("update hommio_campaign set status='ended' where id=$1",[uuid(90)]);
    const resumed=await change('resume',saved.id,revised.revision,{});
    const live=await operate('revise',saved.id,resumed.revision,{...fix,title:'Live'});
    await assert.rejects(saveTyped(saved.id,live.revision,{...fix,state:'scheduled',creationKey:undefined}),/has responses/);
    assert.deepEqual(await send('WALLET',20,answers),{state:'completed',points:4});
    assert.equal(await get("select count(*)::int from hommio_point_ledger where sn='WALLET'"),1);
    assert.equal((await send('SECOND',77,answers)).state,'invalid');
    const corrected=[{questionId:single,option:'Green tea'},...answers.slice(1)];
    assert.deepEqual(await send('SECOND',78,corrected),{state:'completed',points:4});
    assert.equal(await get("select survey_revision from hommio_survey_response where sn='SECOND' limit 1"),live.revision);
    const exported=await get("select hommio_survey_export(1,'dtc',$1)",[saved.id]);
    assert.equal(exported.answers.length,16);
    assert.equal(exported.answers.some(row=>'toki_shopper' in row),false);
    assert.equal(await get("select hommio_survey_export(2,'dtc',$1)",[saved.id]),null);
    assert.equal(await get("select hommio_survey_export(1,'amazon',$1)",[saved.id]),null);
    await assert.rejects(operate('delete',saved.id,live.revision));
    assert.equal(await get("select reward_coupon_id from hommio_survey where id=$1",[saved.id]),uuid(91));
    const ended=await operate('end',saved.id,live.revision);
    assert.deepEqual(await get("select hommio_earn_surveys('LATE',$1)",[saved.id]),[]);
    assert.equal((await send('LATE',79,corrected)).state,'unavailable');
    await assert.rejects(change('resume',saved.id,ended.revision,{}));
    await assert.rejects(operate('delete',saved.id,ended.revision));
    assert.equal(await get("select count(*)::int from fc_coupon_assignment"),1);
    assert.deepEqual((await get("select hommio_survey_export(1,'dtc',$1)",[saved.id])).answers,exported.answers);
    await assert.rejects(operate('delete',copy.id,0,{},2));
    await db.query("insert into hommio_content_block values (1,$1,'campaign','survey_coupon_reward',jsonb_build_object('surveyId',$2::text))",[uuid(90),copy.id]);
    await assert.rejects(operate('delete',copy.id,0),/referenced/);
    await db.query("delete from hommio_content_block where payload->>'surveyId'=$1",[copy.id]);
    await db.query("update hommio_campaign set draft_payload=$1 where id=$2",
      [JSON.stringify({blocks:[{block_type:'survey_coupon_reward',payload:{surveyId:copy.id}}]}),uuid(90)]);
    await assert.rejects(operate('delete',copy.id,0),/referenced/);
    await db.query("update hommio_campaign set draft_payload=null where id=$1",[uuid(90)]);
    await db.query("insert into hommio_toki_activity_rule values(1,$1)",['survey:'+copy.id]);
    await assert.rejects(operate('delete',copy.id,0),/referenced/);
    await db.query("delete from hommio_toki_activity_rule where rule_key=$1",['survey:'+copy.id]);
    await db.query("insert into hommio_event(customer_id,sn,channel,name,occurred_at,properties) values(1,'PRIOR','dtc','complete_survey',now(),$1)",[JSON.stringify({survey_id:copy.id})]);
    await assert.rejects(operate('delete',copy.id,0),/referenced/);
    await db.exec("delete from hommio_event where sn='PRIOR'");
    await operate('delete',copy.id,0);
    assert.equal(await get('select count(*)::int from hommio_survey where id=$1',[copy.id]),0);
    await assert.rejects(operate('delete',activeEdit.id,activeEdit.revision),/Active/);
    const frozen=await change('pause',activeEdit.id,activeEdit.revision,{});
    const closed=await operate('end',activeEdit.id,frozen.revision);
    await assert.rejects(change('resume',activeEdit.id,closed.revision,{}));
    await operate('delete',activeEdit.id,closed.revision);
    assert.equal(await get("select has_function_privilege('anon','public.hommio_manage_survey(bigint,text,text,uuid,integer,jsonb)','execute')"),false);
  } finally {await db.close();}
});
