\set ON_ERROR_STOP on
begin;
do $$ declare event uuid:=gen_random_uuid(); r jsonb;
begin
 r:=public.hommio_capture_demo_open(9017,'DEMO-P0A-OPEN',event);
 if r->>'outcome' is distinct from 'recorded' then raise exception 'new event missing';end if;
 if public.hommio_capture_demo_open(9017,'DEMO-P0A-OPEN',event)->>'outcome' is distinct from 'duplicate' then raise exception 'id replay';end if;
 if public.hommio_capture_demo_open(9017,'DEMO-P0A-QA',event)->>'outcome' is distinct from 'conflict' then raise exception 'cross-card replay';end if;
 if (select count(*) from hi.receipt where customer_id=9017 and source_kind='registered_open' and source_key=event::text)<>1 then raise exception 'receipt cardinality';end if;
 if (select count(*) from hi.receipt_use u join hi.receipt r using(customer_id,channel,scope_id) where u.receipt_id=r.id and r.source_kind='registered_open' and r.source_key=event::text)<>2 then raise exception 'missing service or analysis use';end if;
end $$;
rollback;
