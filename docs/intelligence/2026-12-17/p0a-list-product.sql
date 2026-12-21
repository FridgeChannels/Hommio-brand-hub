begin;
create or replace function hi.list_label_key(label text) returns text language sql immutable strict set search_path='' as $$
 select lower(btrim(regexp_replace(label,'[[:space:]]+',' ','g')));
$$;
-- The generic attribute contract admits one approved value per object/definition. Names are a versioned many-to-many relationship.
create table if not exists hi.list_product_label (
 customer_id bigint not null,channel text not null,scope_id uuid not null,id uuid not null default gen_random_uuid(),
 object_id uuid not null,object_revision bigint not null,definition_id uuid not null,source_ref text not null,
 revision bigint not null check(revision>0), raw_value text not null, value_text text not null,
 review_state text not null check(review_state in ('approved','rejected')),reviewer uuid not null,
 verified_at timestamptz not null,available_at timestamptz not null,expires_at timestamptz,
 primary key(customer_id,channel,scope_id,id),
 unique(customer_id,channel,scope_id,object_id,definition_id,source_ref,revision),
 foreign key(customer_id,channel,scope_id,object_id,object_revision) references hi.object_revision(customer_id,channel,scope_id,object_id,revision),
 foreign key(customer_id,channel,scope_id,definition_id) references hi.definition(customer_id,channel,scope_id,id),
 check(length(value_text) between 1 and 160 and value_text=hi.list_label_key(raw_value)
   and source_ref=encode(extensions.digest(value_text,'sha256'),'hex'))
);
create index if not exists list_product_label_lookup on hi.list_product_label(customer_id,channel,scope_id,value_text,object_id,revision desc);
alter table hi.list_product_label enable row level security;
alter table hi.list_product_label force row level security;
revoke all on hi.list_product_label from public,anon,authenticated,service_role;
-- Preserve the IDs and timestamps of reviews recorded in the local pilot before the second approval exposed the uniqueness conflict.
insert into hi.list_product_label(customer_id,channel,scope_id,id,object_id,object_revision,definition_id,source_ref,revision,
 raw_value,value_text,review_state,reviewer,verified_at,available_at,expires_at)
select a.customer_id,a.channel,a.scope_id,a.id,a.object_id,a.object_revision,a.definition_id,a.source_ref,a.revision,
 a.raw_value,a.value_text,a.review_state,a.reviewer,a.verified_at,a.available_at,a.expires_at from hi.attribute a
 join hi.definition d on (d.customer_id,d.channel,d.scope_id,d.id)=(a.customer_id,a.channel,a.scope_id,a.definition_id)
 where a.source_kind='brand_list_label' and d.namespace='shopping.match' and d.schema_spec->>'environment'='demo'
 on conflict(customer_id,channel,scope_id,id) do nothing;
-- Latest recorded decision per relation as of a past cutoff, including rejection and expiry.
-- Internal callers still validate subject permission, catalog and definition at the chosen cutoff.
create or replace function hi.list_label_reviews_at(k bigint,ch text,sc uuid,cutoff timestamptz)
returns setof hi.list_product_label language sql stable strict set search_path='' as $$
 select distinct on (a.object_id,a.definition_id,a.source_ref) a.*
 from hi.list_product_label a
 where (a.customer_id,a.channel,a.scope_id)=(k,ch,sc) and cutoff<=statement_timestamp()
 and a.available_at<=cutoff and a.verified_at<=cutoff
 order by a.object_id,a.definition_id,a.source_ref,a.revision desc
$$;
revoke all on function hi.list_label_reviews_at(bigint,text,uuid,timestamptz) from public,anon,authenticated,service_role;
create or replace view hi.list_label_review as
select a.customer_id,a.channel,a.scope_id,a.object_id,a.object_revision,a.id,a.source_ref,a.value_text as label,a.raw_value,
 a.revision,a.review_state,a.reviewer,a.verified_at,a.expires_at,d.code as relation
