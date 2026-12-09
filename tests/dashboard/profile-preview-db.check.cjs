const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync,readdirSync}=require('node:fs');
const {join}=require('node:path');
const {PGlite}=require(process.env.AUDIENCE_PGLITE_MODULE||'@electric-sql/pglite');
const dir=join(__dirname,'../../supabase/migrations');
const read=suffix=>readFileSync(join(dir,readdirSync(dir).find(n=>n.endsWith(suffix))),'utf8');
const fn=(sql,name)=>sql.match(new RegExp('create (?:or replace )?function public\\.'+name+'\\([\\s\\S]*?\\$\\$;'))[0];
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
test('real For You stays equivalent and simulated profiles share campaign ordering, slots, fallback and draft replacement',async()=>{
 const db=new PGlite();
 const q=async(sql,params=[])=>(await db.query(sql,params)).rows[0]?.value;
 try{
 await db.exec(`
 create role anon;create role authenticated;create role service_role;
 create table customer(id bigint,nickname text);
 create table hommio_campaign(id uuid,customer_id bigint,channel text,name text,status text,priority integer,sn_groups jsonb,starts_at timestamptz,ends_at timestamptz,draft_payload jsonb);
 create table hommio_audience_rule(customer_id bigint,owner_type text,owner_id uuid,kind text,box_id uuid,dimension_key text,operator text,value text);
 create table hommio_dimension_value(customer_id bigint,sn text,dimension_key text,value text);
 create table hommio_dimension_def(key text,filterable boolean,requires text,channels text[],label text);
 create table hommio_product(id uuid,customer_id bigint,channel text,title text,status text,url text,image_url text,price text,asin text);
 create table hommio_content_block(id uuid,customer_id bigint,owner_type text,owner_id uuid,block_type text,payload jsonb,sort int);
 create table hommio_channel_content(id uuid,customer_id bigint,channel text);
 create table hommio_product_list_item(customer_id bigint,channel text,product_id uuid,position int);
 create table hommio_tracking(customer_id bigint,channel text,tag text);
 create table hommio_box(id uuid,customer_id bigint,order_id int,box_code text);
 create table hommio_order_channel(customer_id bigint,order_id int,channel text);
 create table hommio_sn_registered(customer_id bigint,channel text,box_id uuid,sn text);
 create function hommio_card_context(text) returns table(customer_id bigint,sn text,box_id uuid,channel text,brand text) language sql as $$select customer_id,sn,box_id,channel,'QA' from public.hommio_sn_registered where sn=$1$$;
 create function hommio_sn_facts(bigint,text,text) returns jsonb language sql as $$select '{"recipe_interest":["Dinner"]}'::jsonb$$;
 create function hommio_sn_catalog(bigint,text) returns jsonb language sql as $$select '[{"key":"recipe_interest","multiple":true,"options":[{"value":"Dinner"}]}]'::jsonb$$;
 create table hommio_campaign_banner_asset(customer_id bigint,channel text,image_url text);
 insert into customer values(1,'QA'),(2,'Other'); insert into hommio_order_channel values(1,1,'dtc');
 `);
 const batch=read('_hommio_audience_batch_scope.sql'),base=read('_hommio_sn_audience.sql');
 for(const [sql,name] of [[base,'hommio_sn_matches'],[batch,'hommio_sn_group_match'],[base,'hommio_sn_banner'],[batch,'hommio_sn_memberships'],[batch,'hommio_sn_validate_scope'],[batch,'hommio_sn_group_editor'],[read('_hommio_sn_banner_owners.sql'),'hommio_member_home']])await db.exec(fn(sql,name));
 await db.query("insert into hommio_sn_registered values(1,'dtc',$1,'QA')",[id(8)]);
 await db.query("insert into hommio_box values($1,1,1,'B01')",[id(8)]);
 const group=n=>({id:id(n),name:'G'+n,type:'custom',cardScope:'batches',batchIds:[id(8)],filters:[[{filter:'recipe_interest',operator:'any',values:['Dinner']}]],exclusions:[],experience:{title:'Dinner '+n,destinationType:'activity',url:'https://example.com/dinner'}});
 const hero={title:'Welcome',ctaLabel:'See dinner ideas',imageUrl:'https://example.com/image.png',destinationType:'activity',url:'https://example.com'};
 await db.query("insert into hommio_campaign_banner_asset values(1,'dtc',$1)",[hero.imageUrl]);
 for(const [n,priority,groups] of [[1,5,[group(21),group(22)]],[2,4,null],[3,3,null],[4,2,null],[5,1,null]]){
 await db.query("insert into hommio_campaign values($1,1,'dtc',$2,'published',$3,$4,now()-interval '1 day',now()+interval '2 days',null)",[id(n),'Activity '+n,priority,groups?JSON.stringify(groups):null]);
 await db.query("insert into hommio_content_block values($1,1,'campaign',$2,'hero',$3,0)",[id(40+n),id(n),JSON.stringify(hero)]);
 }
 await db.query("insert into hommio_channel_content values($1,1,'amazon')",[id(80)]);
 await db.query("insert into hommio_content_block values($1,1,'default',$2,'hero',$3,0)",[id(81),id(80),JSON.stringify({...hero,title:'Amazon default'})]);
 const real=()=>q("select hommio_member_home('QA',null) value");
 const before=await real();assert.equal(before.banners.length,6);
 assert.equal(before.banners[0].ctaLabel,'See dinner ideas');
 await db.exec(read('_hommio_profile_for_you.sql'));
 assert.deepEqual(await real(),before);
 const scene=(channel,box,facts,draft=null)=>q('select hommio_for_you_scene(1,$1,\'QA\',null,$2,null,$3,now(),$4) value',[channel,box,JSON.stringify(facts),draft&&JSON.stringify(draft)]);
 const facts={recipe_interest:['Dinner']};
 const view=await scene('dtc',id(8),facts);
 assert.deepEqual(view.banners,before.banners);
 assert.equal(view.placements.filter(p=>p.position>0).length,6);
 assert.equal((await scene('dtc',null,facts)).banners.length,4);
 assert.equal((await scene('amazon',null,{})).banners[0].title,'Amazon default');
 const draft={id:id(2),name:'Updated',priority:5,startsAt:'2000-01-01',endsAt:'2099-01-01',audienceMode:'all',banner:{...hero,title:'Draft content',ctaLabel:'View the offer'}};
 const overlay=await scene('dtc',id(8),facts,draft);
 assert.equal(overlay.banners.length,6);assert.equal(overlay.banners[2].title,'Draft content');
 assert.deepEqual(await real(),before);
 const profile=(ch,box,tags,d)=>q("select hommio_profile_preview(1,$1,$2,$3,null,$4) value",[ch,box,JSON.stringify(tags),d&&JSON.stringify(d)]);
 const saved={...draft,creationKey:id(2)};
 await db.query("update hommio_campaign set draft_payload=$1 where id=$2",[JSON.stringify(saved),id(2)]);
 const both=await profile('dtc',id(8),facts,{id:id(2)});
 assert.deepEqual(both.published.banners,before.banners);assert.equal(both.projected.banners[2].title,'Updated');
 assert.equal(both.projected.banners[2].ctaLabel,'View the offer');
 await assert.rejects(profile('amazon',id(8),facts,null));
 await assert.rejects(profile('amazon',null,{}, {id:id(2)}));
 await assert.rejects(profile('dtc',null,{foreign:['x']},null));
 assert.equal((await profile('dtc',null,{}, {id:id(2),snapshot:{...saved,startsAt:''}})).projected,null);
 await db.exec(`alter table customer add column status integer default 1;
 alter table hommio_channel_content add storefront_origin text,add storefront_shop_domain text;
 create table customer_shopify_config(customer_id bigint,status text,shop_domain text);
 create table magnet(id int,customer_id bigint);
 create table magnet_brand_param(id int,customer_id bigint,magnet_id int,magnet_sn text,brand_name text,primary_color text,secondary_color text);
 insert into magnet values(1,1),(2,2);
 insert into magnet_brand_param values(1,2,2,'DA9V3EG9QG','Other brand','#ff0000',null),(2,1,1,'E2V5TQGYE8','Our brand','#112233',null);
 create function hommio_amazon_catalog_offers(bigint) returns jsonb language sql as $$select '{}'::jsonb$$;`);
 await db.exec(read('_hommio_for_you_presentation.sql'));
 const projectedAt=(at,draft)=>q("select hommio_profile_preview(1,'dtc',$1,$2,$3,$4) value",[id(8),JSON.stringify(facts),at,JSON.stringify(draft)]);
 const scheduled={...saved,startsAt:'2041-03-01T00:00:00Z',endsAt:'2041-03-03T00:00:00Z'};
 const early=await projectedAt('2041-02-28',{id:id(2),snapshot:scheduled});
 assert.ok(early.projected.placements.some(p=>p.draft&&p.reason==='Scheduled'));
 const launched=await projectedAt('2041-03-01',{id:id(2),snapshot:scheduled});
 assert.ok(launched.projected.placements.some(p=>p.draft&&p.position===1));
 const ended=await projectedAt('2041-03-04',{id:id(2),snapshot:scheduled});
 assert.ok(ended.projected.placements.some(p=>p.draft&&p.reason==='Ended'));
 await db.query("insert into hommio_campaign values($1,2,'dtc','Foreign','draft',5,null,now(),now()+interval '1 day',$2)",[id(99),JSON.stringify(saved)]);
 await assert.rejects(profile('dtc',null,{}, {id:id(99),snapshot:saved}));
 const wrapped=await q("select hommio_profile_for_you_read(1,'dtc',null,'{}',null,null) value");
 assert.equal(wrapped.presentation.appearance.name,'Our brand');assert.equal(wrapped.presentation.appearance.primaryColor,'#112233');
 assert.deepEqual(wrapped.published.banners,(await profile('dtc',null,{},null)).published.banners);
 await db.query("insert into hommio_box values($1,2,1,'Foreign')",[id(89)]);
 await db.query("insert into hommio_order_channel values(2,1,'dtc')");
 await assert.rejects(profile('dtc',id(89),{},null));
 await db.exec(read('_hommio_dtc_product_destination.sql'));
 const packMigration=read('_hommio_shopify_product_pack_size.sql');
 await db.exec(`
   alter table hommio_product add column external_id text,add column quikr_source text;
   insert into customer_shopify_config(customer_id,shop_domain,status)
     values(1,'shop-one.myshopify.com','active'),(2,'shop-two.myshopify.com','active');
 `);
 await db.exec(packMigration.slice(0,packMigration.indexOf('create or replace function')));
 await db.exec(fn(packMigration,'hommio_for_you_scene'));
 const productHero={...hero,title:'Catalog product',destinationType:'product',productId:id(90),detailCaption:'Saved caption'};
 delete productHero.url;
 await db.query(`insert into hommio_product(id,customer_id,channel,title,status,external_id,quikr_source,shopify_pack_size)
   values($1,1,'dtc','Catalog product','active','gid://shopify/Product/90','https://shop-one.myshopify.com/products/one',12),
         ($2,2,'dtc','Second product','active','gid://shopify/Product/90','https://shop-two.myshopify.com/products/two',6)`,[id(90),id(94)]);
 await db.exec(`alter table hommio_campaign alter column id set default gen_random_uuid(),
   add column revision integer default 1,add column creation_key uuid,add column description text;
 alter table hommio_content_block alter column id set default gen_random_uuid();
 create table hommio_toki_tier(customer_id bigint,name text);
 create function hommio_toki_program(bigint,text) returns boolean language sql as $$select false$$;`);
 await db.exec(fn(read('_hommio_campaign_delivery.sql'),'hommio_save_campaign'));
 const publish=(channel,banner,operation,customer=1)=>q("select hommio_change_campaign_config($3,$1,'publish',null,null,$2) value",[
   channel,JSON.stringify({creationKey:id(operation),priority:5,name:'Catalog product',audience:[],audienceMode:'all',
     startsAt:'2000-01-01',endsAt:'2099-01-01',banner:{...banner,alt:'Catalog product'}}),customer]);
 assert.equal((await publish('dtc',{...productHero,ctaLabel:'Buy it now'},91)).status,'published');
 assert.ok((await real()).banners.some(b=>b?.productId===id(90)&&b.url===null&&b.ctaLabel==='Buy it now'));
 const caption=async()=> (await real()).banners.find(b=>b?.productId===id(90))?.detailCaption;
 await db.query("insert into hommio_product_list_item values(1,'dtc',$1,1),(2,'dtc',$2,1),(1,'dtc',$2,2)",[id(90),id(94)]);
 assert.equal(await caption(),'Box of 12');
 assert.deepEqual((await real()).products.map(p=>[p.id,p.packSize]),[[id(90),12]]);
 assert.equal((await scene('dtc',id(8),facts)).banners.find(b=>b?.productId===id(90))?.detailCaption,'Box of 12');
 await db.query("insert into hommio_campaign_banner_asset values(2,'dtc',$1)",[hero.imageUrl]);
 assert.equal((await publish('dtc',{...productHero,productId:id(94)},95,2)).status,'published');
 await db.query("insert into hommio_sn_registered values(2,'dtc',null,'QA-SECOND')");
 const second=await q("select hommio_member_home('QA-SECOND',null) value");
 assert.equal(second.banners[0].detailCaption,'Box of 6');
 assert.deepEqual(second.products.map(p=>[p.id,p.packSize]),[[id(94),6]]);
 await assert.rejects(publish('dtc',{...productHero,productId:id(94)},96),/available product/);
 await db.exec(`
   alter table customer add primary key(id);
   alter table customer_shopify_config add column updated_at timestamptz;
   create function hommio_read_dtc_featured(bigint) returns jsonb language sql as $$select '{}'::jsonb$$;
 `);
 await db.exec(read('_hommio_shopify_collections.sql'));
 const collectionId='gid://shopify/Collection/502312763669';
 await db.query(`insert into hommio_dtc_collection_settings(customer_id,shop_domain,groups)
   values (1,'shop-one.myshopify.com',$1)`,[JSON.stringify([{
   id:collectionId,title:'Featured Flavors',label:null,enabled:true,productIds:['gid://shopify/Product/90'],
 }])]);
 const grouped=(await real()).productGroups;
 assert.deepEqual(grouped.map(g=>[g.id,g.title,g.products.map(p=>p.id)]),[[collectionId,'Featured Flavors',[id(90)]]]);
 assert.deepEqual((await scene('dtc',id(8),facts)).productGroups,grouped);
 assert.equal((await scene('amazon',null,{})).productGroups,undefined);
 assert.equal((await q("select hommio_member_home('QA-SECOND',null) value")).productGroups,undefined);
 // The selected snapshot replaces the fallback rail in the real and preview scenes.
 await db.exec(read('_hommio_for_you_single_collection.sql'));
 const selectedProduct=id(98);
 await db.query(`insert into hommio_product(id,customer_id,channel,title,status,external_id,quikr_source,shopify_pack_size)
   values($1,1,'dtc','Collection-only product','active','gid://shopify/Product/98','https://shop-one.myshopify.com/products/collection',6)`,[selectedProduct]);
 await db.query(`update hommio_dtc_collection_settings set groups=$1 where customer_id=1`,[JSON.stringify([
   {id:collectionId,title:'Shopify name',label:'Old override',enabled:true,productIds:['gid://shopify/Product/98']},
   {id:'gid://shopify/Collection/502312796437',title:'Legacy second group',enabled:true,productIds:['gid://shopify/Product/90']},
 ])]);
 assert.deepEqual((await real()).products.map(p=>p.id),[selectedProduct]);
 assert.deepEqual((await scene('dtc',id(8),facts)).products.map(p=>p.id),[selectedProduct]);
 assert.equal((await real()).productGroups,undefined);
 assert.deepEqual((await scene('amazon',null,{})).products,[]);
 await db.query("update hommio_product set status='archived' where id=$1",[selectedProduct]);
 assert.deepEqual((await real()).products.map(p=>p.id),[id(90)]);

 await db.query("update hommio_product set shopify_pack_size=18 where id=$1",[id(90)]);
 assert.equal(await caption(),'Box of 18');
 assert.equal((await real()).products[0].packSize,18);
 await db.query("update customer_shopify_config set status='inactive' where customer_id=1");
 assert.equal(await caption(),'Saved caption');
 assert.equal((await real()).products[0].packSize,null);
 await db.query("update customer_shopify_config set status='active' where customer_id=1");
 await db.exec(read('_hommio_for_you_shopify_only_picker.sql'));
 assert.deepEqual((await real()).products,[]);
 assert.deepEqual((await scene('dtc',id(8),facts)).products,[]);
 assert.deepEqual((await q("select hommio_member_home('QA-SECOND',null) value")).products.map(p=>p.id),[id(94)]);

 await db.query("update hommio_product set shopify_pack_size=null where id=$1",[id(90)]);
 assert.equal(await caption(),'Saved caption');
 await db.query("update hommio_product set status='archived' where id=$1",[id(90)]);
 assert.ok(!(await real()).banners.some(b=>b?.productId===id(90)));
 await db.query("update hommio_product set status='active',customer_id=2 where id=$1",[id(90)]);
 assert.ok(!(await real()).banners.some(b=>b?.productId===id(90)));
 await assert.rejects(publish('dtc',productHero,92),/available product/);
 await db.query("insert into hommio_campaign_banner_asset values(1,'amazon',$1)",[hero.imageUrl]);
 await db.query("update hommio_product set customer_id=1,channel='amazon' where id=$1",[id(90)]);
 await assert.rejects(publish('amazon',productHero,93),/available product/);

 // The same household is assessed at each read against current status, schedule and facts.
 await db.query("update hommio_campaign set status='paused' where id=$1",[id(3)]);
 await db.query("update hommio_campaign set status='draft' where id=$1",[id(4)]);
 await db.query("update hommio_campaign set starts_at=now()+interval '1 day' where id=$1",[id(2)]);
 await db.query("update hommio_campaign set ends_at=now()-interval '1 hour' where id=$1",[id(5)]);
 assert.deepEqual((await real()).banners.map(b=>b.title),['Dinner 21','Dinner 22']);
 await db.exec(`create or replace function hommio_sn_facts(bigint,text,text) returns jsonb
   language sql as $$select '{"recipe_interest":["Lunch"]}'::jsonb$$;`);
 assert.deepEqual((await real()).banners,[]);
 await db.query("update hommio_campaign set starts_at=now()-interval '1 hour' where id=$1",[id(2)]);
 assert.deepEqual((await real()).campaignIds,[id(2)]);
 await db.query("update hommio_campaign set ends_at=now()-interval '1 second' where id=$1",[id(2)]);
 assert.deepEqual((await real()).banners,[]);
 }finally{await db.close();}
});
