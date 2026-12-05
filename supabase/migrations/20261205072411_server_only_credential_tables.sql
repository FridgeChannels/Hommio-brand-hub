-- Brand Hub and registered-card clients use the authenticated application server.
set local lock_timeout='5s';

do $$
declare
  relation regclass;
begin
  foreach relation in array array[
    'public.fc_user_identity'::regclass, to_regclass('public.graph_apps'),
    'public.customer_shopify_config'::regclass, 'public.customer_klaviyo_config'::regclass,
    'public.hommio_integration'::regclass, 'public.hommio_brand_setting'::regclass
  ] loop
    -- graph_apps is present on the shared installation only.
    if relation is null then continue; end if;
    execute format('alter table %s enable row level security',relation);
    execute format('revoke all privileges on table %s from public,anon,authenticated',relation);
    execute format('grant select,insert,update,delete on table %s to service_role',relation);
  end loop;
end; $$;

drop policy if exists customer_shopify_config_select_server on public.customer_shopify_config;
