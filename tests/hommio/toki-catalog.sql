\set ON_ERROR_STOP on
begin;
do $$
declare
  sync_role_privileges boolean;
  connection_at timestamptz := clock_timestamp();
begin
  if current_database() <> 'hommio_toki_flow_1203' then
    raise exception 'Use the dedicated Toki QA database.';
  end if;
  sync_role_privileges := has_table_privilege('service_role','public.hommio_toki_catalog','SELECT')
    and not has_table_privilege('anon','public.hommio_toki_catalog','SELECT')
    and not has_function_privilege('authenticated','public.hommio_replace_toki_catalog(bigint,text,text,timestamptz,timestamptz,jsonb)','EXECUTE');
  if not sync_role_privileges then raise exception 'Toki sync permissions differ from the service-only contract'; end if;
  insert into public.customer_shopify_config (customer_id,shop_domain,status,is_active)
    values (1,'qa-catalog.myshopify.com','active',true);
  delete from public.hommio_points_provider where customer_id = 1;
  insert into public.hommio_integration (customer_id,provider,status,secret_ref,checked_at,toki_shop_domain)
    values (1,'toki','ready','qa-ref',connection_at,'qa-catalog.myshopify.com');
  perform public.hommio_replace_toki_catalog(1,'qa-catalog.myshopify.com','qa-ref',connection_at,now(),'[{"id":"shipping","points":null}]');
  perform public.hommio_replace_toki_catalog(1,'qa-catalog.myshopify.com','qa-ref',connection_at,now()-interval '5 seconds','[]');
  if not exists (select from public.hommio_toki_catalog where customer_id = 1
      and entries @> '[{"id":"shipping","points":null}]') then raise exception 'Older sync overwrote the catalog'; end if;
  begin
    perform public.hommio_replace_toki_catalog(1,'different.myshopify.com','qa-ref',connection_at,now(),'[]');
    raise exception 'Wrong shop sync accepted';
  exception when sqlstate '55000' then null;
  end;
  begin
    perform public.hommio_replace_toki_catalog(2,'qa-catalog.myshopify.com','qa-ref',connection_at,now(),'[]');
    raise exception 'Wrong brand sync accepted';
  exception when sqlstate '55000' then null;
  end;
  begin
    perform public.hommio_replace_toki_catalog(1,'qa-catalog.myshopify.com','qa-ref',connection_at - interval '1 second',now(),'[]');
    raise exception 'Rotated connection accepted';
  exception when sqlstate '55000' then null;
  end;
  perform public.hommio_replace_toki_catalog(1,'qa-catalog.myshopify.com','qa-ref',connection_at,now()+interval '5 seconds','[]');
  if not exists (select from public.hommio_toki_catalog where customer_id = 1 and entries = '[]') then
    raise exception 'A complete empty sync did not remove obsolete rewards';
  end if;
  raise notice 'PASS: permission isolation, atomic replacement, ordering, wrong shop, wrong brand and changed authorization';
end $$;
rollback;

begin;
do $$
declare
  started timestamptz := clock_timestamp();
  settings record;
begin
  if current_database() <> 'hommio_toki_flow_1203' then raise exception 'Use the dedicated Toki QA database.'; end if;
  insert into public.customer_shopify_config(customer_id,shop_domain,status,is_active) values(1,'qa-catalog.myshopify.com','active',true);
  begin
    perform public.hommio_activate_toki_catalog(1,'fake-key','qa-catalog.myshopify.com','shop-id',started,'[]','https://qa.example',true);
    raise exception 'Existing Hommio points were overridden';
  exception when sqlstate '55000' then null;
  end;
  delete from public.hommio_points_provider where customer_id=1;
  begin
    perform public.hommio_activate_toki_catalog(1,'fake-key','qa-catalog.myshopify.com','shop-id',started,'{}','https://qa.example',true);
    raise exception 'Partial snapshot should have rolled back';
  exception when check_violation then null;
  end;
  if exists(select from public.hommio_integration where customer_id=1 and provider='toki') or
     exists(select from public.hommio_points_provider where customer_id=1) then raise exception 'Partial account state persisted'; end if;

  perform public.hommio_activate_toki_catalog(1,'fake-key','qa-catalog.myshopify.com','shop-id',started,
    '[{"id":"vip","title":"Tea","points":120.5}]','https://qa.example',true);
  select * into settings from public.hommio_integration where customer_id=1 and provider='toki';
  if settings.status is distinct from 'ready' or settings.toki_provider_shop_id is distinct from 'shop-id'
    or not exists(select from public.hommio_toki_catalog where customer_id=1 and wallet_published and
      entries @> '[{"id":"vip","points":120.5}]') then raise exception 'Activation did not persist verified prices'; end if;
  begin
    perform public.hommio_activate_toki_catalog(1,'fake-other-key','qa-catalog.myshopify.com','another-id',clock_timestamp(),'[]','https://qa.example',true);
    raise exception 'Other Toki shop accepted';
  exception when sqlstate '55000' then null;
  end;
  perform public.hommio_activate_toki_catalog(1,'fake-rotated-key','qa-catalog.myshopify.com','shop-id',clock_timestamp(),'[]','https://qa.example',true);
  begin
    perform public.hommio_refresh_toki_catalog(1,'qa-catalog.myshopify.com','shop-id',settings.checked_at,
      started,'[{"id":"stale"}]','https://qa.example',true);
    raise exception 'A request with the old key was allowed to sync';
  exception when sqlstate '55000' then null;
  end;
  raise notice 'PASS: stable-shop rotation, priced activation, rollback, source lock and stale-key guard';
end $$;
rollback;
