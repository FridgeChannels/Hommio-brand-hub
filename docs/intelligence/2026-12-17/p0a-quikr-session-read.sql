begin;
create index if not exists quikr_observed_session on hi.receipt(customer_id,channel,scope_id,primary_subject,session_id,occurred_at desc)
 where source_kind='quikr_original' and session_id is not null and environment='demo';
create or replace function public.hommio_quikr_sessions_by_sn(k bigint,ch text,card_sn text)
returns jsonb language sql stable security definer set search_path='' as $$
 with routes as (
 select rt.*,count(*) over() matches from hi.route rt join hi.scope sc using(customer_id,channel,scope_id)
 where (rt.customer_id,rt.channel,rt.sn,rt.slot,sc.state,sc.scope_kind)=(k,ch,card_sn,'quikr.turn','active','store')
 and rt.starts_at<=statement_timestamp() and (rt.ends_at is null or rt.ends_at>statement_timestamp())
 ), sessions as (
 select sess.id,sess.expires_at,r.scope_id,r.primary_subject,(array_agg(r.id order by r.occurred_at desc,r.received_at desc,r.id desc))[1] latest_allowed,max(r.occurred_at) last_turn,count(*) turn_count
 from routes rt join hi.subject c on (c.customer_id,c.channel,c.scope_id,c.kind,c.sn)=(k,ch,rt.scope_id,'card',card_sn)
 join hi.receipt r on (r.customer_id,r.channel,r.scope_id,r.primary_subject,r.actor_epoch,r.source_kind,r.environment)=
 (k,ch,rt.scope_id,c.id,c.epoch,'quikr_original','demo')
 join hi.receipt_use u on (u.customer_id,u.channel,u.scope_id,u.source_subject_id,u.receipt_id,u.purpose)=(k,ch,rt.scope_id,c.id,r.id,'analysis')
 join hi.subject sess on (sess.customer_id,sess.channel,sess.scope_id,sess.kind,sess.sn,sess.epoch,sess.id)=
 (k,ch,rt.scope_id,'session',card_sn,c.epoch,r.session_id)
 where rt.matches=1 and c.revoked_at is null and (c.expires_at is null or c.expires_at>statement_timestamp()) and sess.revoked_at is null
 and r.occurred_at>=greatest(rt.starts_at,sess.started_at,c.started_at) and r.occurred_at<sess.expires_at and r.occurred_at<=statement_timestamp()
 and r.expires_at>statement_timestamp()
 and not exists(select from hi.utterance_source a where (a.customer_id,a.channel,a.scope_id,a.receipt_id,a.kind)=
 (r.customer_id,r.channel,r.scope_id,r.id,'audio') and not exists(select from public.hommio_event e
 where (e.customer_id,e.channel,e.sn,e.id,e.name,e.properties->>'turn_id')=(k,ch,card_sn,r.id,'quikr_voice_submitted',r.origin_action_ref)))
 and exists(select from hi.continuous_source_permission(k,ch,rt.scope_id,c.id,'analysis',u.permission_id,r.occurred_at,'local-quikr-analysis-v1'))
 and not exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(k,ch,rt.scope_id,'analysis')
 and t.cut_at<=statement_timestamp() and t.target_digest in (extensions.digest(sess.id::text,'sha256'),extensions.digest(r.id::text,'sha256')))
 group by sess.id,sess.expires_at,r.scope_id,r.primary_subject order by last_turn desc,sess.id limit 51
 ), displayed as (
 select s.*,need.id interpretation_id,need.state intent_state,need.payload,need.valid_until,a.kind input_kind,voice.properties->>'transcription_state' transcription_state
 from (select * from sessions order by last_turn desc,id limit 50) s
 left join lateral (
  select i.id,i.state,i.payload,i.valid_until from hi.interpretation i join hi.definition d on (d.customer_id,d.channel,d.scope_id,d.id)=(i.customer_id,i.channel,i.scope_id,i.definition_id)
  where (i.customer_id,i.channel,i.scope_id,i.receipt_id,i.subject_id,i.purpose)=(k,ch,s.scope_id,s.latest_allowed,s.primary_subject,'analysis')
   and (d.domain,d.namespace,d.code,d.subject_kind)=('interpretation','quikr','explicit_need','session') and d.retired_at is null
   and i.available_at<=statement_timestamp() and i.valid_until>statement_timestamp() and s.expires_at>statement_timestamp()
   and i.payload->>'sessionRef'=s.id::text and i.processor_spec_digest=d.rule_hash
   and s.latest_allowed=(select r.id from hi.receipt r where (r.customer_id,r.channel,r.scope_id,r.primary_subject,r.session_id,r.source_kind,r.environment)=
    (k,ch,s.scope_id,s.primary_subject,s.id,'quikr_original','demo') order by r.occurred_at desc,r.received_at desc,r.id desc limit 1)
  order by i.revision desc limit 1
 ) need on true
 left join hi.utterance_source a on (a.customer_id,a.channel,a.scope_id,a.receipt_id)=(k,ch,s.scope_id,s.latest_allowed)
 left join public.hommio_event voice on (voice.customer_id,voice.channel,voice.sn,voice.id,voice.name)=
 (k,ch,card_sn,s.latest_allowed,'quikr_voice_submitted')
 )
 select case when ch='dtc' and exists(select from public.hommio_sn_registered where (customer_id,channel,sn)=(k,ch,card_sn)) then
 jsonb_build_object('unit','session','coverage',case when exists(select from sessions) then 'observed' else 'unknown' end,
 'more',(select count(*)>50 from sessions),'sessions',coalesce((select jsonb_agg(jsonb_build_object('sessionRef',id,'turnCount',turn_count,'lastTurn',last_turn,
 'need',case when intent_state='resolved' then payload->>'intent' end,
 'lastConfirmedInput',input_kind,'transcriptionState',transcription_state,
 'needState',case when expires_at<=statement_timestamp() then 'ended' else coalesce(intent_state,'unknown') end,
 'interpretationId',interpretation_id,'validUntil',case when interpretation_id is not null then least(valid_until,expires_at) end,
 'state',case when expires_at>statement_timestamp() then 'open' else 'ended' end) order by last_turn desc,id)
 from displayed),'[]'::jsonb)) end;
$$;
revoke all on function public.hommio_quikr_sessions_by_sn(bigint,text,text) from public,anon,authenticated,service_role;
grant execute on function public.hommio_quikr_sessions_by_sn(bigint,text,text) to service_role;
notify pgrst,'reload schema';
commit;
