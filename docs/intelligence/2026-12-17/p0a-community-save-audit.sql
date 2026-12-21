with actions as (
 select o.operation_id,o.subject_id,o.post_id,o.occurred_at,o.saved,e.name, r.id as receipt,r.received_at,
  array_agg(u.purpose order by u.purpose) as purposes,max(u.recorded_at) as available
 from hi.community_save_operation o join public.hommio_event e on (e.customer_id,e.channel,e.sn,e.id)=(o.customer_id,o.channel,o.sn,o.operation_id)
 join hi.receipt r on (r.customer_id,r.channel,r.scope_id,r.source_key,r.primary_subject,r.source_kind)=(o.customer_id,o.channel,o.scope_id,o.operation_id::text,o.subject_id,'community_save')
 join hi.receipt_use u on (u.customer_id,u.channel,u.scope_id,u.receipt_id)=(r.customer_id,r.channel,r.scope_id,r.id)
 where o.customer_id=9017 and o.channel='dtc' and o.sn='DEMO-P0A-SAVED' and o.changed
 group by o.operation_id,o.subject_id,o.post_id,o.occurred_at,o.saved,e.name,r.id,r.received_at
)
select jsonb_pretty(jsonb_build_object('at',statement_timestamp(),'card','DEMO-P0A-SAVED',
 'actions',(select jsonb_agg(to_jsonb(a) order by occurred_at) from actions a),
 'legacySaveRows',(select count(*) from public.hommio_community_save where customer_id=9017 and sn='DEMO-P0A-SAVED' and post_id='90170000-0000-4000-8000-000000000031'),
 'atFirstAvailable',public.hommio_community_save_report(9017,'dtc','DEMO-P0A-SAVED',(select min(available) from actions)),
 'current',public.hommio_community_save_report(9017,'dtc','DEMO-P0A-SAVED')));
