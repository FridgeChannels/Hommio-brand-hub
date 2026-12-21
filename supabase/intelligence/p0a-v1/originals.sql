-- Private Storage plus the per-store Vault key must be provisioned before enabling the archive purpose.
create or replace function public.hommio_p0a_original(k bigint,sn_ref text,env text,turn_ref uuid,kind_ref text,words text,
 sha text,bytes integer,mime text,confirm_upload boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c hi.subject; permit hi.permission; r hi.receipt; a hi.utterance_source; use_id uuid; key_name text; secret text;
 stamp timestamptz:=statement_timestamp(); blocked jsonb:='{"state":"unavailable"}'; hash bytea; obj_version text;
begin
 if env not in ('demo','live') or not exists(select from public.hommio_card_context(sn_ref) x where (x.customer_id,x.channel)=(k,'dtc')) then return blocked;end if;
 select s.* into strict c from hi.subject s join hi.route rt on (rt.customer_id,rt.channel,rt.scope_id,rt.sn,rt.slot)=(k,'dtc',s.scope_id,sn_ref,'p0a.collect')
 where (s.customer_id,s.channel,s.sn,s.kind)=(k,'dtc',sn_ref,'card') and s.revoked_at is null and greatest(s.started_at,rt.starts_at)<=stamp
 and (rt.ends_at is null or rt.ends_at>stamp) and (s.expires_at is null or s.expires_at>stamp) and hi.p0a_store_on(k,s.scope_id,env);
 select * into strict permit from hi.commerce_permission_at(k,c.scope_id,c.id,'archive','p0a-quikr-archive-v1',stamp);
 key_name:='p0a-quikr-'||c.scope_id||'-v1';
 if not exists(select from storage.buckets b where b.id='hommio-quikr-originals' and not b.public) then return blocked;end if;
 select decrypted_secret into strict secret from vault.decrypted_secrets where name=key_name;
 if kind_ref='capability' then return '{"state":"enabled"}';end if;
 if turn_ref is null then return blocked;end if;
 if kind_ref='text' and words is not null and length(words) between 1 and 500 then
   hash:=extensions.digest(convert_to(words,'UTF8'),'sha256');bytes:=octet_length(words);
 elsif kind_ref='audio' and sha ~ '^[0-9a-f]{64}$' and bytes between 1 and 1048576 and mime in ('audio/webm','audio/mp4','audio/ogg') then
   hash:=decode(sha,'hex');
 else return blocked;end if;
 insert into hi.receipt(customer_id,channel,scope_id,source_kind,source_key,source_revision,occurred_at,received_at,schema_version,environment,digest,primary_subject,
 actor_epoch,purpose,permission_id,expires_at,producer_kind,origin_action_ref,origin_system)
 values(k,'dtc',c.scope_id,'quikr_pilot_original',c.id||'/'||turn_ref,1,stamp,stamp,1,env,hash,c.id,c.epoch,'archive',permit.id,
 least(permit.expires_at,c.expires_at),'consumer',turn_ref::text,'hommio') on conflict do nothing returning * into r;
 if r.id is not null then
 insert into hi.receipt_use(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
 values(k,'dtc',c.scope_id,r.id,c.id,'archive',permit.id,permit.revision,stamp) returning id into use_id;
 insert into hi.utterance_source(customer_id,channel,scope_id,receipt_id,archive_use_id,slot,kind,state,captured_at,expires_at,policy_version,key_version,byte_count,
 digest,verified_at,text_ciphertext,object_key,mime_type)
 values(k,'dtc',c.scope_id,r.id,use_id,'question',kind_ref,case when kind_ref='text' then 'ready' else 'pending' end,stamp,r.expires_at,'p0a-quikr-archive-v1',
 case when kind_ref='text' then key_name else 'private-storage-v1' end,bytes,hash,case when kind_ref='text' then stamp end,
 case when kind_ref='text' then extensions.pgp_sym_encrypt(words,secret) end,case when kind_ref='audio' then env||'/'||k||'/'||c.scope_id||'/'||r.id end,mime)
 returning * into a;
 else
 select * into strict r from hi.receipt where (customer_id,channel,scope_id,source_kind,source_key,source_revision,environment)=(k,'dtc',c.scope_id,'quikr_pilot_original',c.id||'/'||turn_ref,1,env) for update;
 select * into strict a from hi.utterance_source where (customer_id,channel,scope_id,receipt_id)=(k,'dtc',c.scope_id,r.id);
 if a.state='deleted' or a.expires_at<=stamp or r.actor_epoch<>c.epoch or not exists(select from hi.continuous_source_permission(k,'dtc',c.scope_id,c.id,'archive',r.permission_id,r.occurred_at,'p0a-quikr-archive-v1'))
 or exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(k,'dtc',c.scope_id,'archive') and t.cut_at<=stamp and t.target_digest in
 (extensions.digest(r.id::text,'sha256'),extensions.digest(a.id::text,'sha256'))) then return blocked;end if;
 if a.digest<>hash or a.kind<>kind_ref or a.mime_type is distinct from mime or a.byte_count<>bytes then return '{"state":"conflict"}';end if;
 end if;
 if kind_ref='audio' and confirm_upload and a.state='pending' then
 select version into strict obj_version from storage.objects o where o.bucket_id='hommio-quikr-originals' and o.name=a.object_key and (o.metadata->>'size')::bigint=bytes;
 update hi.utterance_source set state='ready',verified_at=stamp,object_version=obj_version where (customer_id,channel,scope_id,id)=(k,'dtc',c.scope_id,a.id) returning * into a;
 end if;
 return jsonb_strip_nulls(jsonb_build_object('state',a.state,'sourceId',a.id,'receiptId',r.id,'objectKey',a.object_key));
exception when no_data_found or too_many_rows then return blocked;
end $$;
revoke all on function public.hommio_p0a_original(bigint,text,text,uuid,text,text,text,integer,text,boolean) from public,anon,authenticated;
grant execute on function public.hommio_p0a_original(bigint,text,text,uuid,text,text,text,integer,text,boolean) to service_role;
