-- An eligible store can archive a recording and independently associate an authorized turn.
begin;
create or replace function public.hommio_first_quikr_audio(k bigint,ch text,card_sn text,turn_ref uuid,audio_sha text,
 byte_count integer,mime_type text,handle_hash text,confirm_upload boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare c hi.subject; sess hi.subject; r hi.receipt; g hi.permission; result jsonb; prior boolean; lookup bytea;
begin
 begin
  select s.* into strict c from hi.subject s join hi.scope sc using(customer_id,channel,scope_id)
  where (s.customer_id,s.channel,s.kind,s.sn,sc.scope_kind,sc.state)=(k,ch,'card',card_sn,'store','active')
  and hi.p0a_store_on(k,sc.scope_id,'live') and s.revoked_at is null and s.started_at<=statement_timestamp() and (s.expires_at is null or s.expires_at>statement_timestamp()) for share of s,sc;
 exception when no_data_found or too_many_rows then return '{"state":"unavailable"}'; end;
 perform pg_advisory_xact_lock(hashtextextended(c.id::text||turn_ref::text,3711));
 select * into r from hi.receipt where (customer_id,channel,scope_id,environment,source_kind,source_key,source_revision)=
 (k,ch,c.scope_id,'live','quikr_pilot_original',c.id::text||'/'||turn_ref,1) for update;
 prior:=found;
 if prior and r.session_id is not null and not exists(select from hi.subject s where
 (s.customer_id,s.channel,s.scope_id,s.id,s.kind,s.epoch,s.opaque_ref)=(k,ch,c.scope_id,r.session_id,'session',c.epoch,
 extensions.digest('quikr/'||c.id||'/'||c.epoch||'/'||handle_hash,'sha256'))) then return '{"state":"conflict"}';end if;
 if confirm_upload and not prior then return '{"state":"unavailable"}';end if;
 result:=public.hommio_p0a_original(k,card_sn,'live',turn_ref,'audio',null,audio_sha,byte_count,mime_type,confirm_upload);
 if prior or result->>'state' is distinct from 'pending' or handle_hash is null or handle_hash !~ '^[a-f0-9]{64}$' then return result;end if;
 -- Failure to associate a separate use cannot undo the archive reservation.
 begin
  select * into strict r from hi.receipt where (customer_id,channel,scope_id,id)=(k,ch,c.scope_id,(result->>'receiptId')::uuid);
  lookup:=extensions.digest('quikr/'||c.id||'/'||c.epoch||'/'||handle_hash,'sha256');
  select s.* into strict sess from hi.subject s join hi.route rt on
  (rt.customer_id,rt.channel,rt.scope_id,rt.sn,rt.slot)=(k,ch,c.scope_id,card_sn,'quikr.turn')
  where (s.customer_id,s.channel,s.scope_id,s.kind,s.sn,s.epoch,s.key_version,s.opaque_ref)=(k,ch,c.scope_id,'session',card_sn,c.epoch,1,lookup)
  and s.revoked_at is null and s.started_at between rt.starts_at and r.occurred_at and s.expires_at>clock_timestamp()
  and (rt.ends_at is null or rt.ends_at>clock_timestamp()) for share of s,rt;
  if exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(k,ch,c.scope_id,'analysis')
   and t.cut_at<=clock_timestamp() and t.target_digest in (extensions.digest(sess.id::text,'sha256'),extensions.digest(r.id::text,'sha256'))) then return result;end if;
  if not exists(select from hi.commerce_permission_at(k,c.scope_id,c.id,'analysis','p0a-quikr-analysis-v1',sess.started_at) a
    cross join lateral hi.continuous_source_permission(k,ch,c.scope_id,c.id,'analysis',a.id,sess.started_at,'p0a-quikr-analysis-v1')) then return result;end if;
  select p.* into strict g from hi.commerce_permission_at(k,c.scope_id,c.id,'analysis','p0a-quikr-analysis-v1',r.occurred_at) a
   join hi.permission p on (p.customer_id,p.channel,p.scope_id,p.id)=(k,ch,c.scope_id,a.id)
   where p.revoked_at is null and p.expires_at>clock_timestamp() for share of p;
  insert into hi.receipt_use(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
   values(k,ch,c.scope_id,r.id,c.id,'analysis',g.id,g.revision,r.occurred_at);
  update hi.receipt set session_id=sess.id where (customer_id,channel,scope_id,id)=(k,ch,c.scope_id,r.id);
 exception when no_data_found or too_many_rows then return result;
 when others then raise warning 'Audio session association unavailable (%)',sqlstate;end;
 return result;
end $$;
revoke all on function public.hommio_first_quikr_audio(bigint,text,text,uuid,text,integer,text,text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.hommio_first_quikr_audio(bigint,text,text,uuid,text,integer,text,text,boolean) to service_role;
-- Link only a final browser transcript to the confirmed original, the session at capture, and both uses.
create or replace function public.hommio_first_quikr_final(k bigint,ch text,card_sn text,turn_ref uuid,handle_hash text,words text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r hi.receipt; a hi.utterance_source; u hi.receipt_use; d bytea; j hi.job; run_ref uuid;
 secret text; blocked constant jsonb:='{"state":"unavailable"}'; stamp timestamptz:=statement_timestamp();
begin
 if ch<>'dtc' or nullif(btrim(words),'') is null or length(words)>500 or handle_hash is null or handle_hash !~ '^[0-9a-f]{64}$' then return blocked;end if;
 select rec.* into strict r from hi.receipt rec join hi.subject c on (c.customer_id,c.channel,c.scope_id,c.id,c.epoch)=(k,ch,rec.scope_id,rec.primary_subject,rec.actor_epoch)
 join hi.subject sess on (sess.customer_id,sess.channel,sess.scope_id,sess.id,sess.epoch,sess.kind)=(k,ch,rec.scope_id,rec.session_id,c.epoch,'session')
 where (rec.customer_id,rec.channel,rec.environment,rec.source_kind,rec.origin_action_ref,c.sn,c.kind)=(k,ch,'live','quikr_pilot_original',turn_ref::text,card_sn,'card')
 and hi.p0a_store_on(k,rec.scope_id,'live') and c.revoked_at is null and (c.expires_at is null or c.expires_at>stamp)
 and sess.opaque_ref=extensions.digest('quikr/'||c.id||'/'||c.epoch||'/'||handle_hash,'sha256') and sess.revoked_at is null and sess.expires_at>stamp and rec.expires_at>stamp
 and exists(select from public.hommio_card_context(card_sn) x where (x.customer_id,x.channel)=(k,ch))
 and exists(select from hi.route rt where (rt.customer_id,rt.channel,rt.scope_id,rt.sn,rt.slot)=(k,ch,rec.scope_id,c.sn,'quikr.turn')
  and rt.starts_at<=rec.occurred_at and (rt.ends_at is null or rt.ends_at>stamp))
 for update of rec;
 select * into strict a from hi.utterance_source where (customer_id,channel,scope_id,receipt_id,kind,state)=(k,ch,r.scope_id,r.id,'audio','ready')
 and expires_at>stamp and verified_at is not null;
 select * into strict u from hi.receipt_use where (customer_id,channel,scope_id,receipt_id,source_subject_id,purpose)=(k,ch,r.scope_id,r.id,r.primary_subject,'analysis');
 if not exists(select from hi.continuous_source_permission(k,ch,r.scope_id,r.primary_subject,'analysis',u.permission_id,r.occurred_at,'p0a-quikr-analysis-v1'))
 or not exists(select from hi.continuous_source_permission(k,ch,r.scope_id,r.primary_subject,'archive',r.permission_id,r.occurred_at,'p0a-quikr-archive-v1'))
 or exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id)=(k,ch,r.scope_id) and t.cut_at<=stamp and t.purpose in ('archive','analysis')
  and t.target_digest in (extensions.digest(r.id::text,'sha256'),extensions.digest(a.id::text,'sha256'),extensions.digest(r.session_id::text,'sha256'))) then return blocked;end if;
 d:=extensions.digest(convert_to(words,'UTF8'),'sha256');
 select * into j from hi.job where (customer_id,channel,scope_id,job_type,dedupe_key,processor_version,input_rev)=(k,ch,r.scope_id,'browser_final',r.id::text,'1',1);
 if found then
  if not exists(select from hi.run v where (v.customer_id,v.channel,v.scope_id,v.job_id,v.output_digest)=(k,ch,r.scope_id,j.id,d)) then return '{"state":"conflict"}';end if;
 else
  select decrypted_secret into strict secret from vault.decrypted_secrets where name='p0a-quikr-'||r.scope_id||'-v1';
  insert into hi.job(customer_id,channel,scope_id,receipt_id,job_type,dedupe_key,processor_version,input_rev,epoch,priority,status,attempts,expires_at)
  values(k,ch,r.scope_id,r.id,'browser_final',r.id::text,'1',1,r.actor_epoch,0,'done',1,least(r.expires_at,a.expires_at)) returning * into j;
  insert into hi.run(customer_id,channel,scope_id,job_id,attempt,processor,version,as_of,started_at,finished_at,usage_count,input_manifest_digest,output_digest)
  values(k,ch,r.scope_id,j.id,1,'browser_final','1',r.occurred_at,stamp,stamp,'{"turns":1}',a.digest,d) returning id into run_ref;
  insert into hi.utterance_transcript(customer_id,channel,scope_id,source_id,receipt_id,processing_use_id,processing_purpose,run_id,revision,transcript_ciphertext,available_at)
  values(k,ch,r.scope_id,a.id,r.id,u.id,'analysis',run_ref,1,extensions.pgp_sym_encrypt(words,secret),stamp);
 end if;
 if not hi.queue_first_quikr_need(r,least(r.expires_at,a.expires_at),words) then return '{"state":"ready","analysisState":"not_queued"}';end if;
 return '{"state":"ready"}';
exception when no_data_found or too_many_rows then return blocked;
end $$;
revoke all on function public.hommio_first_quikr_final(bigint,text,text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.hommio_first_quikr_final(bigint,text,text,uuid,text,text) to service_role;
notify pgrst,'reload schema';
commit;
