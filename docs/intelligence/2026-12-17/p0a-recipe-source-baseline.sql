-- Local engineering card only. No user-entered labels or original free text are exported.
begin read only;
with candidates as (
 select o.operation_id,o.customer_id,o.sn,o.request,change->>'id' as item_id,change->>'action' as child_action,
  source->>'recipe' as recipe_ref,source->>'slot' as slot,source->>'value' quantity,source->>'unit' unit
 from public.hommio_list_operation o
 cross join lateral jsonb_array_elements(case when jsonb_typeof(o.request->'changes')='array' then o.request->'changes' else '[]' end) change
 cross join lateral jsonb_array_elements(case when jsonb_typeof(change#>'{kitchen,sources}')='array' then change#>'{kitchen,sources}' else '[]' end) source
 where (o.customer_id,o.sn)=(9017,'DEMO-P0A-QA') and source->>'recipe'='90170000-0000-4000-8000-000000000021'
), batches as (
 select operation_id,count(distinct item_id) as items,
 count(distinct item_id) filter(where child_action='add') as new_items,
 count(distinct item_id) filter(where exists(select from hi.list_delta d where (d.customer_id,d.sn,d.batch_id,d.item_id)=(c.customer_id,c.sn,c.operation_id,c.item_id::uuid))) as matched_deltas,
 count(distinct item_id) filter(where exists(select from public.hommio_list_item i where (i.customer_id,i.sn,i.id)=(c.customer_id,c.sn,c.item_id::uuid))) as surviving_items,
 count(*) filter(where quantity is not null) as quantity_fields,count(*) filter(where unit is not null) as unit_fields,count(*) filter(where slot is not null) as slot_fields
 from candidates c group by operation_id
)
select jsonb_pretty(jsonb_build_object('at',statement_timestamp(),'card','DEMO-P0A-QA','recipe','90170000-0000-4000-8000-000000000021',
 'batchCount',(select count(*) from batches),'batches',coalesce((select jsonb_agg(to_jsonb(b) order by operation_id) from batches b),'[]')));
rollback;
