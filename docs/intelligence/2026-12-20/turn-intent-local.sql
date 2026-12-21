-- Isolated Q&A pilot, atop the December 17 session and offline ASR contracts.
-- Existing definitions, runs, receipts and retailer permissions stay intact.
begin;
create or replace function hi.quikr_explicit_need_v2(k bigint,ch text,sc uuid,words text) returns jsonb
language plpgsql stable set search_path='' as $$
declare q text:=lower(btrim(regexp_replace(btrim(words),'[.!?。？！]+$','')));
begin
 if q in ('find my coupons','show my coupons','show me my coupons','find my coupon','查看我的优惠券') then
   return '{"state":"resolved","intent":"view_wallet","reason":"explicit_wallet_request"}';
 end if;
 if q in ('do you have vanilla flavor','do you have vanilla flavour','do you have vanilla','is vanilla available','有没有香草口味','有香草口味吗') then
   return '{"state":"resolved","intent":"check_flavor_availability","attribute":"flavor","value":"vanilla","reason":"explicit_availability_question"}';
 end if;
 return hi.quikr_explicit_need(k,ch,sc,words);
end $$;
revoke all on function hi.quikr_explicit_need_v2(bigint,text,uuid,text) from public,anon,authenticated,service_role;
insert into hi.definition(customer_id,channel,scope_id,domain,namespace,code,version,subject_kind,data_type,allowed_uses,operators,rule_hash,schema_spec,ttl,valid_from,description)
select customer_id,channel,scope_id,domain,namespace,code,2,subject_kind,data_type,allowed_uses,operators,
 extensions.digest(pg_get_functiondef('hi.quikr_explicit_need_v2(bigint,text,uuid,text)'::regprocedure)||encode(rule_hash,'hex'),'sha256'),
 '{"unit":"session","source":["text","final_transcript"],"languages":["en","zh"],"durationHours":24}',ttl,statement_timestamp(),'Independently evaluated consumer utterance'
 from hi.definition where (customer_id,channel,domain,namespace,code,version)=(9017,'dtc','interpretation','quikr','explicit_need',1) and retired_at is null
 on conflict(customer_id,channel,scope_id,domain,namespace,code,version) do nothing;
do $$ begin
 if exists(select from hi.definition d join hi.definition base using(customer_id,channel,scope_id,domain,namespace,code)
  where (d.customer_id,d.channel,d.domain,d.namespace,d.code,d.version,base.version)=(9017,'dtc','interpretation','quikr','explicit_need',2,1)
  and d.rule_hash<>extensions.digest(pg_get_functiondef('hi.quikr_explicit_need_v2(bigint,text,uuid,text)'::regprocedure)||encode(base.rule_hash,'hex'),'sha256'))
 then raise exception 'Changed intent rule requires a new version';end if;
end $$;
CREATE OR REPLACE FUNCTION hi.queue_quikr_need(rec hi.receipt, until_at timestamp with time zone, words text)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if exists(select from hi.job j where (j.customer_id,j.channel,j.scope_id,j.job_type,j.dedupe_key,j.input_rev)=
 (rec.customer_id,rec.channel,rec.scope_id,'quikr_explicit_need',rec.id::text,1)) then return true;end if;
 insert into hi.job(customer_id,channel,scope_id,receipt_id,job_type,dedupe_key,processor_version,input_rev,epoch,priority,status,expires_at,watermark)
 select rec.customer_id,rec.channel,rec.scope_id,rec.id,'quikr_explicit_need',rec.id::text,d.version::text,1,rec.actor_epoch,0,'queued',until_at,
 jsonb_build_object('definition',d.id,'ruleHash',encode(d.rule_hash,'hex'),'signal',case when words is null
  then '{"state":"unknown","reason":"signal_unavailable_at_capture"}'::jsonb when d.version=2 then hi.quikr_explicit_need_v2(rec.customer_id,rec.channel,rec.scope_id,words) else hi.quikr_explicit_need(rec.customer_id,rec.channel,rec.scope_id,words) end)
 from hi.definition d where (d.customer_id,d.channel,d.scope_id,d.domain,d.namespace,d.code)=(rec.customer_id,rec.channel,rec.scope_id,'interpretation','quikr','explicit_need') and d.version in (1,2)
 and d.retired_at is null and d.valid_from<=rec.occurred_at order by d.version desc limit 1;
 return found;
