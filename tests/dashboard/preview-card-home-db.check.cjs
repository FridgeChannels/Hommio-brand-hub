const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const { PGlite } = require(process.env.AUDIENCE_PGLITE_MODULE || '@electric-sql/pglite');
const dir = join(__dirname, '../../supabase/migrations');
const files = readdirSync(dir).sort();
const read = suffix => readFileSync(join(dir, files.find(f => f.endsWith(suffix))), 'utf8');
const fn = (suffix, name) => read(suffix).match(new RegExp('create (?:or replace )?function public\\.' + name + '\\([\\s\\S]+?\\$\\$;'))[0];
const uuid = n => '00000000-0000-4000-8000-' + String(n).padStart(12,'0');

test('For You uses verified preview identity without counting the preview as a shipped magnet', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table customer(id bigint,nickname text);
      create table hommio_brand_setting(customer_id bigint primary key,brand_name text);
      insert into hommio_brand_setting values(1,'Configured brand');
      create table hommio_card(customer_id bigint,sn text,box_id uuid,preview_channel text);
      create table hommio_box(customer_id bigint,id uuid,order_id bigint);
      create table hommio_order_channel(customer_id bigint,order_id bigint,channel text);
      create table magnet(customer_id bigint,sn text);
      create table hommio_sn_registered(customer_id bigint,channel text,sn text);
      create table hommio_campaign(id uuid,customer_id bigint,channel text,name text,status text,priority int,sn_groups jsonb,starts_at timestamptz,ends_at timestamptz);
      create table hommio_audience_rule(customer_id bigint,owner_id uuid,owner_type text,kind text,box_id uuid,dimension_key text,operator text,value text);
      create table hommio_dimension_value(customer_id bigint,sn text,dimension_key text,value text);
      create table hommio_dimension_def(key text,filterable boolean,requires text,channels text[]);
      create table hommio_content_block(id uuid,customer_id bigint,owner_type text,owner_id uuid,block_type text,payload jsonb,sort int);
      create table hommio_campaign_banner_asset(customer_id bigint,channel text,image_url text);
      create table hommio_channel_content(id uuid,customer_id bigint,channel text);
      create table hommio_product_list_item(customer_id bigint,channel text,product_id uuid,position int);
      create table hommio_product(id uuid,customer_id bigint,channel text,status text,title text,asin text,price text,url text,image_url text,shopify_pack_size int,quikr_source text);
      create table hommio_tracking(customer_id bigint,channel text,tag text);
      create table customer_shopify_config(customer_id bigint,shop_domain text,status text);
      create table hommio_device_session(customer_id bigint,sn text,token_hash text,shop_domain text,expires_at timestamptz);
      create function hommio_read_for_you_collection_groups(bigint) returns jsonb language sql as $$select null::jsonb$$;
      create function hommio_household_facts(bigint,text,text) returns jsonb language sql as $$select '{}'::jsonb$$;
      create function hommio_personal_options(bigint,text) returns table(key text,id text,label text) language sql as $$select 'toki_tier','pro','Flavor Sipper Pro'$$;
      insert into customer values(1,'Brand'),(2,'Other');
      insert into hommio_card values(1,'QTEST-1',null,'dtc'),(2,'QTEST-2',null,'dtc'),(1,'QTEST-A',null,'amazon'),
        (1,'B01','${uuid(1)}',null),(1,'unimported','${uuid(1)}',null);
      insert into hommio_box values(1,'${uuid(1)}',1);
      insert into hommio_order_channel values(1,1,'dtc');
      insert into magnet values(1,'B01'),(1,'unimported');
      insert into hommio_sn_registered values(1,'dtc','B01');
      insert into customer_shopify_config values(1,'right.shop','active');
      insert into hommio_device_session values(1,'QTEST-1','live','right.shop',now()+interval '1 day'),
        (1,'QTEST-1','expired','right.shop',now()-interval '1 day'),(1,'QTEST-1','old','old.shop',now()+interval '1 day');
    `);
    const personal = '_hommio_personal_audience.sql';
    await db.exec(read('_hommio_brand_display_name.sql').split('create or replace function public.hommio_brand_appearance')[0]);
    await db.exec(fn('_hommio_brand_display_name.sql','hommio_card_context'));
    await db.exec(fn('_hommio_survey_audience_groups.sql','hommio_sn_matches'));
    await db.exec(fn('_hommio_audience_batch_scope.sql','hommio_sn_group_match'));
    await db.exec('alter function hommio_sn_matches(jsonb,jsonb) rename to hommio_fact_matches; alter function hommio_sn_group_match(jsonb,jsonb,uuid) rename to hommio_household_group_match;');
    for (const name of ['personal_filters','sn_matches','sn_group_match','sn_facts','personal_known','card_personal_action'])
      await db.exec(fn(personal,'hommio_' + name));
    await db.exec(fn('_hommio_sn_audience.sql','hommio_sn_banner'));
    await db.exec(fn('_hommio_for_you_single_collection.sql','hommio_for_you_scene'));
    await db.exec(fn('_hommio_profile_for_you.sql','hommio_member_home'));
    await db.exec("create function hommio_profile_surveys(bigint,uuid,jsonb,timestamptz) returns jsonb language sql as $$select '[]'::jsonb$$");
    await db.exec(read('_hommio_brand_display_name_profile.sql'));
    for (const file of files.filter(f => f.endsWith('_hommio_preview_card_home.sql'))) await db.exec(read(file));
    await db.exec(`
      create function hommio_card_program_context(text) returns table(customer_id bigint,sn text,channel text,toki boolean)
        language sql as $$select customer_id,sn,channel,true from public.hommio_card_context($1)$$;
      create function hommio_storefront_home(text) returns jsonb language sql as $$select public.hommio_member_home($1,null)$$;
      create function hommio_toki_storefront_home(text,text,text) returns jsonb language sql as $$select public.hommio_member_home($1,$3)$$;
    `);
    const all = {type:'custom',cardScope:'all',batchIds:[],filters:[],exclusions:[],experience:{destinationType:'activity',url:'https://right.shop'}};
    const tier = {...all,filters:[[{filter:'toki_tier',operator:'is',values:['pro']}]]};
    const batch = {...all,cardScope:'batches',batchIds:[uuid(1)]};
    for (const [i, group] of [all,tier,batch].entries()) {
      await db.query("insert into hommio_campaign values($1,1,'dtc',$2,'published',3,$3,now()-interval '1 day',now()+interval '1 day')",
        [uuid(i+1),['All','Pro','Batch'][i],JSON.stringify([group])]);
      await db.query("insert into hommio_content_block values(gen_random_uuid(),1,'campaign',$1,'hero',$2,1)",
        [uuid(i+1),JSON.stringify({imageUrl:'https://right.shop/hero.webp'})]);
    }
    const home = async (hash, level='pro') => (await db.query(
      "select hommio_card_personal_action('home','QTEST-1',$1,$2) as page",[hash,JSON.stringify({toki_tier:[level]})])).rows[0].page.banners.map(b=>b.title);
    const direct = async sn => (await db.query('select hommio_member_home($1,null) as page',[sn])).rows[0].page?.banners.map(b=>b.title);
    assert.deepEqual(await direct('QTEST-1'),['All']);
    const display=async sn=>(await db.query('select hommio_member_home($1,null) as page',[sn])).rows[0].page?.brand;
    const previewBrand=async channel=>(await db.query("select hommio_profile_preview(1,$1,null,'{}',null,null)->'published'->>'brand' as brand",[channel])).rows[0].brand;
    assert.equal(await display('QTEST-1'),'Configured brand');
    assert.equal(await display('QTEST-2'),'Brand');
    assert.equal(await previewBrand('dtc'),'Configured brand');
    assert.equal(await previewBrand('amazon'),'Configured brand');
    await db.exec("update hommio_brand_setting set brand_name='Renamed brand' where customer_id=1");
    assert.equal(await display('QTEST-1'),'Renamed brand');
    assert.equal(await previewBrand('amazon'),'Renamed brand');
    assert.deepEqual(await home('live'),['All','Pro']);
    for (const hash of [null,'expired','old']) assert.deepEqual(await home(hash),['All']);
    assert.deepEqual(await home('live','other'),['All']);
    assert.deepEqual(await direct('B01'),['All','Batch']);
    for (const sn of ['unimported','QTEST-A','QTEST-2']) assert.deepEqual(await direct(sn),[]);
    assert.equal(await direct('QTEST-unknown'),undefined);
    await db.exec("update hommio_campaign set status='paused' where name='All'");
    assert.deepEqual(await home('live'),['Pro']);
    await db.exec("update hommio_campaign set ends_at=now()-interval '1 second' where name='Pro'");
    assert.deepEqual(await home('live'),[]);
    assert.equal((await db.query('select count(*)::int as n from hommio_sn_registered')).rows[0].n,1);
  } finally { await db.close(); }
});
