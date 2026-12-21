-- Run on the isolated store after the interpretation contract is installed.
do $$ declare sc uuid; item record; signal jsonb;
begin
 select scope_id into strict sc from hi.scope where customer_id=9017 and channel='dtc' and store_ref='hommio-p0a-demo.myshopify.com' and scope_kind='store';
 for item in select * from (values
 ('Find my coupons.','view_wallet'),('有没有香草口味？','check_flavor_availability'),('Do you have vanilla flavor?','check_flavor_availability'),
 ('I dislike vanilla and do not want a coupon',null),('I want to buy it again','ready_to_reorder')) t(words,expected) loop
 signal:=hi.quikr_explicit_need_v2(9017,'dtc',sc,item.words);
 if signal->>'intent' is distinct from item.expected then raise exception 'Intent contract mismatch: %',signal;end if;
 end loop;
end $$;
