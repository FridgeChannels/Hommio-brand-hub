-- Integration regressions; use only after the local browser trace and worker have succeeded.
begin;
select sc.scope_id as sc,c.id as sub from hi.scope sc join hi.subject c using(customer_id,channel,scope_id)
 where sc.customer_id=9017 and sc.store_ref='hommio-p0a-demo.myshopify.com' and c.sn='DEMO-P0A-COMMERCE' and c.kind='card' \gset
select pg_advisory_xact_lock(hashtextextended(concat_ws('/',9017,:'sc','DEMO-P0A-COMMERCE','commerce'),7051));
create temp table acceptance_ids(k text primary key,id uuid default gen_random_uuid());
insert into acceptance_ids(k) values('known'),('later'),('service'),('legacy');
create temp view qa as select r.scope_id,r.sn,c.id as sub from hi.route r join hi.subject c using(customer_id,channel,scope_id,sn)
 where r.customer_id=9017 and r.slot='commerce.catalog' and r.sn='DEMO-P0A-COMMERCE' and c.kind='card';
create function pg_temp.observe_cart(id uuid,v text) returns text language sql as $$
 select public.hommio_record_card_catalog_event(9017,'DEMO-P0A-COMMERCE',id,'cart_add',
 jsonb_build_object('product_id','90170000-0000-4000-8000-000000000001','variant_id',v,'cart_id',id,'quantity_before',0,'quantity_after',1,'sequence',1),null)
$$;

select pg_temp.observe_cart(id,case k when 'known' then '90171001' else '99887709' end) from acceptance_ids where k in ('known','later');
select public.hommio_record_card_catalog_event(9017,'DEMO-P0A-COMMERCE',id,'product_impression',
 jsonb_build_object('product_id','90170000-0000-4000-8000-000000000001','query','legacy-test'),null)
from acceptance_ids where k='legacy';
-- The provider source timestamp predates the event, but HOMMIO learned this variant only after the event.
select hi.observe_catalog_variant(9017,:'sc','90170000-0000-4000-8000-000000000001','gid://shopify/ProductVariant/99887709',1,
 statement_timestamp()-interval '1 hour','00088','{"Flavor":"Vanilla"}','active');
select hi.process_commerce_card(9017,:'sc','DEMO-P0A-COMMERCE',100);
do $$
begin
 if not exists(select from hi.fact f join acceptance_ids x on x.id=f.action_id where x.k='legacy'
   and f.validity='unknown' and f.reason='visibility_unverified' and not(f.properties ? 'query'))
 or exists(select from hi.usable_commerce_fact f join acceptance_ids x on x.id=f.action_id where x.k='legacy')
 then raise exception 'legacy observation incorrectly qualifies or carries unrelated input'; end if;
 if not exists(select from hi.usable_commerce_fact f join acceptance_ids x on x.id=f.action_id where x.k='known'
   and f.properties#>>'{variant,state}'='matched' and f.properties#>>'{variant,sku}'='00017' and f.properties#>>'{variant,revision}'='1')
 or not exists(select from hi.usable_commerce_fact f join acceptance_ids x on x.id=f.action_id where x.k='later' and f.properties#>>'{variant,state}'='unknown')
 then raise exception 'as-of variant proof mismatch'; end if;
end $$;

-- A later withdrawal leaves the service history intact and immediately removes analyses from the permitted read path.
insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state,supersedes)
select p.customer_id,p.channel,p.scope_id,p.subject_id,p.purpose,p.policy_version,gen_random_uuid(),p.revision+1,statement_timestamp(),statement_timestamp(),
 p.expires_at,'withdrawn',p.id from hi.permission p where p.subject_id=:'sub' and p.purpose='analysis' and revision=1;
select pg_temp.observe_cart(id,'90171001') from acceptance_ids where k='service';
select hi.process_commerce_card(9017,:'sc','DEMO-P0A-COMMERCE',100);
do $$ begin
 if exists(select from hi.usable_commerce_fact f join qa on qa.sub=f.card_subject) then raise exception 'withdrawn facts visible'; end if;
 if not exists(select from acceptance_ids x join hi.receipt r on r.source_key=x.id::text and r.source_kind='card_commerce'
    join hi.receipt_use u on u.receipt_id=r.id and u.purpose='service' where x.k='service')
 or exists(select from acceptance_ids x join hi.fact f on f.action_id=x.id where x.k='service')
 then raise exception 'wrong result for service-only action'; end if;
end $$;

-- Fresh approval covers new actions from this time. It cannot resurrect a withdrawn interval.
insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state,supersedes)
select p.customer_id,p.channel,p.scope_id,p.subject_id,p.purpose,p.policy_version,gen_random_uuid(),3,statement_timestamp(),statement_timestamp(),
 p.expires_at,'allow',p.id from hi.permission p where p.subject_id=:'sub' and p.purpose='analysis' and revision=2;
do $$ declare outcome jsonb;
begin
 select hi.process_commerce_card(9017,scope_id,sn,100) into outcome from qa;
 if outcome->>'processed'<>'0' or exists(select from hi.usable_commerce_fact f join qa on qa.sub=f.card_subject)
 then raise exception 'historic consent resurrected'; end if;
 if has_function_privilege('anon','hi.process_commerce_card(bigint,uuid,text,integer)','EXECUTE')
 or has_table_privilege('authenticated','hi.usable_commerce_fact','SELECT') then raise exception 'client analytics permissions'; end if;
 raise notice 'PASS variant 00017, future observation remains unknown, withdrawal hides history, service-only receipt, no retroactive regrant or duplicate, direct client access denied';
end $$;
rollback;
