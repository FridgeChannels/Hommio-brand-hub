begin read only;
with actions as (
 select d.item_id,d.batch_id,d.operation_id,d.card_sequence,d.action,d.row_revision,child_fact.parent_receipt,d.receipt_id,
  d.recipe_additions_v1 additions,purpose.purpose,i.id is not null as item_survives,
  parent.request#>'{proof,children}' @> jsonb_build_array(jsonb_build_object('operation_id',d.operation_id,'item_id',d.item_id,'ordinal',d.child_ordinal)) child_matches,
  child_fact.action_id=d.operation_id fact_matches
 from hi.list_delta d join hi.receipt_use purpose on
  (purpose.customer_id,purpose.channel,purpose.scope_id,purpose.receipt_id,purpose.id)=(d.customer_id,d.channel,d.scope_id,d.receipt_id,d.receipt_use_id)
 join hi.fact child_fact on (child_fact.customer_id,child_fact.channel,child_fact.scope_id,child_fact.receipt_id,child_fact.event_name)=(d.customer_id,d.channel,d.scope_id,d.receipt_id,'list_item_changed')
 join public.hommio_list_operation parent on (parent.customer_id,parent.sn,parent.operation_id)=(d.customer_id,d.sn,d.batch_id)
 left join public.hommio_list_item i on (i.customer_id,i.sn,i.id)=(d.customer_id,d.sn,d.item_id)
 where (d.customer_id,d.channel,d.sn)=(9017,'dtc','DEMO-P0A-INGREDIENT-V2')
)
select jsonb_pretty(jsonb_build_object('at',statement_timestamp(),'operations',(select jsonb_agg(to_jsonb(a) order by card_sequence) from actions a),
 'report',public.hommio_demo_recipe_list_report(9017,'dtc','DEMO-P0A-INGREDIENT-V2'),
 'previousCapture',public.hommio_demo_recipe_list_report(9017,'dtc','DEMO-P0A-INGREDIENT'),
 'paidOrdersObserved',(select count(*) from public.hommio_event where customer_id=9017 and sn='DEMO-P0A-INGREDIENT-V2' and name='order_paid')));
rollback;
