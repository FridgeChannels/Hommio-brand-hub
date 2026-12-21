-- Local worker only. Install with the two writers so live deltas respect reserved sequences.
begin;
create index if not exists list_checkpoint_head on hi.job
 (customer_id,channel,scope_id,(watermark->>'sn'),((watermark->>'through')::bigint) desc)
 where job_type='list_checkpoint' and watermark ? 'through';
create or replace function hi.list_sequence_head(c hi.subject) returns bigint
language sql stable set search_path='' as $$
 select greatest(coalesce((select max(d.card_sequence) from hi.list_delta d where
 (d.customer_id,d.channel,d.scope_id,d.sn)=(c.customer_id,c.channel,c.scope_id,c.sn)),0),
 coalesce((select max((watermark->>'through')::bigint) from hi.job where
 (customer_id,channel,scope_id,watermark->>'sn')=(c.customer_id,c.channel,c.scope_id,c.sn)
 and job_type='list_checkpoint' and watermark ? 'through'),0))
$$;
create or replace function hi.list_checkpoint(p_customer bigint,p_sn text,p_batch uuid,p_step text)
returns jsonb language plpgsql set search_path='' as $$
declare
 c hi.subject; p hi.permission; rt hi.route; j hi.job; w jsonb; manifest jsonb; label_keys jsonb; item jsonb;
 at_time timestamptz; cut bigint; seq bigint; n int; cp uuid; cp_use uuid; rid uuid; uid uuid;
 output jsonb; fingerprint bytea;
