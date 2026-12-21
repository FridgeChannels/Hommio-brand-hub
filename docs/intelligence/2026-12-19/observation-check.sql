begin;
do $$declare
 sc uuid:='81196562-ac21-40b1-a328-ab0d48025405';sn text:='DEMO-P0A-COMMERCE'; action uuid:=gen_random_uuid();
 payload jsonb:=jsonb_build_object('surface','home','visit',gen_random_uuid()); stamp timestamptz:=statement_timestamp();one jsonb; two jsonb;d jsonb;
begin
 one:=public.hommio_p0a_observe(9017,sn,sc,'demo',action,'surface_open',stamp,payload);
 two:=public.hommio_p0a_observe(9017,sn,sc,'demo',action,'surface_open',stamp,payload);
 if one->>'eventId' is distinct from action::text or one<>two then raise exception 'No idempotent event receipt: %',one;end if;
 if public.hommio_p0a_observe(9017,sn,sc,'demo',action,'coupon_open',stamp,payload)->>'conflict' is distinct from 'true' then raise exception 'Conflicting replay accepted';end if;
 if public.hommio_p0a_observe(9017,sn,sc,'live',null,null,null,null)<>'{"enabled":false}' then raise exception 'Demo crossed environments';end if;
 d:=public.hommio_first_profile(9017,sc,'card',sn,'demo',null);
 if (select count(*) from jsonb_array_elements(d->'timeline') x where x->>'id'=action::text)<>1 then raise exception 'Timeline mismatch';end if;
 stamp:=statement_timestamp()+interval '2 seconds';action:=gen_random_uuid();
 one:=public.hommio_p0a_observe(9017,sn,sc,'demo',action,'bookmark_remove',stamp,payload);
 two:=public.hommio_p0a_observe(9017,sn,sc,'demo',action,'bookmark_remove',stamp,payload);
 if one->>'eventId' is distinct from action::text or one<>two then raise exception 'Near-future phone clock lost action';end if;
 if (select occurred_at from hi.receipt where id=(one->>'receiptId')::uuid)>statement_timestamp() then raise exception 'Stored future activity';end if;
 update hi.control set mode='off' where (customer_id,channel,scope_id,feature)=(9017,'dtc',sc,'p0a');
 if public.hommio_p0a_observe(9017,sn,sc,'demo',null,null,null,null)<>'{"enabled":false}' then raise exception 'Stop failed';end if;
 if exists(select from hi.p0a_readable_action where action_id=action) then raise exception 'Disabled action exposed';end if;
end $$;
rollback;
