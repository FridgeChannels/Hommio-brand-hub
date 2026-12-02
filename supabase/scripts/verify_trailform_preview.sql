-- Read-only acceptance check for the explicitly selected preview account.
do $$
declare
  tenant bigint;
  lane text;
  expected_cards integer;
  actual integer[];
begin
  select id into strict tenant from public.customer where id = 21 and email = 'preview-test@fc.dev';
  foreach lane in array array['dtc','amazon'] loop
    expected_cards := case lane when 'dtc' then 24 else 12 end;
    select array[
      (select count(*) from public.hommio_product where customer_id=tenant and channel=lane and external_id like 'TFPB-%'),
      (select count(*) from public."order" o join public.hommio_order_channel c on (o.id,o.customer_id)=(c.order_id,c.customer_id)
        join public.order_item i on i.order_id=o.id where o.customer_id=tenant and c.channel=lane and o.order_no like 'TFPB-%'
        and i.quantity=o.quantity and o.quantity=expected_cards and i.subtotal=o.total_amount and i.subtotal=i.quantity*i.unit_price),
      (select count(*) from public.hommio_box b join public."order" o on (b.order_id,b.customer_id)=(o.id,o.customer_id)
        where b.customer_id=tenant and o.order_no='TFPB-'||upper(lane)||'-001' and b.capacity=12
        and (select count(*) from public.hommio_card k where (k.customer_id,k.box_id)=(b.customer_id,b.id))=12),
      (select count(*) from public.hommio_campaign where customer_id=tenant and channel=lane and name like 'Trailform · %' and status='draft'),
      (select count(*) from public.hommio_coupon where customer_id=tenant and channel=lane and external_id like 'TFPB-%'),
      (select count(*) from public.hommio_survey s join public.hommio_survey_question q on q.survey_id=s.id
        where s.customer_id=tenant and s.channel=lane and s.title like 'Trailform · %' and cardinality(q.options)>=2)
    ] into actual;
    if actual <> array[3,1,expected_cards/12,1,1,2] then
      raise exception 'Trailform % quantities for products/order lines/full boxes/campaigns/coupons/questions: %',lane,actual;
    end if;
  end loop;
end $$;
