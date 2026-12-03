alter table public.hommio_brand_setting
  add column if not exists wallet_logo_url text
    check (wallet_logo_url is null or wallet_logo_url ~* '^https://[^[:space:]/@]+([/?#][^[:space:]]*)?$'),
  add column if not exists wallet_shop_url text
    check (wallet_shop_url is null or wallet_shop_url ~* '^https://[^[:space:]/@]+([/?#][^[:space:]]*)?$');

comment on column public.hommio_brand_setting.wallet_logo_url is 'Brand-managed artwork on the DTC consumer points card.';
comment on column public.hommio_brand_setting.wallet_shop_url is 'Brand storefront destination for the issued DTC coupon Shop Now action.';
