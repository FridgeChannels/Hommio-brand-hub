-- Isolated demo capability. No production grant, backfill, or historical reconstruction.
begin;
create or replace function hi.quikr_original_checked(
 p_customer bigint,p_channel text,p_sn text,p_turn uuid,p_kind text,p_text text,
 p_sha text,p_size integer,p_mime text,p_confirm boolean,p_handle_hash text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 subj hi.subject; perm hi.permission; r hi.receipt; src hi.utterance_source;
 d bytea; bytes integer; use_id uuid; now_at timestamptz:=clock_timestamp();
 unavailable constant jsonb:='{"state":"unavailable"}';
 key_name text:='quikr-demo-'||p_customer||'-v1'; secret text; obj_version text;
begin
 begin
   select s.* into strict subj from hi.subject s join hi.scope sc using(customer_id,channel,scope_id)
   where s.customer_id=p_customer and s.channel=p_channel and s.kind='card' and s.sn=p_sn
     and s.revoked_at is null and s.started_at<=now_at and (s.expires_at is null or s.expires_at>now_at)
     and sc.scope_kind='store' and sc.state='active' for share of s,sc;
 exception when no_data_found or too_many_rows then return unavailable;
 end;
 select p.* into perm from hi.permission p where (p.customer_id,p.channel,p.scope_id,p.subject_id)=
   (p_customer,p_channel,subj.scope_id,subj.id) and p.purpose='archive' and p.effective_at<=now_at and p.available_at<=now_at
   order by p.revision desc limit 1 for share;
 if perm.id is null or perm.policy_version not in ('local-quikr-demo-v1','local-original-demo-v2') or perm.state<>'allow'
   or perm.revoked_at is not null or perm.expires_at<=now_at then return unavailable; end if;
 if not exists(select from hi.commerce_permission_at(p_customer,subj.scope_id,subj.id,'archive',perm.policy_version,now_at)) then return unavailable;end if;
 if p_kind='capability' then return jsonb_build_object('state','enabled'); end if;
 if p_turn is null or p_confirm is null then return unavailable; end if;
 if p_kind='text' and p_text is not null and length(p_text) between 1 and 500 then
   d:=extensions.digest(convert_to(p_text,'UTF8'),'sha256'); bytes:=octet_length(p_text);
 elsif p_kind='audio' and p_size between 1 and 1048576 and p_sha ~ '^[a-f0-9]{64}$' and p_mime in ('audio/webm','audio/mp4','audio/ogg') then
   d:=decode(p_sha,'hex'); bytes:=p_size;
 else return unavailable; end if;
 perform pg_advisory_xact_lock(hashtextextended(subj.id::text||p_turn::text,3711));
 insert into hi.receipt(customer_id,channel,scope_id,source_kind,source_key,source_revision,occurred_at,received_at,
 schema_version,environment,digest,primary_subject,actor_epoch,purpose,permission_id,expires_at,producer_kind,origin_action_ref,origin_system)
 values(p_customer,p_channel,subj.scope_id,'quikr_original',subj.id::text||'/'||p_turn,1,now_at,now_at,1,'demo',d,
 subj.id,subj.epoch,'archive',perm.id,now_at+interval '12 months','consumer',p_turn::text,'hommio')
 on conflict(customer_id,channel,scope_id,environment,source_kind,source_key,source_revision) do nothing returning * into r;
 if r.id is not null then
   insert into hi.receipt_use(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
   values(p_customer,p_channel,subj.scope_id,r.id,subj.id,'archive',perm.id,perm.revision,now_at) returning id into use_id;
   if p_kind='text' then
     select decrypted_secret into strict secret from vault.decrypted_secrets where name=key_name;
   end if;
   insert into hi.utterance_source(customer_id,channel,scope_id,receipt_id,archive_use_id,slot,kind,state,captured_at,expires_at,
     policy_version,key_version,byte_count,digest,verified_at,text_ciphertext,object_key,mime_type)
   values(p_customer,p_channel,subj.scope_id,r.id,use_id,'question',p_kind,case when p_kind='text' then 'ready' else 'pending' end,
     now_at,r.expires_at,perm.policy_version,case when p_kind='text' then key_name else 'private-storage-v1' end,bytes,d,
     case when p_kind='text' then now_at end,case when p_kind='text' then extensions.pgp_sym_encrypt(p_text,secret) end,
     case when p_kind='audio' then p_customer||'/'||subj.scope_id||'/'||r.id end,p_mime) returning * into src;
 else
   select * into strict r from hi.receipt where (customer_id,channel,scope_id,environment,source_kind,source_key,source_revision)=
    (p_customer,p_channel,subj.scope_id,'demo','quikr_original',subj.id::text||'/'||p_turn,1) for update;
   if r.session_id is not null and (p_kind<>'audio' or p_handle_hash is null or not exists(
    select from hi.subject session where (session.customer_id,session.channel,session.scope_id,session.id,session.kind,session.epoch)=
    (p_customer,p_channel,subj.scope_id,r.session_id,'session',subj.epoch) and session.opaque_ref=
    extensions.digest('quikr/'||subj.id||'/'||subj.epoch||'/'||p_handle_hash,'sha256'))) then return unavailable;end if;
   select * into strict src from hi.utterance_source where receipt_id=r.id and customer_id=p_customer and channel=p_channel and scope_id=subj.scope_id;
   if src.state='deleted' or src.expires_at<=now_at or r.permission_id<>perm.id or r.actor_epoch<>subj.epoch or exists(
     select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id)=(p_customer,p_channel,subj.scope_id)
       and t.purpose='archive' and t.cut_at<=now_at and t.target_digest=extensions.digest(r.id::text,'sha256')) then return unavailable; end if;
   if src.kind<>p_kind or src.digest<>d or src.byte_count<>bytes or src.mime_type is distinct from p_mime then
     return jsonb_build_object('state','conflict'); end if;
 end if;
 if src.kind='audio' and p_confirm and src.state='pending' then
   select o.version into obj_version from storage.objects o join storage.buckets b on b.id=o.bucket_id
    where b.id='quikr-originals-local' and not b.public and o.name=src.object_key and (o.metadata->>'size')::bigint=bytes;
   if obj_version is not null then
     update hi.utterance_source set state='ready',verified_at=clock_timestamp(),object_version=obj_version
       where customer_id=p_customer and channel=p_channel and scope_id=subj.scope_id and id=src.id returning * into src;
   end if;
 end if;
 if src.kind='audio' and src.state='ready' then
   insert into public.hommio_event(id,customer_id,channel,sn,name,occurred_at,properties)
    values(r.id,p_customer,p_channel,p_sn,'quikr_voice_submitted',r.occurred_at,
       jsonb_build_object('source','registered_card','environment','demo','turn_id',p_turn,'input','voice','transcription_state','unavailable'))
    on conflict(id) do nothing;
 end if;
 return jsonb_strip_nulls(jsonb_build_object('state',src.state,'sourceId',src.id,'receiptId',r.id,'objectKey',src.object_key));
end $$;
revoke all on function hi.quikr_original_checked(bigint,text,text,uuid,text,text,text,integer,text,boolean,text) from public,anon,authenticated,service_role;
create or replace function public.hommio_quikr_original(
 p_customer bigint,p_channel text,p_sn text,p_turn uuid,p_kind text,p_text text,
 p_sha text,p_size integer,p_mime text,p_confirm boolean)
returns jsonb language sql security definer set search_path='' as $$
 select hi.quikr_original_checked(p_customer,p_channel,p_sn,p_turn,p_kind,p_text,p_sha,p_size,p_mime,p_confirm,null);
$$;
revoke all on function public.hommio_quikr_original(bigint,text,text,uuid,text,text,text,integer,text,boolean) from public,anon,authenticated;
grant execute on function public.hommio_quikr_original(bigint,text,text,uuid,text,text,text,integer,text,boolean) to service_role;
notify pgrst,'reload schema';
commit;