begin
 if p_step not in ('prepare','reserve','fill') or p_step is null or p_batch is null then return '{"state":"invalid"}'; end if;
 if p_step='reserve' then
  perform 1 from public.hommio_card where customer_id=p_customer and sn=p_sn for update nowait;
  if not found then return '{"state":"unavailable"}'; end if;
 end if;
 at_time:=clock_timestamp();
 begin
  select s.* into strict c from hi.subject s join hi.scope sc using(customer_id,channel,scope_id)
   where s.customer_id=p_customer and s.channel='dtc' and s.sn=p_sn and s.kind='card' and s.started_at<=at_time
   and s.revoked_at is null and (s.expires_at is null or s.expires_at>at_time) and sc.state='active' and sc.scope_kind='store'
   and exists(select from hi.route r where (r.customer_id,r.channel,r.scope_id,r.sn,r.slot)=(s.customer_id,s.channel,s.scope_id,p_sn,'shopping.manual')
    and r.starts_at<=at_time and (r.ends_at is null or r.ends_at>at_time)) for share of s,sc;
 exception when no_data_found or too_many_rows then return '{"state":"unavailable"}'; end;
 select * into rt from hi.route where (customer_id,channel,scope_id,sn,slot)=(p_customer,c.channel,c.scope_id,p_sn,'shopping.manual')
  and starts_at<=at_time and (ends_at is null or ends_at>at_time) order by version desc limit 1 for share;
 select grant_row.* into p from hi.commerce_permission_at(p_customer,c.scope_id,c.id,'analysis','local-list-analysis-v1',at_time) allowed
   join hi.permission grant_row on (grant_row.customer_id,grant_row.channel,grant_row.scope_id,grant_row.id)=
   (allowed.customer_id,allowed.channel,allowed.scope_id,allowed.id) for share of grant_row;
 if rt.id is null or p.id is null or p.state<>'allow' or p.revoked_at is not null or p.expires_at<=at_time then
  return '{"state":"unavailable"}'; end if;
 if p_step='prepare' then
  insert into hi.job(customer_id,channel,scope_id,id,job_type,dedupe_key,processor_version,input_rev,epoch,priority,status,expires_at)
   values(p_customer,c.channel,c.scope_id,p_batch,'list_checkpoint',c.id::text||'/'||p_batch,'1',1,c.epoch,0,'queued',p.expires_at) on conflict do nothing;
 end if;
 select * into j from hi.job where (customer_id,channel,scope_id,id,job_type,dedupe_key,epoch)=
  (p_customer,c.channel,c.scope_id,p_batch,'list_checkpoint',c.id::text||'/'||p_batch,c.epoch) for update;
 if j.id is null or j.expires_at<=at_time then return '{"state":"unavailable"}'; end if;
 w:=j.watermark;
 if w is not null and (w->>'permission'<>p.id::text or w->>'route'<>rt.id::text) then return '{"state":"unavailable"}'; end if;
 if w->>'state'='complete' or (w->>'state'='reserved' and p_step<>'fill') then return w-'manifest'-'label_keys_v1'; end if;
 if p_step in ('prepare','reserve') then
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'revision',revision,'open',not purchased,
   'digest',encode(extensions.digest(label,'sha256'),'hex')) order by id),'[]'),
   coalesce(jsonb_object_agg(id,encode(extensions.digest(hi.list_label_key(label),'sha256'),'hex')),'{}') into manifest,label_keys
   from public.hommio_list_item where customer_id=p_customer and sn=p_sn;
  if p_step='prepare' then
   w:=jsonb_build_object('state','prepared','card',c.id,'sn',p_sn,'route',rt.id,'permission',p.id,'manifest',manifest);
  elsif w->>'state' is distinct from 'prepared' then return '{"state":"unavailable"}';
  elsif manifest<>w->'manifest' then w:=(w-'manifest')||'{"state":"changed"}'::jsonb;
  else
   n:=jsonb_array_length(manifest); cut:=hi.list_sequence_head(c); fingerprint:=extensions.digest(manifest::text,'sha256');
   insert into hi.receipt(customer_id,channel,scope_id,source_kind,source_key,source_revision,occurred_at,received_at,schema_version,environment,digest,
    primary_subject,actor_epoch,purpose,permission_id,expires_at,producer_kind,origin_system)
   values(p_customer,c.channel,c.scope_id,'list_checkpoint',p_batch::text,1,at_time,at_time,1,'demo',fingerprint,c.id,c.epoch,'analysis',p.id,
    j.expires_at,'business','hommio') returning id into cp;
   insert into hi.receipt_use(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
    values(p_customer,c.channel,c.scope_id,cp,c.id,'analysis',p.id,p.revision,at_time) returning id into cp_use;
   w:=w||jsonb_build_object('state','reserved','label_keys_v1',label_keys,'items',n,'cut',cut,'through',cut+n,'checkpoint',cp,'checkpoint_use',cp_use,
    'captured_at',at_time,'digest',encode(fingerprint,'hex'));
  end if;
  update hi.job set watermark=w,receipt_id=coalesce(cp,receipt_id) where (customer_id,channel,scope_id,id)=(p_customer,c.channel,c.scope_id,j.id);
  return w-'manifest'-'label_keys_v1';
 end if;
 if w->>'state' is distinct from 'reserved' then return '{"state":"unavailable"}'; end if;
 cp:=j.receipt_id; cp_use:=(w->>'checkpoint_use')::uuid; seq:=(w->>'cut')::bigint;
 for item in select value from jsonb_array_elements(w->'manifest') loop
  seq:=seq+1;
  insert into hi.receipt(customer_id,channel,scope_id,source_kind,source_key,source_revision,occurred_at,received_at,schema_version,environment,digest,
   primary_subject,actor_epoch,purpose,permission_id,expires_at,producer_kind,origin_system)
  values(p_customer,c.channel,c.scope_id,'list_baseline',cp::text||'/'||(item->>'id'),1,(w->>'captured_at')::timestamptz,at_time,1,'demo',
   extensions.digest(item::text,'sha256'),c.id,c.epoch,'analysis',p.id,j.expires_at,'business','hommio') returning id into rid;
  insert into hi.receipt_use(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
   values(p_customer,c.channel,c.scope_id,rid,c.id,'analysis',p.id,p.revision,at_time) returning id into uid;
  insert into hi.list_delta(customer_id,channel,scope_id,receipt_id,sn,item_id,row_revision,card_sequence,action,after_open,after_digest,after_label_key_v1,child_ordinal,
   card_subject,route_id,receipt_kind,permission_id,receipt_use_id,checkpoint_id,checkpoint_use_id)
  values(p_customer,c.channel,c.scope_id,rid,p_sn,(item->>'id')::uuid,(item->>'revision')::integer,seq,'baseline',(item->>'open')::boolean,
   decode(item->>'digest','hex'),decode((w->'label_keys_v1')->>(item->>'id'),'hex'),0,c.id,rt.id,'list_baseline',p.id,uid,cp,cp_use);
 end loop;
 if seq<>(w->>'through')::bigint then raise exception 'unexpected checkpoint size'; end if;
 output:=(w-'manifest'-'label_keys_v1')||'{"state":"complete"}'::jsonb;
 insert into hi.run(customer_id,channel,scope_id,job_id,attempt,processor,version,as_of,started_at,finished_at,usage_count,output_digest,watermark)
 values(p_customer,c.channel,c.scope_id,j.id,1,'list_checkpoint','1',(w->>'captured_at')::timestamptz,at_time,clock_timestamp(),
  jsonb_build_object('rows',w->'items'),decode(w->>'digest','hex'),output);
 update hi.job set status='done',attempts=1,watermark=output where (customer_id,channel,scope_id,id)=(p_customer,c.channel,c.scope_id,j.id);
 return output;
exception when lock_not_available then return '{"state":"busy"}';
end $$;
revoke all on function hi.list_sequence_head(hi.subject),hi.list_checkpoint(bigint,text,uuid,text) from public,anon,authenticated,service_role;
commit;
