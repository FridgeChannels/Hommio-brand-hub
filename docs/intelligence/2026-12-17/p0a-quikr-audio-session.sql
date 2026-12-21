-- Called only for a local archive upload carrying an issued conversation handle.
begin;
create or replace function public.hommio_quikr_audio_start(k bigint,ch text,card_sn text,turn_ref uuid,audio_sha text,
 byte_count integer,mime_type text,handle_hash text) returns jsonb language plpgsql security definer set search_path='' as $$
declare c hi.subject; sess hi.subject; r hi.receipt; g hi.permission; result jsonb; prior boolean; lookup bytea;
begin
 begin
  select s.* into strict c from hi.subject s join hi.scope sc using(customer_id,channel,scope_id)
  where (s.customer_id,s.channel,s.kind,s.sn,sc.scope_kind,sc.state)=(k,ch,'card',card_sn,'store','active')
  and s.revoked_at is null and s.started_at<=statement_timestamp() and (s.expires_at is null or s.expires_at>statement_timestamp()) for share of s,sc;
 exception when no_data_found or too_many_rows then return '{"state":"unavailable"}'; end;
 perform pg_advisory_xact_lock(hashtextextended(c.id::text||turn_ref::text,3711));
 select exists(select from hi.receipt where (customer_id,channel,scope_id,environment,source_kind,source_key,source_revision)=
  (k,ch,c.scope_id,'demo','quikr_original',c.id::text||'/'||turn_ref,1)) into prior;
 result:=hi.quikr_original_checked(k,ch,card_sn,turn_ref,'audio',null,audio_sha,byte_count,mime_type,false,handle_hash);
 if prior or result->>'state' is distinct from 'pending' or handle_hash is null or handle_hash !~ '^[0-9a-f]{64}$' then return result;end if;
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
  if not exists(select from hi.commerce_permission_at(k,c.scope_id,c.id,'analysis','local-quikr-analysis-v1',sess.started_at) a
    cross join lateral hi.continuous_source_permission(k,ch,c.scope_id,c.id,'analysis',a.id,sess.started_at,'local-quikr-analysis-v1')) then return result;end if;
  select p.* into strict g from hi.commerce_permission_at(k,c.scope_id,c.id,'analysis','local-quikr-analysis-v1',r.occurred_at) a
   join hi.permission p on (p.customer_id,p.channel,p.scope_id,p.id)=(k,ch,c.scope_id,a.id)
   where p.revoked_at is null and p.expires_at>clock_timestamp() for share of p;
  insert into hi.receipt_use(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
   values(k,ch,c.scope_id,r.id,c.id,'analysis',g.id,g.revision,r.occurred_at);
  update hi.receipt set session_id=sess.id where (customer_id,channel,scope_id,id)=(k,ch,c.scope_id,r.id);
 exception when no_data_found or too_many_rows then return result;
 when others then raise warning 'Audio session association unavailable (%)',sqlstate;end;
 return result;
end $$;
revoke all on function public.hommio_quikr_audio_start(bigint,text,text,uuid,text,integer,text,text) from public,anon,authenticated,service_role;
grant execute on function public.hommio_quikr_audio_start(bigint,text,text,uuid,text,integer,text,text) to service_role;
create or replace function public.hommio_quikr_audio_confirm(k bigint,ch text,card_sn text,turn_ref uuid,audio_sha text,
 byte_count integer,mime_type text,handle_hash text) returns jsonb language sql security definer set search_path='' as $$
 select hi.quikr_original_checked(k,ch,card_sn,turn_ref,'audio',null,audio_sha,byte_count,mime_type,true,handle_hash);
$$;
revoke all on function public.hommio_quikr_audio_confirm(bigint,text,text,uuid,text,integer,text,text) from public,anon,authenticated,service_role;
grant execute on function public.hommio_quikr_audio_confirm(bigint,text,text,uuid,text,integer,text,text) to service_role;
notify pgrst,'reload schema';
commit;
