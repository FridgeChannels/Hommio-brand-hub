-- H07 local historical feature, computed outside the consumer request.
begin;
do $$
declare sc hi.scope; def_id uuid; definition_code text;
begin
 select * into strict sc from hi.scope where customer_id=9017 and channel='dtc' and scope_kind='store' and store_ref='hommio-p0a-demo.myshopify.com';
 foreach definition_code in array array['open_item_count','list_cut','list_item_state'] loop
  insert into hi.definition(customer_id,channel,scope_id,domain,namespace,code,version,subject_kind,data_type,allowed_uses,operators,rule_hash,schema_spec,valid_from,description)
  values(sc.customer_id,sc.channel,sc.scope_id,case when definition_code='open_item_count' then 'feature' else 'event' end,'shopping',definition_code,1,'card',
   case when definition_code='open_item_count' then 'number' else 'object' end,array['analysis'],'{}',extensions.digest('complete-list-cut-v1/'||definition_code,'sha256'),
   '{"basis":"complete_list_checkpoint","version":1}',now(),case definition_code when 'open_item_count' then 'Open items at an observed complete list checkpoint'
    when 'list_cut' then 'Complete observed list at the cut' else 'Committed item state at the cut' end) on conflict do nothing;
 end loop;
 select id into strict def_id from hi.definition where (customer_id,channel,scope_id,domain,namespace,code,version)=(sc.customer_id,sc.channel,sc.scope_id,'feature','shopping','open_item_count',1);
 insert into hi.definition_input(customer_id,channel,scope_id,output_def_id,slot,input_def_id,input_kind,required)
 select sc.customer_id,sc.channel,sc.scope_id,def_id,d.code,d.id,'evidence',d.code='list_cut' from hi.definition d
 where (d.customer_id,d.channel,d.scope_id,d.domain,d.namespace,d.version)=(sc.customer_id,sc.channel,sc.scope_id,'event','shopping',1)
 and d.code in ('list_cut','list_item_state') on conflict do nothing;
end $$;
create or replace function hi.publish_list_checkpoint_count(p_customer bigint,p_scope uuid,p_job uuid) returns jsonb
language plpgsql set search_path='' as $$
declare
 j hi.job; card hi.subject; permit hi.permission; cp hi.receipt; out_def hi.definition; input_cut uuid; input_item uuid;
 now_at timestamptz:=clock_timestamp(); until_at timestamptz; manifest jsonb; count_open int; verified_count int; first_seq bigint; last_seq bigint;
 v_feature uuid; v_job uuid; v_run uuid; result jsonb;
