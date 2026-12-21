-- Store event IDs and receipt IDs from this scoped engineering card only, without any shopper data.
select jsonb_pretty(jsonb_build_object('checkedAt',statement_timestamp(),'opens',coalesce(jsonb_agg(
 jsonb_build_object('event',e.id,'receipt',r.id,'occurredAt',e.occurred_at,'environment',r.environment,
 'serviceUses',(select count(*) from hi.receipt_use u where (u.customer_id,u.channel,u.scope_id,u.receipt_id,u.purpose)=(r.customer_id,r.channel,r.scope_id,r.id,'service')),
 'analysisUses',(select count(*) from hi.receipt_use u where (u.customer_id,u.channel,u.scope_id,u.receipt_id,u.purpose)=(r.customer_id,r.channel,r.scope_id,r.id,'analysis')))
 order by e.occurred_at),'[]'),'persistedLiveReceipts',(select count(*) from hi.receipt
 where customer_id=9017 and source_kind='registered_open' and environment='live')))
from public.hommio_event e join hi.receipt r on (r.customer_id,r.channel,r.source_kind,r.source_key)=(e.customer_id,e.channel,'registered_open',e.id::text)
where (e.customer_id,e.channel,e.sn,e.name)=(9017,'dtc','DEMO-P0A-OPEN','open_card');
