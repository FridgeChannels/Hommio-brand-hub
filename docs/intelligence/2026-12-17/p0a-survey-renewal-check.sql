-- Only synthetic records in rolled-back transactions. Check both actual read paths.
begin;
create temporary view base_grant as
select p.* from hi.permission p join hi.receipt_use u on u.permission_id=p.id and u.purpose='analysis'
join hi.receipt r on r.id=u.receipt_id and r.source_key='f84a49e6-9cde-4511-a32b-01ba13bdd881';
create function pg_temp.renew(step integer, parent uuid, effective timestamptz, available timestamptz) returns uuid language sql as $$
 insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,effective_at,available_at,expires_at,state,supersedes)
 select customer_id,channel,scope_id,subject_id,purpose,policy_version,gen_random_uuid(),revision+step,effective,available,expires_at+step*interval '1 day','allow',parent from base_grant returning id;
$$;
create function pg_temp.check_read(label text, allowed boolean) returns void language plpgsql as $$
declare cov text; inputs integer;
begin
 select public.hommio_survey_declarations_by_sn(9017,'dtc','DEMO-P0A-DECLARED')->>'coverage' into cov;
 select count(*) into inputs from hi.survey_choice_inputs where response_id='c49d8e88-3224-44a8-85b2-f3afa7d27b7a';
 if cov is distinct from (case when allowed then 'observed' else 'unknown' end) or inputs<>allowed::integer then
  raise exception '%: expected %, got coverage % and inputs %',label,allowed,cov,inputs;
 end if;
 raise notice 'passed %',label;
end $$;
select pg_temp.check_read('original',true);
select pg_temp.renew(1,id,statement_timestamp()-interval '10 seconds',statement_timestamp()-interval '10 seconds') from base_grant;
select pg_temp.check_read('one continuous revision',true);
savepoint first_renewal;
select pg_temp.renew(2,p.id,statement_timestamp()-interval '3 seconds',statement_timestamp()-interval '3 seconds') from base_grant b join hi.permission p on p.supersedes=b.id;
select pg_temp.check_read('two continuous revisions',true);
rollback to first_renewal;
update hi.permission p set supersedes=null from base_grant b where p.supersedes=b.id;
select pg_temp.check_read('unlinked replacement',false);
rollback to first_renewal;
update hi.permission p set revision=p.revision+1 from base_grant b where p.supersedes=b.id;
select pg_temp.check_read('missing revision',false);
rollback to first_renewal;
update hi.permission p set expires_at=statement_timestamp()-interval '2 minutes' from base_grant b where p.id=b.id;
select pg_temp.check_read('expired before renewal was known',false);
rollback to first_renewal;
update hi.permission p set history_from=statement_timestamp()-interval '4 seconds' from base_grant b where p.supersedes=b.id;
select pg_temp.check_read('narrowed historical window',false);
rollback to first_renewal;
update hi.permission p set policy_version='different-survey-policy' from base_grant b where p.supersedes=b.id;
select pg_temp.check_read('policy changed',false);
rollback to first_renewal;
update hi.permission p set revoked_at=statement_timestamp() from base_grant b where p.supersedes=b.id;
select pg_temp.check_read('latest grant revoked',false);
rollback to first_renewal;
update hi.permission p set state='deny' from base_grant b where p.id=b.id;
select pg_temp.check_read('original grant no longer valid',false);
rollback to first_renewal;
update hi.permission p set state='withdrawn' from base_grant b where p.supersedes=b.id;
select pg_temp.renew(2,p.id,statement_timestamp()-interval '2 seconds',statement_timestamp()-interval '2 seconds') from base_grant b join hi.permission p on p.supersedes=b.id;
select pg_temp.check_read('a later allow cannot bridge withdrawal',false);
rollback to first_renewal;
update hi.permission p set expires_at=statement_timestamp()-interval '1 second' from base_grant b where p.supersedes=b.id;
select pg_temp.check_read('expired latest cannot fall back',false);
rollback to first_renewal;
update hi.permission p set history_until=(select r.occurred_at from hi.receipt r where r.source_key='f84a49e6-9cde-4511-a32b-01ba13bdd881'),history_from=b.effective_at
 from base_grant b where p.supersedes=b.id;
select pg_temp.check_read('history end excludes exact action instant',false);
rollback;
