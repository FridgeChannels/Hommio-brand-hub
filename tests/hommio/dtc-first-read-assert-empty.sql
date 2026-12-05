-- Run before and after the QA.tech BH-14 test on the isolated QA project.
begin read only;
set local plpgsql.check_asserts = on;

do $first_read$
declare
  fixture_brand bigint;
begin
  assert exists (select from public.customer where id = 824 and nickname = 'MOSH QA'), 'use isolated QA only';
  select c.id into strict fixture_brand
  from public.customer c
  join auth.users u on u.id = c.auth_user_id
  where c.nickname = 'DTC New Brand QA' and c.product_line = 'dtc' and c.status = 1
    and u.email = 'dtc-new-brand-qa@example.com' and u.email_confirmed_at is not null;

  assert not exists (select from public.hommio_product where customer_id = fixture_brand), 'products were added';
  assert not exists (select from public.hommio_recipe where customer_id = fixture_brand), 'recipes were added';
  assert not exists (select from public.hommio_store_promotion where customer_id = fixture_brand), 'promotions were added';
  assert not exists (select from public.hommio_campaign where customer_id = fixture_brand), 'campaigns were added';
  assert not exists (select from public.hommio_community_setting where customer_id = fixture_brand), 'community settings were added';
end;
$first_read$;

select 'DTC New Brand QA' as fixture, 0 as unexpected_rows;
rollback;
