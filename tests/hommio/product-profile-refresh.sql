-- Isolated QA tenant. Caller starts a transaction and rolls it back.
do $$
declare
 s text:='hommio-p0a-demo.myshopify.com';
 product uuid:='90170000-0000-4000-8000-000000000002';
 v jsonb:='[{"gid":"gid://shopify/Product/90172","variants":[{"ref":"gid://shopify/ProductVariant/990177","sku":"MINT-01","options":{"Size":"6"}}]}]';
 snapshot_at timestamptz:=clock_timestamp()-interval '3 seconds'; result jsonb; revisions int;
begin
 if has_function_privilege('authenticated','public.hommio_apply_product_profiles(bigint,text,timestamptz,jsonb)','execute') then raise exception 'Grant';end if;
 begin
   perform public.hommio_apply_product_profiles(9017,'another.myshopify.com',snapshot_at,v);
   raise exception 'Other shop accepted';
 exception when invalid_parameter_value then null;end;
 perform public.hommio_apply_product_profiles(9017,s,snapshot_at,v);
 result:=public.hommio_product_profile(9017,s,product);
 if nullif(result#>>'{catalog,title}','') is null or result#>>'{variants,0,sku}' is distinct from 'MINT-01' or
    result->>'availability' is distinct from 'unknown' then raise exception 'Invalid profile %',result;end if;
 select count(*) into revisions from hi.object_revision where customer_id=9017;
 perform public.hommio_apply_product_profiles(9017,s,snapshot_at+interval '1 second',v);
 if revisions<>(select count(*) from hi.object_revision where customer_id=9017) then raise exception 'Identical input duplicated';end if;
 perform public.hommio_apply_product_profiles(9017,s,snapshot_at+interval '2 seconds',jsonb_set(v,'{0,variants}','[]'));
 perform public.hommio_apply_product_profiles(9017,s,snapshot_at,v);
 if public.hommio_product_profile(9017,s,product)->'variants' is distinct from '[]'::jsonb then raise exception 'Stale revival';end if;
end $$;