begin
 select * into j from hi.job where (customer_id,channel,scope_id,id,job_type,status)=(p_customer,'dtc',p_scope,p_job,'list_checkpoint','done') for update;
 if j.id is null or j.expires_at<=now_at or j.watermark->>'state' is distinct from 'complete' then return '{"state":"unavailable"}'; end if;
 select * into cp from hi.receipt where (customer_id,channel,scope_id,id,source_kind,environment)=(p_customer,'dtc',p_scope,j.receipt_id,'list_checkpoint','demo') and expires_at>now_at;
 select s.* into card from hi.subject s join hi.scope sc using(customer_id,channel,scope_id)
 where (s.customer_id,s.channel,s.scope_id,s.id,s.kind,s.epoch)=(p_customer,'dtc',p_scope,cp.primary_subject,'card',j.epoch)
 and sc.state='active' and s.revoked_at is null and (s.expires_at is null or s.expires_at>now_at) for share of s,sc;
 select * into permit from hi.permission where (customer_id,channel,scope_id,subject_id,purpose,id)=(p_customer,'dtc',p_scope,card.id,'analysis',cp.permission_id) for share;
 if card.id is null or permit.id is distinct from cp.permission_id or permit.id is null or permit.state<>'allow' or permit.revoked_at is not null
 or permit.expires_at<=now_at or not exists(select from hi.continuous_source_permission(p_customer,'dtc',p_scope,card.id,'analysis',permit.id,cp.occurred_at,'local-list-analysis-v1')) or not exists(select from hi.receipt_use
 where (customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id,permission_revision)=
 (p_customer,'dtc',p_scope,cp.id,card.id,'analysis',permit.id,permit.revision)) then return '{"state":"unavailable"}'; end if;
 if exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(p_customer,'dtc',p_scope,'analysis') and t.cut_at<=now_at
 and (t.target_digest in (extensions.digest(card.id::text,'sha256'),extensions.digest(cp.id::text,'sha256')) or exists(
 select from hi.list_delta d where (d.customer_id,d.channel,d.scope_id,d.checkpoint_id)=(p_customer,'dtc',p_scope,cp.id) and t.target_digest=extensions.digest(d.receipt_id::text,'sha256'))))
 then return '{"state":"unavailable"}'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',d.item_id,'revision',d.row_revision,'open',d.after_open,'digest',encode(d.after_digest,'hex')) order by d.item_id),'[]'),
 count(*),count(*) filter(where d.after_open),min(card_sequence),max(card_sequence),least(cp.expires_at,permit.expires_at,min(r.expires_at))
 into manifest,verified_count,count_open,first_seq,last_seq,until_at from hi.list_delta d
 join hi.receipt r on (r.customer_id,r.channel,r.scope_id,r.id,r.primary_subject,r.permission_id,r.source_kind,r.environment)=
 (d.customer_id,d.channel,d.scope_id,d.receipt_id,card.id,permit.id,'list_baseline','demo')
 join hi.receipt_use u on (u.customer_id,u.channel,u.scope_id,u.id,u.receipt_id,u.permission_id,u.purpose)=
 (d.customer_id,d.channel,d.scope_id,d.receipt_use_id,r.id,permit.id,'analysis')
 where (d.customer_id,d.channel,d.scope_id,d.checkpoint_id,d.card_subject)=(p_customer,'dtc',p_scope,cp.id,card.id) and r.expires_at>now_at;
 if verified_count<>(j.watermark->>'items')::int or extensions.digest(manifest::text,'sha256')<>cp.digest or
 (verified_count>0 and (first_seq<>(j.watermark->>'cut')::bigint+1 or last_seq<>(j.watermark->>'through')::bigint))
 then return '{"state":"incomplete"}'; end if;
 select * into strict out_def from hi.definition where (customer_id,channel,scope_id,domain,namespace,code,version)=(p_customer,'dtc',p_scope,'feature','shopping','open_item_count',1) and retired_at is null;
 select input_def_id into strict input_cut from hi.definition_input where (customer_id,channel,scope_id,output_def_id,slot)=(p_customer,'dtc',p_scope,out_def.id,'list_cut');
 select input_def_id into strict input_item from hi.definition_input where (customer_id,channel,scope_id,output_def_id,slot)=(p_customer,'dtc',p_scope,out_def.id,'list_item_state');
 select watermark into result from hi.job where (customer_id,channel,scope_id,job_type,dedupe_key,processor_version,input_rev,status)=
 (p_customer,'dtc',p_scope,'list_checkpoint_features',cp.id::text,'1',1,'done');
 if found then return result; end if;
 insert into hi.job(customer_id,channel,scope_id,receipt_id,job_type,dedupe_key,processor_version,input_rev,epoch,priority,status,attempts,expires_at)
 values(p_customer,'dtc',p_scope,cp.id,'list_checkpoint_features',cp.id::text,'1',1,card.epoch,0,'queued',1,until_at) returning id into v_job;
 insert into hi.run(customer_id,channel,scope_id,job_id,attempt,processor,version,as_of,started_at,usage_count,input_manifest_digest,config_digest)
 values(p_customer,'dtc',p_scope,v_job,1,'list_checkpoint_features','1',cp.occurred_at,now_at,jsonb_build_object('items',verified_count),cp.digest,out_def.rule_hash) returning id into v_run;
 insert into hi.feature(customer_id,channel,scope_id,subject_id,definition_id,permission_id,run_id,window_start,as_of,available_at,watermark,epoch,expires_at,
 coverage,reason,value_num,is_current,purpose,revision) values(p_customer,'dtc',p_scope,card.id,out_def.id,permit.id,v_run,cp.occurred_at,cp.occurred_at,
 clock_timestamp(),(j.watermark->>'through')::bigint,card.epoch,until_at,'known','complete_list_checkpoint',count_open,false,'analysis',1) returning id into v_feature;
 insert into hi.evidence(customer_id,channel,scope_id,receipt_id,subject_id,definition_id,permission_id,run_id,kind,observed_at,available_at,valid_until,source_rev,
 value_json,reason,purpose,origin_kind,processor_spec_digest,input_digest) values(p_customer,'dtc',p_scope,cp.id,card.id,input_cut,permit.id,v_run,'fact',cp.occurred_at,
 clock_timestamp(),until_at,1,jsonb_build_object('items',verified_count),'complete_list_checkpoint','analysis','list_checkpoint',out_def.rule_hash,cp.digest);
 insert into hi.evidence(customer_id,channel,scope_id,receipt_id,subject_id,definition_id,permission_id,run_id,kind,observed_at,available_at,valid_until,source_rev,
 value_json,reason,purpose,origin_kind,processor_spec_digest,input_digest)
 select p_customer,'dtc',p_scope,d.receipt_id,card.id,input_item,permit.id,v_run,'fact',cp.occurred_at,clock_timestamp(),until_at,d.row_revision,
 jsonb_build_object('open',d.after_open,'item_id',d.item_id),'baseline_item','analysis','list',out_def.rule_hash,r.digest from hi.list_delta d join hi.receipt r
 on (d.customer_id,d.channel,d.scope_id,d.receipt_id)=(r.customer_id,r.channel,r.scope_id,r.id)
 where (d.customer_id,d.channel,d.scope_id,d.checkpoint_id)=(p_customer,'dtc',p_scope,cp.id);
 insert into hi.list_proof(customer_id,channel,scope_id,evidence_id,receipt_id,subject_id,permission_id,purpose)
 select p_customer,'dtc',p_scope,e.id,e.receipt_id,card.id,permit.id,'analysis' from hi.evidence e
 where (e.customer_id,e.channel,e.scope_id,e.run_id,e.origin_kind)=(p_customer,'dtc',p_scope,v_run,'list');
 insert into hi.lineage(customer_id,channel,scope_id,feature_id,subject_id,purpose,output_def_id,slot,input_def_id,evidence_id)
 select p_customer,'dtc',p_scope,v_feature,card.id,'analysis',out_def.id,case when e.definition_id=input_cut then 'list_cut' else 'list_item_state' end,e.definition_id,e.id
 from hi.evidence e where (e.customer_id,e.channel,e.scope_id,e.run_id)=(p_customer,'dtc',p_scope,v_run);
 result:=jsonb_build_object('state','published','feature',v_feature,'run',v_run,'items',verified_count,'open',count_open,'checkpoint',cp.id);
 update hi.job set status='done',watermark=result where (customer_id,channel,scope_id,id)=(p_customer,'dtc',p_scope,v_job);
 update hi.run set finished_at=clock_timestamp(),watermark=result,output_digest=extensions.digest(result::text,'sha256')
 where (customer_id,channel,scope_id,id)=(p_customer,'dtc',p_scope,v_run);
 return result;
end $$;
revoke all on function hi.publish_list_checkpoint_count(bigint,uuid,uuid) from public,anon,authenticated,service_role;
commit;
