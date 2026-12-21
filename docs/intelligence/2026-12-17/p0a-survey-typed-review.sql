-- Synthetic, scoped approvals only. finish=0 approves Cocoa and rating; finish=1 also approves Vanilla.
begin;
create temporary view selected_source as select a.* from hi.survey_answer_source a
join hi.receipt r on (r.customer_id,r.channel,r.scope_id,r.id)=(a.customer_id,a.channel,a.scope_id,a.receipt_id)
join public.hommio_event e on e.id::text=r.source_key and e.customer_id=r.customer_id and e.channel=r.channel
where e.customer_id=9017 and e.channel='dtc' and e.sn='DEMO-P0A-TYPED' and a.survey_id='90170000-0000-4000-8000-000000008302';
do $$begin if (select count(*) from selected_source)<>2 then raise exception 'Expected the two real engineering responses';end if;end $$;
insert into hi.definition(customer_id,channel,scope_id,domain,namespace,code,version,subject_kind,data_type,allowed_uses,operators,rule_hash,schema_spec,ttl,valid_from,description)
select customer_id,channel,scope_id,'property','survey_typed',answer_kind,1,'card',case answer_kind when 'rating' then 'integer' else 'text' end,
 array['analysis'],array['eq'],extensions.digest(answer_kind,'sha256'),case answer_kind when 'rating' then '{"ratingScale":5}'::jsonb else '{"cardinality":"many"}'::jsonb end,
 interval '30 days',clock_timestamp(),case answer_kind when 'rating' then 'Selection rating' else 'Flavors selected on the survey' end from selected_source
on conflict(customer_id,channel,scope_id,domain,namespace,code,version) do nothing;
insert into hi.question_map(customer_id,channel,scope_id,survey_id,question_id,question_rev,option_key,value_code,definition_id,subject_kind,ttl,snapshot_hash,approved_at,reviewed_by)
select a.customer_id,a.channel,a.scope_id,a.survey_id,a.question_id,a.question_rev,c,lower(c),d.id,'card',interval '30 days',decode(a.form_version,'hex'),clock_timestamp(),'local-typed-test'
from selected_source a cross join lateral unnest(a.choices) c join hi.definition d on true where (d.customer_id,d.channel,d.scope_id,d.namespace,d.code)=
(a.customer_id,a.channel,a.scope_id,'survey_typed',a.answer_kind) and (c in ('4','Cocoa') or (:finish=1 and c='Vanilla')) on conflict do nothing;
commit;
