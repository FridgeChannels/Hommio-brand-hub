-- Run inside a transaction on a disposable Points database, after the Earn actions migration.
do $$ begin
  if current_database()<>'hommio_points_priority_1204' then raise exception 'Use the isolated Points database'; end if;
end $$;

delete from public.hommio_point_ledger where customer_id=2 and sn='SHOP-TEST-3';
delete from public.hommio_event where customer_id=2 and sn='SHOP-TEST-3';
delete from public.hommio_brand_action where customer_id=2;
insert into public.hommio_brand_action(customer_id,action_key,points,enabled,earning_points_published_at) values
  (2,'open_card',1,true,now()-interval '3 days'),
  (2,'monthly_nfc_goal',5,true,now()-interval '3 days'),
  (2,'first_nfc_tap',3,true,null),
  (2,'connect_shopify',3,false,now());

do $$ declare model jsonb;
begin
  model := public.hommio_card_earn_actions('SHOP-TEST-3',null,null);
  if model->>'provider'<>'hommio' or jsonb_array_length(model->'tasks')<>2
    or not model->'tasks' @> '[{"key":"monthly_nfc_goal","progress":0,"points":5,"state":"available"}]' then
    raise exception 'Draft and disabled rules are absent, saved monthly reward must be visible: %',model;
  end if;
  if public.hommio_card_earn_actions('UNREGISTERED',null,null) is not null
    or has_function_privilege('anon','public.hommio_card_earn_actions(text,text,text)','execute') then
    raise exception 'Card or role isolation';
  end if;
end $$;

insert into public.hommio_event(customer_id,sn,channel,name,occurred_at) values
  (2,'SHOP-TEST-3','dtc','open_card',now());
do $$ declare model jsonb;
begin
  model := public.hommio_card_earn_actions('SHOP-TEST-3',null,null);
  if not model->'tasks' @> '[{"key":"open_card","state":"limited"},{"key":"monthly_nfc_goal","progress":1}]'
    or not exists(select from jsonb_array_elements(model->'tasks') as t where t->>'key'='open_card' and t ? 'nextEligibleAt') then
    raise exception 'Expected actual day and month progress: %',model;
  end if;
end $$;

insert into public.hommio_event(customer_id,sn,channel,name,occurred_at) values
  (2,'SHOP-TEST-3','dtc','open_card','2030-01-01T12:00:00Z'),
  (2,'SHOP-TEST-3','dtc','open_card','2030-01-01T12:01:00Z'),
  (2,'SHOP-TEST-3','dtc','open_card','2030-01-01T12:02:00Z'),
  (2,'SHOP-TEST-3','dtc','open_card','2030-01-01T12:03:00Z'),
  (2,'SHOP-TEST-3','dtc','open_card','2030-01-02T12:00:00Z'),
  (2,'SHOP-TEST-3','dtc','open_card','2030-01-03T12:00:00Z');
do $$ begin
  if public.hommio_monthly_open_progress(2,'SHOP-TEST-3',null,'2030-01-03T13:00:00Z')<>3
    or exists(select from public.hommio_point_ledger where customer_id=2 and sn='SHOP-TEST-3' and action_key='monthly_nfc_goal' and created_at>='2030-01-01') then
    raise exception 'Four opens on one day must not earn a monthly reward';
  end if;
end $$;

insert into public.hommio_event(customer_id,sn,channel,name,occurred_at) values
  (2,'SHOP-TEST-3','dtc','open_card','2030-01-04T12:00:00Z'),
  (2,'SHOP-TEST-3','dtc','open_card','2030-01-05T12:00:00Z');
do $$ begin
  if (select count(*) from public.hommio_point_ledger where customer_id=2 and sn='SHOP-TEST-3'
    and action_key='monthly_nfc_goal' and created_at>='2030-01-01')<>1 then
    raise exception 'The fourth distinct date earns exactly once';
  end if;
end $$;

update public.hommio_brand_action set enabled=false where customer_id=2 and action_key='open_card';
do $$ begin
  if public.hommio_card_earn_actions('SHOP-TEST-3',null,null)->'tasks' @> '[{"key":"open_card"}]' then
    raise exception 'Disabled action must be removed from the task read';
  end if;
end $$;

