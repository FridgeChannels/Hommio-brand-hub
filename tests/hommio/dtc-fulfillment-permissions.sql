-- Execute on the isolated Hommio QA database with a registered DTC template.
-- All brand, order, capacity and registration fixtures roll back.
begin;
set local plpgsql.check_asserts = on;
set local lock_timeout = '4s';
set local statement_timeout = '24s';

do $permissions$
declare
  signature text;
begin
  assert exists (select from public.customer where id = 824 and nickname = 'MOSH QA')
    and not exists (
      select from public.customer c
      where c.id <> 824 and not exists (
        select from auth.users u
        where u.id = c.auth_user_id and u.email_confirmed_at is not null and c.product_line = 'dtc'
          and (
            (u.email = 'dtc-new-brand-qa@example.com' and c.nickname = 'DTC New Brand QA' and c.status = 1)
            or (u.email = 'dtc-mosh-readonly-qa@example.com' and c.nickname = 'MOSH QA Read-only' and c.status = 4
              and exists (select from public.hommio_brand_readonly_member m
                where m.member_customer_id = c.id and m.brand_customer_id = 824))
          )
      )
    ), 'use isolated QA only';
  foreach signature in array array[
    'public.hommio_set_dtc_default_box_capacity(bigint,integer)',
    'public.hommio_create_dtc_box(bigint,bigint,text)',
    'public.hommio_set_dtc_box_capacity(bigint,uuid,integer)',
    'public.hommio_register_box(bigint,uuid,text,text[],boolean)'
  ] loop
    assert not has_function_privilege('anon', signature, 'execute');
    assert not has_function_privilege('authenticated', signature, 'execute');
    assert has_function_privilege('service_role', signature, 'execute');
  end loop;
  assert not has_table_privilege('authenticated', 'public.hommio_brand_setting', 'update');
end;
$permissions$;

set local role service_role;

do $fulfillment$
declare
  customer_id constant bigint := 824;
  other_customer bigint;
  first_order bigint;
  second_order bigint;
  unassigned_order bigint;
  template public.magnet;
  first_box public.hommio_box;
  retried_box public.hommio_box;
  second_box public.hommio_box;
  registration jsonb;
  suffix text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  serials text[] := array['QA-BOX-' || suffix || '-A', 'QA-BOX-' || suffix || '-B'];
begin
  select m.* into strict template
  from public.hommio_card c
  join public.hommio_card_program_context(c.sn) ctx on ctx.channel = 'dtc'
  join public.magnet m on m.id = c.magnet_id and m.customer_id = c.customer_id
  where c.customer_id = 824 order by c.sn limit 1;

  insert into public.customer (nickname, status, product_line) values ('QA Fulfillment Other', 1, 'dtc')
    returning id into other_customer;
  insert into public."order" (customer_id, order_no, quantity) values (824, 'QA-BOX-FIRST-' || suffix, 5)
    returning id into first_order;
  insert into public."order" (customer_id, order_no, quantity) values (824, 'QA-BOX-SECOND-' || suffix, 5)
    returning id into second_order;
  insert into public."order" (customer_id, order_no, quantity) values (824, 'QA-BOX-NO-CHANNEL-' || suffix, 5)
    returning id into unassigned_order;
  insert into public.hommio_order_channel (customer_id, order_id, channel)
  values (824, first_order, 'dtc'), (824, second_order, 'dtc');

  assert public.hommio_set_dtc_default_box_capacity(customer_id, 2) = 2;
  select * into strict first_box from public.hommio_create_dtc_box(customer_id, first_order, 'QA-BOX-' || suffix);
  assert first_box.capacity = 2 and first_box.order_id = first_order;
  assert public.hommio_set_dtc_default_box_capacity(customer_id, 4) = 4;
  select * into strict retried_box from public.hommio_create_dtc_box(customer_id, first_order, ' QA-BOX-' || suffix || ' ');
  assert retried_box.id = first_box.id and retried_box.capacity = 2;
  select * into strict second_box from public.hommio_create_dtc_box(customer_id, second_order, 'QA-BOX-NEXT-' || suffix);
  assert second_box.capacity = 4 and second_box.id <> first_box.id;

  begin
    perform public.hommio_create_dtc_box(customer_id, second_order, first_box.box_code);
    raise exception 'existing physical code was reused for another order';
  exception when unique_violation then null;
  end;
  begin
    perform public.hommio_create_dtc_box(customer_id, unassigned_order, 'QA-NOT-ASSIGNED-' || suffix);
    raise exception 'unassigned order was accepted';
  exception when no_data_found then null;
  end;
  begin
    perform public.hommio_create_dtc_box(other_customer, first_order, 'QA-FOREIGN-' || suffix);
    raise exception 'order was accepted under another brand';
  exception when no_data_found then null;
  end;
  begin
    perform public.hommio_set_dtc_box_capacity(other_customer, first_box.id, 3);
    raise exception 'box was accepted under another brand';
  exception when no_data_found then null;
  end;

  insert into public.magnet (customer_id, magnet_config_cta_id, role, stage, sn)
  select customer_id, template.magnet_config_cta_id, template.role, template.stage, sn from unnest(serials) as sn;
  registration := public.hommio_register_box(customer_id, first_box.id, 'qa-box-' || suffix, serials, true);
  assert registration->>'confirmed' = 'true' and registration->>'newCards' = '2';
  begin
    perform public.hommio_set_dtc_box_capacity(customer_id, first_box.id, 1);
    raise exception 'capacity was set below the registered card count';
  exception when check_violation then null;
  end;
  assert public.hommio_set_dtc_box_capacity(customer_id, first_box.id, 3) = 3;
  assert (select quantity from public."order" where id = first_order) = 5;
  assert (select count(*) from public.hommio_card where box_id = first_box.id) = 2;
  assert (select capacity from public.hommio_box where id = first_box.id) = 3;
  assert (select capacity from public.hommio_box where id = second_box.id) = 4;
end;
$fulfillment$;

rollback;

select
  (select count(*) from public."order" where order_no like 'QA-BOX-%') as remaining_orders,
  (select count(*) from public.hommio_box where box_code like 'QA-BOX-%') as remaining_boxes,
  (select count(*) from public.hommio_card where sn like 'QA-BOX-%') as remaining_cards;
