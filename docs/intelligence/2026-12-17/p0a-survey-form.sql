-- Candidate for the isolated ordinary DTC Earn flow. Run once. No legacy DDL.
begin;
create table hi.survey_form_version (
 customer_id bigint not null, channel text not null, survey_id uuid not null,
 form_version text not null check(form_version ~ '^[0-9a-f]{64}$'),
 title text not null, points integer not null, questions jsonb not null check(jsonb_typeof(questions)='array'),
 primary key(customer_id,channel,survey_id,form_version)
);
create table hi.survey_submission_form (
 customer_id bigint not null, channel text not null, survey_id uuid not null, event_id uuid not null,
 submission_id uuid not null, form_version text not null, survey_revision bigint not null,
 primary key(customer_id,channel,event_id), unique(customer_id,channel,submission_id),
 foreign key(customer_id,channel,survey_id,form_version) references hi.survey_form_version
);
alter table hi.survey_form_version enable row level security;
alter table hi.survey_submission_form enable row level security;
alter table hi.survey_form_version force row level security;
alter table hi.survey_submission_form force row level security;
revoke all on hi.survey_form_version,hi.survey_submission_form from public,anon,authenticated,service_role;

create function hi.survey_form_digest(s jsonb) returns text language sql immutable strict set search_path='' as $$
 select encode(extensions.digest(jsonb_build_array(s->'id',s->'title',s->'points',s->'questions')::text,'sha256'),'hex')
$$;
create function public.hommio_demo_earn_page_versioned(p_sn text) returns jsonb
language sql stable security definer set search_path='' as $$
 with page as materialized (select public.hommio_card_earn_page(p_sn) as body)
 select case when jsonb_typeof(body->'surveys')='array' then jsonb_set(body,'{surveys}',coalesce(
   (select jsonb_agg(s || jsonb_build_object('formVersion',hi.survey_form_digest(s)) order by pos)
    from jsonb_array_elements(body->'surveys') with ordinality item(s,pos)),'[]'::jsonb)) else body end from page
$$;
create or replace function public.hommio_demo_submit_earn_versioned(p_sn text,p_id uuid,p_operation uuid,p_answers jsonb,p_version text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare k bigint; s jsonb; result jsonb; event public.hommio_event; rev bigint; previous_lock_timeout text;
begin
 select customer_id into k from public.hommio_card_program_context(p_sn) where channel='dtc' and not toki;
 if k is null or p_operation is null or coalesce(p_version,'') !~ '^[0-9a-f]{64}$' then return '{"state":"invalid"}';end if;
 -- Same ordering as both the legacy submit RPC and the brand editor.
 perform pg_advisory_xact_lock_shared(hashtextextended('hommio_campaign:'||k::text,0));
 perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','hommio_survey',k,p_sn,p_id),0));
 if exists(select from public.hommio_event e where (e.customer_id,e.sn,e.channel,e.name)=(k,p_sn,'dtc','complete_survey')
     and e.properties->>'survey_id'=p_id::text and e.properties->>'operation_id'=p_operation::text) then
   return public.hommio_submit_earn_survey(p_sn,p_id,p_operation,p_answers);
 end if;
 if public.hommio_card_audience_needs(k,'dtc','survey')<>'{}'::jsonb then return '{"state":"unavailable"}';end if;
 select revision into rev from public.hommio_survey where (customer_id,channel,id)=(k,'dtc',p_id) for share;
 select public.hommio_earn_surveys(p_sn,p_id)->0 into s;
 if s is null then return '{"state":"unavailable"}';end if;
 if hi.survey_form_digest(s)<>p_version then return '{"state":"changed"}';end if;
 result:=public.hommio_submit_earn_survey(p_sn,p_id,p_operation,p_answers);
 if result->>'state'='completed' then
  previous_lock_timeout:=current_setting('lock_timeout');
  begin
   perform set_config('lock_timeout',least(150,coalesce(nullif(setting::integer,0),150))::text,true) from pg_settings where name='lock_timeout';
   select * into strict event from public.hommio_event e where (e.customer_id,e.sn,e.channel,e.name)=(k,p_sn,'dtc','complete_survey')
     and e.properties->>'survey_id'=p_id::text and e.properties->>'operation_id'=p_operation::text;
   insert into hi.survey_form_version(customer_id,channel,survey_id,form_version,title,points,questions)
    values(k,'dtc',p_id,p_version,s->>'title',(s->>'points')::integer,s->'questions') on conflict do nothing;
   insert into hi.survey_submission_form(customer_id,channel,survey_id,event_id,submission_id,form_version,survey_revision)
    values(k,'dtc',p_id,event.id,(event.properties->>'submission_id')::uuid,p_version,rev);
   perform set_config('lock_timeout',previous_lock_timeout,true);
  exception when lock_not_available or integrity_constraint_violation or insufficient_privilege or undefined_table or no_data_found or too_many_rows then
   raise warning 'Survey form snapshot unavailable for completed event';
  end;
 end if;
 return result;
end $$;
revoke all on function hi.survey_form_digest(jsonb),public.hommio_demo_earn_page_versioned(text),public.hommio_demo_submit_earn_versioned(text,uuid,uuid,jsonb,text) from public,anon,authenticated,service_role;
grant execute on function public.hommio_demo_earn_page_versioned(text),public.hommio_demo_submit_earn_versioned(text,uuid,uuid,jsonb,text) to service_role;
notify pgrst,'reload schema';
commit;
