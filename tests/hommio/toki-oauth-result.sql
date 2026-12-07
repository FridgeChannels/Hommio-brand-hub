begin;
insert into public.customer(id) values (909827);
insert into public.customer_shopify_config(customer_id,shop_domain,status,access_token_ref)
values (909827,'example.myshopify.com','active','fixture-shopify-ref');
select public.hommio_toki_begin_pkce_auth(909827,'example.myshopify.com',repeat('a',64),'fixture-client','fixture-secret',null,repeat('v',43));
do $$
begin
  perform public.hommio_toki_take_auth(909827,repeat('a',64));
  update public.hommio_toki_oauth set last_result='shop_mismatch'
    where customer_id=909827 and consumed and state_hash=repeat('a',64);
  if (select last_result from public.hommio_toki_oauth where customer_id=909827) is distinct from 'shop_mismatch' then
    raise exception 'Failure cannot be read back';
  end if;
  perform public.hommio_toki_begin_pkce_auth(909827,'example.myshopify.com',repeat('b',64),'fixture-client','fixture-secret',null,repeat('w',43));
  update public.hommio_toki_oauth set last_result='token_rejected'
    where customer_id=909827 and consumed and state_hash=repeat('a',64);
  if exists(select from public.hommio_toki_oauth where customer_id=909827 and (last_result is not null or consumed)) then
    raise exception 'Old attempt changed the result of a new attempt';
  end if;
end $$;
rollback;
