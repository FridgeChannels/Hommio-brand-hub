begin;
do $$ begin if current_database() !~ '^p0a_catalog_[0-9a-f]{12}$' then raise exception 'restored catalog only'; end if; end $$;
alter table public.hommio_product drop constraint hommio_product_customer_id_channel_external_id_key;
insert into public.hommio_box values('00000000-0000-4000-8000-000000000123',9017,123);
insert into public.hommio_order_channel values(123,9017,'dtc');
insert into public.hommio_card values(9017,'CARD-SCOPE-QA','00000000-0000-4000-8000-000000000123');
insert into public.magnet values(9017,'CARD-SCOPE-QA');
do $$
declare
 a uuid; b uuid; aid uuid; bid uuid; rid uuid:=gen_random_uuid(); receipt uuid:=gen_random_uuid();
 a_shop text:='hommio-p0a-demo.myshopify.com'; b_shop text:='another-qa.myshopify.com';
 want uuid[]; proof jsonb; details jsonb; gid text:='gid://shopify/Product/998888';
begin
 select scope_id into strict a from hi.scope where customer_id=9017 and scope_kind='store' and store_ref=a_shop;
 insert into hi.scope(customer_id,channel,provider,account_ref,store_ref,scope_kind,state) values(9017,'dtc','shopify','qa-b',b_shop,'store','active') returning scope_id into b;
 insert into public.hommio_product(customer_id,channel,source_scope_id,external_id,title,status)
 values(9017,'dtc',a,gid,'A Vanilla','active') returning id into aid;
 insert into public.hommio_product(customer_id,channel,source_scope_id,external_id,title,status)
 values(9017,'dtc',b,gid,'B Vanilla','active') returning id into bid;
 want:=array[aid,bid];
 if exists(select from public.hommio_card_catalog_products(9017,'CARD-SCOPE-QA',want))
 then raise exception 'missing route in two-store tenant returned products'; end if;
 insert into hi.route(customer_id,channel,scope_id,id,sn,slot,version,starts_at) values(9017,'dtc',a,rid,'CARD-SCOPE-QA','commerce.catalog',1,'2020-01-01');
 select store into strict proof from public.hommio_card_catalog_products(9017,'CARD-SCOPE-QA',want) where id=aid;
 if proof->>'route_id'<>rid::text or exists(select from public.hommio_card_catalog_products(9017,'CARD-SCOPE-QA',want) where id=bid)
 then raise exception 'other store product selected'; end if;
 details:=jsonb_build_object('product_id',aid,'placement','banner');
 if public.hommio_record_card_catalog_event(9017,'CARD-SCOPE-QA',receipt,'product_impression',details,proof)<>'recorded'
 then raise exception 'missing impression'; end if;
 if public.hommio_record_card_catalog_event(9017,'CARD-SCOPE-QA',gen_random_uuid(),'cart_add',jsonb_build_object('product_id',bid),null)<>'unavailable'
 then raise exception 'other store cart accepted'; end if;
 insert into hi.route(customer_id,channel,scope_id,sn,slot,version,starts_at) values(9017,'dtc',b,'CARD-SCOPE-QA','commerce.catalog',2,'2021-01-01');
 if exists(select from public.hommio_card_catalog_products(9017,'CARD-SCOPE-QA',want)) then raise exception 'ambiguous route accepted'; end if;
 update hi.route set ends_at='2022-01-01' where id=rid;
 update public.customer_shopify_config set shop_domain=b_shop where customer_id=9017;
 if not exists(select from public.hommio_card_catalog_products(9017,'CARD-SCOPE-QA',want) where id=bid and store->>'store_scope_id'=b::text)
 or exists(select from public.hommio_card_catalog_products(9017,'CARD-SCOPE-QA',want) where id=aid)
 then raise exception 'scope change failed'; end if;
 if public.hommio_record_card_catalog_event(9017,'CARD-SCOPE-QA',gen_random_uuid(),'product_impression',details,proof)<>'unavailable'
 or public.hommio_record_card_catalog_event(9017,'CARD-SCOPE-QA',receipt,'product_impression',details,proof)<>'duplicate'
 or public.hommio_record_card_catalog_event(9017,'CARD-SCOPE-QA',receipt,'product_impression',jsonb_build_object('product_id',bid),null)<>'conflict'
 then raise exception 'replay or delayed delivery was reassigned'; end if;
 if not exists(select from public.hommio_event where id=receipt and properties->'store'=proof and properties->>'external_product_id'=gid)
 then raise exception 'historical store evidence lost'; end if;
 raise notice 'PASS same GID / two shops, unrouted and ambiguous cards, details and cart lookup, binding switch, stale delivery refusal, idempotent original receipt and conflicting ID';
end $$;
rollback;
