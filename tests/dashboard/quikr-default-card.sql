begin;
do $$
declare a text; b text; initial_boxes bigint; initial_orders bigint;
begin
 select count(*) into initial_boxes from public.hommio_box where customer_id=9017;
 select count(*) into initial_orders from public."order" where customer_id=9017;
 a:=public.hommio_default_quikr_card(9017,'dtc');
 if a is null or public.hommio_default_quikr_card(9017,'dtc') is distinct from a then raise exception 'unstable identity'; end if;
 b:=public.hommio_default_quikr_card(9017,'amazon');
 if b=a or not exists(select from public.hommio_card_context(b) where customer_id=9017 and channel='amazon') then raise exception 'channel mismatch'; end if;
 if not exists(select from public.hommio_card_context(a) where customer_id=9017 and channel='dtc' and box_id is null) then raise exception 'wrong card context'; end if;
 if exists(select from public.hommio_card where sn in(a,b) and box_id is not null)
 or initial_boxes<>(select count(*) from public.hommio_box where customer_id=9017)
 or initial_orders<>(select count(*) from public."order" where customer_id=9017) then raise exception 'test card affects fulfillment'; end if;
end $$;
rollback;