exception when others then
 raise warning 'Quikr interpretation queue unavailable (%)',sqlstate;return false;
end $function$;
CREATE OR REPLACE FUNCTION hi.publish_quikr_needs(batch_size integer)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare work_item hi.job; rec hi.receipt; use_row hi.receipt_use; sess hi.subject; def hi.definition;
 run_ref uuid; total integer:=0; now_at timestamptz; until_at timestamptz; valid_source boolean;
begin
 if batch_size is null or batch_size not between 1 and 100 then raise exception 'Invalid worker batch';end if;
 for work_item in select j.* from hi.job j where j.job_type='quikr_explicit_need' and j.status in ('queued','retry') and j.next_at<=statement_timestamp()
 order by j.next_at,j.created_at,j.id limit batch_size for update of j skip locked loop
 begin
  now_at:=clock_timestamp();
  select * into strict rec from hi.receipt where (customer_id,channel,scope_id,id,environment,source_kind)=(work_item.customer_id,work_item.channel,work_item.scope_id,work_item.receipt_id,'demo','quikr_original');
  select * into strict use_row from hi.receipt_use where (customer_id,channel,scope_id,receipt_id,source_subject_id,purpose)=(work_item.customer_id,work_item.channel,work_item.scope_id,rec.id,rec.primary_subject,'analysis');
  select * into strict sess from hi.subject where (customer_id,channel,scope_id,id,kind,epoch)=(work_item.customer_id,work_item.channel,work_item.scope_id,rec.session_id,'session',rec.actor_epoch);
  select * into strict def from hi.definition where (customer_id,channel,scope_id,id,domain,namespace,code,version,subject_kind)=(work_item.customer_id,work_item.channel,work_item.scope_id,(work_item.watermark->>'definition')::uuid,'interpretation','quikr','explicit_need',work_item.processor_version::integer,'session');
  until_at:=least(work_item.expires_at,rec.expires_at,sess.expires_at,rec.occurred_at+interval '24 hours');
  select exists(select from hi.continuous_source_permission(work_item.customer_id,work_item.channel,work_item.scope_id,rec.primary_subject,'analysis',use_row.permission_id,rec.occurred_at,'local-quikr-analysis-v1'))
  and exists(select from hi.subject c join hi.scope s using(customer_id,channel,scope_id) join hi.route rt using(customer_id,channel,scope_id)
    where (c.customer_id,c.channel,c.scope_id,c.id,c.kind,c.epoch,c.sn,s.state,rt.sn,rt.slot)=(work_item.customer_id,work_item.channel,work_item.scope_id,rec.primary_subject,'card',sess.epoch,sess.sn,'active',sess.sn,'quikr.turn')
     and c.revoked_at is null and (c.expires_at is null or c.expires_at>now_at) and rt.starts_at<=rec.occurred_at and (rt.ends_at is null or rt.ends_at>now_at))
  and not exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(work_item.customer_id,work_item.channel,work_item.scope_id,'analysis') and t.cut_at<=now_at
    and t.target_digest in (extensions.digest(rec.id::text,'sha256'),extensions.digest(sess.id::text,'sha256'))) into valid_source;
  if not valid_source or sess.revoked_at is not null or least(rec.expires_at,work_item.expires_at)<=now_at or until_at<=rec.occurred_at or def.retired_at is not null or work_item.watermark->>'ruleHash' is distinct from encode(def.rule_hash,'hex') then
   update hi.job set status='cancelled',watermark=null where id=work_item.id and customer_id=work_item.customer_id and channel=work_item.channel and scope_id=work_item.scope_id;
   continue;
  end if;
  insert into hi.run(customer_id,channel,scope_id,job_id,attempt,processor,version,as_of,started_at,usage_count,input_manifest_digest,config_digest)
  values(work_item.customer_id,work_item.channel,work_item.scope_id,work_item.id,work_item.attempts+1,'explicit_need',work_item.processor_version,rec.occurred_at,now_at,'{"turns":1}',rec.digest,def.rule_hash) returning id into run_ref;
  insert into hi.interpretation(customer_id,channel,scope_id,receipt_id,subject_id,subject_epoch,receipt_use_id,purpose,definition_id,run_id,revision,state,payload,input_digest,processor_spec_digest,effective_at,available_at,valid_until)
  values(work_item.customer_id,work_item.channel,work_item.scope_id,rec.id,rec.primary_subject,rec.actor_epoch,use_row.id,'analysis',def.id,run_ref,1,
    work_item.watermark#>>'{signal,state}',(work_item.watermark->'signal')||jsonb_build_object('unit','session','sessionRef',sess.id),rec.digest,def.rule_hash,rec.occurred_at,clock_timestamp(),until_at);
  update hi.run set finished_at=clock_timestamp(),output_digest=extensions.digest((work_item.watermark->'signal')::text,'sha256')
   where (customer_id,channel,scope_id,id)=(work_item.customer_id,work_item.channel,work_item.scope_id,run_ref);
  update hi.job set status='done',attempts=attempts+1,watermark=null,last_error=null
   where (customer_id,channel,scope_id,id)=(work_item.customer_id,work_item.channel,work_item.scope_id,work_item.id);
  total:=total+1;
 exception when others then
  update hi.job set status=case when attempts>=4 then 'dead' else 'retry' end,attempts=attempts+1,last_error=sqlstate,next_at=clock_timestamp()+interval '30 seconds'
  where (customer_id,channel,scope_id,id)=(work_item.customer_id,work_item.channel,work_item.scope_id,work_item.id);
 end;
 end loop;
 return total;
end $function$;
CREATE OR REPLACE FUNCTION public.hommio_quikr_asr(k bigint, ch text, card_sn text, turn uuid, handle_hash text, step text, lease uuid, words text, error text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare rec hi.receipt; a record;j hi.job;rid uuid; secret text; transcript bytea; at_time timestamptz:=clock_timestamp(); unavailable jsonb:='{"state":"unavailable"}';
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
 words:=extensions.pgp_sym_decrypt(transcript,secret);
 select * into strict rec from hi.receipt where (customer_id,channel,scope_id,id)=(k,ch,a.scope_id,a.receipt);
 if exists(select from hi.receipt_use u cross join lateral hi.continuous_source_permission(k,ch,a.scope_id,rec.primary_subject,'analysis',u.permission_id,rec.occurred_at,'local-quikr-analysis-v1')
   where (u.customer_id,u.channel,u.scope_id,u.receipt_id,u.source_subject_id,u.purpose)=(k,ch,a.scope_id,rec.id,rec.primary_subject,'analysis')) then
   perform hi.queue_quikr_need(rec,a.expires,words);
 end if;
 return jsonb_build_object('state','ready','text',words);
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
 select * into strict rec from hi.receipt where (customer_id,channel,scope_id,id)=(k,ch,a.scope_id,a.receipt);
 if exists(select from hi.receipt_use u cross join lateral hi.continuous_source_permission(k,ch,a.scope_id,rec.primary_subject,'analysis',u.permission_id,rec.occurred_at,'local-quikr-analysis-v1')
   where (u.customer_id,u.channel,u.scope_id,u.receipt_id,u.source_subject_id,u.purpose)=(k,ch,a.scope_id,rec.id,rec.primary_subject,'analysis')) then
   perform hi.queue_quikr_need(rec,a.expires,words);
 end if;
 update hi.job set status='done' where (customer_id,channel,scope_id,id)=(k,ch,a.scope_id,j.id);return '{"state":"ready"}';
 end if;
 if j.attempts>=3 and j.lease_until<=at_time then return unavailable;end if;
 return '{"state":"pending"}';
end $function$;
commit;
