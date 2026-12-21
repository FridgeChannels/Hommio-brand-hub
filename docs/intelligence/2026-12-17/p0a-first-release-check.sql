begin;
do $$ declare sc uuid:='81196562-ac21-40b1-a328-ab0d48025405';p uuid;d jsonb;
begin
 d:=public.hommio_first_profile(9017,sc,'card','DEMO-P0A-COMMERCE','demo',null);
 if d->>'kind' is distinct from 'card' or jsonb_array_length(d->'timeline')<1 then raise exception 'Missing card activity';end if;
 select id into strict p from hi.subject where (customer_id,channel,scope_id,kind)=(9017,'dtc',sc,'person');
 d:=public.hommio_first_profile(9017,sc,'person',p::text,'demo',null);
 if d->>'kind' is distinct from 'person' or not exists(select from jsonb_array_elements(d->'timeline') t where t->>'name'='order_paid') then raise exception 'Missing verified personal order';end if;
 if exists(select from jsonb_array_elements(d->'timeline') t where t->>'name'='product_impression') then raise exception 'Shared card commerce entered personal profile';end if;
 if public.hommio_first_profile(9018,sc,'card','DEMO-P0A-COMMERCE','demo',null) is not null then raise exception 'Tenant mismatch';end if;
 if public.hommio_first_profile(9017,sc,'product','90170000-0000-4000-8000-000000000001','demo',null)#>>'{product,variants,0,sku}' is null then raise exception 'Missing catalog variant';end if;
end $$;
rollback;
