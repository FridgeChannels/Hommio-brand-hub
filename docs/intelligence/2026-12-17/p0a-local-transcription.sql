begin;
create or replace function public.hommio_quikr_asr(k bigint,ch text,card_sn text,turn uuid,handle_hash text,step text,lease uuid,words text,error text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare a record;j hi.job;rid uuid; secret text; transcript bytea; at_time timestamptz:=clock_timestamp(); unavailable jsonb:='{"state":"unavailable"}';
begin
 if k<>9017 or ch<>'dtc' or step not in ('claim','poll','finish') or handle_hash !~ '^[0-9a-f]{64}$' then return unavailable;end if;
 begin
 select r.id receipt,r.occurred_at,c.epoch,c.scope_id,s.id source,s.byte_count,s.digest,s.object_key,u.id use_id,
 least(r.expires_at,s.expires_at,sess.expires_at,analysis.expires_at,archive.expires_at) expires into strict a
 from hi.subject c join hi.scope sc using(customer_id,channel,scope_id)
 join hi.route rt on (rt.customer_id,rt.channel,rt.scope_id,rt.sn,rt.slot)=(k,ch,c.scope_id,card_sn,'quikr.transcribe')
 join hi.receipt r on (r.customer_id,r.channel,r.scope_id,r.primary_subject,r.actor_epoch,r.environment,r.source_kind,r.origin_action_ref)=
 (k,ch,c.scope_id,c.id,c.epoch,'demo','quikr_original',turn::text)
 join hi.subject sess on (sess.customer_id,sess.channel,sess.scope_id,sess.id,sess.epoch,sess.kind,sess.opaque_ref)=
 (k,ch,c.scope_id,r.session_id,c.epoch,'session',extensions.digest('quikr/'||c.id||'/'||c.epoch||'/'||handle_hash,'sha256'))
 join hi.utterance_source s on (s.customer_id,s.channel,s.scope_id,s.receipt_id,s.kind,s.state)=(k,ch,c.scope_id,r.id,'audio','ready')
 join hi.receipt_use u on (u.customer_id,u.channel,u.scope_id,u.receipt_id,u.purpose,u.source_subject_id)=(k,ch,c.scope_id,r.id,'analysis',c.id)
 join storage.objects o on (o.bucket_id,o.name,o.version)=('quikr-originals-local',s.object_key,s.object_version)
 join public.hommio_event e on (e.customer_id,e.channel,e.sn,e.id,e.name,e.properties->>'turn_id')=(k,ch,card_sn,r.id,'quikr_voice_submitted',turn::text)
 cross join lateral hi.continuous_source_permission(k,ch,c.scope_id,c.id,'analysis',u.permission_id,r.occurred_at,'local-quikr-transcription-analysis-v1') analysis
 cross join lateral hi.continuous_source_permission(k,ch,c.scope_id,c.id,'archive',r.permission_id,r.occurred_at,s.policy_version) archive
 where (c.customer_id,c.channel,c.kind,c.sn,sc.state,sc.scope_kind)=(k,ch,'card',card_sn,'active','store')
 and c.revoked_at is null and sess.revoked_at is null and least(c.expires_at,sess.expires_at,r.expires_at,s.expires_at)>at_time
 and rt.starts_at<=r.occurred_at and (rt.ends_at is null or rt.ends_at>at_time)
 and not exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id)=(k,ch,c.scope_id)
 and t.cut_at<=at_time and t.purpose in ('archive','analysis') and t.target_digest in
 (extensions.digest(r.id::text,'sha256'),extensions.digest(sess.id::text,'sha256'),extensions.digest(s.id::text,'sha256')));
 exception when no_data_found or too_many_rows then return unavailable;end;
 if step='claim' then
 insert into hi.job(customer_id,channel,scope_id,receipt_id,job_type,dedupe_key,processor_version,input_rev,epoch,priority,status,expires_at)
 values(k,ch,a.scope_id,a.receipt,'quikr_transcription',a.source::text,'whisper-base-en-v1',1,a.epoch,1,'queued',a.expires) on conflict do nothing;
 end if;
 select * into j from hi.job where (customer_id,channel,scope_id,receipt_id,job_type)=(k,ch,a.scope_id,a.receipt,'quikr_transcription') for update;
 if j.id is null then return '{"state":"pending"}';end if;
 if j.status='done' then
 select t.transcript_ciphertext into strict transcript from hi.utterance_transcript t where (t.customer_id,t.channel,t.scope_id,t.source_id,t.revision)=(k,ch,a.scope_id,a.source,1);
 select decrypted_secret into strict secret from vault.decrypted_secrets where name='quikr-demo-'||k||'-v1';
 return jsonb_build_object('state','ready','text',extensions.pgp_sym_decrypt(transcript,secret));
 end if;
 if j.status in ('dead','cancelled') or j.expires_at<=at_time then return unavailable;end if;
 if step='claim' and lease is not null and (j.status='queued' or (j.status='running' and j.lease_until<=at_time)) and j.attempts<3 then
 update hi.job set lease_id=lease,lease_until=at_time+interval '45 seconds',status='running',attempts=attempts+1 where (customer_id,channel,scope_id,id)=(k,ch,a.scope_id,j.id);
 return jsonb_build_object('state','claimed','key',a.object_key,'size',a.byte_count,'sha',encode(a.digest,'hex'));
 end if;
 if step='finish' and j.status='running' and lease=j.lease_id and j.lease_until>at_time then
 if error is not null or nullif(btrim(words),'') is null or length(words)>500 then
 update hi.job set status='dead',last_error='no_transcript' where (customer_id,channel,scope_id,id)=(k,ch,a.scope_id,j.id);return unavailable;end if;
 select decrypted_secret into strict secret from vault.decrypted_secrets where name='quikr-demo-'||k||'-v1';
 insert into hi.run(customer_id,channel,scope_id,job_id,attempt,processor,version,as_of,started_at,finished_at,usage_count,input_manifest_digest,config_digest)
 values(k,ch,a.scope_id,j.id,j.attempts,'offline_whisper','base-en-v1',a.occurred_at,j.lease_until-interval '45 seconds',at_time,
 jsonb_build_object('bytes',a.byte_count),a.digest,extensions.digest(j.processor_version,'sha256')) returning id into rid;
 insert into hi.utterance_transcript(customer_id,channel,scope_id,source_id,receipt_id,processing_use_id,processing_purpose,run_id,revision,language,transcript_ciphertext,available_at)
 values(k,ch,a.scope_id,a.source,a.receipt,a.use_id,'analysis',rid,1,'en',extensions.pgp_sym_encrypt(words,secret),at_time);
 update hi.job set status='done' where (customer_id,channel,scope_id,id)=(k,ch,a.scope_id,j.id);return '{"state":"ready"}';
 end if;
 if j.attempts>=3 and j.lease_until<=at_time then return unavailable;end if;
 return '{"state":"pending"}';
