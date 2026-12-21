begin;
do $$ begin
 if has_function_privilege('anon','public.hommio_demo_community_save(text,uuid,boolean,uuid)','execute') or
 has_table_privilege('authenticated','hi.community_save_operation','select') then raise exception 'private operation exposed';end if;
 if public.hommio_community_save_report(1,'dtc','DEMO-P0A-SAVED') is not null then raise exception 'other brand matched';end if;
end $$;
select public.hommio_set_community_save('DEMO-P0A-SAVED','90170000-0000-4000-8000-000000000031',true);
do $$ declare row jsonb:=public.hommio_community_save_report(9017,'dtc','DEMO-P0A-SAVED')#>'{posts,0}';
begin if row->'currentSaved' is distinct from 'null'::jsonb or row->>'everSaved' is distinct from 'true' then raise exception 'unverified state projected %',row;end if;end $$;
rollback;
begin;
update hi.permission p set revoked_at=statement_timestamp() from hi.subject s where (s.customer_id,s.channel,s.scope_id,s.id)=(p.customer_id,p.channel,p.scope_id,p.subject_id)
 and s.sn='DEMO-P0A-SAVED' and p.policy_version='local-community-analysis-v1';
do $$ declare o uuid:=gen_random_uuid(); cutoff timestamptz;
begin
 if (public.hommio_community_save_report(9017,'dtc','DEMO-P0A-SAVED')->>'coverage') is distinct from 'unknown' then raise exception 'current evidence after revocation';end if;
 select max(recorded_at) into cutoff from hi.receipt_use where source_subject_id in(select id from hi.subject where sn='DEMO-P0A-SAVED');
 if (public.hommio_community_save_report(9017,'dtc','DEMO-P0A-SAVED',cutoff)->>'coverage') is distinct from 'unknown' then raise exception 'historical evidence after revocation';end if;
 if (public.hommio_demo_community_save('DEMO-P0A-SAVED','90170000-0000-4000-8000-000000000031',true,o)->>'changed') is distinct from 'true' then raise exception 'service interrupted';end if;
 if (select array_agg(u.purpose) from hi.receipt r join hi.receipt_use u on r.id=u.receipt_id where r.source_key=o::text) is distinct from array['service'] then raise exception 'incorrect purposes';end if;
end $$;
rollback;