from hi.scope scope cross join lateral hi.list_label_reviews_at(scope.customer_id,scope.channel,scope.scope_id,statement_timestamp()) a join hi.definition d on (d.customer_id,d.channel,d.scope_id,d.id)=(a.customer_id,a.channel,a.scope_id,a.definition_id)
where a.channel='dtc' and d.domain='attribute' and d.namespace='shopping.match' and d.version=1
 and d.code in ('product_name','ingredient_need') and d.allowed_uses @> array['analysis'] and d.schema_spec->>'environment'='demo'
 and d.valid_from<=statement_timestamp() and (d.retired_at is null or d.retired_at>statement_timestamp());

create or replace function public.hommio_review_list_label(p_customer bigint,p_shop text,p_product uuid,p_actor uuid,p_label text,
 p_relation text,p_state text,p_expected bigint,p_catalog_revision bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare obj record; prior hi.list_product_label; normalized text:=hi.list_label_key(p_label); def_id uuid; input_key text; written uuid;
begin
 if not exists(select from public.customer c where c.id=p_customer and c.auth_user_id=p_actor and c.status=1) then return null;end if;
 if coalesce(length(normalized),0) not between 1 and 160 or length(p_label)>200 or p_relation not in ('product_name','ingredient_need')
 or p_state not in ('approved','rejected') or p_relation is null or p_state is null or p_expected is null or p_expected<0 then return '{"state":"invalid"}';end if;
 select o.* into strict obj from hi.active_catalog_object o join hi.scope s using(customer_id,channel,scope_id)
 where (o.customer_id,o.channel,s.store_ref,s.scope_kind,o.product_id,o.kind)=(p_customer,'dtc',p_shop,'store',p_product,'product');
 if obj.revision is distinct from p_catalog_revision then return '{"state":"conflict"}';end if;
 select d.id into strict def_id from hi.definition d where (customer_id,channel,scope_id,domain,namespace,code,version)=
 (p_customer,'dtc',obj.scope_id,'attribute','shopping.match',p_relation,1) and d.schema_spec->>'environment'='demo' and d.allowed_uses @> array['analysis']
 and d.valid_from<=statement_timestamp() and (d.retired_at is null or d.retired_at>statement_timestamp());
 input_key:=encode(extensions.digest(normalized,'sha256'),'hex');
 perform pg_advisory_xact_lock(hashtextextended(concat_ws('/',obj.id,def_id,input_key),2049));
 -- A caller may have waited behind a transaction that committed after this request began.
 -- Serialize writes against the committed head; statement-time history remains the read contract.
 select * into prior from hi.list_product_label r where (r.customer_id,r.channel,r.scope_id,r.object_id,r.definition_id,r.source_ref)=
 (p_customer,'dtc',obj.scope_id,obj.id,def_id,input_key) order by r.revision desc limit 1;
 if prior.review_state=p_state and prior.object_revision=obj.revision and (prior.expires_at is null or prior.expires_at>statement_timestamp())
 then return jsonb_build_object('state','unchanged','revision',prior.revision,'id',prior.id);end if;
 if coalesce(prior.revision,0)<>p_expected then return '{"state":"conflict"}';end if;
 if prior.id is null and p_state='rejected' then return '{"state":"invalid"}'; end if;
 insert into hi.list_product_label(customer_id,channel,scope_id,object_id,object_revision,definition_id,source_ref,revision,available_at,
 raw_value,value_text,review_state,reviewer,verified_at)
 values(p_customer,'dtc',obj.scope_id,obj.id,obj.revision,def_id,input_key,p_expected+1,clock_timestamp(),
 p_label,normalized,p_state,p_actor,clock_timestamp()) returning id into written;
 return jsonb_build_object('state','saved','revision',p_expected+1,'id',written);
exception when no_data_found or too_many_rows then return null;
end $$;

create or replace function public.hommio_list_product_demand(p_customer bigint,p_shop text,p_product uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 with target as materialized (
  select o.*,r.published_fields->>'title' as title from hi.active_catalog_object o join hi.scope s using(customer_id,channel,scope_id)
  join hi.object_revision r on (r.customer_id,r.channel,r.scope_id,r.object_id,r.revision)=(o.customer_id,o.channel,o.scope_id,o.id,o.revision)
  where (o.customer_id,o.channel,s.store_ref,s.scope_kind,o.product_id,o.kind)=(p_customer,'dtc',p_shop,'store',p_product,'product')
 ), reviews as materialized (
  select r.*,o.product_id,o.revision as catalog_revision from target t join hi.list_label_review r using(customer_id,channel,scope_id)
  join hi.active_catalog_object o on (o.customer_id,o.channel,o.scope_id,o.id,o.kind)=(r.customer_id,r.channel,r.scope_id,r.object_id,'product')
 ), approved as (
  select label,count(*) filter(where relation='product_name') as direct_count,
   bool_or(product_id=p_product and relation='product_name') as direct_target,
   bool_or(product_id=p_product and relation='ingredient_need') as ingredient_target
  from reviews where review_state='approved' and object_revision=catalog_revision and verified_at<=statement_timestamp()
   and (expires_at is null or expires_at>statement_timestamp()) group by label
 ), cards as materialized (
  select c.id,c.sn,public.hommio_list_evidence(c.customer_id,c.channel,c.id,null) as basis
  from target t join hi.subject c using(customer_id,channel,scope_id)
  where c.kind='card' and (hi.list_analysis_permission(c)).id is not null
  and 1=(select count(*) from hi.route r where (r.customer_id,r.channel,r.sn,r.slot)=(c.customer_id,c.channel,c.sn,'shopping.manual')
    and r.starts_at<=statement_timestamp() and (r.ends_at is null or r.ends_at>statement_timestamp()))
 ), states as (
  select c.id,c.basis->>'coverage' as coverage,
   count(i.id) filter(where a.direct_count=1 and a.direct_target) as exact_items,
   count(i.id) filter(where a.direct_count=0 and a.ingredient_target) as ingredient_items,
   count(i.id) filter(where a.label is null or a.direct_count>1) as unresolved
  from cards c left join public.hommio_list_item i on c.basis->>'coverage'='known' and (i.customer_id,i.sn)=(p_customer,c.sn) and not i.purchased
  left join approved a on a.label=hi.list_label_key(i.label) group by c.id,c.basis
 )
 select case when (select count(*) from target)=1 then jsonb_build_object('unit','shared_card','product',p_product,
  'catalogRevision',(select revision from target),'title',(select title from target),'coverage',case when count(*) filter(where coverage='known')>0 then 'observed' else 'unknown' end,
  'verifiedCards',count(*) filter(where coverage='known'),'waitingCards',count(*) filter(where coverage is distinct from 'known'),
  'productCards',case when count(*) filter(where coverage='known')>0 and exists(select from approved where direct_target and direct_count=1)
     then count(*) filter(where exact_items>0) end,
  'productItems',case when count(*) filter(where coverage='known')>0 and exists(select from approved where direct_target and direct_count=1)
     then coalesce(sum(exact_items),0) end,
  'ingredientCards',case when count(*) filter(where coverage='known')>0 and exists(select from approved where ingredient_target and direct_count=0)
     then count(*) filter(where ingredient_items>0) end,'unresolvedCards',count(*) filter(where unresolved>0),
  'reviews',coalesce((select jsonb_agg(jsonb_build_object('label',raw_value,'key',label,'relation',relation,'state',review_state,'revision',revision,
   'current',catalog_revision=object_revision and (expires_at is null or expires_at>statement_timestamp())) order by relation,label) from reviews where product_id=p_product),'[]'::jsonb))
 end from states;
$$;
revoke all on hi.list_label_review from public,anon,authenticated,service_role;
revoke all on function hi.list_label_key(text), public.hommio_list_product_demand(bigint,text,uuid),
 public.hommio_review_list_label(bigint,text,uuid,uuid,text,text,text,bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function public.hommio_list_product_demand(bigint,text,uuid),
 public.hommio_review_list_label(bigint,text,uuid,uuid,text,text,text,bigint,bigint) to service_role;
notify pgrst,'reload schema';
commit;
