-- First-store semantic analysis, independent of consumer-facing routing. No demo rows or automatic grants.
begin;
create or replace function hi.quikr_explicit_need(k bigint,ch text,sc uuid,words text) returns jsonb
language plpgsql stable set search_path='' as $$
declare q text:=regexp_replace(lower(btrim(words)),'[.!?]+$','','g');
 m text[]; intent text; target text; ids uuid[]; revisions bigint[]; result jsonb;
 unknown_value constant jsonb:='{"state":"unknown","reason":"no_explicit_match"}';
begin
 q:=regexp_replace(q,'[[:space:]]+',' ','g');
 if q in ('my question is resolved','i figured it out','i no longer need instructions') then
  return '{"intent":"needs_guidance","state":"retracted","reason":"resolved_by_consumer"}';end if;
 if q in ('i no longer want to reorder it','cancel my reorder request','i have finished reordering it') then
  return '{"intent":"ready_to_reorder","state":"retracted","reason":"consumer_ended_request"}';end if;
 if q like 'i want to buy % again' then
  intent:='ready_to_reorder';m:=regexp_match(q,'^i want to buy (.+) again$');
 elsif q like 'i want to reorder %' then
  intent:='ready_to_reorder';m:=regexp_match(q,'^i want to reorder (.+)$');
 else
  m:=regexp_match(q,'^how (?:do|should|can) i (?:use|prepare|brew|mix|cook|make) (.+)$');
  if m is not null then intent:='needs_guidance';end if;
 end if;
 if m is null then return unknown_value;end if;
 target:=regexp_replace(m[1],'^the ','');
 result:=jsonb_build_object('intent',intent,'state','resolved','reason','explicit_request','objectId',null);
 if target in ('it','this','that','this product') then return result;end if;
 select array_agg(a.id order by a.id),array_agg(a.revision order by a.id) into ids,revisions from (
  select o.id,o.revision from hi.object_revision rev join hi.active_catalog_object o on
  (o.customer_id,o.channel,o.scope_id,o.id,o.revision,o.kind)=(k,ch,sc,rev.object_id,rev.revision,'product')
  where (rev.customer_id,rev.channel,rev.scope_id)=(k,ch,sc) and rev.withdrawn_at is null and lower(rev.published_fields->>'title')=target limit 2) a;
 if cardinality(ids)=1 then return result||jsonb_build_object('objectId',ids[1],'objectRevision',revisions[1]);end if;
 if cardinality(ids)>1 then return jsonb_build_object('state','ambiguous','intent',intent,'reason','multiple_approved_products');end if;
 return unknown_value;
end $$;
revoke all on function hi.quikr_explicit_need(bigint,text,uuid,text) from public,anon,authenticated,service_role;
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
create or replace function hi.install_first_store_intent(k bigint,sc uuid) returns void language plpgsql set search_path='' as $$
declare signature bytea:=extensions.digest(pg_get_functiondef('hi.quikr_explicit_need_v2(bigint,text,uuid,text)'::regprocedure)||pg_get_functiondef('hi.quikr_explicit_need(bigint,text,uuid,text)'::regprocedure),'sha256');
begin
 if not hi.p0a_store_on(k,sc,'live') then raise exception 'Store pilot is not enabled';end if;
 insert into hi.definition(customer_id,channel,scope_id,domain,namespace,code,version,subject_kind,data_type,allowed_uses,operators,rule_hash,schema_spec,ttl,valid_from,description)
 values(k,'dtc',sc,'interpretation','quikr','explicit_need',2,'session','object',array['analysis'],array['eq'],signature,
 '{"unit":"session","source":["text","final_transcript"],"languages":["en","zh"]}',interval '24 hours',statement_timestamp(),'Explicit consumer request')
 on conflict(customer_id,channel,scope_id,domain,namespace,code,version) do nothing;
 if not exists(select from hi.definition d where (d.customer_id,d.channel,d.scope_id,d.domain,d.namespace,d.code,d.version,d.rule_hash)=(k,'dtc',sc,'interpretation','quikr','explicit_need',2,signature) and d.retired_at is null) then
 raise exception 'Prior definition differs: issue a new version';end if;
