-- Before any mapping is approved, even a fully captured answer is not a declaration.
do $$begin
 if to_regprocedure('hi.publish_survey_declarations(integer)') is null then raise exception 'missing declaration worker';end if;
 if not exists(select from hi.survey_answer_source a join hi.receipt r on r.id=a.receipt_id
 where r.source_key='f84a49e6-9cde-4511-a32b-01ba13bdd881' and a.choices=array['Vanilla']
 and (select count(*) from hi.receipt_use u where u.receipt_id=r.id)=2) then raise exception 'expected verified source not found';end if;
end $$;
