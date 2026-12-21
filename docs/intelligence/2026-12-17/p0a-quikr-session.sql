-- Isolated text-turn collection. The caller hashes a fresh opaque conversation handle
-- together with the current account context. No handle or account ID is returned from SQL.
begin;
create or replace function public.hommio_quikr_conversation(k bigint,ch text,card_sn text,handle_hash text,step text,turn_id uuid,words text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 card hi.subject; sess hi.subject; route hi.route; grant_row hi.permission; archive hi.permission; receipt hi.receipt;
 result jsonb; at_time timestamptz:=clock_timestamp(); lookup bytea; msg_digest bytea;
 unavailable constant jsonb:='{"state":"unavailable"}';
begin
 if ch is distinct from 'dtc' or handle_hash is null or handle_hash !~ '^[0-9a-f]{64}$'
 or step is null or step not in ('open','close','text') then return unavailable;end if;
 if step='text' and (turn_id is null or words is null or btrim(words)='' or length(words)>500) then return unavailable;end if;
 select rt.* into strict route from hi.route rt join hi.scope sc using(customer_id,channel,scope_id)
 where (rt.customer_id,rt.channel,rt.sn,rt.slot,sc.scope_kind,sc.state)=(k,ch,card_sn,'quikr.turn','store','active')
 and rt.starts_at<=at_time and (rt.ends_at is null or rt.ends_at>at_time) for share of rt,sc;
 select * into strict card from hi.subject where (customer_id,channel,scope_id,sn,kind)=(k,ch,route.scope_id,card_sn,'card')
 and started_at<=at_time and revoked_at is null and (expires_at is null or expires_at>at_time) for share;
 lookup:=extensions.digest('quikr/'||card.id||'/'||card.epoch||'/'||handle_hash,'sha256');
 if step='open' then
  select * into grant_row from hi.commerce_permission_at(k,card.scope_id,card.id,'analysis','local-quikr-analysis-v1',at_time);
  if grant_row.id is null then return unavailable;end if;
  insert into hi.subject(customer_id,channel,scope_id,kind,sn,opaque_ref,key_version,epoch,started_at,expires_at)
  values(k,ch,card.scope_id,'session',card_sn,lookup,1,card.epoch,at_time,least(at_time+interval '24 hours',card.expires_at,grant_row.expires_at,route.ends_at))
  on conflict(customer_id,channel,scope_id,kind,key_version,opaque_ref) do nothing;
 end if;
 select * into sess from hi.subject where (customer_id,channel,scope_id,kind,key_version,opaque_ref,sn,epoch)=
 (k,ch,card.scope_id,'session',1,lookup,card_sn,card.epoch) for update;
 at_time:=clock_timestamp();
 if sess.id is null or sess.revoked_at is not null or sess.expires_at<=at_time or sess.started_at<route.starts_at then return '{"state":"closed"}';end if;
 if step='close' then
  update hi.subject set expires_at=least(expires_at,at_time) where (customer_id,channel,scope_id,id)=(k,ch,card.scope_id,sess.id);
  return '{"state":"closed"}';
 end if;
 if exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(k,ch,card.scope_id,'analysis')
  and t.cut_at<=statement_timestamp() and t.target_digest=extensions.digest(sess.id::text,'sha256')) then return '{"state":"closed"}';end if;

 -- Validate the grant at conversation start through now. A stopped source cannot
 -- resume an older conversation when re-enabled.
 if not exists(select from hi.commerce_permission_at(k,card.scope_id,card.id,'analysis','local-quikr-analysis-v1',sess.started_at)) then return '{"state":"closed"}';end if;
 if step='open' then return '{"state":"open"}';end if;
 select p.* into grant_row from hi.commerce_permission_at(k,card.scope_id,card.id,'analysis','local-quikr-analysis-v1',at_time) a
 join hi.permission p on (p.customer_id,p.channel,p.scope_id,p.id)=(k,ch,card.scope_id,a.id) for share of p;
 if grant_row.id is null then return '{"state":"closed"}';end if;
 msg_digest:=extensions.digest(convert_to(words,'UTF8'),'sha256');
 perform pg_advisory_xact_lock(hashtextextended(card.id::text||turn_id::text,3711));
 select * into receipt from hi.receipt where (customer_id,channel,scope_id,environment,source_kind,source_key,source_revision)=
 (k,ch,card.scope_id,'demo','quikr_original',card.id::text||'/'||turn_id,1) for update;
 if receipt.id is not null then
  if receipt.session_id is distinct from sess.id or receipt.digest<>msg_digest then return '{"state":"conflict"}';end if;
  if receipt.expires_at<=at_time or not exists(select from hi.receipt_use u cross join lateral
    hi.continuous_source_permission(k,ch,card.scope_id,card.id,'analysis',u.permission_id,receipt.occurred_at,'local-quikr-analysis-v1') g
    where (u.customer_id,u.channel,u.scope_id,u.receipt_id,u.source_subject_id,u.purpose)=(k,ch,card.scope_id,receipt.id,card.id,'analysis'))
   or exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(k,ch,card.scope_id,'analysis')
   and t.cut_at<=at_time and t.target_digest=extensions.digest(receipt.id::text,'sha256')) then return unavailable;end if;
  -- An acknowledgement never adds a later purpose to a historic receipt.
  result:=jsonb_build_object('state',case when exists(select from hi.utterance_source a join hi.permission p
   on (p.customer_id,p.channel,p.scope_id,p.id)=(k,ch,card.scope_id,receipt.permission_id)
   where (a.customer_id,a.channel,a.scope_id,a.receipt_id,a.kind,a.state)=(k,ch,card.scope_id,receipt.id,'text','ready')
   and a.expires_at>at_time and p.revoked_at is null and p.expires_at>at_time
   and exists(select from hi.commerce_permission_at(k,card.scope_id,card.id,'archive',p.policy_version,receipt.occurred_at))
   and not exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(k,ch,card.scope_id,'archive') and t.cut_at<=at_time and t.target_digest=extensions.digest(receipt.id::text,'sha256')))
   then 'ready' else 'observed' end,'receiptId',receipt.id);
  if not hi.queue_quikr_need(receipt,least(grant_row.expires_at,receipt.expires_at),null) then result:=result||'{"analysisState":"not_queued"}';end if;
  return result;
 end if;
 select * into archive from hi.permission p where (p.customer_id,p.channel,p.scope_id,p.subject_id,p.purpose)=(k,ch,card.scope_id,card.id,'archive')
 and greatest(p.effective_at,p.available_at)<=at_time order by p.revision desc limit 1 for share;
 if archive.policy_version in ('local-original-demo-v2','local-quikr-demo-v1') and exists(
  select from hi.commerce_permission_at(k,card.scope_id,card.id,'archive',archive.policy_version,at_time)) then
  result:=public.hommio_quikr_original(k,ch,card_sn,turn_id,'text',words,null,null,null,false);
  if result->>'state' is distinct from 'ready' then return result-'objectKey'-'sourceId';end if;
  update hi.receipt set session_id=sess.id where (customer_id,channel,scope_id,id)=(k,ch,card.scope_id,(result->>'receiptId')::uuid) returning * into strict receipt;
 else
  insert into hi.receipt(customer_id,channel,scope_id,source_kind,source_key,source_revision,occurred_at,received_at,schema_version,environment,digest,primary_subject,session_id,actor_epoch,purpose,permission_id,expires_at,producer_kind,origin_action_ref,origin_system)
  values(k,ch,card.scope_id,'quikr_original',card.id::text||'/'||turn_id,1,at_time,at_time,1,'demo',msg_digest,card.id,sess.id,card.epoch,'analysis',grant_row.id,grant_row.expires_at,'consumer',turn_id::text,'hommio') returning * into receipt;
  result:='{"state":"observed"}';
 end if;
 insert into hi.receipt_use(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
 values(k,ch,card.scope_id,receipt.id,card.id,'analysis',grant_row.id,grant_row.revision,at_time);
 -- The consumer reply runs independently. Persist only the bounded structured signal
 -- for asynchronous publication, even when raw text retention has no grant.
 result:=jsonb_build_object('state',result->>'state','receiptId',receipt.id);
 if not hi.queue_quikr_need(receipt,least(grant_row.expires_at,receipt.expires_at),words) then
  result:=result||'{"analysisState":"not_queued"}';
 end if;
 return result;
exception when no_data_found or too_many_rows then return unavailable;
end $$;
revoke all on function public.hommio_quikr_conversation(bigint,text,text,text,text,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.hommio_quikr_conversation(bigint,text,text,text,text,uuid,text) to service_role;
notify pgrst,'reload schema';
commit;
