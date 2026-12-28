const {readFileSync,readdirSync}=require('node:fs');
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');

test('Shopify import and refresh reconcile real stock per issuing campaign without losing claims',async()=>{
  const db=new PGlite();
  const gid=n=>'gid://shopify/DiscountCodeNode/'+n;
  const uuid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
  const query=async(sql,args=[])=>(await db.query(sql,args)).rows;
  const code=n=>({id:'gid://shopify/DiscountRedeemCode/'+n,code:'GIFT'+n,asyncUsageCount:0});
  const row=n=>({external_id:gid(n),campaign_id:uuid(n),title:'Reward '+n,starts_at:null,ends_at:'2099-12-31',
    status:'active',shopify_display:{codes:['GIFT'+n]},inventory:{limit:20,once:true,used:0,codes:[code(n)]}});
  const save=(rows,importing=false)=>query('select public.hommio_'+(importing?'import':'refresh')+'_shopify_coupons(1,$1::jsonb)',[JSON.stringify(rows)]);
  const stock=()=>query('select code,status,usage_mode,expires_at::date::text as ends from fc_coupon_code where customer_id=1 order by code');
  try{
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table customer(id bigint primary key);
      insert into customer values(1),(2);
      create table fc_coupon_campaign(campaign_id uuid primary key,customer_id bigint,shopify_discount_node_id text,
        campaign_key text, distribution_mode text,shopify_usage_limit integer,once_per_customer boolean,
        status text,starts_at timestamptz,ends_at timestamptz,updated_at timestamptz);
      create table fc_coupon_code(coupon_code_id uuid primary key default gen_random_uuid(),customer_id bigint,campaign_id uuid,
        code text,shopify_discount_node_id text,shopify_redeem_code_id text,status text,usage_mode text,expires_at timestamptz,
        unique(customer_id,code));
      create table fc_coupon_assignment(coupon_code_id uuid,campaign_id uuid,customer_id bigint);
    `);
    const path='supabase/migrations/';
    const migration=readdirSync(path).find(file=>file.endsWith('_hommio_shopify_coupon_inventory.sql'));
    for(const name of ['20261201200000_hommio_coupon.sql','20261204063000_hommio_shopify_coupon_display.sql',
      '20261218043234_hommio_refresh_shopify_coupons.sql',migration].filter(Boolean)){
      await db.exec(readFileSync(path+name,'utf8'));
    }
    const fix=readdirSync(path).find(file=>file.endsWith('_hommio_shopify_unique_code_stock.sql'));
    if(fix) await db.exec(readFileSync(path+fix,'utf8'));
    await db.exec('begin');
    await query("insert into fc_coupon_campaign values ($1,1,$2,'shopify_90','unique_pool',1,true,'active',null,null,null)",[uuid(90),gid(90)]);
    const codes=Array.from({length:1000},(_,i)=>code(i+1));
    codes[0].asyncUsageCount=1;
    const batch={...row(90),inventory:{limit:1,once:true,used:1,codes}};
    await save([batch],true);
    const counts=()=>query(`select status,count(*)::int as n from fc_coupon_code
      where campaign_id=$1 and usage_mode='unique' group by status order by status`,[uuid(90)]);
    assert.deepEqual(await counts(),[{status:'available',n:999},{status:'disabled',n:1}]);
    const [{id:batchId}]=await query('select id from hommio_coupon where campaign_id=$1',[uuid(90)]);
    // Mimic a previous erroneous sync block alongside manual and terminal states.
    await db.exec(`update fc_coupon_code set status='disabled',shopify_sync_block='spent' where code='GIFT2';
      update fc_coupon_code set status='assigned' where code='GIFT3';
      update fc_coupon_code set status='redeemed' where code='GIFT4';
      update fc_coupon_code set status='disabled' where code='GIFT5'`);
    codes[3].asyncUsageCount=1;
    codes.push(code(1001));
    const refresh={...batch,coupon_id:batchId,inventory:{...batch.inventory,used:2}};
    await save([refresh]);await save([refresh]);
    assert.deepEqual(await counts(),[{status:'assigned',n:1},{status:'available',n:997},
      {status:'disabled',n:2},{status:'redeemed',n:1}]);
    assert.deepEqual(await query("select code,shopify_sync_block from fc_coupon_code where status='disabled' order by code"),
      [{code:'GIFT1',shopify_sync_block:'spent'},{code:'GIFT5',shopify_sync_block:null}]);
    await db.exec('rollback');
    for(let n=1;n<=4;n++)await query("insert into fc_coupon_campaign values ($1,$2,$3,'shopify_123','shared_code',20,true,'active',null,null,null)",
      [uuid(n),n===4?2:1,gid(n)]);
    await save([row(1),row(4)],true);
    assert.deepEqual(await stock(),[{code:'GIFT1',status:'available',usage_mode:'shared',ends:'2099-12-31'}]);
    assert.equal((await query("select enabled from hommio_coupon"))[0].enabled,false);
    const [{id}]=await query('update hommio_coupon set enabled=true,claim_limit=3 returning id');
    await query("insert into hommio_coupon_unlock(coupon_id,condition_key,audience,points) values($1,'points','everyone',100)",[id]);
    await query('delete from fc_coupon_code');
    const update={...row(1),campaign_id:undefined,coupon_id:id,display:{},ends_at:'2100-01-05',
      inventory:{...row(1).inventory,limit:200}};
    await save([update]);await save([update]);
    assert.deepEqual(await stock(),[{code:'GIFT1',status:'available',usage_mode:'shared',ends:'2100-01-05'}]);
    assert.deepEqual(await query('select enabled,claim_limit,points,shopify_usage_limit from hommio_coupon c join hommio_coupon_unlock u on u.coupon_id=c.id join fc_coupon_campaign f using(campaign_id)'),
      [{enabled:true,claim_limit:3,points:100,shopify_usage_limit:200}]);
    await save([{...update,external_id:gid(4),inventory:{...update.inventory,codes:[code(4)]}}]);
    assert.equal((await query('select count(*)::int as n from fc_coupon_code'))[0].n,1);
    await save([{...update,status:'expired',ends_at:'2020-01-01'}]);
    assert.equal((await query('select status from fc_coupon_campaign where campaign_id=$1',[uuid(1)]))[0].status,'paused');
    await save([{...update,ends_at:null}]);
    assert.equal((await stock())[0].ends,null);
    await save([{...update,inventory:{...update.inventory,codes:[code(5)]}}]);
    assert.equal((await stock())[0].status,'disabled');
    await save([{...update,inventory:{...update.inventory,used:200,codes:[code(5)]}}]);
    assert.equal((await stock()).filter(r=>r.status==='available').length,0);
    await save([{...update,inventory:{...update.inventory,limit:300,used:200,codes:[code(5)]}}]);
    assert.equal((await stock())[1].status,'available');
    const unique={...row(2),inventory:{limit:null,once:true,used:1,codes:[code(6),code(7),code(8),{...code(9),asyncUsageCount:1}]}};
    await save([unique],true);
    await query("update fc_coupon_code set status=case code when 'GIFT6' then 'redeemed' when 'GIFT7' then 'assigned' else 'disabled' end where code in ('GIFT6','GIFT7','GIFT8')");
    const second=(await query('select id from hommio_coupon where campaign_id=$1',[uuid(2)]))[0];
    await save([{...unique,coupon_id:second.id,campaign_id:undefined,display:{}}]);
    assert.deepEqual((await stock()).slice(2).map(r=>r.status),['redeemed','assigned','disabled','disabled']);
    await assert.rejects(save([{...row(3),inventory:{...row(3).inventory,codes:[code(5)]}}],true));
    assert.equal((await query('select count(*)::int as n from hommio_coupon'))[0].n,2);
    await save([{...row(3),status:'expired',ends_at:'2020-01-01'}],true);
    assert.equal((await stock()).some(r=>r.code==='GIFT3'),false);
    assert.equal((await query('select count(*)::int as n from fc_coupon_assignment'))[0].n,0);
    assert.equal((await query("select has_function_privilege('authenticated','public.hommio_refresh_shopify_coupons(bigint,jsonb)','execute') as allowed"))[0].allowed,false);

    await db.exec(`
      alter table fc_coupon_assignment add column magnet_id bigint, add column assignment_reason text;
      alter table fc_coupon_code add column created_at timestamptz default now();
      create table hommio_integration(customer_id bigint,provider text,status text);
      create table fc_coupon_campaign_segments(customer_id bigint,campaign_id uuid,status text);
      create table hommio_card(customer_id bigint,sn text,magnet_id bigint);
      create table hommio_point_ledger(customer_id bigint,sn text,points int);
      create table hommio_event(customer_id bigint,sn text,channel text,name text,occurred_at timestamptz,properties jsonb);
      create table fixture_memberships(customer_id bigint,channel text,sn text,experience jsonb);
      create function public.hommio_toki_program(bigint,text) returns boolean language sql as $$ select false $$;
      create function public.hommio_card_context(text) returns table(customer_id bigint,sn text,channel text)
        language sql as $$ select customer_id,sn,'dtc'::text from hommio_card where sn=$1 $$;
      create function public.hommio_sn_memberships(bigint,text,text) returns table(experience jsonb)
        language sql as $$ select experience from fixture_memberships where (customer_id,channel,sn)=($1,$2,$3) $$;
      create function public.fc_campaign_unavailability(bigint,uuid,bigint) returns text language sql as $$ select null::text $$;
      create function public.fc_finalize_shared_coupon_assignment(uuid,bigint,uuid,text,bigint,text,text,text,text,text,text,text,timestamptz)
        returns void language sql as $$ insert into fc_coupon_assignment(coupon_code_id,campaign_id,customer_id,magnet_id,assignment_reason) values($1,$3,$2,$5,$10) $$;
      insert into hommio_card values(1,'CARD-A',101),(1,'CARD-B',102),(2,'FOREIGN',201);
    `);
    const claimSql=readFileSync(path+'20261202161000_hommio_card_coupon_wallet.sql','utf8');
    await db.exec(claimSql.match(/create function public\.hommio_claim_card_coupon\([\s\S]*?end \$\$;/)[0]);
    await db.exec(readFileSync(path+'20261222113000_hommio_coupon_claim_modes.sql','utf8'));
    for(let n=10;n<=13;n++)await query("insert into fc_coupon_campaign values ($1,1,$2,'shopify_123','shared_code',20,true,'active',null,null,null)",[uuid(n),gid(n)]);
    await save([10,11,12,13].map(n=>({...row(n),publish:n!==13})),true);
    const state=async n=>(await query("select c.id,c.claim_mode as mode,c.enabled,u.points from hommio_coupon c left join hommio_coupon_unlock u on c.id=u.coupon_id and u.condition_key='points' and u.audience='everyone' where c.campaign_id=$1",[uuid(n)]))[0];
    const change=async (n,mode,points,enabled,expected)=>{
      const {id}=await state(n);
      return query('select hommio_set_coupon_claim_rule(1,$1,$2,$3,$4,$5::jsonb)',[id,mode,points,enabled,JSON.stringify(expected)]);
    };
    const snapshot=async n=>{const {id,...rule}=await state(n);return rule;};
    assert.deepEqual(await snapshot(10),{mode:'direct',enabled:true,points:0});
    assert.deepEqual(await snapshot(13),{mode:'direct',enabled:false,points:0});
    assert.deepEqual(await snapshot(1),{mode:null,enabled:true,points:100});
    await change(11,'points',100,true,await snapshot(11));
    await change(12,'campaign',null,true,await snapshot(12));
    await assert.rejects(change(11,'direct',null,true,{mode:'direct',enabled:true,points:0}));
    await save([{...row(11),publish:true}],true);
    assert.deepEqual(await snapshot(11),{mode:'points',enabled:true,points:100});
    for(const n of [11,12])await query("insert into fixture_memberships values(1,'dtc','CARD-A',jsonb_build_object('couponId',$1::text))",[(await state(n)).id]);
    const offers=async sn=>(await query('select id,threshold from hommio_card_coupon_offers(1,$1)',[sn]));
    const offer=async (sn,n)=>(await offers(sn)).find(row=>row.id===ids.get(n));
    const ids=new Map();for(const n of [10,11,12,13])ids.set(n,(await state(n)).id);
    assert.equal((await offer('CARD-A',10)).threshold,0);
    assert.equal((await offer('CARD-A',11)).threshold,100,'new points coupon keeps the threshold even if targeted');
    assert.equal((await offer('CARD-A',12)).threshold,0);
    assert.equal(await offer('CARD-B',12),undefined);
    assert.equal(await offer('CARD-A',13),undefined);
    assert.deepEqual(await offers('FOREIGN'),[]);
    const claim=async n=>(await query("select hommio_claim_card_coupon(1,'CARD-A',$1) as result",[ids.get(n)]))[0].result;
    await db.exec("insert into hommio_point_ledger values(1,'CARD-A',-5)");
    assert.equal(await claim(10),'claimed');
    assert.equal(await claim(10),'claimed');
    assert.equal((await query('select count(*)::int as n from fc_coupon_assignment where campaign_id=$1',[uuid(10)]))[0].n,1);
    assert.equal(await claim(11),'points');
    await db.exec("insert into hommio_point_ledger values(1,'CARD-A',105)");
    assert.equal(await claim(11),'claimed');
    assert.equal((await query("select sum(points)::int as n from hommio_point_ledger where sn='CARD-A'"))[0].n,100);
    assert.equal(await claim(12),'claimed');
    await change(12,'campaign',null,false,await snapshot(12));
    assert.equal(await offer('CARD-B',12),undefined);
    await db.exec(`
      create table hommio_survey(id uuid primary key,customer_id bigint,channel text,revision int,creation_key uuid);
      create table hommio_survey_response(survey_id uuid,sn text,submission_id uuid);
      create table hommio_campaign(id uuid,customer_id bigint,channel text,status text,starts_at timestamptz,ends_at timestamptz,sn_groups jsonb);
      create function hommio_change_survey(bigint,text,text,uuid,int,jsonb) returns jsonb language sql as $$
        select jsonb_build_object('id',$4,'revision',1) $$;
      insert into hommio_survey values('${uuid(70)}',1,'dtc',1,null);
    `);
    await db.exec(`
      -- The production survey RPC clears search_path. Scope the fixture context as the deployed context is.
      alter function public.hommio_card_context(text) set search_path=public;
      alter table hommio_survey add column lifecycle_state text default 'scheduled',
        add column starts_at timestamptz default now(), add column ends_at timestamptz;
      alter table hommio_point_ledger add column action_key text;
      alter table hommio_survey_response add column question_id uuid,add column answer text,add column selected_options jsonb;
      create function hommio_earn_surveys(text,uuid) returns jsonb language sql as $$
        select case when $1 in ('CARD-B','CARD-D') then '[{"points":5}]'::jsonb else '[]'::jsonb end $$;
      create function hommio_valid_survey_answers(uuid,jsonb) returns boolean language sql as $$ select $2 <> '[]'::jsonb $$;
      create function hommio_survey_answer_rows(uuid,jsonb) returns table(question_id uuid,answer text,selected_options jsonb)
        language sql as $$ select $1,'yes'::text,null::jsonb $$;
    `);
    const surveySql=readFileSync(path+'20261207120000_hommio_survey_question_types.sql','utf8');
    await db.exec(surveySql.slice(surveySql.indexOf('create or replace function public.hommio_submit_earn_survey('),
      surveySql.indexOf('create or replace function public.hommio_submit_toki_survey(')));
    await db.exec(readFileSync(path+'20261222210000_hommio_coupon_operations.sql','utf8'));
    const reward=async id=>query("select hommio_change_reward_survey(1,'dtc','save',$1,1,$2)",[uuid(70),{rewardCouponId:id}]);
    await change(12,'campaign',null,true,await snapshot(12));
    await assert.rejects(reward(uuid(999)));
    await reward(ids.get(12));
    assert.equal(await offer('CARD-B',12),undefined);
    await assert.rejects(query('select hommio_archive_coupon(2,$1,true)',[ids.get(12)]));
    await query('select hommio_archive_coupon(1,$1,true)',[ids.get(12)]);
    await assert.rejects(change(12,'campaign',null,true,await snapshot(12)));
    const complete=()=>db.exec(`
      insert into hommio_survey_response values('${uuid(70)}','CARD-B',gen_random_uuid());
      insert into hommio_event select 1,sn,'dtc','complete_survey',now(),jsonb_build_object('survey_id',survey_id,'submission_id',submission_id,'points_awarded',0)
      from hommio_survey_response where sn='CARD-B' limit 1;
    `);
    await assert.rejects(complete(),/coupon/i);
    assert.equal((await query('select * from hommio_survey_response')).length,0);
    await query('select hommio_archive_coupon(1,$1,false)',[ids.get(12)]);
    assert.equal((await state(12)).enabled,false);
    await change(12,'campaign',null,true,await snapshot(12));
    await complete();await complete();
    assert.equal((await query('select * from fc_coupon_assignment where campaign_id=$1 and magnet_id=102',[uuid(12)])).length,1);
    assert.equal((await query('select * from fc_coupon_assignment where campaign_id=$1 and magnet_id=101',[uuid(12)])).length,1);
    await db.exec("insert into hommio_card values (1,'CARD-C',103)");
    await reward(ids.get(10));
    assert.equal(await offer('CARD-B',10),undefined,'matching survey card cannot bypass completion');
    assert.equal((await offer('CARD-C',10)).threshold,0,'other cards keep their ordinary rule');
    const submit=async answers=>(await query("select hommio_submit_earn_survey('CARD-B',$1,$2,$3) result",
      [uuid(70),uuid(71),JSON.stringify(answers)]))[0].result;
    assert.equal((await submit([])).state,'invalid');
    await change(10,'points',10,true,await snapshot(10));
    await assert.rejects(submit(['yes']),/coupon/i);
    assert.equal((await query("select * from hommio_point_ledger where sn='CARD-B'")).length,0);
    await change(10,'points',5,true,await snapshot(10));
    for(let i=0;i<2;i++)assert.deepEqual(await submit(['yes']),{state:'completed',points:5});
    assert.equal((await query("select * from hommio_point_ledger where sn='CARD-B'")).length,1);
    assert.equal((await query('select * from fc_coupon_assignment where campaign_id=$1 and magnet_id=102',[uuid(10)])).length,1);
    assert.equal((await query("select has_function_privilege('authenticated','public.hommio_issue_coupon(bigint,text,uuid,boolean)','execute') allowed"))[0].allowed,false);
    const groups=JSON.stringify([{experience:{couponId:ids.get(12)}},{experience:{couponId:ids.get(12)}}]);
    await query("insert into hommio_campaign values ($1,1,'dtc','published',now()-interval '1 hour',now()+interval '1 day',$2)",[uuid(80),groups]);
    assert.deepEqual((await query('select hommio_active_coupon_campaigns(1) data'))[0].data,{[ids.get(12)]:1});
    await query('select hommio_archive_coupon(1,$1,true)',[ids.get(11)]);
    await assert.rejects(change(11,'points',250,false,await snapshot(11)),/archived/i);
    assert.equal((await state(11)).points,100);
    await db.exec(readFileSync('supabase/migrations/20261222220000_hommio_retire_campaign_claim_rule.sql','utf8'));
    await query("insert into fixture_memberships values(1,'dtc','CARD-C',jsonb_build_object('couponId',$1::text))",[ids.get(12)]);
    assert.equal((await offer('CARD-C',12)).threshold,0,'old Banner granted a campaign-only coupon');
    await db.exec(readFileSync(path+'20261223040100_hommio_detach_banner_offers.sql','utf8'));
    assert.equal(await offer('CARD-C',12),undefined,'Banner membership no longer grants coupons');
    assert.equal((await query("select hommio_claim_card_coupon(1,'CARD-C',$1) as result",[ids.get(12)]))[0].result,'unavailable');
    assert.deepEqual((await query('select hommio_active_coupon_campaigns(1) data'))[0].data,{});
    assert.equal((await query('select * from fc_coupon_assignment where campaign_id=$1',[uuid(12)])).length,2);
    assert.equal((await offer('CARD-C',10)).threshold,5);
    await db.exec("insert into hommio_card values(1,'CARD-D',104)");
    assert.equal(await offer('CARD-D',10),undefined,'pending survey still gates its reward');
    const completed=await query("select hommio_submit_earn_survey('CARD-D',$1,$2,$3) result",[uuid(70),uuid(72),JSON.stringify(['yes'])]);
    assert.deepEqual(completed[0].result,{state:'completed',points:5});
    assert.equal((await query('select * from fc_coupon_assignment where campaign_id=$1 and magnet_id=104',[uuid(10)])).length,1);
    assert.equal((await query("select hommio_issue_coupon(1,'CARD-D',$1,true) result",[ids.get(12)]))[0].result,'claimed');
    const claimC=async n=>(await query("select hommio_claim_card_coupon(1,'CARD-C',$1) as result",[ids.get(n)]))[0].result;
    assert.equal(await claimC(10),'points');
    await db.exec("insert into hommio_point_ledger(customer_id,sn,points) values(1,'CARD-C',5)");
    assert.equal(await claimC(10),'claimed');
    await change(13,'direct',null,true,await snapshot(13));
    assert.equal((await offer('CARD-C',13)).threshold,0);
    assert.equal(await claimC(13),'claimed');
    await change(13,'direct',null,false,await snapshot(13));
    const previous=await snapshot(12);
    assert.deepEqual(previous,{mode:'campaign',enabled:true,points:null});
    assert.equal(await offer('CARD-C',12),undefined);
    await assert.rejects(change(13,'campaign',null,true,await snapshot(13)),/valid claim rule/i);
    assert.deepEqual(await snapshot(13),{mode:'direct',enabled:false,points:0});
    await assert.rejects(change(12,'direct',null,true,{...previous,mode:null}),/changed/i);
    await change(12,'points',50,true,previous);
    assert.deepEqual(await snapshot(12),{mode:'points',enabled:true,points:50});
    assert.equal((await offer('CARD-C',12)).threshold,50);
    await db.exec("insert into hommio_integration values(1,'toki','ready')");
    await assert.rejects(change(13,'direct',null,true,await snapshot(13)));
  }finally{await db.close();}
});
