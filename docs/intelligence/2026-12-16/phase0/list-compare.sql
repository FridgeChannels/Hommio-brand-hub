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