end $$;
revoke all on function public.hommio_quikr_asr(bigint,text,text,uuid,text,text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.hommio_quikr_asr(bigint,text,text,uuid,text,text,uuid,text,text) to service_role;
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
 select s.*,need.id interpretation_id,need.state intent_state,need.payload,need.valid_until,a.kind input_kind,case when exists(select from hi.utterance_transcript t join hi.receipt_use u on
    (u.customer_id,u.channel,u.scope_id,u.receipt_id,u.id)=(k,ch,s.scope_id,s.latest_allowed,t.processing_use_id)
   join hi.receipt r on (r.customer_id,r.channel,r.scope_id,r.id)=(k,ch,s.scope_id,s.latest_allowed)
   where (t.customer_id,t.channel,t.scope_id,t.source_id,t.receipt_id)=(k,ch,s.scope_id,a.id,s.latest_allowed)
   and a.state='ready' and a.expires_at>statement_timestamp()
   and exists(select from hi.continuous_source_permission(k,ch,s.scope_id,s.primary_subject,'analysis',u.permission_id,r.occurred_at,'local-quikr-transcription-analysis-v1'))
   and exists(select from hi.continuous_source_permission(k,ch,s.scope_id,s.primary_subject,'archive',r.permission_id,r.occurred_at,a.policy_version))
   and not exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id)=(k,ch,s.scope_id)
    and t.cut_at<=statement_timestamp() and t.purpose in ('archive','analysis') and t.target_digest in
    (extensions.digest(r.id::text,'sha256'),extensions.digest(a.id::text,'sha256'),extensions.digest(s.id::text,'sha256'))))
   then 'ready' else voice.properties->>'transcription_state' end transcription_state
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
notify pgrst,'reload schema';
commit;
