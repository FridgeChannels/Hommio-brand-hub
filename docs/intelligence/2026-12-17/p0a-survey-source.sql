-- Local versioned Earn submissions only. Does not attach triggers to the legacy survey or event tables.
begin;
create table hi.survey_answer_source (
 customer_id bigint not null, channel text not null, scope_id uuid not null,
 receipt_id uuid not null, response_id uuid not null, survey_id uuid not null, question_id uuid not null,
 submission_id uuid not null, question_rev bigint not null, form_version text not null,
 answer_kind text not null check(answer_kind in ('single_choice','multiple_choice','rating')),
 choices text[] not null check(cardinality(choices)>0), source_digest bytea not null check(octet_length(source_digest)=32),
 primary key(customer_id,channel,scope_id,receipt_id,response_id),
 foreign key(customer_id,channel,scope_id,receipt_id) references hi.receipt(customer_id,channel,scope_id,id),
 foreign key(customer_id,channel,survey_id,form_version) references hi.survey_form_version
);
alter table hi.survey_answer_source enable row level security;
alter table hi.survey_answer_source force row level security;
revoke all on hi.survey_answer_source from public,anon,authenticated,service_role;
create function hi.capture_survey_answer_source() returns trigger
language plpgsql set search_path='' as $$
declare e public.hommio_event; sub hi.subject; route hi.route; svc hi.permission; analytics hi.permission;
 r uuid; form hi.survey_form_version; items jsonb; manifest bytea; recorded timestamptz:=clock_timestamp();
begin
 select * into strict e from public.hommio_event where (customer_id,channel,id,name)=(new.customer_id,new.channel,new.event_id,'complete_survey')
  and properties->>'survey_id'=new.survey_id::text and properties->>'submission_id'=new.submission_id::text;
 select * into strict route from hi.route where (customer_id,channel,sn,slot)=(e.customer_id,e.channel,e.sn,'survey.submit')
  and starts_at<=e.occurred_at and (ends_at is null or ends_at>e.occurred_at);
 if not exists(select from hi.scope s where (s.customer_id,s.channel,s.scope_id,s.scope_kind,s.state)=(e.customer_id,e.channel,route.scope_id,'store','active')
    and s.created_at<=e.occurred_at) then return new;end if;
 select * into strict sub from hi.subject where (customer_id,channel,scope_id,kind,sn)=(e.customer_id,e.channel,route.scope_id,'card',e.sn)
  and started_at<=e.occurred_at and revoked_at is null and (expires_at is null or expires_at>recorded);
 select * into strict svc from hi.commerce_permission_at(e.customer_id,route.scope_id,sub.id,'service','local-survey-service-v1',e.occurred_at);
 select * into strict form from hi.survey_form_version where (customer_id,channel,survey_id,form_version)=(e.customer_id,e.channel,new.survey_id,new.form_version);
 -- Keep closed responses only. Text remains in the source application's answer table.
 select jsonb_agg(jsonb_build_object('id',a.id,'q',a.question_id,'kind',coalesce(q->>'questionType','single_choice'),
  'choices',case when q->>'questionType'='multiple_choice' then to_jsonb(a.selected_options) else jsonb_build_array(a.answer) end) order by a.id) into items
 from public.hommio_survey_response a join jsonb_array_elements(form.questions) q on q->>'id'=a.question_id::text
 where (a.sn,a.survey_id,a.submission_id)=(e.sn,new.survey_id,new.submission_id) and coalesce(q->>'questionType','single_choice') in ('single_choice','multiple_choice','rating');
 manifest:=extensions.digest(jsonb_build_array(e.id,new.submission_id,new.form_version,route.id,route.version,items)::text,'sha256');
 insert into hi.receipt(customer_id,channel,scope_id,source_kind,source_key,source_revision,occurred_at,received_at,schema_version,environment,
  digest,primary_subject,actor_epoch,purpose,permission_id,expires_at,producer_kind,origin_action_ref,origin_system)
 values(e.customer_id,e.channel,sub.scope_id,'survey_submission',e.id::text,1,e.occurred_at,recorded,1,'demo',
  manifest,sub.id,sub.epoch,'service',svc.id,least(svc.expires_at,sub.expires_at),'business',e.id::text,'hommio') returning id into r;
 insert into hi.receipt_use(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
 values(e.customer_id,e.channel,sub.scope_id,r,sub.id,'service',svc.id,svc.revision,recorded);
 select * into analytics from hi.commerce_permission_at(e.customer_id,sub.scope_id,sub.id,'analysis','local-survey-analysis-v1',e.occurred_at);
 if analytics.id is not null then
  insert into hi.receipt_use(customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id,permission_revision,recorded_at)
  values(e.customer_id,e.channel,sub.scope_id,r,sub.id,'analysis',analytics.id,analytics.revision,recorded);
 end if;
 insert into hi.survey_answer_source(customer_id,channel,scope_id,receipt_id,response_id,survey_id,question_id,submission_id,question_rev,form_version,
  answer_kind,choices,source_digest)
 select e.customer_id,e.channel,sub.scope_id,r,(i->>'id')::uuid,new.survey_id,(i->>'q')::uuid,new.submission_id,new.survey_revision,new.form_version,
  i->>'kind',array(select jsonb_array_elements_text(i->'choices')),extensions.digest(jsonb_build_array(encode(manifest,'hex'),i)::text,'sha256')
 from jsonb_array_elements(items) i;
 return new;
exception when no_data_found or too_many_rows then return new;
 when integrity_constraint_violation or lock_not_available or undefined_table or undefined_function or insufficient_privilege then
  raise warning 'Survey structured source unavailable';return new;
end $$;
revoke all on function hi.capture_survey_answer_source() from public,anon,authenticated,service_role;
create trigger capture_answer_source after insert on hi.survey_submission_form for each row execute function hi.capture_survey_answer_source();
commit;
