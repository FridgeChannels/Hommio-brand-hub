\set ON_ERROR_STOP on
begin;
do $$begin
  if current_database()<>'hommio_points_priority_1204' then raise exception 'Use the disposable Points QA database.'; end if;
end $$;
set local timezone='Asia/Shanghai';
delete from public.hommio_point_ledger where customer_id=2 and sn='SHOP-TEST-3';
delete from public.hommio_event where customer_id=2 and sn='SHOP-TEST-3';
delete from public.hommio_brand_action where customer_id=2 and action_key in
  ('open_card','first_nfc_tap','monthly_nfc_goal','purchase_cta_click','complete_recipe','connect_shopify');

do $$begin
  if exists(select from public.hommio_integration where customer_id=2 and provider='toki') then
    raise exception 'The local points brand must have no Toki connection';
  end if;
  if (select count(*) from public.hommio_action_def where active and not toki_only and key in
    ('first_nfc_tap','monthly_nfc_goal','purchase_cta_click','complete_recipe','connect_shopify'))<>5 then
    raise exception 'All five actions must be available for Hommio Points';
  end if;
end $$;

set local role service_role;
select public.hommio_publish_points(2,'[
 {"key":"open_card","points":1,"enabled":true,"maxCompletionsPerDay":null,"expected":{"enabled":false,"points":null,"maxCompletionsPerDay":null}},
 {"key":"first_nfc_tap","points":7,"enabled":true,"maxCompletionsPerDay":null,"expected":{"enabled":false,"points":null,"maxCompletionsPerDay":null}},
 {"key":"monthly_nfc_goal","points":4,"enabled":true,"maxCompletionsPerDay":null,"expected":{"enabled":false,"points":null,"maxCompletionsPerDay":null}},
 {"key":"purchase_cta_click","points":2,"enabled":true,"maxCompletionsPerDay":null,"expected":{"enabled":false,"points":null,"maxCompletionsPerDay":null}},
 {"key":"complete_recipe","points":3,"enabled":true,"maxCompletionsPerDay":null,"expected":{"enabled":false,"points":null,"maxCompletionsPerDay":null}},
 {"key":"connect_shopify","points":5,"enabled":true,"maxCompletionsPerDay":null,"expected":{"enabled":false,"points":null,"maxCompletionsPerDay":null}}
]','[]');
update public.hommio_brand_action set earning_points_published_at='2030-04-01T00:00:00Z'
where customer_id=2 and action_key in ('open_card','first_nfc_tap','monthly_nfc_goal');

insert into public.hommio_event(customer_id,sn,channel,name,occurred_at)
values (2,'SHOP-TEST-3','dtc','open_card','2030-04-01T12:00:00Z');
do $$begin
  if (select array_agg(action_key order by action_key) from public.hommio_point_ledger where customer_id=2 and sn='SHOP-TEST-3')
      is distinct from array['first_nfc_tap']::text[] then
    raise exception 'First tap must reserve first points only';
  end if;
end $$;

insert into public.hommio_event(customer_id,sn,channel,name,occurred_at) values
 (2,'SHOP-TEST-3','dtc','open_card','2030-04-01T12:05:00Z'),
 (2,'SHOP-TEST-3','dtc','open_card','2030-04-01T12:10:00Z'),
 (2,'SHOP-TEST-3','dtc','open_card','2030-04-02T00:01:00Z'),
 (2,'SHOP-TEST-3','dtc','open_card','2030-04-02T00:05:00Z');
do $$begin
  if (select array_agg(action_key order by action_key) from public.hommio_point_ledger
    where customer_id=2 and sn='SHOP-TEST-3' and created_at='2030-04-02T00:01:00Z')
      is distinct from array['monthly_nfc_goal','open_card']::text[] then
    raise exception 'The fourth tap may reserve monthly and ordinary points on the same event';
  end if;
  if (select sum(points) from public.hommio_point_ledger where customer_id=2 and sn='SHOP-TEST-3') is distinct from 13::bigint then
    raise exception 'Unexpected repeated reward or lost daily points';
  end if;
end $$;

delete from public.hommio_point_ledger where customer_id=2 and sn='SHOP-TEST-3';
delete from public.hommio_event where customer_id=2 and sn='SHOP-TEST-3';
update public.hommio_brand_action set enabled=false where customer_id=2 and action_key='first_nfc_tap';
insert into public.hommio_event(customer_id,sn,channel,name,occurred_at)
values (2,'SHOP-TEST-3','dtc','open_card','2030-04-01T12:00:00Z');
do $$begin
  if (select array_agg(action_key) from public.hommio_point_ledger where customer_id=2 and sn='SHOP-TEST-3')
      is distinct from array['open_card']::text[] then
    raise exception 'Brands with no active first-tap rule keep their ordinary opening points';
  end if;
end $$;

do $$declare
  product_id uuid;
  other_product_id uuid;
  recipe_id uuid;
  attempt_token uuid;
begin
  insert into public.hommio_product(customer_id,channel,external_id,title,url)
    values(2,'dtc','local-points-qa','Local points product','https://qa.example.com/product') returning id into product_id;
  insert into public.hommio_product(customer_id,channel,external_id,title,url)
    values(1,'dtc','local-points-qa','Other brand product','https://qa.example.com/other') returning id into other_product_id;
  insert into public.hommio_event(customer_id,sn,channel,name,occurred_at,properties)
    select 2,'SHOP-TEST-3','dtc','purchase_cta_click',clock_timestamp(),jsonb_build_object('product_id',id)
    from (values (product_id),(product_id),(other_product_id)) products(id);

  insert into public.hommio_recipe(customer_id,title,body,owner)
    values(2,'Local points recipe','Recipe body','brand') returning id into recipe_id;
  insert into public.hommio_recipe_channel(customer_id,channel,recipe_id,enabled) values(2,'dtc',recipe_id,true);
  attempt_token := (public.hommio_record_recipe_read('SHOP-TEST-3',recipe_id,null)->>'attempt')::uuid;
  if attempt_token is null or public.hommio_record_recipe_read('SHOP-TEST-3',recipe_id,attempt_token) is not null then
    raise exception 'Recipe completion requires a measured five-second read';
  end if;
  perform pg_sleep(5.05);
  if public.hommio_record_recipe_read('SHOP-TEST-3',recipe_id,attempt_token) is distinct from '{"completed":true}'::jsonb
    or public.hommio_record_recipe_read('SHOP-TEST-3',recipe_id,attempt_token) is not null then
    raise exception 'A qualifying recipe read completes once';
  end if;

  insert into public.hommio_device_session(token_hash,customer_id,sn,shop_domain,shopify_customer_id,expires_at)
    select encode(sha256(gen_random_uuid()::text::bytea),'hex'),2,'SHOP-TEST-3','local-points-qa.myshopify.com',
      'gid://shopify/Customer/11',now()+interval '1 hour' from generate_series(1,2);

  if (select jsonb_object_agg(action_key,points) from (select action_key,sum(points) as points
    from public.hommio_point_ledger where customer_id=2 and sn='SHOP-TEST-3'
      and action_key in ('purchase_cta_click','complete_recipe','connect_shopify') group by action_key) awards)
    is distinct from '{"purchase_cta_click":2,"complete_recipe":3,"connect_shopify":5}'::jsonb then
    raise exception 'Purchase, recipe and Shopify binding each award once to the card without Toki';
  end if;
end $$;
rollback;
