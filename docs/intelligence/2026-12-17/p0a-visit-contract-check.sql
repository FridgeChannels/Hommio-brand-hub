begin;
-- This card is now enrolled by the separate local fixture. Recreate the
-- unconfigured-route precondition inside this rollback-only check.
update hi.route set ends_at=statement_timestamp()
where (customer_id,channel,scope_id,sn,slot)=(9017,'dtc','81196562-ac21-40b1-a328-ab0d48025405','DEMO-P0A-COMMERCE','p0a.collect') and ends_at is null;
do $$ begin
 if public.hommio_p0a_observe(9017,'DEMO-P0A-COMMERCE','81196562-ac21-40b1-a328-ab0d48025405','demo',null,null,null,null) is distinct from '{"enabled":false}'::jsonb then raise exception 'Unconfigured observer enabled';end if;
end $$;
rollback;