end $$;
revoke all on function hi.install_first_store_intent(bigint,uuid) from public,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION hi.queue_first_quikr_need(rec hi.receipt, until_at timestamp with time zone, words text)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if exists(select from hi.job j where (j.customer_id,j.channel,j.scope_id,j.job_type,j.dedupe_key,j.input_rev)=
 (rec.customer_id,rec.channel,rec.scope_id,'first_store_quikr_need',rec.id::text,1)) then return true;end if;
 insert into hi.job(customer_id,channel,scope_id,receipt_id,job_type,dedupe_key,processor_version,input_rev,epoch,priority,status,expires_at,watermark)
 select rec.customer_id,rec.channel,rec.scope_id,rec.id,'first_store_quikr_need',rec.id::text,d.version::text,1,rec.actor_epoch,0,'queued',until_at,
 jsonb_build_object('definition',d.id,'ruleHash',encode(d.rule_hash,'hex'),'signal',case when words is null
  then '{"state":"unknown","reason":"signal_unavailable_at_capture"}'::jsonb when d.version=2 then hi.quikr_explicit_need_v2(rec.customer_id,rec.channel,rec.scope_id,words) else hi.quikr_explicit_need(rec.customer_id,rec.channel,rec.scope_id,words) end)
 from hi.definition d where (d.customer_id,d.channel,d.scope_id,d.domain,d.namespace,d.code)=(rec.customer_id,rec.channel,rec.scope_id,'interpretation','quikr','explicit_need') and d.version in (1,2)
 and d.retired_at is null and d.valid_from<=rec.occurred_at order by d.version desc limit 1;
 return found;
exception when others then
 raise warning 'Quikr interpretation queue unavailable (%)',sqlstate;return false;
end $function$;
CREATE OR REPLACE FUNCTION hi.publish_first_quikr_needs(batch_size integer)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare work_item hi.job; rec hi.receipt; use_row hi.receipt_use; sess hi.subject; def hi.definition;
 run_ref uuid; total integer:=0; now_at timestamptz; until_at timestamptz; valid_source boolean;
