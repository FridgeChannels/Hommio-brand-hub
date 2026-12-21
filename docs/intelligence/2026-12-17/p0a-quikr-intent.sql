-- Isolated v1. A bounded literal grammar plus an exact, approved, same-store title.
-- No question or excerpt is copied into the analytics job or interpretation.
begin;
create index if not exists quikr_product_title_lookup on hi.object_revision(customer_id,channel,scope_id,lower(published_fields->>'title'))
 where withdrawn_at is null;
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
-- One versioned contract per explicitly enabled local shop, not per consumer.
insert into hi.definition(customer_id,channel,scope_id,domain,namespace,code,version,subject_kind,data_type,allowed_uses,operators,rule_hash,schema_spec,ttl,valid_from,description)
select customer_id,channel,scope_id,'interpretation','quikr','explicit_need',1,'session','object',array['analysis'],array['eq'],
 extensions.digest(pg_get_functiondef('hi.quikr_explicit_need(bigint,text,uuid,text)'::regprocedure),'sha256'),
 '{"unit":"session","language":"en","source":"typed","durationHours":24}',interval '24 hours',statement_timestamp(),'Explicit need in this Quikr conversation'
 from hi.scope where customer_id=9017 and channel='dtc' and scope_kind='store' and store_ref='hommio-p0a-demo.myshopify.com' and state='active'
 on conflict(customer_id,channel,scope_id,domain,namespace,code,version) do nothing;
do $$begin
 if exists(select from hi.definition d where (d.customer_id,d.channel,d.domain,d.namespace,d.code,d.version)=(9017,'dtc','interpretation','quikr','explicit_need',1)
 and d.rule_hash<>extensions.digest(pg_get_functiondef('hi.quikr_explicit_need(bigint,text,uuid,text)'::regprocedure),'sha256')) then
  raise exception 'A changed explicit-need rule requires a new version';
 end if;
end $$;
-- A queue fault cannot undo acceptance of the original. If the exact submission
-- is redelivered after the dispatch failure, record the gap instead of deriving a
-- signal from a product catalog that may have changed since the first receipt.
create or replace function hi.queue_quikr_need(rec hi.receipt, until_at timestamptz, words text) returns boolean
language plpgsql set search_path='' as $$
begin
 if exists(select from hi.job j where (j.customer_id,j.channel,j.scope_id,j.job_type,j.dedupe_key,j.processor_version,j.input_rev)=
 (rec.customer_id,rec.channel,rec.scope_id,'quikr_explicit_need',rec.id::text,'1',1)) then return true;end if;
 insert into hi.job(customer_id,channel,scope_id,receipt_id,job_type,dedupe_key,processor_version,input_rev,epoch,priority,status,expires_at,watermark)
 select rec.customer_id,rec.channel,rec.scope_id,rec.id,'quikr_explicit_need',rec.id::text,'1',1,rec.actor_epoch,0,'queued',until_at,
 jsonb_build_object('definition',d.id,'ruleHash',encode(d.rule_hash,'hex'),'signal',case when words is null
  then '{"state":"unknown","reason":"signal_unavailable_at_capture"}'::jsonb else hi.quikr_explicit_need(rec.customer_id,rec.channel,rec.scope_id,words) end)
 from hi.definition d where (d.customer_id,d.channel,d.scope_id,d.domain,d.namespace,d.code,d.version)=(rec.customer_id,rec.channel,rec.scope_id,'interpretation','quikr','explicit_need',1)
 and d.retired_at is null and d.valid_from<=rec.occurred_at;
 return found;
exception when others then
 raise warning 'Quikr interpretation queue unavailable (%)',sqlstate;return false;
end $$;
revoke all on function hi.queue_quikr_need(hi.receipt,timestamptz,text) from public,anon,authenticated,service_role;
create or replace function hi.publish_quikr_needs(batch_size integer) returns integer language plpgsql set search_path='' as $$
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
  select * into strict def from hi.definition where (customer_id,channel,scope_id,id,domain,namespace,code,version,subject_kind)=(work_item.customer_id,work_item.channel,work_item.scope_id,(work_item.watermark->>'definition')::uuid,'interpretation','quikr','explicit_need',1,'session');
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
  values(work_item.customer_id,work_item.channel,work_item.scope_id,work_item.id,work_item.attempts+1,'explicit_need','1',rec.occurred_at,now_at,'{"turns":1}',rec.digest,def.rule_hash) returning id into run_ref;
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
end $$;
revoke all on function hi.publish_quikr_needs(integer) from public,anon,authenticated,service_role;
commit;
