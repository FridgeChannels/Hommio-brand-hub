begin;
create or replace function public.hommio_community_save_report(k bigint,ch text,card_sn text,as_of timestamptz default null)
returns jsonb language sql stable security definer set search_path='' as $$
 with registered as (select 1 from public.hommio_sn_registered where (customer_id,channel,sn)=(k,ch,card_sn) and ch='dtc'),
 routes as (select r.scope_id,count(*) over() as matches from hi.route r join hi.scope sc using(customer_id,channel,scope_id)
  where (r.customer_id,r.channel,r.sn,r.slot,sc.state)=(k,ch,card_sn,'community.save','active')
   and r.starts_at<=statement_timestamp() and (r.ends_at is null or r.ends_at>statement_timestamp())),
 ops as materialized (
  select o.* from hi.community_save_operation o join routes on routes.matches=1 and routes.scope_id=o.scope_id
  join hi.subject s on (s.customer_id,s.channel,s.scope_id,s.id,s.epoch,s.sn,s.kind)=(o.customer_id,o.channel,o.scope_id,o.subject_id,o.subject_epoch,o.sn,'card')
  where (o.customer_id,o.channel,o.sn)=(k,ch,card_sn) and o.changed and o.expires_at>statement_timestamp()
   and o.occurred_at<=coalesce(as_of,statement_timestamp()) and s.revoked_at is null and (s.expires_at is null or s.expires_at>statement_timestamp())
 ), observed as (
  select o.* from ops o join hi.receipt r on (r.customer_id,r.channel,r.scope_id,r.primary_subject,r.actor_epoch,r.source_kind,r.environment,r.source_key)
   =(k,ch,o.scope_id,o.subject_id,o.subject_epoch,'community_save','demo',o.operation_id::text)
  join hi.receipt_use u on (u.customer_id,u.channel,u.scope_id,u.receipt_id,u.source_subject_id,u.purpose)=(k,ch,o.scope_id,r.id,o.subject_id,'analysis')
  join lateral hi.continuous_analysis_permission(k,ch,o.scope_id,o.subject_id,u.permission_id,o.occurred_at,'local-community-analysis-v1') permit on true
  join public.hommio_event e on (e.id,e.customer_id,e.channel,e.sn)=(o.operation_id,k,ch,card_sn)
   and e.name=case when o.saved then 'community_saved' else 'community_unsaved' end
   and e.properties->>'post_id'=o.post_id::text and e.properties->'saved'=to_jsonb(o.saved)
  where r.expires_at>statement_timestamp() and r.received_at<=coalesce(as_of,statement_timestamp()) and u.recorded_at<=coalesce(as_of,statement_timestamp())
 ), latest as (select distinct on(post_id) * from observed order by post_id,occurred_at desc,operation_id desc),
 last_op as (select distinct on(post_id) post_id,operation_id from ops order by post_id,occurred_at desc,operation_id desc),
 counts as (select post_id,count(*) filter(where saved) as saves,count(*) filter(where not saved) as unsaves from observed group by post_id),
 result as (
  select l.post_id,p.title,l.occurred_at,l.saved,l.operation_id,c.saves,c.unsaves,
   case when as_of is null and p.id is not null and last_op.operation_id=l.operation_id and l.saved=(current_save.post_id is not null) then l.saved end as current_saved
  from latest l join counts c using(post_id) join last_op using(post_id)
  left join public.hommio_visible_community_post p on (p.customer_id,p.channel,p.id)=(k,ch,l.post_id)
  left join public.hommio_community_save current_save on (current_save.customer_id,current_save.sn,current_save.post_id)=(k,card_sn,l.post_id)
  order by l.occurred_at desc,l.post_id limit 51
 )
 select case when exists(select from registered) then jsonb_build_object('subject','card','coverage',case when exists(select from result) then 'observed' else 'unknown' end,
 'more',(select count(*)>50 from result),'posts',coalesce((select jsonb_agg(jsonb_build_object('postId',post_id,'title',title,'saves',saves,'unsaves',unsaves,
 'everSaved',case when saves>0 then true end,'currentSaved',current_saved,'lastObservedSaved',saved,'lastEventId',operation_id,'lastChangedAt',occurred_at)
 order by occurred_at desc,post_id) from (select * from result order by occurred_at desc,post_id limit 50) page),'[]')) end
$$;
revoke all on function public.hommio_community_save_report(bigint,text,text,timestamptz) from public,anon,authenticated,service_role;
grant execute on function public.hommio_community_save_report(bigint,text,text,timestamptz) to service_role;
notify pgrst,'reload schema';
commit;
