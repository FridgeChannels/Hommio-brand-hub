-- Provision or verify the permanent BH-15 fixture in the independent Hommio QA database.
begin;
set local plpgsql.check_asserts = on;
set local statement_timeout = '25s';

do $fixture$
declare
  qa_brand constant bigint := 824;
  history_order_no constant text := 'QA-BH15-HISTORY';
  history_box_code constant text := 'QA-BH15-HISTORY-BOX';
  history_sn constant text := 'QA-BH15-HISTORICAL-37001';
  history_order bigint;
  history_box uuid;
  registered jsonb;
begin
  assert exists (
    select from public.customer c join auth.users u on u.id = c.auth_user_id
    where c.id = qa_brand and c.nickname = 'MOSH QA' and u.email = 'mosh-qa@example.com'
  ) and exists (
    select from public.customer c join auth.users u on u.id = c.auth_user_id
    where c.nickname = 'DTC New Brand QA' and u.email = 'dtc-new-brand-qa@example.com'
  ), 'use the independent QA project only';
  perform 1 from public.customer where id = qa_brand for update;

  select id into history_order from public."order" where customer_id = qa_brand and order_no = history_order_no;
  if not found then
    insert into public."order" (customer_id, order_no, quantity, created_at, updated_at)
    values (qa_brand, history_order_no, 37, '2025-04-15', '2025-04-15') returning id into history_order;
    insert into public.hommio_order_channel (customer_id, order_id, channel) values (qa_brand, history_order, 'dtc');
    select b.id into strict history_box from public.hommio_create_dtc_box(qa_brand, history_order, history_box_code) b;

    insert into public.magnet (customer_id, magnet_config_cta_id, role, stage, sn)
    select qa_brand, m.magnet_config_cta_id, m.role, m.stage, history_sn
    from public.hommio_card c join public.magnet m on m.id = c.magnet_id and m.customer_id = c.customer_id
    cross join lateral public.hommio_card_program_context(c.sn) ctx
    where c.customer_id = qa_brand and ctx.channel = 'dtc' order by c.sn limit 1;
    assert found, 'a registered DTC template is required';
    registered := public.hommio_register_box(qa_brand, history_box, 'qa-bh15-history', array[history_sn], true);
    assert registered->>'newCards' = '1', 'expected one historical card';
    delete from public.hommio_order_channel where customer_id = qa_brand and order_id = history_order;
  end if;

  assert (select count(*) from public."order" where customer_id = qa_brand and order_no = history_order_no) = 1;
  assert (select quantity from public."order" where id = history_order and customer_id = qa_brand) = 37;
  assert not exists (select from public.hommio_order_channel where order_id = history_order and customer_id = qa_brand);
  assert exists (
    select from public.hommio_card c join public.hommio_box b on b.id = c.box_id and b.customer_id = c.customer_id
    where c.customer_id = qa_brand and c.sn = history_sn and b.order_id = history_order and b.box_code = history_box_code
  ), 'underlying fixture box and card are missing';
  assert not exists (select from public.hommio_card_program_context(history_sn));
  assert exists (
    select from public."order" o join public.hommio_order_channel t on t.customer_id = o.customer_id and t.order_id = o.id
    where o.id = 82401 and o.customer_id = qa_brand and o.quantity = 25 and t.channel = 'dtc'
  ), 'assigned comparison order is missing';
end;
$fixture$;

select id, order_no, quantity from public."order" where customer_id = 824 and order_no = 'QA-BH15-HISTORY';
commit;
