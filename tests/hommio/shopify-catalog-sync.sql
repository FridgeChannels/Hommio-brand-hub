begin;
set local timezone = 'Asia/Shanghai';

do $$
declare
  job record;
  receipt record;
  draft_id uuid;
  payload jsonb := '[
    {"external_id":"gid://shopify/Product/11","status":"active","title":"Store title","price":"6.00","tags":["shopify"],"url":"https://shop.example/p11"},
    {"external_id":"gid://shopify/Product/12","status":"draft"},
    {"external_id":"gid://shopify/Product/13","status":"draft"},
    {"external_id":"gid://shopify/Product/14","status":"active","title":"New title","tags":["shopify"]}
  ]';
  invalid_snapshot_rejected boolean := false;
begin
  if exists (select from public.customer_shopify_config) then
    raise exception 'Use an isolated database with no existing Shopify configurations.';
  end if;
  insert into public.customer (id) values (824), (825);
  insert into public.customer_shopify_config (customer_id, shop_domain, access_token_ref)
    values (824, 'shop-fixture.myshopify.com', 'fixture-secret-ref');
  insert into public.hommio_product (customer_id, channel, external_id, title, status, price, tags, url)
    values (824,'dtc','gid://shopify/Product/11','Saved title','active','5.00',array['saved'],'https://brand.example/p11'),
      (824,'dtc','gid://shopify/Product/12','Draft next','active',null,'{}',null),
      (824,'amazon','gid://shopify/Product/12','Amazon stays','active',null,'{}',null),
      (825,'dtc','gid://shopify/Product/12','Other brand stays','active',null,'{}',null);
  select id into draft_id from public.hommio_product
    where customer_id=824 and channel='dtc' and external_id='gid://shopify/Product/12';

  select * into job from public.hommio_claim_shopify_catalog_sync();
  if job.customer_id is distinct from 824 or exists(select from public.hommio_claim_shopify_catalog_sync()) then
    raise exception 'One available store can only be claimed once.';
  end if;
  if not public.hommio_apply_shopify_catalog_sync(job.customer_id,job.shop_domain,job.run_id,job.connection_updated_at,payload) then
    raise exception 'The claimed snapshot must apply.';
  end if;
  select * into receipt from public.hommio_read_shopify_catalog_sync(824);
  if row(receipt.added,receipt.updated,receipt.removed) is distinct from row(1,1,1) then
    raise exception 'First successful result must report all three changes.';
  end if;
  if exists (select from public.hommio_read_shopify_catalog_sync(825)) or
     exists (select from public.hommio_claim_shopify_catalog_sync()) or
     public.hommio_apply_shopify_catalog_sync(job.customer_id,job.shop_domain,job.run_id,job.connection_updated_at,payload) then
    raise exception 'A completed UTC day is not eligible again, and counts belong only to the current brand.';
  end if;
  if not exists(select from public.hommio_product where id=draft_id and status='draft') or
     exists(select from public.hommio_product where external_id='gid://shopify/Product/13') or
     (select count(*) from public.hommio_product where external_id='gid://shopify/Product/12' and status='active') <> 2 then
    raise exception 'Draft changes must retain identity, skip new drafts, and leave other brands and channels alone.';
  end if;
  if not exists(select from public.hommio_product
    where customer_id=824 and channel='dtc' and external_id='gid://shopify/Product/11'
      and title='Saved title' and tags=array['saved'] and url='https://brand.example/p11' and price='6.00') then
    raise exception 'Refresh source metadata and preserve the previous merchant values.';
  end if;

  update public.hommio_shopify_catalog_sync set synced_on=(now() at time zone 'UTC')::date-1;
  select * into job from public.hommio_claim_shopify_catalog_sync();
  perform public.hommio_apply_shopify_catalog_sync(job.customer_id,job.shop_domain,job.run_id,job.connection_updated_at,payload);
  if exists(select from public.hommio_read_shopify_catalog_sync(824)) then
    raise exception 'A successful unchanged snapshot clears the previous notice.';
  end if;

  update public.hommio_shopify_catalog_sync set synced_on=(now() at time zone 'UTC')::date-1;
  select * into job from public.hommio_claim_shopify_catalog_sync();
  payload := '[
    {"external_id":"gid://shopify/Product/12","status":"active","title":"Recovered"},
    {"external_id":"gid://shopify/Product/14","status":"active","title":"Source renamed","tags":["shopify"]}
  ]';
  begin
    perform public.hommio_apply_shopify_catalog_sync(job.customer_id,job.shop_domain,job.run_id,job.connection_updated_at,
      payload || '[{"external_id":"invalid-snapshot-row","title":"Invalid","status":"active"}]'::jsonb);
  exception when raise_exception then
    invalid_snapshot_rejected := true;
  end;
  if not invalid_snapshot_rejected or
     not exists(select from public.hommio_product where id=draft_id and status='draft') or
     exists(select from public.hommio_read_shopify_catalog_sync(824)) then
    raise exception 'A failed transaction may not publish a partial snapshot or a notice.';
  end if;

  update public.hommio_shopify_catalog_sync set lease_until=now()-interval '1 minute';
  if public.hommio_apply_shopify_catalog_sync(job.customer_id,job.shop_domain,job.run_id,job.connection_updated_at,payload) then
    raise exception 'An expired worker cannot apply results.';
  end if;
  select * into job from public.hommio_claim_shopify_catalog_sync();
  perform public.hommio_apply_shopify_catalog_sync(job.customer_id,job.shop_domain,job.run_id,job.connection_updated_at,payload);
  select * into receipt from public.hommio_read_shopify_catalog_sync(824);
  if row(receipt.added,receipt.updated,receipt.removed) is distinct from row(1,1,0) or
     not exists(select from public.hommio_product where id=draft_id and status='active') or
     not exists(select from public.hommio_product where title='Source renamed') then
    raise exception 'Restored products reappear with their original ID and unedited source fields continue updating.';
  end if;

  update public.hommio_shopify_catalog_sync set synced_on=(now() at time zone 'UTC')::date-1;
  select * into job from public.hommio_claim_shopify_catalog_sync();
  update public.customer_shopify_config set shop_domain='different.myshopify.com',updated_at=clock_timestamp()
    where customer_id=824;
  if public.hommio_apply_shopify_catalog_sync(job.customer_id,job.shop_domain,job.run_id,job.connection_updated_at,payload) or
     exists(select from public.hommio_read_shopify_catalog_sync(824)) then
    raise exception 'Changing the binding discards pending results and hides the former shop notice.';
  end if;
  if has_function_privilege('authenticated', 'public.hommio_claim_shopify_catalog_sync()', 'EXECUTE') or
     has_function_privilege('authenticated', 'public.hommio_apply_shopify_catalog_sync(bigint,text,uuid,timestamptz,jsonb)', 'EXECUTE') or
     has_function_privilege('anon', 'public.hommio_read_shopify_catalog_sync(bigint)', 'EXECUTE') or
     not has_function_privilege('service_role', 'public.hommio_read_shopify_catalog_sync(bigint)', 'EXECUTE') then
    raise exception 'Only the server role may run the catalog jobs or read the summary.';
  end if;
end
$$;
rollback;
