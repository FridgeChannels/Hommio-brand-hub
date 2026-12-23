const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { test } = require('node:test');

const migrations = resolve(__dirname, '../../supabase/migrations');
const migration = name => readFileSync(resolve(migrations,name),'utf8');
const pgliteModule = process.env.AUDIENCE_PGLITE_MODULE || '@electric-sql/pglite';

test('the SQL migration freezes scoped households and delivers each group experience', async () => {
  const { PGlite } = require(pgliteModule);
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create table public.customer(id bigint primary key, nickname text);
      create table public.hommio_card(customer_id bigint,sn text,box_id uuid,magnet_id bigint,primary key(customer_id,sn));
      create table public.hommio_box(id uuid,customer_id bigint,order_id bigint,box_code text);
      create table public.hommio_order_channel(customer_id bigint,order_id bigint,channel text);
      create table public.hommio_list_item(customer_id bigint,sn text,label text,purchased boolean,created_at timestamptz);
      create table public.hommio_list_operation(customer_id bigint,sn text,request jsonb,created_at timestamptz);
      create table public.hommio_event(customer_id bigint,channel text,sn text,name text,occurred_at timestamptz,properties jsonb);
      create table public.hommio_campaign(id uuid primary key default gen_random_uuid(),customer_id bigint not null,channel text not null,
        name text,status text,priority integer,draft_payload jsonb,starts_at timestamptz,ends_at timestamptz,
        constraint hommio_campaign_status_check check(status in ('draft','published')));
      create table public.hommio_audience_rule(id uuid default gen_random_uuid(),customer_id bigint,owner_type text,owner_id uuid,
        kind text,box_id uuid,dimension_key text,operator text,value text);
      create table public.hommio_content_block(id uuid default gen_random_uuid(),customer_id bigint,owner_type text,owner_id uuid,
        block_type text,payload jsonb,sort integer);
      create table public.hommio_campaign_banner_asset(customer_id bigint,channel text,image_url text);
      create table public.hommio_dimension_value(customer_id bigint,sn text,dimension_key text,value text);
      create table public.hommio_dimension_def(key text,filterable boolean,requires text,channels text[],label text);
      create table public.hommio_product(id uuid,customer_id bigint,channel text,title text,external_id text,
        status text,url text,image_url text,price text,tags text[],product_type text,product_types text[],asin text);
      create table public.hommio_community_save(customer_id bigint,sn text,post_id uuid,saved_at timestamptz);
      create table public.hommio_visible_community_post(id uuid,customer_id bigint,channel text,source text,topics text[]);
      create table public.hommio_channel_content(id uuid,customer_id bigint,channel text);
      create table public.hommio_product_list_item(customer_id bigint,channel text,product_id uuid,position int);
      create table public.hommio_integration(customer_id bigint,provider text,status text);
      create table public.hommio_tracking(customer_id bigint,channel text,tag text);
      create table public.hommio_survey(id uuid,customer_id bigint,channel text,starts_at timestamptz,ends_at timestamptz);
      create table public.hommio_coupon(id uuid,customer_id bigint,channel text,title text,source text,status text,
        external_id text,enabled boolean,claim_limit integer,starts_at timestamptz,ends_at timestamptz,campaign_id uuid);
      create table public.hommio_coupon_asin(coupon_id uuid,asin text);
      create table public.hommio_coupon_unlock(coupon_id uuid,condition_key text,audience text,points integer);
      create table public.fc_coupon_campaign(campaign_id uuid,customer_id bigint,status text,shopify_discount_node_id text,
        starts_at timestamptz,ends_at timestamptz,distribution_mode text);
      create table public.fc_coupon_code(customer_id bigint,campaign_id uuid,expires_at timestamptz,usage_mode text,status text);
      create table public.fc_coupon_campaign_segments(customer_id bigint,campaign_id uuid,status text);
      create table public.fc_coupon_assignment(customer_id bigint,campaign_id uuid,assignment_reason text,magnet_id bigint);
      create function public.fc_campaign_unavailability(bigint,uuid,bigint) returns text language sql as $$select null::text$$;
      create function public.hommio_card_context(p_sn text)
      returns table(customer_id bigint,sn text,box_id uuid,channel text,brand text) language sql stable as $$
        select c.customer_id,c.sn,c.box_id,o.channel,t.nickname from public.hommio_card c
        join public.hommio_box b on (b.customer_id,b.id)=(c.customer_id,c.box_id)
        join public.hommio_order_channel o on (o.customer_id,o.order_id)=(b.customer_id,b.order_id)
        join public.customer t on t.id=c.customer_id where c.sn=p_sn
      $$;
    `);
    const delivery=migration('20261202211000_hommio_campaign_delivery.sql');
    await db.exec(delivery.slice(delivery.indexOf('create or replace function public.hommio_save_campaign'),delivery.indexOf('create table public.hommio_campaign_survey_completion')));
    await db.exec(migration('20261203031215_hommio_campaign_lifecycle_v11.sql'));
    await db.exec(migration('20261203130000_hommio_audience_builder.sql'));

    await db.exec(`
      insert into public.customer values(1,'Acceptance'),(2,'Another brand');
      update public.hommio_audience_setting set minimum_publish=1;
      insert into public.hommio_box values
        ('10000000-0000-4000-8000-000000000001',1,1),
        ('10000000-0000-4000-8000-000000000002',2,2),
        ('10000000-0000-4000-8000-000000000003',1,3);
      insert into public.hommio_order_channel values(1,1,'dtc'),(2,2,'dtc'),(1,3,'amazon');
      insert into public.hommio_card
        select 1,'CARD-'||n,'10000000-0000-4000-8000-000000000001',n from generate_series(1,9) n;
      insert into public.hommio_card values(2,'OTHER-CARD','10000000-0000-4000-8000-000000000002',100),
        (1,'AMAZON-CARD','10000000-0000-4000-8000-000000000003',101);
      insert into public.hommio_audience_household(customer_id,channel,sn,environment,eligible_since)
        select customer_id,case when sn='AMAZON-CARD' then 'amazon' else 'dtc' end,sn,
          case sn when 'CARD-5' then 'demo' when 'CARD-6' then 'legacy' else 'production' end,now()-interval '60 days'
        from public.hommio_card where sn<>'CARD-7';
      insert into public.hommio_event
        select customer_id,channel,sn,'open_card',date_trunc('day',now())-interval '1 day'+interval '9 hour',
          jsonb_build_object('environment',environment,'sample',sn='CARD-8')
        from public.hommio_audience_household where sn<>'CARD-9';
      insert into public.hommio_event values(1,'dtc','CARD-7','open_card',now()-interval '1 day','{"environment":"production"}');
      insert into public.hommio_audience_evidence
        (household_id,filter_id,value,evidence_type,confidence,evidence_count,first_observed_at,last_observed_at,expires_at,environment)
      select household_id,'household_size',case sn when 'CARD-1' then '3–4' else '2' end,'survey',0.9,1,
        now()-interval '2 days',now()-interval '1 day',case sn when 'CARD-4' then now()-interval '1 hour' else now()+interval '1 day' end,
        'production' from public.hommio_audience_household where sn in ('CARD-1','CARD-2','CARD-4');
      insert into public.hommio_campaign_banner_asset values(1,'dtc','https://example.test/banner.jpg');
      insert into public.hommio_coupon values('10000000-0000-4000-8000-000000000050',1,'dtc','15% off','shopify','active',
        'shopify-discount',true,null,null,null,'10000000-0000-4000-8000-000000000051');
      insert into public.fc_coupon_campaign values('10000000-0000-4000-8000-000000000051',1,'active','shopify-discount',null,null,'shared_code');
      insert into public.fc_coupon_code values(1,'10000000-0000-4000-8000-000000000051',null,'shared','available');
    `);
    await db.exec(`
      insert into public.hommio_event values
        (1,'dtc','CARD-9','open_card',now(),'{}'),
        (1,'dtc','CARD-5','open_card',now(),'{"source":"registered_card"}');
      insert into public.hommio_product(id,customer_id,channel,title,external_id,status,url,product_type)
        values('10000000-0000-4000-8000-000000000060',1,'dtc','Chocolate bar','catalog-chocolate','active','https://example.test/bar','Protein Bars');
      insert into public.hommio_event
        select 1,'dtc','CARD-1','recommendation_click',now()-make_interval(days=>n),
          '{"source":"registered_card","product_id":"catalog-chocolate"}'::jsonb from generate_series(1,2) n;
      insert into public.hommio_visible_community_post values
        ('10000000-0000-4000-8000-000000000065',1,'dtc','product_review',array['Lifestyle']);
      insert into public.hommio_community_save values(1,'CARD-2','10000000-0000-4000-8000-000000000065',now());
    `);
    const catalog=(await db.query("select public.hommio_audience_catalog(1,'dtc') as catalog")).rows[0].catalog;
    assert.equal(catalog.filters.length,20);
    assert.equal(catalog.eligible,6);
    assert.equal(catalog.recommended.find(r=>r.id==='new_households').count,4);
    assert.equal(catalog.filters.find(f=>f.id==='household_size').covered,2);
    assert.deepEqual(catalog.filters.find(f=>f.id==='product_category').values,['Protein Bars']);
    assert.deepEqual(catalog.filters.find(f=>f.id==='content_interest').values,['Lifestyle','Product Reviews']);
    assert.equal(catalog.recommended.find(r=>r.id==='high_intent').count,1);
    assert.equal(catalog.recommended.find(r=>r.id==='product_enthusiasts').count,1);

    const include=(filter,operator,values)=>({filter,operator,values});
    const g1={id:'20000000-0000-4000-8000-000000000001',name:'Family morning',type:'custom',
      filters:[[include('active_time','any',['Morning']),include('household_size','is',['3–4'])]],
      exclusions:[],experience:{destinationType:'activity',url:'https://example.test/families',title:'Family offer',couponId:'10000000-0000-4000-8000-000000000050'}};
    const g2={id:'20000000-0000-4000-8000-000000000002',name:'Other shoppers',type:'custom',
      filters:[[include('household_size','is_not',['3–4'])],[include('active_time','any',['Morning'])]],
      exclusions:[[include('household_size','is',['2'])]],experience:{destinationType:'activity',url:'https://example.test/visitors'}};
    const preview=async(groups,customer=1,channel='dtc')=>(await db.query('select public.hommio_audience_preview($1,$2,$3) as result',
      [customer,channel,JSON.stringify(groups)])).rows[0].result;
    const negative=await preview([{...g1,filters:[[include('household_size','is_not',['3–4'])]]}]);
    assert.equal(negative.unique,1,'missing household size must not satisfy negative filters');
    const original=await preview([g1,g2]);
    assert.deepEqual([original.matching,original.unique,original.overlapping,original.excluded],[5,3,1,1]);
    assert.deepEqual(original.groups.map(g=>g.final),[1,2]);
    assert.deepEqual((await preview([g2,g1])).groups.map(g=>g.final),[3,0]);
    assert.equal((await preview([g1],2)).unique,0);
    assert.equal((await preview([g1],1,'amazon')).unique,0);
    assert.equal(JSON.stringify(original).includes('household_id'),false);
    const remaining={id:'20000000-0000-4000-8000-000000000003',name:'Remaining',type:'remaining',filters:[],exclusions:[]};
    const recommended={...g1,type:'recommended',recommendation:'high_intent',filters:[]};
    assert.deepEqual((await preview([remaining,recommended])).groups.map(g=>g.final),[1,5]);

    const saveTemplate=async(customer,channel,data)=>(await db.query('select public.hommio_audience_save_template($1,$2,$3) as result',
      [customer,channel,JSON.stringify(data)])).rows[0].result;
    const saved=await saveTemplate(1,'dtc',{...g1,id:undefined,description:'Reusable family rules'});
    assert.equal(saved.rules.experience,undefined);
    await assert.rejects(saveTemplate(2,'dtc',{...g1,id:saved.id,updatedAt:saved.updated_at}),/saved audience changed/i);
    await assert.rejects(saveTemplate(1,'amazon',{...g1,id:saved.id,updatedAt:saved.updated_at}),/saved audience changed/i);
    assert.equal((await saveTemplate(1,'dtc',{...g1,name:'Family update',id:saved.id,updatedAt:saved.updated_at})).name,'Family update');

    const publish=async groups=>(await db.query("select public.hommio_change_group_campaign(1,'dtc','publish',null,null,$1) as result",
      [JSON.stringify({name:'Group delivery',creationKey:'31000000-0000-4000-8000-000000000001',priority:3,
        startsAt:'2026-01-01',endsAt:'2090-01-01',audienceMode:'groups',audienceGroups:groups,
        banner:{imageUrl:'https://example.test/banner.jpg',alt:'Offer'}})])).rows[0].result;
    await assert.rejects(publish([g2,g1]),/needs at least 1/);
    await assert.rejects(publish([g1,{...g2,experience:null}]),/available experience destination/);
    const campaign=await publish([g1,g2]);
    assert.equal((await publish([g1,g2])).id,campaign.id,'creation key retries must return the published campaign');
    const home=async sn=>(await db.query('select public.hommio_home($1) as result',[sn])).rows[0].result;
    assert.equal((await home('CARD-1')).banners[0].url,'https://example.test/families');
    assert.equal((await home('CARD-3')).banners[0].url,'https://example.test/visitors');
    for(const sn of ['CARD-2','CARD-5','CARD-6','CARD-7','CARD-8','CARD-9','OTHER-CARD','AMAZON-CARD']){
      assert.equal((await home(sn)).banners.length,0,sn);
    }
    assert.equal((await db.query("select id from public.hommio_card_coupon_offers(1,'CARD-1')")).rows.length,1);
    assert.equal((await db.query("select id from public.hommio_card_coupon_offers(1,'CARD-3')")).rows.length,0);
    await db.exec('alter table hommio_campaign add column sn_groups jsonb, add column sn_publish_summary jsonb');
    const productSql=migration('20261207180000_hommio_dtc_product_destination.sql');
    await db.exec(productSql.slice(productSql.indexOf('create or replace function public.hommio_change_sn_campaign('),
      productSql.indexOf('create or replace function public.hommio_for_you_scene(')));
    await db.exec(migration('20261209155600_hommio_banner_audience_names.sql'));
    await db.exec(migration('20261223040000_hommio_detach_banner_config.sql'));
    // This fixture exercises the real campaign writers with a fixed SN reach estimate.
    await db.exec(`
      create function public.hommio_sn_validate_groups(jsonb) returns void language plpgsql as $$ begin return; end $$;
      create function public.hommio_sn_preview(bigint,text,jsonb) returns jsonb language sql as $$ select '{"unique":1}'::jsonb $$;
    `);
    const legacy={...g1,name:'Retired coupon',experience:{...g1.experience,couponId:'expired',couponTitle:'Old',couponCaption:'Old'}};
    for(const source of ['sn','group']){
      const payload={audienceMode:'groups',audienceGroups:[{...legacy,name:legacy.name+source}],name:'Clean '+source,
        creationKey:require('node:crypto').randomUUID(),priority:3,startsAt:'2026-01-01',endsAt:'2090-01-01',banner:{imageUrl:'https://example.test/banner.jpg',alt:'Banner'}};
      const saved=(await db.query(`select public.hommio_change_${source}_campaign(1,'dtc','draft',null,null,$1) as result`,[payload])).rows[0].result;
      const exp=(await db.query("select draft_payload#>'{audienceGroups,0,experience}' as exp from hommio_campaign where id=$1",[saved.id])).rows[0].exp;
      assert.deepEqual(exp,{destinationType:'activity',url:g1.experience.url,title:g1.experience.title});
      await db.exec('begin');
      await db.query(`select public.hommio_change_${source}_campaign(1,'dtc','publish',$1,$2,$3)`,[saved.id,saved.revision,payload]);
      const column=source==='sn'?'sn_groups':'audience_groups';
      const published=(await db.query(`select ${column}#>'{0,experience}' as exp from hommio_campaign where id=$1`,[saved.id])).rows[0].exp;
      assert.equal(published.url,g1.experience.url);
      assert.ok(!Object.keys(published).some(key=>key.startsWith('coupon')));
      await db.exec('rollback');
    }
    assert.equal((await db.query("select id from public.hommio_card_coupon_offers(1,'CARD-1')")).rows.length,0);
    await db.exec("delete from public.hommio_audience_evidence; delete from public.hommio_event");
    assert.equal((await home('CARD-1')).banners.length,1,'event changes must not move assigned households');
    await db.exec("update public.hommio_audience_household set revoked_at=now() where sn='CARD-1'");
    assert.equal((await home('CARD-1')).banners.length,0,'revoked households must no longer receive the experience');
  } finally {
    await db.close();
  }
});
