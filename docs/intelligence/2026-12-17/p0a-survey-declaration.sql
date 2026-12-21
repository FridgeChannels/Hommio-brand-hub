-- Isolated candidate. Keep each approved mapping ID as a permanent evidence reference.
begin;
alter table hi.question_map add column reviewed_by text, add column withdrawn_by text;
alter table hi.question_map drop constraint question_map_customer_id_channel_scope_id_survey_id_questio_key;
alter table hi.question_map add check(withdrawn_at is null or withdrawn_at>=approved_at);
create unique index question_map_current on hi.question_map(customer_id,channel,scope_id,survey_id,question_id,question_rev,snapshot_hash,option_key,definition_id,subject_kind) where withdrawn_at is null;
create or replace function hi.guard_survey_map() returns trigger language plpgsql set search_path='' as $$
begin
 if old.reviewed_by is null then
  if tg_op='DELETE' then return old;end if;
  return new;
 end if;
 if tg_op='DELETE' or nullif(trim(new.withdrawn_by),'') is null or old.withdrawn_at is not null or new.withdrawn_at is null or (to_jsonb(new)-'withdrawn_at'-'withdrawn_by')<>(to_jsonb(old)-'withdrawn_at'-'withdrawn_by') then
  raise exception 'Approved mapping history is immutable';end if;
 return new;
end $$;
create trigger guard_survey_map before update or delete on hi.question_map for each row execute function hi.guard_survey_map();

-- All participating tables remain private. Only the engineering job owner can run the publisher.
-- Re-evaluate the original per-use grant and every intervening revision through the current grant.
create or replace function hi.continuous_analysis_permission(k bigint,ch text,sc uuid,sub uuid,original uuid,action_at timestamptz,policy text)
returns setof hi.permission language sql stable set search_path='' as $$
 select * from hi.continuous_source_permission(k,ch,sc,sub,'analysis',original,action_at,policy)
$$;
revoke all on function hi.continuous_analysis_permission(bigint,text,uuid,uuid,uuid,timestamptz,text) from public,anon,authenticated,service_role;
create or replace function hi.survey_analysis_permission(k bigint,ch text,sc uuid,sub uuid,original uuid,action_at timestamptz)
returns setof hi.permission language sql stable set search_path='' as $$
 select * from hi.continuous_analysis_permission(k,ch,sc,sub,original,action_at,'local-survey-analysis-v1');
$$;
revoke all on function hi.survey_analysis_permission(bigint,text,uuid,uuid,uuid,timestamptz) from public,anon,authenticated,service_role;

-- Deterministic contract for one approved choice from a frozen question.
create or replace function hi.survey_mapped_value(kind text,choice text,code text,target_type text,spec jsonb,question jsonb)
returns jsonb language sql immutable strict set search_path='' as $$
 select case when kind<>coalesce(question->>'questionType','single_choice') then null
  when kind in ('single_choice','multiple_choice') and target_type='text' and jsonb_typeof(question->'options')='array'
   and (question->'options') @> jsonb_build_array(choice) and nullif(trim(code),'') is not null then to_jsonb(code)
  when kind='rating' and target_type='integer' and code=choice and choice ~ '^([1-9]|10)$'
   and question->'ratingScale' in ('3'::jsonb,'4'::jsonb,'5'::jsonb,'7'::jsonb,'10'::jsonb)
   and spec->'ratingScale'=question->'ratingScale' then
   case when choice::int<=(question->>'ratingScale')::int then to_jsonb(choice::int) end
 end;
$$;
revoke all on function hi.survey_mapped_value(text,text,text,text,jsonb,jsonb) from public,anon,authenticated,service_role;

create or replace view hi.survey_choice_inputs as
select a.*,r.primary_subject,r.actor_epoch,r.occurred_at,r.expires_at,ru.permission_id,ru.id as use_id,
 m.id as map_id,m.value_code,m.option_key,m.ttl,d.id as definition_id,d.rule_hash,
 least(r.expires_at,perm.expires_at,r.occurred_at+m.ttl,s.expires_at) as valid_until, typed.mapped_value
from hi.survey_answer_source a join hi.receipt r on (r.customer_id,r.channel,r.scope_id,r.id)=(a.customer_id,a.channel,a.scope_id,a.receipt_id)
join hi.receipt_use ru on (ru.customer_id,ru.channel,ru.scope_id,ru.receipt_id,ru.source_subject_id,ru.purpose)=(r.customer_id,r.channel,r.scope_id,r.id,r.primary_subject,'analysis')
join hi.subject s on (s.customer_id,s.channel,s.scope_id,s.id,s.epoch,s.kind)=(r.customer_id,r.channel,r.scope_id,r.primary_subject,r.actor_epoch,'card')
join hi.scope sc on (sc.customer_id,sc.channel,sc.scope_id,sc.state)=(r.customer_id,r.channel,r.scope_id,'active')
join lateral hi.survey_analysis_permission(r.customer_id,r.channel,r.scope_id,r.primary_subject,ru.permission_id,r.occurred_at) perm on true
join hi.question_map m on (m.customer_id,m.channel,m.scope_id,m.survey_id,m.question_id,m.question_rev,m.snapshot_hash,m.subject_kind)=
 (a.customer_id,a.channel,a.scope_id,a.survey_id,a.question_id,a.question_rev,decode(a.form_version,'hex'),'card')
