-- Local engineering pilot. Two separate RPC transactions: archive then apply.
begin;
create or replace function public.hommio_manual_list_submit(p_customer bigint,p_sn text,p_session text,p_step text,
 p_op uuid,p_raw text,p_request jsonb) returns jsonb language plpgsql security definer set search_path='' set lock_timeout='900ms' as $$
declare
 scope hi.scope; card hi.subject; sess hi.subject; svc hi.permission; archive hi.permission; analysis hi.permission;
 route hi.route; r hi.receipt; orig hi.utterance_source; use_id uuid; definition uuid;
 frozen bytea; key_name text; secret text; result text; now_at timestamptz:=clock_timestamp();
 expected jsonb; changes jsonb; change jsonb; target uuid; normalized text; snapshot jsonb; child uuid; parent jsonb;
 current_item public.hommio_list_item; updated public.hommio_list_item; seq bigint; count_changes integer;
 mode text; reply jsonb; captured boolean:=false;
 unavailable constant jsonb:='{"state":"unavailable"}';
begin
 if p_session is null or p_session !~ '^[0-9a-f]{64}$' or p_step not in ('open','resume','archive','apply','status','batch','batch_status') then return unavailable; end if;
 perform 1 from public.hommio_card where customer_id=p_customer and sn=p_sn for update;
 if not found then return unavailable; end if;
 begin
  select sc.* into strict scope from hi.scope sc where sc.customer_id=p_customer and sc.channel='dtc' and sc.state='active'
   and sc.scope_kind='store' and exists(select from hi.route rt where rt.customer_id=p_customer and rt.channel='dtc'
     and rt.scope_id=sc.scope_id and rt.sn=p_sn and rt.slot='shopping.manual' and rt.starts_at<=now_at and (rt.ends_at is null or rt.ends_at>now_at));
 exception when no_data_found or too_many_rows then return unavailable; end;
 select rt.* into strict route from hi.route rt where (rt.customer_id,rt.channel,rt.scope_id,rt.sn,rt.slot)=(p_customer,'dtc',scope.scope_id,p_sn,'shopping.manual')
  and rt.starts_at<=now_at and (rt.ends_at is null or rt.ends_at>now_at) order by rt.version desc limit 1;
 select s.* into card from hi.subject s where s.customer_id=p_customer and s.channel='dtc' and s.scope_id=scope.scope_id and s.sn=p_sn and s.kind='card'
  and s.started_at<=now_at and s.revoked_at is null and (s.expires_at is null or s.expires_at>now_at) for share;
 select grant_row.* into svc from hi.commerce_permission_at(p_customer,scope.scope_id,card.id,'service','local-list-service-v1',now_at) allowed
   join hi.permission grant_row on (grant_row.customer_id,grant_row.channel,grant_row.scope_id,grant_row.id)=
   (allowed.customer_id,allowed.channel,allowed.scope_id,allowed.id) for share of grant_row;
 if svc.id is null or svc.state<>'allow' or svc.revoked_at is not null or svc.expires_at<=now_at then return unavailable; end if;
 if p_step='open' then
  insert into hi.subject(customer_id,channel,scope_id,kind,sn,opaque_ref,key_version,epoch,started_at,expires_at)
   values(p_customer,'dtc',scope.scope_id,'session',p_sn,decode(p_session,'hex'),1,card.epoch,now_at,now_at+interval '1 day') on conflict do nothing;
 end if;
 select s.* into sess from hi.subject s where (s.customer_id,s.channel,s.scope_id,s.kind,s.sn,s.key_version,s.opaque_ref)=
  (p_customer,'dtc',scope.scope_id,'session',p_sn,1,decode(p_session,'hex')) and s.revoked_at is null and s.epoch=card.epoch and s.expires_at>now_at for share;
 if sess.id is null then return unavailable; end if;
 if p_step in ('open','resume') then
  return jsonb_build_object('state','enabled','captureVersion',case when to_regprocedure('hi.apply_list_batch(hi.subject,hi.subject,hi.permission,hi.route,uuid,jsonb,boolean)') is null then 1 else 2 end);
 end if;
 if p_step in ('batch','batch_status') then
  return hi.apply_list_batch(card,sess,svc,route,p_op,p_request,p_step='batch_status');
 end if;
 if p_op is null then return unavailable; end if;
 select rr.* into r from hi.receipt rr where (rr.customer_id,rr.channel,rr.scope_id,rr.environment,rr.source_kind,rr.source_key,rr.source_revision)=
  (p_customer,'dtc',scope.scope_id,'demo','list_manual_submit',card.id::text||'/'||p_op,1) for update;
 if r.id is not null and (r.session_id is distinct from sess.id or r.actor_epoch<>card.epoch or r.expires_at<=now_at or exists(
  select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id)=(p_customer,'dtc',scope.scope_id)
    and t.purpose in ('archive','service') and t.target_digest=extensions.digest(r.id::text,'sha256') and t.cut_at<=now_at)) then return unavailable; end if;
 if p_step='status' and r.id is null then return unavailable; end if;
 if p_step<>'status' then
  if p_raw is null or length(p_raw) not between 1 and 160 or btrim(p_raw)='' or jsonb_typeof(p_request)<>'object'
    or jsonb_typeof(p_request->'expected') is distinct from 'object' or jsonb_typeof(p_request->'changes') is distinct from 'array'
    or (p_request->>'intent') not in ('add','rename') or p_request->>'target' is null then return unavailable; end if;
  frozen:=extensions.digest(convert_to(jsonb_build_array(1,p_op,p_raw,p_request)::text,'UTF8'),'sha256');
  if r.id is not null and frozen<>r.digest then return '{"state":"key_conflict"}'; end if;
  if r.id is null then
   if exists(select from hi.receipt rr where (rr.customer_id,rr.channel,rr.scope_id,rr.environment,rr.source_kind,rr.source_key,rr.source_revision)=
    (p_customer,'dtc',scope.scope_id,'demo','list_batch',card.id::text||'/'||p_op,1)) then return unavailable; end if;
   if exists(select from public.hommio_list_operation where customer_id=p_customer and sn=p_sn and operation_id=p_op) then return unavailable; end if;
   insert into hi.receipt(customer_id,channel,scope_id,source_kind,source_key,source_revision,occurred_at,received_at,schema_version,environment,
     digest,primary_subject,session_id,actor_epoch,purpose,permission_id,expires_at,producer_kind,origin_action_ref,origin_system)
    values(p_customer,'dtc',scope.scope_id,'list_manual_submit',card.id::text||'/'||p_op,1,now_at,now_at,1,'demo',frozen,
     card.id,sess.id,card.epoch,'service',svc.id,now_at+interval '12 months','consumer',p_op::text,'hommio') returning * into r;
   insert into hi.receipt_use(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
    values(p_customer,'dtc',scope.scope_id,r.id,card.id,'service',svc.id,svc.revision,now_at);
  end if;
 end if;
 if p_step='archive' then
  select p.* into archive from hi.permission p where p.customer_id=p_customer and p.channel='dtc' and p.scope_id=scope.scope_id and p.subject_id=card.id
   and p.purpose='archive' and p.effective_at<=now_at and p.available_at<=now_at order by revision desc limit 1 for share;
  if archive.id is null or archive.policy_version<>'local-original-demo-v2' or archive.state<>'allow' or archive.revoked_at is not null or archive.expires_at<=now_at
   then return '{"state":"received","archive":"unavailable"}'; end if;
  select * into orig from hi.utterance_source where customer_id=p_customer and channel='dtc' and scope_id=scope.scope_id and receipt_id=r.id and slot='item_text' and kind='text';
  if orig.id is null then
   key_name:='quikr-demo-'||p_customer||'-v1';
   select decrypted_secret into strict secret from vault.decrypted_secrets where name=key_name;
   insert into hi.receipt_use(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
    values(p_customer,'dtc',scope.scope_id,r.id,card.id,'archive',archive.id,archive.revision,now_at) returning id into use_id;
   insert into hi.utterance_source(customer_id,channel,scope_id,receipt_id,archive_use_id,slot,kind,state,captured_at,expires_at,policy_version,key_version,
     byte_count,digest,verified_at,text_ciphertext)
    values(p_customer,'dtc',scope.scope_id,r.id,use_id,'item_text','text','ready',r.received_at,r.expires_at,archive.policy_version,key_name,
      octet_length(p_raw),extensions.digest(convert_to(p_raw,'UTF8'),'sha256'),now_at,extensions.pgp_sym_encrypt(p_raw,secret)) returning * into orig;
  end if;
  return jsonb_build_object('state','received','archive',orig.state,'receipt',r.id);
 end if;
 select f.properties into reply from hi.fact f where (f.customer_id,f.channel,f.scope_id,f.receipt_id,f.received_at)=
   (p_customer,'dtc',scope.scope_id,r.id,r.received_at) and f.event_name='list_submission_result';
 if found then return reply; end if;
 select request into parent from public.hommio_list_operation where customer_id=p_customer and sn=p_sn and operation_id=p_op;
 if found then
  if coalesce(parent#>>'{proof,receipt}',parent#>>'{manual_v1,receipt}') is distinct from r.id::text or jsonb_typeof(coalesce(parent#>'{proof,outcome}',parent#>'{manual_v1,outcome}')) is distinct from 'object'
    then return unavailable; end if;
  return coalesce(parent#>'{proof,outcome}',parent#>'{manual_v1,outcome}');
 end if;
 if p_step='status' then return '{"state":"pending"}'; end if;
 select id into strict definition from hi.definition where customer_id=p_customer and channel='dtc' and scope_id=scope.scope_id and domain='event'
  and namespace='shopping' and code='list_submission_result' and version=1 and retired_at is null;
 expected:=p_request->'expected';changes:=p_request->'changes';target:=(p_request->>'target')::uuid;count_changes:=jsonb_array_length(changes);
 select coalesce(jsonb_object_agg(id,revision),'{}') into snapshot from public.hommio_list_item where customer_id=p_customer and sn=p_sn;
 select * into current_item from public.hommio_list_item where customer_id=p_customer and sn=p_sn and id=target;
 if snapshot<>expected then result:='conflict';
 elsif count_changes=0 then
  normalized:=lower(regexp_replace(btrim(p_raw),'[[:space:]]+',' ','g'));
  if current_item.id is not null and (not current_item.purchased or p_request->>'intent'='rename')
    and lower(regexp_replace(btrim(current_item.label),'[[:space:]]+',' ','g'))=normalized then result:='unchanged';
  else result:='unverified_match'; end if;
 elsif count_changes=1 then
  change:=changes->0;mode:=change->>'action';
  if mode is null or mode not in ('add','edit') or (change->>'id')::uuid is distinct from target
    or btrim(change->>'label') is distinct from btrim(p_raw) then return unavailable; end if;
  if (mode='add' and current_item.id is not null) or (mode='edit' and (current_item.id is null or current_item.revision is distinct from (change->>'revision')::int)) then result:='conflict';
  elsif (p_request->>'intent'='rename' and (mode<>'edit' or (change->>'purchased')::boolean is distinct from current_item.purchased))
    or (p_request->>'intent'='add' and mode='edit' and (not current_item.purchased or (change->>'purchased')::boolean is distinct from false))
    then return unavailable;
  else
   child:=gen_random_uuid();
   perform public.hommio_edit_list(p_customer,p_sn,child,target,mode,change->>'label',(change->>'purchased')::boolean,(change->>'revision')::integer);
   update public.hommio_list_item set kitchen=change->'kitchen' where customer_id=p_customer and sn=p_sn and id=target returning * into strict updated;
   insert into public.hommio_list_operation(customer_id,sn,operation_id,request) values(p_customer,p_sn,p_op,jsonb_build_object('expected',expected,'changes',changes,
     'proof',jsonb_build_object('protocol','manual-v2','scope_id',scope.scope_id,'channel','dtc','environment','demo',
      'receipt',r.id,'submission_id',p_op,'owner',sess.id,'fingerprint_version','v1-hmac-sha256',
      'digest',encode(extensions.hmac(frozen,sess.opaque_ref,'sha256'),'hex'),'children',jsonb_build_array(
        jsonb_build_object('operation_id',child,'item_id',target,'action',mode,'ordinal',0)))));
   result:='applied';
  end if;
 else return unavailable; end if;
 if result='applied' then
  begin
   select grant_row.* into analysis from hi.commerce_permission_at(p_customer,scope.scope_id,card.id,'analysis','local-list-analysis-v1',now_at) allowed
   join hi.permission grant_row on (grant_row.customer_id,grant_row.channel,grant_row.scope_id,grant_row.id)=
   (allowed.customer_id,allowed.channel,allowed.scope_id,allowed.id) for share of grant_row;
   if analysis.id is not null and analysis.state='allow' and analysis.revoked_at is null and analysis.expires_at>now_at then
    insert into hi.receipt_use(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
     values(p_customer,'dtc',scope.scope_id,r.id,card.id,'analysis',analysis.id,analysis.revision,now_at) returning id into use_id;
    seq:=hi.list_sequence_head(card)+1;
    insert into hi.list_delta(customer_id,channel,scope_id,receipt_id,sn,operation_id,batch_id,item_id,row_revision,card_sequence,action,
      before_open,after_open,before_digest,after_digest,after_label_key_v1,child_ordinal,card_subject,route_id,receipt_kind,permission_id,receipt_use_id)
     values(p_customer,'dtc',scope.scope_id,r.id,p_sn,child,p_op,target,updated.revision,seq,mode,not current_item.purchased,not updated.purchased,
       extensions.digest(current_item.label,'sha256'),extensions.digest(updated.label,'sha256'),extensions.digest(hi.list_label_key(updated.label),'sha256'),0,card.id,route.id,'list_manual_submit',analysis.id,use_id);
    insert into hi.job(customer_id,channel,scope_id,receipt_id,job_type,dedupe_key,processor_version,input_rev,epoch,priority,status,expires_at)
     values(p_customer,'dtc',scope.scope_id,r.id,'shopping_list_features',card.id::text,'1',seq,card.epoch,0,'queued',least(r.expires_at,analysis.expires_at));
    set constraints hi.list_delta_customer_id_sn_batch_id_fkey,hi.list_delta_customer_id_sn_operation_id_fkey immediate;
    set constraints hi.list_delta_customer_id_sn_batch_id_fkey,hi.list_delta_customer_id_sn_operation_id_fkey deferred;
    captured:=true;
   end if;
  exception when integrity_constraint_violation or undefined_table or insufficient_privilege or lock_not_available then
    captured:=false;
  end;
 end if;
 reply:=jsonb_build_object('state',result,'result',result,'receipt',r.id,'captured',captured);
 if result='applied' then
   update public.hommio_list_operation set request=jsonb_set(request,'{proof,outcome}',reply)
     where customer_id=p_customer and sn=p_sn and operation_id=p_op;
 end if;
 begin
 insert into hi.fact(customer_id,channel,scope_id,receipt_id,received_at,event_name,definition_id,source_code,properties,validity,action_id)
  values(p_customer,'dtc',scope.scope_id,r.id,r.received_at,'list_submission_result',definition,'registered_card',reply,
    case when result in ('applied','unchanged') then 'eligible' else 'unknown' end,p_op);
 exception when check_violation then
  -- A missing event partition cannot undo a proven original list mutation.
  -- For a non-mutating result the fact is the only authoritative terminal record.
  if result<>'applied' then raise; end if;
 end;
 return reply;
end $$;
revoke all on function public.hommio_manual_list_submit(bigint,text,text,text,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_manual_list_submit(bigint,text,text,text,uuid,text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