-- The December 4 local baseline predates the merchant credential reference.
alter table public.customer_shopify_config add column if not exists access_token_ref text;
delete from public.customer_shopify_config where customer_id=2;
insert into public.customer_shopify_config(customer_id,shop_domain,status,access_token_ref)
values (2,'earn-test.myshopify.com','active','fixture-ref');
select public.hommio_observe_purchase_delivery(2,'earn-test.myshopify.com','orders/paid');
do $$ begin
  if public.hommio_purchase_ready(2) then raise exception 'Purchase tasks also require an authenticated update snapshot'; end if;
end $$;
select public.hommio_observe_purchase_delivery(2,'earn-test.myshopify.com','orders/updated');
insert into public.hommio_device_session(token_hash,customer_id,sn,shop_domain,shopify_customer_id,expires_at)
values('fixture-purchase-hash',2,'SHOP-TEST-3','earn-test.myshopify.com','123',now()+interval '1 day');
insert into public.hommio_brand_action(customer_id,action_key,points,enabled,earning_points_published_at)
values (2,'purchase_completed',20,true,now()-interval '1 hour');

do $$ declare product_id uuid; intent_id uuid; delivered timestamptz; model jsonb;
begin
  insert into public.hommio_product(customer_id,channel,external_id,title,url,quikr_source)
    values(2,'dtc','gid://shopify/Product/41','Eligible product','https://earn-test.myshopify.com/products/eligible',
      'https://earn-test.myshopify.com/products/eligible') returning id into product_id;
  perform public.hommio_publish_products(2,'dtc',array[product_id]);
  model := public.hommio_card_earn_actions('SHOP-TEST-3',null,null);
  if not model->'tasks' @> '[{"key":"purchase_completed","state":"needs_account","points":20}]'
    or public.hommio_create_purchase_intent('SHOP-TEST-3',null,product_id) is not null then
    raise exception 'Purchases require a verified account: %',model;
  end if;
  intent_id := (public.hommio_create_purchase_intent('SHOP-TEST-3','fixture-purchase-hash',product_id)->>'token')::uuid;
  if intent_id is null then raise exception 'Expected an eligible checkout token'; end if;
  delivered:=clock_timestamp()+interval '1 second';
  perform public.hommio_settle_purchase_points(2,'different.myshopify.com','11','123',intent_id,true,false,delivered,array['41']);
  perform public.hommio_settle_purchase_points(2,'earn-test.myshopify.com','11','456',intent_id,true,false,delivered,array['41']);
  perform public.hommio_settle_purchase_points(2,'earn-test.myshopify.com','11','123',intent_id,false,false,delivered,array['41']);
  if exists(select from public.hommio_point_ledger where action_key='purchase_completed' and operation_id=intent_id) then
    raise exception 'Payment must match the verified shop and account';
  end if;
  perform public.hommio_settle_purchase_points(2,'earn-test.myshopify.com','11','123',intent_id,true,false,delivered,array['41']);
  perform public.hommio_settle_purchase_points(2,'earn-test.myshopify.com','11','123',intent_id,true,false,delivered,array['41']);
  perform public.hommio_settle_purchase_points(2,'earn-test.myshopify.com','12','123',intent_id,true,false,delivered,array['41']);
  if (select sum(points) from public.hommio_point_ledger where operation_id=intent_id) is distinct from 20::bigint then
    raise exception 'One paid order must credit once and consume the checkout token';
  end if;
  perform public.hommio_settle_purchase_points(2,'earn-test.myshopify.com','11','123',intent_id,false,false,delivered+interval '1 minute',array['41']);
  if (select sum(points) from public.hommio_point_ledger where operation_id=intent_id) is distinct from 20::bigint then
    raise exception 'Partial refund still has an eligible item';
  end if;
  perform public.hommio_settle_purchase_points(2,'earn-test.myshopify.com','11','123',intent_id,false,true,delivered+interval '2 minute',array[]::text[]);
  perform public.hommio_settle_purchase_points(2,'earn-test.myshopify.com','11','123',intent_id,true,false,delivered,array['41']);
  if (select count(*) from public.hommio_point_ledger where operation_id=intent_id)<>2
    or (select sum(points) from public.hommio_point_ledger where operation_id=intent_id)<>0 then
    raise exception 'Refund must reverse once and reject an older delivery';
  end if;
end $$;

