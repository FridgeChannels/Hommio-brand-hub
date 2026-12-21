-- Internal QA review. Only a current, explicitly identified reviewed mapping may be withdrawn or superseded.
begin;
create or replace function hi.revise_survey_mapping(k bigint,ch text,sc uuid,expected uuid,new_value text,reviewer text)
returns uuid language plpgsql set search_path='' as $$
declare m hi.question_map; replacement uuid; boundary timestamptz;
begin
 if nullif(trim(reviewer),'') is null or (new_value is not null and nullif(trim(new_value),'') is null) then raise exception 'Invalid review';end if;
 select * into strict m from hi.question_map where (customer_id,channel,scope_id,id)=(k,ch,sc,expected) and reviewed_by is not null for update;
 if m.withdrawn_at is not null then raise exception 'This mapping changed; refresh before reviewing' using errcode='40001';end if;
 if new_value=m.value_code then return m.id;end if;
 boundary:=clock_timestamp();
 update hi.question_map set withdrawn_at=boundary,withdrawn_by=reviewer where (customer_id,channel,scope_id,id)=(k,ch,sc,expected);
 if new_value is not null then
  insert into hi.question_map(customer_id,channel,scope_id,survey_id,question_id,question_rev,option_key,value_code,definition_id,subject_kind,ttl,snapshot_hash,approved_at,reviewed_by)
  values(k,ch,sc,m.survey_id,m.question_id,m.question_rev,m.option_key,new_value,m.definition_id,m.subject_kind,m.ttl,m.snapshot_hash,boundary,reviewer)
  returning id into replacement;
 end if;
 return replacement;
end $$;
revoke all on function hi.revise_survey_mapping(bigint,text,uuid,uuid,text,text) from public,anon,authenticated,service_role;
commit;
