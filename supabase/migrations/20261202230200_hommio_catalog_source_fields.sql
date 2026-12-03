alter table public.hommio_product
  add column if not exists shopify_sku text,
  add column if not exists catalog_saved_at timestamptz;