insert into public.hommio_brand_action(customer_id,action_key,points,enabled,max_completions_per_day,shopping_points_published_at)
values (2,'add_shopping_item',2,true,2,now()-interval '1 hour');
do $$ declare first_item uuid:=gen_random_uuid();
begin
  perform public.hommio_edit_list(2,'SHOP-TEST-3',gen_random_uuid(),first_item,'add','Carrots',null,null);
  perform public.hommio_edit_list(2,'SHOP-TEST-3',gen_random_uuid(),first_item,'remove',null,null,1);
  perform public.hommio_edit_list(2,'SHOP-TEST-3',gen_random_uuid(),gen_random_uuid(),'add','  carrots  ',null,null);
  perform public.hommio_edit_list(2,'SHOP-TEST-3',gen_random_uuid(),gen_random_uuid(),'add','Apples',null,null);
  perform public.hommio_edit_list(2,'SHOP-TEST-3',gen_random_uuid(),gen_random_uuid(),'add','Oranges',null,null);
  if (select sum(points) from public.hommio_point_ledger where customer_id=2 and sn='SHOP-TEST-3'
     and action_key='add_shopping_item') is distinct from 4::bigint then
    raise exception 'Re-adding an item must not earn or consume the allowance for the next distinct item';
  end if;
end $$;

delete from public.hommio_points_provider where customer_id=2;
insert into public.hommio_integration(customer_id,provider,status,secret_ref,toki_shop_domain)
values(2,'toki','ready','fixture-toki-ref','earn-test.myshopify.com')
on conflict(customer_id,provider) do update set status=excluded.status,toki_shop_domain=excluded.toki_shop_domain;
insert into public.hommio_device_session(token_hash,customer_id,sn,shop_domain,shopify_customer_id,expires_at)
values('fixture-earn-hash',2,'SHOP-TEST-3','earn-test.myshopify.com','shopper-a',now()+interval '1 day'),
      ('fixture-other-hash',2,'SHOP-TEST-3','earn-test.myshopify.com','shopper-b',now()+interval '1 day');

do $$ declare model jsonb;
begin
  if public.hommio_card_earn_actions('SHOP-TEST-3',null,'shopper-a')->>'state'<>'guest'
    or public.hommio_card_earn_actions('SHOP-TEST-3','fixture-other-hash','shopper-a')->>'state'<>'verify_member' then
    raise exception 'Toki progress must be restricted to the validated shopper';
  end if;
  model:=public.hommio_card_earn_actions('SHOP-TEST-3','fixture-earn-hash','shopper-a');
  if not model->'tasks' @> '[{"key":"monthly_nfc_goal","state":"syncing","progress":0}]'
    or exists(select from jsonb_array_elements(model->'tasks') t where t->>'key'='monthly_nfc_goal' and t ? 'points') then
    raise exception 'Unsynced Toki rewards cannot promise points: %',model;
  end if;
end $$;

update public.hommio_toki_activity_rule set synced_version=version,external_id='earn-test-activity',
  sync_status='ready' where customer_id=2 and rule_key='monthly_nfc_goal';
insert into public.hommio_toki_activity_event(rule_id,rule_version,rule_snapshot,operation_id,shopper,subject,occurred_at,state)
select id,version,desired,gen_random_uuid(),'shopper-a',to_char(now() at time zone 'UTC','YYYY-MM'),now(),'verify'
from public.hommio_toki_activity_rule where customer_id=2 and rule_key='monthly_nfc_goal';
do $$ begin
  if not public.hommio_card_earn_actions('SHOP-TEST-3','fixture-earn-hash','shopper-a')->'tasks' @> '[{"key":"monthly_nfc_goal","state":"pending"}]'
    or not public.hommio_card_earn_actions('SHOP-TEST-3','fixture-other-hash','shopper-b')->'tasks' @> '[{"key":"monthly_nfc_goal","state":"available"}]' then
    raise exception 'Pending events must not leak to the other shopper';
  end if;
end $$;

update public.hommio_integration set toki_reauthorization_required=true where customer_id=2 and provider='toki';
do $$ begin
  if not public.hommio_card_earn_actions('SHOP-TEST-3','fixture-earn-hash','shopper-a') @> '{"provider":"toki","state":"unavailable","tasks":[]}'
    then raise exception 'A Toki outage must not expose the Hommio wallet'; end if;
  raise notice 'PASS published rules, monthly dates, paid order and refund, shopping deduplication, Toki pending and cross-shopper isolation';
end $$;
