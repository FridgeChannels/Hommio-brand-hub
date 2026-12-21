begin;
-- Last published shopping state at the cutoff; current access is revalidated on every read.
create or replace function public.hommio_list_demand_at(p_customer bigint,p_shop text,p_sn text,p_product uuid,p_cut timestamptz)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 c hi.subject; permit hi.permission; f hi.feature; metrics jsonb;
 unavailable constant jsonb:='{"coverage":"unknown","productItems":null,"ingredientItems":null}';
begin
 if p_cut is null or p_cut>statement_timestamp() then return null; end if;
 select s.* into strict c from hi.subject s join hi.scope loc using(customer_id,channel,scope_id)
 where (s.customer_id,s.channel,s.sn,s.kind,loc.store_ref,loc.scope_kind,loc.state)=(p_customer,'dtc',p_sn,'card',p_shop,'store','active')
 and s.started_at<=p_cut and loc.created_at<=p_cut and s.revoked_at is null and (s.expires_at is null or s.expires_at>statement_timestamp());
 if exists(select from (values(p_cut),(statement_timestamp())) times(at_time)
 where (select count(*)=1 and bool_and(r.scope_id=c.scope_id) from hi.route r
  where (r.customer_id,r.channel,r.sn,r.slot)=(p_customer,'dtc',p_sn,'shopping.manual') and r.starts_at<=times.at_time and (r.ends_at is null or r.ends_at>times.at_time)) is not true)
 then return null;end if;
 permit:=hi.list_analysis_permission(c);
 if permit.id is null then return unavailable;end if;
 select v.* into f from hi.feature v join hi.definition d on (d.customer_id,d.channel,d.scope_id,d.id)=(v.customer_id,v.channel,v.scope_id,v.definition_id)
 where (v.customer_id,v.channel,v.scope_id,v.subject_id,v.epoch,v.purpose)=(p_customer,'dtc',c.scope_id,c.id,c.epoch,'analysis')
 and (d.domain,d.namespace,d.code,d.version)=('feature','shopping','open_item_count',1) and d.valid_from<=p_cut and (d.retired_at is null or d.retired_at>p_cut)
 and v.available_at<=p_cut and v.as_of<=p_cut order by v.as_of desc,v.watermark desc,v.available_at desc limit 1;
 if f.id is null or not hi.valid_list_feature(f,permit) then return unavailable;end if;
 with catalog as materialized (
  select o.id,o.product_id,last.revision from hi.object o cross join lateral
   (select v.revision,v.published_fields,v.withdrawn_at from hi.object_revision v
    where (v.customer_id,v.channel,v.scope_id,v.object_id)=(p_customer,'dtc',c.scope_id,o.id) and v.available_at<=p_cut
    order by v.available_at desc,v.revision desc limit 1) last
  where (o.customer_id,o.channel,o.scope_id,o.product_store_id,o.kind)=(p_customer,'dtc',c.scope_id,c.scope_id,'product')
   and (o.product_detached_at is null or o.product_detached_at>p_cut) and last.withdrawn_at is null
   and lower(last.published_fields->>'status')='active'
 ), approved as (
  select decode(r.source_ref,'hex') as label_key,count(*) filter(where d.code='product_name') as direct,
   bool_or(cat.product_id=p_product and d.code='product_name') as target_direct,
   bool_or(cat.product_id=p_product and d.code='ingredient_need') as target_ingredient
  from hi.list_label_reviews_at(p_customer,'dtc',c.scope_id,p_cut) r join catalog cat on (cat.id,cat.revision)=(r.object_id,r.object_revision)
  join hi.definition d on (d.customer_id,d.channel,d.scope_id,d.id)=(p_customer,'dtc',c.scope_id,r.definition_id)
  where r.review_state='approved' and (r.expires_at is null or r.expires_at>p_cut)
   and (d.domain,d.namespace,d.version)=('attribute','shopping.match',1) and d.code in ('product_name','ingredient_need')
   and d.valid_from<=p_cut and (d.retired_at is null or d.retired_at>p_cut) and 'analysis'=any(d.allowed_uses) and d.schema_spec->>'environment'='demo'
  group by r.source_ref
 ), items as (
  select distinct on (d.item_id) d.item_id,d.after_open,d.after_label_key_v1 from hi.lineage l
  join hi.evidence e on (e.customer_id,e.channel,e.scope_id,e.id)=(l.customer_id,l.channel,l.scope_id,l.evidence_id)
  join hi.list_delta d on (d.customer_id,d.channel,d.scope_id,d.receipt_id)=(e.customer_id,e.channel,e.scope_id,e.receipt_id)
  where (l.customer_id,l.channel,l.scope_id,l.feature_id,l.slot)=(p_customer,'dtc',c.scope_id,f.id,'list_item_state')
  order by d.item_id,d.card_sequence desc
 ), counted as (
  select count(*) as n,count(*) filter(where i.after_label_key_v1 is null) as legacy,
   count(*) filter(where a.direct=1 and a.target_direct) as exact_count,
   count(*) filter(where a.direct=0 and a.target_ingredient) as ingredient_count,
   count(*) filter(where a.direct>1) as ambiguous
  from items i left join approved a on a.label_key=i.after_label_key_v1 where i.after_open
 )
 select case when (select count(*) from catalog where product_id=p_product)=1 and n=f.value_num then
  jsonb_build_object('coverage',case when legacy>0 then 'partial' else 'published' end,'watermark',f.watermark,'availableAt',f.available_at,
   'observedAt',f.as_of,'knownThrough',p_cut,'openItems',n,'missingNameKeys',legacy,'ambiguousItems',ambiguous,
   'productItems',case when (legacy=0 or exact_count>0) and exists(select from approved where direct=1 and target_direct) then exact_count end,
   'ingredientItems',case when (legacy=0 or ingredient_count>0) and exists(select from approved where direct=0 and target_ingredient) then ingredient_count end)
  else unavailable end into metrics from counted;
 return metrics;
exception when no_data_found or too_many_rows then return null;
end $$;
revoke all on function public.hommio_list_demand_at(bigint,text,text,uuid,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.hommio_list_demand_at(bigint,text,text,uuid,timestamptz) to service_role;
notify pgrst,'reload schema';
commit;
