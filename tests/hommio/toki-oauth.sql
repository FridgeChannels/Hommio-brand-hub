-- Run in a rollback-only transaction in the isolated TOKI fixture.
do $$ begin
  if current_database() <> 'hommio_toki_flow_1203' then raise exception 'Use the local TOKI test database.'; end if;
end $$;
insert into public.customer_shopify_config(customer_id,shop_domain,status,access_token_ref)
values (1,'qa.myshopify.com','active','fixture-shopify-ref');
delete from public.hommio_points_provider where customer_id=1;
select public.hommio_toki_begin_auth(1,'qa.myshopify.com',repeat('1',64),'client','secret','https://tea.example/rewards');
do $$ declare ticket jsonb; leased jsonb; begin
  if public.hommio_toki_take_auth(2,repeat('1',64)) is not null then raise exception 'Wrong tenant consumed ticket'; end if;
  ticket:=public.hommio_toki_take_auth(1,repeat('1',64));
  if ticket->>'clientSecret' is distinct from 'secret' or public.hommio_toki_take_auth(1,repeat('1',64)) is not null then raise exception 'State replay';end if;
  perform public.hommio_toki_activate_oauth(1,'qa.myshopify.com','toki-1',repeat('1',64),
    '{"accessToken":"old","refreshToken":"refresh","clientId":"client","clientSecret":"secret","expiresAt":1}',
    '[{"tier_id":"gold","name":"Gold","is_active":true,"sort_order":1,"benefits":["Double points"]}]');
  if not exists(select from public.hommio_toki_membership where customer_id=1 and tier_id='gold' and benefits='["Double points"]') then raise exception 'Missing tier';end if;
  leased:=public.hommio_toki_access(1,'one',null);
  if leased->>'refreshToken' is distinct from 'refresh' or public.hommio_toki_access(1,'two',null) is not null then raise exception 'Refresh lease';end if;
  begin
    perform public.hommio_toki_access(1,'two','{"accessToken":"wrong"}');
    raise exception 'Stale writer accepted';
  exception when sqlstate '55000' then null; end;
  perform public.hommio_toki_access(1,'one','{"accessToken":"new","expiresAt":8670000000000,"refreshToken":"rotated","clientId":"client","clientSecret":"secret"}');
  if public.hommio_toki_access(1,'three',null)->>'accessToken' is distinct from 'new' then raise exception 'Refresh lost';end if;
  if has_table_privilege('authenticated','public.hommio_integration','UPDATE') or has_table_privilege('anon','public.hommio_integration','SELECT') then raise exception 'Connection exposed to client roles';end if;
  if has_function_privilege('anon','public.hommio_toki_access(bigint,text,jsonb)','EXECUTE') then raise exception 'Public secret access';end if;
end $$;

do $$ declare nonce text:=repeat('2',64);begin
  update public.hommio_toki_oauth set refresh_owner='current' where customer_id=1;
  if public.hommio_toki_reject_refresh(1,'stale') then raise exception 'Stale rejection marked the current grant';end if;
  if not public.hommio_toki_reject_refresh(1,'current') then raise exception 'Lost current rejection';end if;
  if not exists(select from public.hommio_integration where customer_id=1 and provider='toki' and status='ready' and toki_reauthorization_required) then raise exception 'Failed to preserve program ownership while requiring reauthorization';end if;
  begin
    perform public.hommio_toki_access(1,'reader',null);
    raise exception 'Revoked grant still usable';
  exception when sqlstate '55000' then null; end;
  perform public.hommio_toki_begin_auth(1,'qa.myshopify.com',nonce,'client','new-secret','https://tea.example/rewards');
  perform public.hommio_toki_take_auth(1,nonce);
  perform public.hommio_toki_activate_oauth(1,'qa.myshopify.com','toki-1',nonce,'{"accessToken":"fresh","refreshToken":"rotated","expiresAt":8670000000000}','[]');
  if public.hommio_toki_access(1,'reader',null)->>'accessToken' is distinct from 'fresh' or public.hommio_toki_reject_refresh(1,'current') then raise exception 'Reauthorization did not supersede the failed refresh';end if;
  if has_function_privilege('authenticated','public.hommio_toki_reject_refresh(bigint,text)','EXECUTE') or has_function_privilege('anon','public.hommio_toki_reject_refresh(bigint,text)','EXECUTE') then raise exception 'Grant rejection exposed to public';end if;
end $$;
