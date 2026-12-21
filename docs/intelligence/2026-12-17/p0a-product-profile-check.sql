begin;
do $$declare d jsonb;
begin
 d:=public.hommio_product_profile(9017,'hommio-p0a-demo.myshopify.com','90170000-0000-4000-8000-000000000001');
 if d is null or not exists(select from jsonb_array_elements(d->'variants') v where v->>'sku'='00017' and v#>>'{options,Flavor}'='Vanilla')
 or d->'offers'<>'[]' or d->>'availability' is distinct from 'unknown' then raise exception 'Variant or market source mismatch';end if;
 if public.hommio_product_profile(9018,'hommio-p0a-demo.myshopify.com','90170000-0000-4000-8000-000000000001') is not null then raise exception 'Wrong brand';end if;
end $$;
rollback;
