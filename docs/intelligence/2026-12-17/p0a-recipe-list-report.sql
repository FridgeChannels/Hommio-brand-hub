begin;
create or replace function public.hommio_demo_recipe_list_report(k bigint,ch text,card_sn text)
returns jsonb language sql stable security definer set search_path='' as $$
 with routes as (
 select r.*,count(*) over() matches from hi.route r join hi.scope sc using(customer_id,channel,scope_id)
 where (r.customer_id,r.channel,r.sn,r.slot,sc.state,sc.scope_kind)=(k,ch,card_sn,'shopping.manual','active','store')
 and r.starts_at<=statement_timestamp() and (r.ends_at is null or r.ends_at>statement_timestamp())
 ), changes as not materialized (
 select d.*,r.occurred_at from routes rt
 join hi.subject s on (s.customer_id,s.channel,s.scope_id,s.sn,s.kind)=(k,ch,rt.scope_id,card_sn,'card')
 join hi.list_delta d on (d.customer_id,d.channel,d.scope_id,d.card_subject,d.sn)=(k,ch,s.scope_id,s.id,card_sn)
 join hi.receipt r on (r.customer_id,r.channel,r.scope_id,r.id,r.primary_subject,r.actor_epoch)=(k,ch,d.scope_id,d.receipt_id,s.id,s.epoch)
 join hi.receipt_use u on (u.customer_id,u.channel,u.scope_id,u.id,u.receipt_id,u.source_subject_id,u.permission_id,u.purpose)=
 (k,ch,d.scope_id,d.receipt_use_id,r.id,s.id,d.permission_id,'analysis')
 join lateral hi.continuous_analysis_permission(k,ch,r.scope_id,s.id,u.permission_id,r.occurred_at,'local-list-analysis-v1') permit on true
 join hi.route origin on (origin.customer_id,origin.channel,origin.scope_id,origin.id,origin.sn,origin.slot)=(k,ch,d.scope_id,d.route_id,card_sn,'shopping.manual')
 where rt.matches=1 and s.revoked_at is null and (s.expires_at is null or s.expires_at>statement_timestamp())
 and r.environment='demo' and r.expires_at>statement_timestamp() and origin.starts_at<=r.occurred_at and (origin.ends_at is null or r.occurred_at<origin.ends_at)
 and not exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(k,ch,r.scope_id,'analysis') and t.cut_at<=statement_timestamp()
 and t.target_digest in (extensions.digest(r.id::text,'sha256'),extensions.digest(s.id::text,'sha256')))
 ), recent as (
 select d.item_id,d.receipt_id,d.operation_id,d.batch_id,d.occurred_at,d.card_sequence,x
 from changes d cross join lateral jsonb_array_elements(d.recipe_additions_v1) x
 where d.recipe_additions_v1 is not null and d.recipe_additions_v1 <> '[]'::jsonb
 order by d.card_sequence desc,x->>'recipeId',x->>'slotKey' limit 51
 ), latest as (
 select distinct on (c.item_id) c.* from changes c where c.checkpoint_id is null and exists(select from recent seed where seed.item_id=c.item_id)
 order by c.item_id,c.card_sequence desc
 ), results as (
 select o.*,l.operation_id latest_operation,case
 when o.x->>'ingredientId' is null then null
 when l.action='remove' and i.id is null then false
 when l.action<>'remove' and i.id is not null and i.revision=l.row_revision and i.purchased=not l.after_open
 and changed->>'id'=i.id::text and changed->'kitchen' is not distinct from i.kitchen
 then l.after_open and exists(select from jsonb_array_elements(i.kitchen->'sources') actual
 where actual->>'recipe'=o.x->>'recipeId' and encode(extensions.digest(actual->>'slot','sha256'),'hex')=o.x->>'slotKey')
 end pending
 from recent o join latest l using(item_id)
 left join public.hommio_list_item i on (i.customer_id,i.sn,i.id)=(k,card_sn,l.item_id)
 left join public.hommio_list_operation p on (p.customer_id,p.sn,p.operation_id)=(k,card_sn,l.batch_id) and p.request#>>'{proof,protocol}'='batch-v2'
 left join lateral (select p.request->'changes'->l.child_ordinal as changed) submitted on true
 )
 select case when ch='dtc' and exists(select from public.hommio_sn_registered where (customer_id,channel,sn)=(k,ch,card_sn))
 then jsonb_build_object('subject','card','coverage',case when exists(select from recent) then 'observed' else 'unknown' end,'more',(select count(*)>50 from recent),
 'items',coalesce((select jsonb_agg((x-'slotKey')||jsonb_build_object('value',case when x->'amountKnown'='true'::jsonb then x->'value' end,'unit',case when x->'amountKnown'='true'::jsonb then x->'unit' end,'itemId',item_id,'addedAt',occurred_at,'batchId',batch_id,
 'operationId',operation_id,'receiptId',receipt_id,'latestOperationId',latest_operation,'currentPending',pending) order by card_sequence desc,x->>'recipeId',x->>'slotKey')
 from (select * from results order by card_sequence desc,x->>'recipeId',x->>'slotKey' limit 50) page),'[]')) end
$$;
revoke all on function public.hommio_demo_recipe_list_report(bigint,text,text) from public,anon,authenticated;
grant execute on function public.hommio_demo_recipe_list_report(bigint,text,text) to service_role;
notify pgrst,'reload schema';
commit;
