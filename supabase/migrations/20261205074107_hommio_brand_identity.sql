-- All reads and writes of the settings row go through the tenant-checked server.
-- Older installations granted table-wide access when the table was created.
alter table public.hommio_brand_setting enable row level security;
revoke all on table public.hommio_brand_setting from public,anon,authenticated;
grant select,insert,update on table public.hommio_brand_setting to service_role;
create policy hommio_brand_setting_service on public.hommio_brand_setting
  for all to service_role using (true) with check (true);

-- A non-null brand_name marks an explicitly saved identity. Null assets in that
-- identity are deliberate removals, including for brands with older FC images.
alter table public.hommio_brand_setting
  add column brand_name text check (brand_name is null or (brand_name=btrim(brand_name) and length(brand_name) between 1 and 60)),
  add column brand_logo_url text check (brand_logo_url is null or brand_logo_url ~* '^https://[^[:space:]/@]+([/?#][^[:space:]]*)?$'),
  add column brand_wordmark_url text check (brand_wordmark_url is null or brand_wordmark_url ~* '^https://[^[:space:]/@]+([/?#][^[:space:]]*)?$'),
  add column primary_color text check (primary_color is null or primary_color ~* '^#[0-9a-f]{6}$'),
  add column secondary_color text check (secondary_color is null or secondary_color ~* '^#[0-9a-f]{6}$'),
  add column website_url text check (website_url is null or website_url ~* '^https?://[^[:space:]/@]+([/?#][^[:space:]]*)?$');

create function public.hommio_brand_appearance(p_customer bigint)
returns jsonb language sql stable security invoker set search_path='' as $$
  select coalesce(
    (select jsonb_strip_nulls(jsonb_build_object('name',s.brand_name,'logoUrl',s.brand_logo_url,
       'wordmarkUrl',s.brand_wordmark_url,'websiteUrl',s.website_url,'primaryColor',s.primary_color,'secondaryColor',s.secondary_color))
     from public.hommio_brand_setting s where s.customer_id=p_customer and s.brand_name is not null),
    (select jsonb_strip_nulls(jsonb_build_object('name',nullif(btrim(p.brand_name),''),
       'logoUrl',case when p.brand_logo ~* '^https://[^[:space:]/@]+([/?#][^[:space:]]*)?$' then p.brand_logo end,
       'wordmarkUrl',case when p.brand_wordmark_url ~* '^https://[^[:space:]/@]+([/?#][^[:space:]]*)?$' then p.brand_wordmark_url end,
       'websiteUrl',case when p.website ~* '^https?://[^[:space:]/@]+([/?#][^[:space:]]*)?$' then p.website end,
       'primaryColor',p.primary_color,'secondaryColor',p.secondary_color))
     from public.customer c join public.magnet_brand_param p on
       (c.status=3 and p.customer_id=c.id) or (c.status=1 and p.magnet_sn in ('DA9V3EG9QG','E2V5TQGYE8')
         and exists(select from public.magnet m where (m.customer_id,m.id)=(c.id,p.magnet_id)))
     where c.id=p_customer order by p.id limit 1)
  )
$$;

create or replace function public.hommio_for_you_presentation(p_customer bigint,p_channel text)
returns jsonb language sql stable security invoker set search_path='' as $$
 with shop as (
   select storefront_origin,storefront_shop_domain from public.hommio_channel_content where customer_id=p_customer and channel='dtc'
 )
 select jsonb_build_object(
   'appearance',public.hommio_brand_appearance(p_customer),
   'storefront',(select jsonb_build_object('origin',storefront_origin,'domain',storefront_shop_domain) from shop where p_channel='dtc' and storefront_shop_domain is not null),
   'dtcTag',(select tag from public.hommio_tracking where customer_id=p_customer and channel='dtc'),
   'amazonTag',(select tag from public.hommio_tracking where customer_id=p_customer and channel='amazon'),
   'amazonOffers',case when p_channel='amazon' then public.hommio_amazon_catalog_offers(p_customer) end,
   'shopOrigins',jsonb_build_array((select storefront_origin from shop),(select 'https://'||storefront_shop_domain from shop),
       (select 'https://'||shop_domain from public.customer_shopify_config where customer_id=p_customer and status='active'))
 )
$$;

create function public.hommio_wallet_brand_settings(p_customer bigint)
returns jsonb language sql stable security invoker set search_path='' as $$
  select jsonb_build_object('appearance',public.hommio_brand_appearance(p_customer),
    'logoUrl',s.wallet_logo_url,'shopUrl',s.wallet_shop_url)
  from (values(p_customer)) c(id) left join public.hommio_brand_setting s on s.customer_id=c.id
$$;

create or replace function public.hommio_card_quikr_menu(p_sn text)
returns jsonb language sql stable security invoker set search_path='' as $$
  with ctx as materialized (
    select c.*,public.hommio_brand_appearance(c.customer_id) as appearance from public.hommio_card_context(p_sn) c
  )
  select jsonb_build_object('brand',coalesce(c.appearance->>'name',c.brand),'appearance',c.appearance,'channel',c.channel,'rows',coalesce((
    select jsonb_agg(jsonb_build_object('shortcut',l.shortcut,'title',l.title))
    from public.hommio_quikr_link l where (l.customer_id,l.channel)=(c.customer_id,c.channel) and l.shortcut is not null
  ),'[]'::jsonb)) from ctx c
$$;

revoke all on function public.hommio_brand_appearance(bigint),public.hommio_wallet_brand_settings(bigint) from public,anon,authenticated;
grant execute on function public.hommio_brand_appearance(bigint),public.hommio_wallet_brand_settings(bigint) to service_role;
notify pgrst,'reload schema';
