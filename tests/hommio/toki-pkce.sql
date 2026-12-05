-- Exercise the actual merchant authorization routines with a fixture store and verifier.
begin;
insert into public.customer(id) values (909826);
insert into public.customer_shopify_config(customer_id,shop_domain,status,access_token_ref)
values (909826,'example.myshopify.com','active','fixture-shopify-reference');
do $$
declare
  started_hash text:=repeat('a',64);
  verifier text:=repeat('v',43);
  ticket jsonb;
begin
  if has_function_privilege('anon','public.hommio_toki_begin_pkce_auth(bigint,text,text,text,text,text,text)','execute')
     or has_function_privilege('authenticated','public.hommio_toki_begin_pkce_auth(bigint,text,text,text,text,text,text)','execute')
     or not has_function_privilege('service_role','public.hommio_toki_begin_pkce_auth(bigint,text,text,text,text,text,text)','execute') then
    raise exception 'Unexpected PKCE runtime grants';
  end if;
  perform public.hommio_toki_begin_pkce_auth(909826,'example.myshopify.com',started_hash,'fixture-client','fixture-secret',null,verifier);
  if public.hommio_toki_take_auth(909826,repeat('b',64)) is not null then
    raise exception 'Another state consumed the ticket';
  end if;
  ticket:=public.hommio_toki_take_auth(909826,started_hash);
  if ticket->>'codeVerifier' is distinct from verifier or ticket->>'shop' is distinct from 'example.myshopify.com' then
    raise exception 'Valid ticket did not return its original verifier and shop';
  end if;
  if public.hommio_toki_take_auth(909826,started_hash) is not null then
    raise exception 'PKCE ticket can be replayed';
  end if;
  if public.fc_vault_resolve_secret('HOMMIO_TOKI_PENDING_909826') is distinct from '{}' then
    raise exception 'Consumed verifier remains in the pending entry';
  end if;
  begin
    perform public.hommio_toki_begin_pkce_auth(909826,'example.myshopify.com',started_hash,'fixture-client','fixture-secret',null,'short');
    raise exception 'Invalid verifier accepted';
  exception when sqlstate '22023' then null;
  end;
end $$;
rollback;