begin
 if batch_size is null or batch_size not between 1 and 100 then raise exception 'Invalid worker batch';end if;
 for work_item in select j.* from hi.job j where j.job_type='first_store_quikr_need' and j.status in ('queued','retry') and j.next_at<=statement_timestamp()
 order by j.next_at,j.created_at,j.id limit batch_size for update of j skip locked loop
 begin
  now_at:=clock_timestamp();
  select * into strict rec from hi.receipt where (customer_id,channel,scope_id,id,environment,source_kind)=(work_item.customer_id,work_item.channel,work_item.scope_id,work_item.receipt_id,'live','quikr_pilot_original');
  select * into strict use_row from hi.receipt_use where (customer_id,channel,scope_id,receipt_id,source_subject_id,purpose)=(work_item.customer_id,work_item.channel,work_item.scope_id,rec.id,rec.primary_subject,'analysis');
  select * into strict sess from hi.subject where (customer_id,channel,scope_id,id,kind,epoch)=(work_item.customer_id,work_item.channel,work_item.scope_id,rec.session_id,'session',rec.actor_epoch);
  select * into strict def from hi.definition where (customer_id,channel,scope_id,id,domain,namespace,code,version,subject_kind)=(work_item.customer_id,work_item.channel,work_item.scope_id,(work_item.watermark->>'definition')::uuid,'interpretation','quikr','explicit_need',work_item.processor_version::integer,'session');
  until_at:=least(work_item.expires_at,rec.expires_at,sess.expires_at,rec.occurred_at+interval '24 hours');
  select exists(select from hi.continuous_source_permission(work_item.customer_id,work_item.channel,work_item.scope_id,rec.primary_subject,'analysis',use_row.permission_id,rec.occurred_at,'p0a-quikr-analysis-v1'))
  and exists(select from hi.subject c join hi.scope s using(customer_id,channel,scope_id) join hi.route rt using(customer_id,channel,scope_id)
    where (c.customer_id,c.channel,c.scope_id,c.id,c.kind,c.epoch,c.sn,s.state,rt.sn,rt.slot)=(work_item.customer_id,work_item.channel,work_item.scope_id,rec.primary_subject,'card',sess.epoch,sess.sn,'active',sess.sn,'quikr.turn')
     and c.revoked_at is null and (c.expires_at is null or c.expires_at>now_at) and rt.starts_at<=rec.occurred_at and (rt.ends_at is null or rt.ends_at>now_at))
  and not exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(work_item.customer_id,work_item.channel,work_item.scope_id,'analysis') and t.cut_at<=now_at
    and t.target_digest in (extensions.digest(rec.id::text,'sha256'),extensions.digest(sess.id::text,'sha256'))) into valid_source;
  if not hi.p0a_store_on(rec.customer_id,rec.scope_id,'live') or not valid_source or sess.revoked_at is not null or least(rec.expires_at,work_item.expires_at)<=now_at or until_at<=rec.occurred_at or def.retired_at is not null or work_item.watermark->>'ruleHash' is distinct from encode(def.rule_hash,'hex') then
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
create or replace function public.hommio_first_quikr_conversation(k bigint,ch text,card_sn text,handle_hash text,step text,turn_id uuid,words text)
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
 and hi.p0a_store_on(k,sc.scope_id,'live') and exists(select from public.hommio_card_context(card_sn) x where (x.customer_id,x.channel)=(k,ch))
 and rt.starts_at<=at_time and (rt.ends_at is null or rt.ends_at>at_time) for share of rt,sc;
 select * into strict card from hi.subject where (customer_id,channel,scope_id,sn,kind)=(k,ch,route.scope_id,card_sn,'card')
 and started_at<=at_time and revoked_at is null and (expires_at is null or expires_at>at_time) for share;
 lookup:=extensions.digest('quikr/'||card.id||'/'||card.epoch||'/'||handle_hash,'sha256');
 if step='open' then
  select * into grant_row from hi.commerce_permission_at(k,card.scope_id,card.id,'analysis','p0a-quikr-analysis-v1',at_time);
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
 if not exists(select from hi.commerce_permission_at(k,card.scope_id,card.id,'analysis','p0a-quikr-analysis-v1',sess.started_at) initial
 cross join lateral hi.continuous_source_permission(k,ch,card.scope_id,card.id,'analysis',initial.id,sess.started_at,'p0a-quikr-analysis-v1')) then return '{"state":"closed"}';end if;
 if step='open' then return '{"state":"open"}';end if;
 select p.* into grant_row from hi.commerce_permission_at(k,card.scope_id,card.id,'analysis','p0a-quikr-analysis-v1',at_time) a
 join hi.permission p on (p.customer_id,p.channel,p.scope_id,p.id)=(k,ch,card.scope_id,a.id) for share of p;
 if grant_row.id is null then return '{"state":"closed"}';end if;
 msg_digest:=extensions.digest(convert_to(words,'UTF8'),'sha256');
 perform pg_advisory_xact_lock(hashtextextended(card.id::text||turn_id::text,3711));
 select * into receipt from hi.receipt where (customer_id,channel,scope_id,environment,source_kind,source_key,source_revision)=
 (k,ch,card.scope_id,'live','quikr_pilot_original',card.id::text||'/'||turn_id,1) for update;
 if receipt.id is not null then
  if receipt.session_id is distinct from sess.id or receipt.digest<>msg_digest then return '{"state":"conflict"}';end if;
  if receipt.expires_at<=at_time or not exists(select from hi.receipt_use u cross join lateral
    hi.continuous_source_permission(k,ch,card.scope_id,card.id,'analysis',u.permission_id,receipt.occurred_at,'p0a-quikr-analysis-v1') g
    where (u.customer_id,u.channel,u.scope_id,u.receipt_id,u.source_subject_id,u.purpose)=(k,ch,card.scope_id,receipt.id,card.id,'analysis'))
   or exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(k,ch,card.scope_id,'analysis')
   and t.cut_at<=at_time and t.target_digest=extensions.digest(receipt.id::text,'sha256')) then return unavailable;end if;
  -- An acknowledgement never adds a later purpose to a historic receipt.
  result:=jsonb_build_object('state',case when exists(select from hi.utterance_source a join hi.permission p
   on (p.customer_id,p.channel,p.scope_id,p.id)=(k,ch,card.scope_id,receipt.permission_id)
   where (a.customer_id,a.channel,a.scope_id,a.receipt_id,a.kind,a.state)=(k,ch,card.scope_id,receipt.id,'text','ready')
   and a.expires_at>at_time and p.revoked_at is null and p.expires_at>at_time
   and exists(select from hi.continuous_source_permission(k,ch,card.scope_id,card.id,'archive',p.id,receipt.occurred_at,'p0a-quikr-archive-v1'))
   and not exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(k,ch,card.scope_id,'archive') and t.cut_at<=at_time and t.target_digest=extensions.digest(receipt.id::text,'sha256')))
   then 'ready' else 'observed' end,'receiptId',receipt.id);
  if not hi.queue_first_quikr_need(receipt,least(grant_row.expires_at,receipt.expires_at),null) then result:=result||'{"analysisState":"not_queued"}';end if;
  return result;
 end if;
 select * into archive from hi.commerce_permission_at(k,card.scope_id,card.id,'archive','p0a-quikr-archive-v1',at_time);
 if archive.id is not null then
  result:=public.hommio_p0a_original(k,card_sn,'live',turn_id,'text',words,null,null,null,false);
  if result->>'state' is distinct from 'ready' then return result-'objectKey'-'sourceId';end if;
  update hi.receipt set session_id=sess.id where (customer_id,channel,scope_id,id)=(k,ch,card.scope_id,(result->>'receiptId')::uuid) returning * into strict receipt;
 else
  insert into hi.receipt(customer_id,channel,scope_id,source_kind,source_key,source_revision,occurred_at,received_at,schema_version,environment,digest,primary_subject,session_id,actor_epoch,purpose,permission_id,expires_at,producer_kind,origin_action_ref,origin_system)
  values(k,ch,card.scope_id,'quikr_pilot_original',card.id::text||'/'||turn_id,1,at_time,at_time,1,'live',msg_digest,card.id,sess.id,card.epoch,'analysis',grant_row.id,grant_row.expires_at,'consumer',turn_id::text,'hommio') returning * into receipt;
  result:='{"state":"observed"}';
 end if;
 insert into hi.receipt_use(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
 values(k,ch,card.scope_id,receipt.id,card.id,'analysis',grant_row.id,grant_row.revision,at_time);
 -- The consumer reply runs independently. Persist only the bounded structured signal
 -- for asynchronous publication, even when raw text retention has no grant.
 result:=jsonb_build_object('state',result->>'state','receiptId',receipt.id);
 if not hi.queue_first_quikr_need(receipt,least(grant_row.expires_at,receipt.expires_at),words) then
  result:=result||'{"analysisState":"not_queued"}';
 end if;
 return result;
exception when no_data_found or too_many_rows then return unavailable;
end $$;
revoke all on function public.hommio_first_quikr_conversation(bigint,text,text,text,text,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.hommio_first_quikr_conversation(bigint,text,text,text,text,uuid,text) to service_role;

revoke all on function hi.queue_first_quikr_need(hi.receipt,timestamptz,text),hi.publish_first_quikr_needs(integer) from public,anon,authenticated,service_role;
notify pgrst,'reload schema';
commit;