join hi.definition d on (d.customer_id,d.channel,d.scope_id,d.id,d.subject_kind)=(m.customer_id,m.channel,m.scope_id,m.definition_id,'card')
join hi.survey_form_version form on (form.customer_id,form.channel,form.survey_id,form.form_version)=(a.customer_id,a.channel,a.survey_id,a.form_version)
join lateral jsonb_array_elements(form.questions) q(question) on q.question->>'id'=a.question_id::text
cross join lateral (select hi.survey_mapped_value(a.answer_kind,m.option_key,m.value_code,d.data_type,d.schema_spec,q.question) as mapped_value) typed
where typed.mapped_value is not null and r.environment='demo' and r.source_kind='survey_submission' and s.revoked_at is null and m.reviewed_by is not null
 and m.option_key=any(a.choices) and d.domain='property' and 'analysis'=any(d.allowed_uses)
 and m.approved_at<=statement_timestamp() and m.withdrawn_at is null and d.valid_from<=statement_timestamp() and d.retired_at is null
 and least(r.expires_at,perm.expires_at,r.occurred_at+m.ttl,s.expires_at)>statement_timestamp();
revoke all on hi.survey_choice_inputs from public,anon,authenticated,service_role;

create function hi.publish_survey_declarations(batch_size integer) returns integer language plpgsql set search_path='' as $$
declare x record; j uuid; run_key uuid; ev uuid; prev uuid; writes integer:=0; at_time timestamptz;
begin
 if batch_size is null or batch_size not between 1 and 500 then raise exception 'invalid batch size';end if;
 for x in select i.* from hi.survey_choice_inputs i where not exists(select from hi.survey_proof p where
  (p.customer_id,p.channel,p.scope_id,p.response_id,p.map_id)=(i.customer_id,i.channel,i.scope_id,i.response_id,i.map_id))
  order by i.occurred_at,i.response_id,i.map_id limit batch_size loop
  if not exists(select from hi.question_map where id=x.map_id and scope_id=x.scope_id and customer_id=x.customer_id
    and channel=x.channel and withdrawn_at is null for share) then continue;end if;
  at_time:=clock_timestamp();
  insert into hi.job(customer_id,channel,scope_id,receipt_id,job_type,dedupe_key,processor_version,input_rev,epoch,priority,status,attempts,expires_at)
   values(x.customer_id,x.channel,x.scope_id,x.receipt_id,'survey_choice_declaration',concat(x.response_id,'/',x.map_id),'1',1,x.actor_epoch,0,'queued',1,x.valid_until)
   on conflict(customer_id,channel,scope_id,job_type,dedupe_key,processor_version,input_rev) do nothing returning id into j;
  if j is null then continue;end if;
  insert into hi.run(customer_id,channel,scope_id,job_id,attempt,processor,version,as_of,started_at,usage_count,input_manifest_digest,config_digest)
   values(x.customer_id,x.channel,x.scope_id,j,1,'survey_choice','1',x.occurred_at,at_time,'{"answers":1}',x.source_digest,x.rule_hash) returning id into run_key;
  select p.evidence_id into prev from hi.survey_proof p join hi.question_map old on old.id=p.map_id and old.scope_id=p.scope_id and old.customer_id=p.customer_id and old.channel=p.channel
   where (p.customer_id,p.channel,p.scope_id,p.response_id,p.definition_id,p.option_key)=(x.customer_id,x.channel,x.scope_id,x.response_id,x.definition_id,x.option_key)
   order by old.approved_at desc,old.id desc limit 1;
  insert into hi.evidence(customer_id,channel,scope_id,receipt_id,subject_id,definition_id,permission_id,run_id,kind,observed_at,available_at,valid_until,corrects,map_id,source_rev,
   value_json,reason,purpose,origin_kind,processor_spec_digest,input_digest)
   values(x.customer_id,x.channel,x.scope_id,x.receipt_id,x.primary_subject,x.definition_id,x.permission_id,run_key,'declared',x.occurred_at,at_time,x.valid_until,prev,x.map_id,1,
   x.mapped_value,'reviewed_survey_choice','analysis','survey',x.rule_hash,extensions.digest(x.source_digest||uuid_send(x.map_id),'sha256')) returning id into ev;
  insert into hi.survey_proof(customer_id,channel,scope_id,evidence_id,receipt_id,receipt_use_id,permission_id,purpose,subject_id,subject_kind,map_id,definition_id,
   response_id,submission_id,survey_id,question_id,question_rev,option_key,source_digest)
   values(x.customer_id,x.channel,x.scope_id,ev,x.receipt_id,x.use_id,x.permission_id,'analysis',x.primary_subject,'card',x.map_id,x.definition_id,
   x.response_id,x.submission_id,x.survey_id,x.question_id,x.question_rev,x.option_key,x.source_digest);
  update hi.job set status='done',watermark=jsonb_build_object('evidence',ev) where customer_id=x.customer_id and channel=x.channel and scope_id=x.scope_id and id=j;
  update hi.run set finished_at=clock_timestamp(),output_digest=extensions.digest(ev::text,'sha256') where customer_id=x.customer_id and channel=x.channel and scope_id=x.scope_id and id=run_key;
  writes:=writes+1;
 end loop;
 return writes;
end $$;
revoke all on function hi.publish_survey_declarations(integer),hi.guard_survey_map() from public,anon,authenticated,service_role;
create index survey_proof_response_map on hi.survey_proof(customer_id,channel,scope_id,response_id,map_id);
commit;
