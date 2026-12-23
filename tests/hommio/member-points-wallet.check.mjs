import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();
const migration=name=>readFileSync('supabase/migrations/'+name+'.sql','utf8');
const take=(sql,start,end)=>{const a=sql.indexOf(start),b=sql.indexOf(end,a+1);if(a<0||b<0)throw Error('SQL fragment missing: '+start);return sql.slice(a,b)};
const q=async(sql,args=[]) =>(await db.query(sql,args)).rows;
const earning=migration('20261207163000_hommio_earn_actions');
const wallet=migration('20261222112000_hommio_card_community_availability');
const activation=migration('20261203125656_hommio_toki_activation_release');
const oauth=migration('20261205074112_hommio_toki_oauth');
const events=migration('20261205074237_hommio_toki_activity_events');
const provider=migration('20261208031706_hommio_toki_legacy_shopify_coupons');
try{
await db.exec(`
create role anon; create role authenticated; create role service_role;
create table customer(id bigint primary key,nickname text);
create table hommio_card(customer_id bigint,sn text,box_id uuid,magnet_id bigint,primary key(customer_id,sn));
create table magnet(customer_id bigint,sn text);
create table hommio_box(id uuid primary key default gen_random_uuid(),customer_id bigint,order_id uuid default gen_random_uuid());
create table hommio_order_channel(order_id uuid,customer_id bigint,channel text);
create table hommio_action_def(key text,active boolean);
create table hommio_brand_action(customer_id bigint,action_key text,points int,enabled boolean,max_points int,max_completions_per_day int,earning_points_published_at timestamptz,shopping_points_published_at timestamptz);
create table hommio_point_ledger(id uuid primary key default gen_random_uuid(),customer_id bigint,sn text,action_key text,points int,created_at timestamptz default now(),operation_id uuid);
create table hommio_event(id uuid default gen_random_uuid() primary key,customer_id bigint,sn text,channel text,name text,occurred_at timestamptz default now(),properties jsonb default '{}');
create table hommio_points_provider(customer_id bigint primary key,provider text);
create table hommio_integration(customer_id bigint,provider text,status text,toki_shop_domain text,secret_ref text,toki_reauthorization_required boolean default false,toki_redemption_url text,checked_at timestamptz default now());
create table customer_shopify_config(customer_id bigint,shop_domain text,status text,shopify_shop_id text);
create table hommio_toki_catalog(customer_id bigint,shop_domain text,storefront_url text,wallet_published boolean);
create table hommio_audience_rule(customer_id bigint,owner_type text,dimension_key text);
create table hommio_sn_dimension(key text,source text);
create table hommio_list_item(id uuid primary key,customer_id bigint,sn text,label text,created_at timestamptz default now());
create table hommio_dimension_value(customer_id bigint,sn text,dimension_key text,value text);
create table hommio_action_report(customer_id bigint,sn text,action_key text,reported_at timestamptz);
create table hommio_recipe_channel(customer_id bigint,channel text,recipe_id uuid,enabled boolean);
create table hommio_recipe(id uuid primary key,customer_id bigint,owner text);
create table hommio_product(id uuid,customer_id bigint,channel text,status text,url text);
create table hommio_coupon(id uuid,customer_id bigint,channel text,campaign_id uuid);
create table fc_coupon_assignment(assignment_id uuid,customer_id bigint,magnet_id bigint,campaign_id uuid,coupon_code_id uuid,assignment_reason text);
create table fc_coupon_campaign(campaign_id uuid,customer_id bigint,name text,status text,starts_at timestamptz,ends_at timestamptz,shopify_discount_node_id text);
create table fc_coupon_code(coupon_code_id uuid,campaign_id uuid,customer_id bigint,code text,status text,usage_mode text,expires_at timestamptz);
create table fc_coupon_redemption(assignment_id uuid,customer_id bigint);
create function hommio_community_available(bigint,text) returns boolean language sql as 'select false';
create function hommio_for_you_presentation(bigint,text) returns jsonb language sql as 'select ''{}''::jsonb';
create function hommio_card_coupon_offers(bigint,text) returns table(id uuid) language sql as 'select null::uuid where false';
create function hommio_purchase_offer(text) returns table(product_id uuid) language sql as 'select null::uuid where false';
create function hommio_toki_earning_shop(bigint) returns text language sql as 'select toki_shop_domain from public.hommio_integration where customer_id=$1 and provider=''toki'' and status=''ready''';
create function hommio_toki_legacy_reserve(bigint,text,text,uuid,text) returns integer language sql as 'select 0';
insert into customer values(7,'Hommio demonstration'),(8,'Toki demonstration');
insert into hommio_points_provider values(7,'hommio'),(8,'toki');
insert into customer_shopify_config values(7,'same-demo-shop.myshopify.com','active','1'),(8,'toki-demo-shop.myshopify.com','active','2');
insert into hommio_integration(customer_id,provider,status,toki_shop_domain,secret_ref,toki_reauthorization_required,toki_redemption_url) values(8,'toki','ready','toki-demo-shop.myshopify.com','fixture-no-real-secret',false,null);
insert into hommio_action_def values('open_card',true),('first_nfc_tap',true),('connect_shopify',true),('monthly_nfc_goal',true);
insert into hommio_brand_action(customer_id,action_key,points,enabled,earning_points_published_at)
select c.id,r.key,r.points,true,now()-interval '1 day' from customer c cross join (values('open_card',10),('first_nfc_tap',50),('connect_shopify',25),('monthly_nfc_goal',30)) r(key,points);
-- Isolate anonymous-history claims from independent connection and monthly rewards.
update hommio_brand_action set enabled=false where customer_id=7 and action_key in ('monthly_nfc_goal','connect_shopify');
`);
const device=migration('20261202140000_hommio_device_sessions');
await db.exec(device);
await db.exec(take(earning,'create or replace function public.hommio_toki_program(', 'create or replace function public.hommio_settle_activity_points('));
await db.exec(take(earning,'create or replace function public.hommio_settle_activity_points(', 'update public.hommio_action_def set active=false'));
await db.exec(take(earning,'create function public.hommio_earning_item_label(', 'create or replace function public.hommio_toki_reserve('));
const confirmedActions=migration('20261203165900_hommio_confirmed_earning_actions');
await db.exec(take(confirmedActions,'create table public.hommio_recipe_read_attempt (','--'));
await db.exec(take(earning,'create function public.hommio_monthly_open_unit(', '-- Attribute only checkout'));
await db.exec(take(wallet,'create or replace function public.hommio_card_wallet_read(', 'create or replace function public.hommio_card_quikr_menu('));
await db.exec(take(oauth,'create or replace function public.hommio_toki_identity(', 'revoke all on function'));
await db.exec(take(activation,'create table public.hommio_toki_action_once (','revoke all on function public.hommio_toki_bind'));
await db.exec(take(activation,'create table public.hommio_toki_recipe_attempt (','create function public.hommio_toki_card_action('));
await db.exec(events.slice(0,events.indexOf('create function public.hommio_toki_want_rule')));
await db.exec(take(events,'create function public.hommio_toki_capture_event()', 'create function public.hommio_claim_toki_event('));
await db.exec(migration('20261223034703_hommio_toki_open_daily_guard'));
await db.exec(take(earning,'create or replace function public.hommio_toki_card_action(', 'create or replace function public.hommio_publish_points('));
await db.exec(take(events,'create function public.hommio_toki_native_card_action(', 'create function public.hommio_submit_native_toki_survey('));
await db.exec(take(earning,'create function public.hommio_card_earn_actions(', '-- Published programs keep their wallet type'));
await db.exec(migration('20261209040000_hommio_eastern_workspace_time'));
await db.exec(take(provider,'create or replace function public.hommio_select_points_provider(', '-- Serialize a new legacy assignment'));
await db.exec('alter table hommio_toki_activity_event add column reward_amount numeric');
const finish=migration('20261209155602_hommio_toki_confirmed_reward_amount');
await db.exec(take(finish,'create function public.hommio_finish_toki_event(', 'revoke all on function'));
// The production definition after detaching banners has no audience join.
// Also exercise the pre-detachment shape retained by earlier installations.
const bannerCoupons=process.argv.includes('--banner-coupons');
await db.exec(`
alter table hommio_coupon add column claim_mode text,add column title text;
create table hommio_coupon_unlock(coupon_id uuid,points integer);
create function public.hommio_coupon_candidates(p_customer bigint,p_sn text,p_reward uuid)
returns table(id uuid,title text,threshold integer,expires_at timestamptz,available boolean)
language sql stable set search_path=pg_catalog,public,pg_temp as $$
  select c.id,c.title,case when c.claim_mode='points' then rule.points
      when c.claim_mode in ('direct','campaign') ${bannerCoupons?'or audience.offered':''} then 0 else rule.points end,
    null::timestamptz,true
  from public.hommio_card card
  join public.hommio_coupon c on c.customer_id=card.customer_id
  left join public.hommio_coupon_unlock rule on rule.coupon_id=c.id
  join public.fc_coupon_campaign campaign on campaign.campaign_id=c.campaign_id
  ${bannerCoupons?'cross join lateral (select c.title=\'Banner offer\' as offered) audience':''}
  where (case c.claim_mode
      when 'direct' then true
      when 'points' then rule.points>0
      when 'campaign' then c.id=p_reward
      else ${bannerCoupons?'audience.offered or ':''}rule.coupon_id is not null or c.id=p_reward end)
    and card.customer_id=p_customer and card.sn=p_sn
    and not exists(select 1 from public.fc_coupon_assignment a where a.customer_id=p_customer
      and a.campaign_id=campaign.campaign_id and a.magnet_id=card.magnet_id)
$$;
`);
await db.exec(migration('20261223100000_hommio_member_points_wallet'));
await db.exec(migration('20261223120000_hommio_recipe_read_settlement'));
await db.exec(`
create trigger a_tap after insert on hommio_event for each row when(new.name='open_card') execute function hommio_record_tap_earning_events();
create trigger z_score after insert on hommio_event for each row execute function hommio_settle_activity_points();
create trigger list_score after insert on hommio_list_operation for each row when(new.request->>1='add') execute function hommio_settle_shopping_points();
insert into hommio_toki_activity_rule(customer_id,shop_domain,rule_key,desired,version,synced_version,external_id,sync_status)
select 8,'toki-demo-shop.myshopify.com',action_key,jsonb_build_object('enabled',true,'points',points,'daily',null),1,1,'fixture-'||action_key,'ready' from hommio_brand_action where customer_id=8;
`);
let m=0;
async function card(brand,sn){
 const b=(await q('insert into hommio_box(customer_id) values($1) returning id,order_id',[brand]))[0];
 await q("insert into hommio_order_channel values($1,$2,'dtc')",[b.order_id,brand]);
 await q('insert into magnet values($1,$2)',[brand,sn]);
 await q('insert into hommio_card values($1,$2,$3,$4)',[brand,sn,b.id,++m]);
}
for(const sn of ['H-A','H-B','H-C','H-D'])await card(7,sn);
for(const sn of ['T-A','T-B'])await card(8,sn);
const balance=async(sn,hash)=>{await setSession(hash);const model=(await q('select hommio_card_wallet_read($1) as w',[sn]))[0].w;return model.wallet?.points??null};
const open=async(brand,sn)=>q("insert into hommio_event(customer_id,sn,channel,name) values($1,$2,'dtc','open_card')",[brand,sn]);
const setSession=async hash=>q("select set_config('request.headers',$1,false)",[JSON.stringify(hash?{'x-hommio-points-session':hash}:{})]);
const session=async(brand,sn,token,shopper='shopper-one')=>{
 await q("insert into hommio_device_session(token_hash,customer_id,sn,shop_domain,shopify_customer_id,expires_at) select $1,$2,$3,shop_domain,$4,now()+interval '7 days' from customer_shopify_config where customer_id=$2",[token,brand,sn,shopper]);
 return (await q('select hommio_claim_member_points($1,$2,$3) as result',[brand,sn,token]))[0].result;
};
async function snapshot(name,a,b,ha,hb){const result=[await balance(a,ha),await balance(b,hb)];console.log(name,JSON.stringify(result));return result}
await open(7,'H-A'); await open(7,'H-A'); await open(7,'H-A'); await open(7,'H-B');
assert.deepEqual(await snapshot('Hommio anonymous, A opened 3x, B 1x','H-A','H-B'),[60,50]);
await session(7,'H-A','ha'); assert.deepEqual(await snapshot('Hommio A links Shopify after earning','H-A','H-B','ha'),[60,50]);
await session(7,'H-B','hb'); assert.deepEqual(await snapshot('Hommio B links same Shopify account','H-A','H-B','ha','hb'),[110,110]);
const couponIds=[];
for(const [mode,title] of [['points','Member points'],[null,'Legacy points'],['direct','Direct offer'],[null,'Banner offer']]){
 const couponId=randomUUID(),campaignId=randomUUID();couponIds.push(couponId);
 await q('insert into fc_coupon_campaign(campaign_id,customer_id,name) values($1,7,$2)',[campaignId,title]);
 await q('insert into hommio_coupon(id,customer_id,channel,campaign_id,claim_mode,title) values($1,7,\'dtc\',$2,$3,$4)',[couponId,campaignId,mode,title]);
 await q('insert into hommio_coupon_unlock values($1,10)',[couponId]);
 await q('insert into fc_coupon_assignment(assignment_id,customer_id,magnet_id,campaign_id) select $1,7,magnet_id,$2 from hommio_card where sn=\'H-A\'',[randomUUID(),campaignId]);
}
await setSession('hb');
const crossCardOffers=await q("select id from hommio_coupon_candidates(7,'H-B',null)");
assert.deepEqual(new Set(crossCardOffers.map(row=>row.id)),new Set(bannerCoupons?[couponIds[2],couponIds[3]]:[couponIds[2]]));
await setSession(null);
const anonymousOffers=await q("select id from hommio_coupon_candidates(7,'H-B',null)");
assert.deepEqual(new Set(anonymousOffers.map(row=>row.id)),new Set(bannerCoupons?[couponIds[2],couponIds[3]]:[couponIds[2]]));
await setSession('hb');await open(7,'H-B');assert.deepEqual(await snapshot('Hommio B already reached shared daily limit','H-A','H-B','ha','hb'),[110,110]);
await session(7,'H-B','stranger','other-member');await setSession('stranger');await open(7,'H-B');
assert.equal(await balance('H-B','stranger'),0);
assert.equal(await balance('H-A','ha'),110);
await setSession(null);await open(7,'H-A');assert.equal(await balance('H-A'),0);assert.equal(await balance('H-A','ha'),110);
await db.exec("update hommio_brand_action set enabled=true where customer_id=7 and action_key='connect_shopify'");
await session(7,'H-C','hc','other-member');await session(7,'H-D','hd','other-member');
assert.deepEqual(await snapshot('Hommio account connection reward only once','H-C','H-D','hc','hd'),[25,25]);
await setSession('hc');await open(7,'H-C');await setSession('hd');await open(7,'H-D');
assert.deepEqual(await snapshot('Hommio shared first and daily with different member','H-C','H-D','hc','hd'),[85,85]);
await db.exec("insert into hommio_action_def values('add_shopping_item',true);insert into hommio_brand_action(customer_id,action_key,points,enabled,max_completions_per_day,shopping_points_published_at) values(7,'add_shopping_item',5,true,1,now()-interval '1 day')");
await setSession('hc');await q("select hommio_edit_list(7,'H-C',$1,$2,'add','Carrots',null,null)",[randomUUID(),randomUUID()]);
await setSession('hd');await q("select hommio_edit_list(7,'H-D',$1,$2,'add','Apples',null,null)",[randomUUID(),randomUUID()]);
assert.deepEqual(await snapshot('Hommio shopping limit shared across cards','H-C','H-D','hc','hd'),[90,90]);
const recipes=[randomUUID(),randomUUID()];
await db.exec("insert into hommio_action_def values('complete_recipe',true);insert into hommio_brand_action(customer_id,action_key,points,enabled,max_completions_per_day,earning_points_published_at) values(7,'complete_recipe',20,true,1,now()-interval '1 day')");
for(const recipe of recipes){await q("insert into hommio_recipe values($1,7,'brand')",[recipe]);await q("insert into hommio_recipe_channel values(7,'dtc',$1,true)",[recipe]);}
await setSession('hc');const readAttempt=(await q("select hommio_record_recipe_read('H-C',$1,null) as r",[recipes[0]]))[0].r.attempt;
const early=(await q("select hommio_record_recipe_read('H-C',$1,$2) as r",[recipes[0],readAttempt]))[0].r;
assert.ok(early?.retryAfterMs>0 && early.retryAfterMs<=5000);
await q("update hommio_recipe_read_attempt set started_at=clock_timestamp()-interval '6 seconds' where token=$1",[readAttempt]);
assert.equal((await q("select hommio_record_recipe_read('H-C',$1,$2) as r",[recipes[0],readAttempt]))[0].r.reward.points,20);
await setSession('hd');assert.equal((await q("select hommio_record_recipe_read('H-D',$1,null) as r",[recipes[0]]))[0].r,null);
assert.equal((await q("select hommio_record_recipe_read('H-D',$1,null) as r",[recipes[1]]))[0].r,null);
assert.deepEqual(await snapshot('Hommio daily recipe limit shared across cards','H-C','H-D','hc','hd'),[110,110]);
await db.exec("update hommio_brand_action set enabled=true where customer_id=7 and action_key='monthly_nfc_goal'");
await setSession('hc');await open(7,'H-C');await setSession('hd');await open(7,'H-D');
assert.deepEqual(await snapshot('Hommio monthly goal credited once across both cards','H-C','H-D','hc','hd'),[140,140]);
await setSession('hc');await open(7,'H-C');assert.equal(await balance('H-C','hc'),140);
await setSession(null);
const action=async(sn,hash,shopper,kind)=>{const id=randomUUID();const data=kind==='events'?{id,name:'open_card'}:{id};return (await q('select hommio_toki_native_card_action($1,$2,$3,$4,$5::jsonb) as result',[sn,hash,shopper,kind,JSON.stringify(data)]))[0].result.awards.map(a=>a.key)};
assert.deepEqual(await action('T-A',null,null,'events'),[]);assert.deepEqual(await action('T-B',null,null,'events'),[]);console.log('Toki anonymous A/B: zero reward reservations');
await session(8,'T-A','ta');
assert.deepEqual(await action('T-A','ta','shopper-one','connect_shopify'),['connect_shopify']);
assert.deepEqual(await action('T-A','ta','shopper-one','events'),['first_nfc_tap']);
assert.deepEqual(await action('T-A','ta','shopper-one','events'),['open_card']);
await session(8,'T-B','tb');
assert.deepEqual(await action('T-B','tb','shopper-one','connect_shopify'),[]);
const bAwards=await action('T-B','tb','shopper-one','events');
assert.deepEqual(bAwards,[]);console.log('Toki same member, A reserved connect+first+daily; B same day reserved',JSON.stringify(bAwards));
const totals=await q("select action_key,count(*)::int as reservations from hommio_toki_action_once where customer_id=8 group by action_key order by action_key");console.log('Toki member reservation totals',JSON.stringify(totals));
const identities=[];
for(const [sn,hash] of [['T-A','ta'],['T-B','tb']]){
 const identity=(await q('select hommio_toki_identity(8,$1,$2) as who',[sn,hash]))[0].who;
 identities.push({shop:identity.shop,shopper:identity.shopper});
}
assert.deepEqual(identities[0],identities[1]);
const taskStates=async(sn,hash)=> (await q('select hommio_card_earn_actions($1,$2,$3) as m',[sn,hash,'shopper-one']))[0].m.tasks
 .filter(t=>['first_nfc_tap','open_card','connect_shopify','monthly_nfc_goal'].includes(t.key))
 .map(t=>({key:t.key,state:t.state,progress:t.progress??null})).sort((a,b)=>a.key.localeCompare(b.key));
const pendingA=await taskStates('T-A','ta'),pendingB=await taskStates('T-B','tb');
assert.deepEqual(pendingA,pendingB);console.log('Toki shared task status before fixture confirmation',JSON.stringify(pendingA));
const memberTasks=async(sn,hash)=>(await q('select hommio_member_earn_actions($1,$2,$3) as m',[sn,hash,'shopper-one']))[0].m.tasks;
assert.equal((await memberTasks('T-A','ta')).find(t=>t.key==='open_card').deliveryStatus,'queued');
await db.exec("update hommio_toki_activity_event e set state='pending_provider',receipt='approval-fixture' from hommio_toki_activity_rule r where r.id=e.rule_id and r.customer_id=8 and r.rule_key='open_card'");
assert.equal((await memberTasks('T-B','tb')).find(t=>t.key==='open_card').deliveryStatus,'approval');
await db.exec("update hommio_toki_activity_event e set state='confirmed',receipt='fixture-confirmed-'||e.id::text,reward_amount=(r.desired->>'points')::numeric from hommio_toki_activity_rule r where r.id=e.rule_id and r.customer_id=8");
const confirmedA=await taskStates('T-A','ta'),confirmedB=await taskStates('T-B','tb');
assert.deepEqual(confirmedA,confirmedB);
assert.equal(confirmedA.find(t=>t.key==='first_nfc_tap').state,'completed');
assert.equal(confirmedA.find(t=>t.key==='connect_shopify').state,'completed');
assert.equal(confirmedA.find(t=>t.key==='open_card').state,'limited');
console.log('Toki shared task status after simulated confirmation',JSON.stringify(confirmedA));
await db.exec("select hommio_select_points_provider(7,'toki')");
await db.exec("insert into hommio_integration(customer_id,provider,status,toki_shop_domain,secret_ref,toki_reauthorization_required,toki_redemption_url) values(7,'toki','ready','same-demo-shop.myshopify.com','fixture',false,null)");
await q('select hommio_claim_member_points(7,$1,$2)',['H-A','ha']);
await q('select hommio_claim_member_points(7,$1,$2)',['H-B','hb']);
await q('select hommio_claim_member_points(7,$1,$2)',['H-A','ha']);
const transfer=(await q("select count(*)::int as n,coalesce(sum(amount),0)::int as amount from hommio_toki_point_transfer where customer_id=7 and shopper='shopper-one'"))[0];
assert.deepEqual(transfer,{n:1,amount:110});
const migrated=(await q("select t.id,e.rule_id,e.state,r.desired from hommio_toki_point_transfer t join hommio_toki_activity_event e on e.id=t.id join hommio_toki_activity_rule r on r.id=e.rule_id where t.customer_id=7 and t.shopper='shopper-one'"))[0];
assert.equal(migrated.state,'queued');assert.equal(migrated.desired.maxPoints,110);
const lease=randomUUID();await q("update hommio_toki_activity_event set lease=$1,state='verify' where id=$2",[lease,migrated.id]);
await q('select hommio_finish_toki_event_diagnosed($1,$2,$3,$4,$5,$6)',[migrated.id,lease,'denied',null,null,'HTTP_403']);
await q('select hommio_claim_member_points(7,$1,$2)',['H-A','ha']);
assert.equal((await q('select state from hommio_toki_activity_event where id=$1',[migrated.id]))[0].state,'denied');
await db.exec("update hommio_integration set checked_at=clock_timestamp()+interval '1 second' where customer_id=7 and provider='toki'");
await q('select hommio_claim_member_points(7,$1,$2)',['H-A','ha']);
assert.equal((await q('select state from hommio_toki_activity_event where id=$1',[migrated.id]))[0].state,'queued');
await q("update hommio_toki_activity_event set lease=$1,state='verify' where id=$2",[lease,migrated.id]);
await q('select hommio_finish_toki_event_diagnosed($1,$2,$3,$4,$5,$6)',[migrated.id,lease,'confirmed','fixture-migration-receipt',110,null]);
assert.equal((await q('select desired from hommio_toki_activity_rule where id=$1',[migrated.rule_id]))[0].desired.enabled,false);
await q('select hommio_claim_member_points(7,$1,$2)',['H-A','ha']);
assert.equal((await q("select count(*)::int as n from hommio_toki_point_transfer where customer_id=7 and shopper='shopper-one'"))[0].n,1);
const original=await q("select sn,sum(points)::int as points from hommio_point_ledger where customer_id=7 and sn in ('H-A','H-B') group by sn order by sn");
assert.deepEqual(original.map(x=>x.points),[60,50]);console.log('Toki migration stable once for shared 110',JSON.stringify(transfer));
await db.exec("insert into hommio_toki_activity_rule(customer_id,shop_domain,rule_key,desired,version,synced_version,external_id,sync_status) select 7,'same-demo-shop.myshopify.com',action_key,jsonb_build_object('enabled',true,'points',points,'daily',null),1,1,'fixture-legacy-'||action_key,'ready' from hommio_brand_action where customer_id=7 and action_key in ('open_card','first_nfc_tap')");
assert.deepEqual(await action('H-B','hb','shopper-one','events'),[],'Hommio historical first and daily entitlement must remain consumed after Toki switch');
const walletA=(await q("select hommio_member_point_wallet(7,'H-A','ha') as account"))[0].account;
const walletB=(await q("select hommio_member_point_wallet(7,'H-B','hb') as account"))[0].account;
assert.deepEqual(walletA,walletB);assert.equal(walletA.legacyTransferred,110);
const tokiRecipe=randomUUID();
await q("insert into hommio_recipe values($1,8,'brand')",[tokiRecipe]);
await q("insert into hommio_recipe_channel values(8,'dtc',$1,true)",[tokiRecipe]);
await db.exec("insert into hommio_brand_action(customer_id,action_key,points,enabled,earning_points_published_at) values(8,'complete_recipe',15,true,now()-interval '1 day')");
await db.exec(`insert into hommio_toki_activity_rule(customer_id,shop_domain,rule_key,desired,version,synced_version,external_id,sync_status)
values(8,'toki-demo-shop.myshopify.com','complete_recipe','{"enabled":true,"points":15}',1,1,'fixture-recipe','ready')`);
const readTokiRecipe=async(attempt)=> (await q("select hommio_toki_native_card_action('T-A','ta','shopper-one','recipe-read',$1::jsonb) as result",[JSON.stringify({recipeId:tokiRecipe,attempt})]))[0].result;
const ticket=(await readTokiRecipe()).result.attempt;
assert.ok(ticket);
await q("update hommio_toki_recipe_attempt set started_at=now()-interval '6 seconds' where token=$1",[ticket]);
assert.equal((await readTokiRecipe(ticket)).awards[0].key,'complete_recipe');
assert.deepEqual((await readTokiRecipe(ticket)).awards,[]);
const recipeEvents=await q(`select e.id,e.state,(e.rule_snapshot->>'points')::int as points
  from hommio_toki_activity_event e join hommio_toki_activity_rule r on r.id=e.rule_id
  where r.customer_id=8 and r.rule_key='complete_recipe' and e.shopper='shopper-one'`);
assert.equal(recipeEvents.length,1);
const [recipeEvent]=recipeEvents;
assert.equal(recipeEvent.state,'queued');
assert.equal(recipeEvent.points,15);
const recipeLease=randomUUID();
await q("update hommio_toki_activity_event set lease=$2,state='verify' where id=$1",[recipeEvent.id,recipeLease]);
await q("select hommio_finish_toki_event_diagnosed($1,$2,'confirmed','fixture-recipe-receipt',15,null)",[recipeEvent.id,recipeLease]);
const secondCard=(await q("select hommio_toki_native_card_action('T-B','tb','shopper-one','recipe-read',$1) as r",[JSON.stringify({recipeId:tokiRecipe.toUpperCase()})]))[0].r;
assert.equal(secondCard.result.attempt,undefined);
assert.deepEqual(secondCard.awards,[]);
const recipeTask=(await memberTasks('T-B','tb')).find(t=>t.key==='complete_recipe');
assert.equal(recipeTask.confirmedPoints,15);
assert.equal(recipeTask.deliveryStatus,'credited');
console.log('All simulation assertions passed. No external service contacted.');
} finally { await db.close() }
