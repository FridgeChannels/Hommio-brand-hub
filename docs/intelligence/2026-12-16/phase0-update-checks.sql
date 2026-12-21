-- Schema and aggregate check only. No identities or business payloads.
with keys as (
 select d.key,d.grain,d.value_type,d.filterable,d.requires,s.position
 from public.hommio_dimension_def d left join public.hommio_sn_dimension s on s.key=d.key
), populated as (
 select dimension_key,count(*) as n from public.hommio_dimension_value group by dimension_key
), ops as (
 select count(*) n, count(*) filter(where jsonb_typeof(request->'changes')='array') batches from public.hommio_list_operation
)
select now() observed_at, to_regnamespace('hi') is not null hi_present,
 to_regclass('public.hommio_saved_audience') is not null saved_present,
 (select count(*) from keys) dims,(select count(*) from keys where position is not null) sn_dims,
 (select jsonb_agg(to_jsonb(k) order by position,key) from keys k where position is not null) as filters,
 (select jsonb_agg(to_jsonb(p) order by dimension_key) from populated p) as active_values,
 (select count(*) from public.hommio_list_item) items, (select count(*) from public.hommio_list_item where not purchased) open_items,
 (select to_jsonb(o) from ops o) operations,
 (select count(*) from pg_class where relnamespace='public'::regnamespace and left(relname,7)='hommio_' and relkind in ('r','p') and not relrowsecurity and has_table_privilege('anon',oid,'SELECT') and has_table_privilege('authenticated',oid,'SELECT')) rls_off_read_both;

-- Compare registered-card CURRENT open labels with existing shopping_ingredient.
-- No text, identifiers or per-user groups returned.
with live as (select distinct customer_id,sn from public.hommio_sn_registered),
items as (select i.customer_id,i.sn,lower(btrim(i.label)) as k,count(*) n
 from public.hommio_list_item i join live using(customer_id,sn)
 where not purchased group by 1,2,3),
dim as (select d.customer_id,d.sn,lower(d.value) k,count(*) n
 from public.hommio_dimension_value d join live using(customer_id,sn)
 where d.dimension_key='shopping_ingredient' group by 1,2,3),
diff as (select i.n ni,d.n nd from items i full join dim d using(customer_id,sn,k)),
ops as (select customer_id,sn,operation_id,request from public.hommio_list_operation),
expanded as (select b.customer_id,b.sn,b.operation_id, c.ord,c.entry
 from ops b cross join lateral jsonb_array_elements(case when jsonb_typeof(request->'changes')='array'
 then request->'changes' else '[]'::jsonb end) with ordinality c(entry,ord)),
matches as (select b.operation_id,b.ord,b.customer_id,b.sn,count(o.operation_id) n
 from expanded b left join ops o on (b.customer_id,b.sn)=(o.customer_id,o.sn)
 and jsonb_typeof(o.request)='array' and b.entry->>'id'=o.request->>0 and b.entry->>'action'=o.request->>1
 group by 1,2,3,4)
select now() as observed_at,count(*) filter (where ni is not null) as item_keys,
 count(*) filter (where nd is not null) as dimension_keys,
 count(*) filter (where ni is not null and nd is null) as missing_dimension,
 count(*) filter (where ni is null and nd is not null) as extra_dimension,
 count(*) filter (where nd>1) as repeated_dimension,
 (select count(*) from expanded) as batch_changes,
 (select count(*) from matches where n=0) as no_candidate,
 (select count(*) from matches where n=1) as single_candidate,
 (select count(*) from matches where n>1) as ambiguous_candidate
from diff;


-- Aggregate-only comparison, including records outside the registered-card view.
with v as (select customer_id,sn,lower(value) k from public.hommio_dimension_value where dimension_key='shopping_ingredient'),
 x as (select v.*, exists(select 1 from public.hommio_sn_registered s where (s.customer_id,s.sn)=(v.customer_id,v.sn)) registered,
 exists(select 1 from public.hommio_card c where (c.customer_id,c.sn)=(v.customer_id,v.sn)) has_card,
 exists(select 1 from public.hommio_list_item i where (i.customer_id,i.sn)=(v.customer_id,v.sn) and not i.purchased and lower(btrim(i.label))=v.k) has_item from v)
select now() observed_at, count(*) filter(where registered) registered,count(*) filter(where not registered) outside_registered,count(*) filter(where not has_card) missing_card,count(*) filter(where not has_item) missing_open_item from x;
