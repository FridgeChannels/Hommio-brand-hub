-- QA read-back, explicit removal, isolated channels and wallet overrides. All writes roll back.
begin;
do $$
declare
  tenant constant bigint := 826;
  peer constant bigint := 824;
  before_peer jsonb := public.hommio_brand_appearance(peer);
  shop_url text := (select 'https://'||lower(shop_domain)||'/' from public.customer_shopify_config
    where customer_id=tenant and status='active' and shop_domain ~* '^[a-z0-9][a-z0-9-]*\.myshopify\.com$');
  appearance jsonb;
begin
  if not (select relrowsecurity from pg_class where oid='public.hommio_brand_setting'::regclass)
     or has_table_privilege('anon','public.hommio_brand_setting','update')
     or has_table_privilege('authenticated','public.hommio_brand_setting','insert') then raise exception 'Brand defaults may be overwritten outside the tenant API'; end if;
  if not has_table_privilege('service_role','public.hommio_brand_setting','update') then raise exception 'Service role cannot save the brand'; end if;
  insert into public.hommio_brand_setting(customer_id,brand_name,brand_logo_url,brand_wordmark_url,website_url,primary_color,secondary_color,wallet_logo_url)
    values(tenant,'Brand Identity QA','https://brand.example/logo.png','https://brand.example/wordmark.png','https://brand.example/about','#123456','#FEDCBA','https://brand.example/points.png')
    on conflict(customer_id) do update set brand_name=excluded.brand_name,brand_logo_url=excluded.brand_logo_url,brand_wordmark_url=excluded.brand_wordmark_url,
      website_url=excluded.website_url,primary_color=excluded.primary_color,secondary_color=excluded.secondary_color,wallet_logo_url=excluded.wallet_logo_url;
  appearance:=public.hommio_brand_appearance(tenant);
  if (appearance - 'websiteUrl') is distinct from '{"name":"Brand Identity QA","logoUrl":"https://brand.example/logo.png","wordmarkUrl":"https://brand.example/wordmark.png","primaryColor":"#123456","secondaryColor":"#FEDCBA"}'::jsonb or
     appearance->>'websiteUrl' is distinct from shop_url then
    raise exception 'Appearance fields or the active Shopify URL did not round-trip';
  end if;
  if public.hommio_for_you_presentation(tenant,'dtc')->'appearance' is distinct from appearance or
     public.hommio_for_you_presentation(tenant,'amazon')->'appearance' is distinct from appearance then raise exception 'Channel mismatch'; end if;
  if public.hommio_wallet_brand_settings(tenant)->'appearance' is distinct from appearance or
     public.hommio_wallet_brand_settings(tenant)->>'logoUrl' is distinct from 'https://brand.example/points.png' then raise exception 'Wallet override lost'; end if;
  update public.hommio_brand_setting set brand_wordmark_url=null,brand_logo_url=null where customer_id=tenant;
  if public.hommio_brand_appearance(tenant) ?| array['wordmarkUrl','logoUrl'] then raise exception 'Cleared image reappeared'; end if;
  if public.hommio_brand_appearance(peer) is distinct from before_peer then raise exception 'Brand isolation broken'; end if;
  if has_function_privilege('anon','public.hommio_brand_appearance(bigint)','execute') or has_function_privilege('authenticated','public.hommio_wallet_brand_settings(bigint)','execute')
     or not has_function_privilege('service_role','public.hommio_brand_appearance(bigint)','execute') then raise exception 'Incorrect function grants'; end if;
end $$;
rollback;
