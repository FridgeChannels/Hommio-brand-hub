-- Local h02t-handson only. All synthetic rows are rolled back. Run with psql -v ON_ERROR_STOP=1.
begin;
set local statement_timeout='8s';
do $$
declare token uuid:=gen_random_uuid(); shop text:='hommio-p0a-demo.myshopify.com'; shopper text:='99021701'; ord text:='74001701'; sn_test text:='DEMO-P0A-QA'; fact record; total int; entries int;
begin
 if not exists(select from customer_shopify_config where customer_id=9017 and shop_domain=shop and status='active') or not exists(select from hommio_card_context(sn_test) where customer_id=9017 and channel='dtc') then raise exception 'unexpected fixture'; end if;
 if exists(select from hommio_action_def where key='purchase_completed') or exists(select from hommio_purchase_intent where customer_id=9017 and order_id=ord) then raise exception 'fixture collision'; end if;
 insert into hommio_action_def(key,label) values('purchase_completed','Local rollback drill');
 insert into hommio_brand_action(customer_id,action_key,enabled,points,earning_points_published_at) values(9017,'purchase_completed',true,3,now()-interval '1 day');
 insert into hommio_purchase_intent(id,customer_id,sn,shop_domain,shopper,product,expires_at) values(token,9017,sn_test,shop,shopper,'90171',now()+interval '1 hour');
 perform hommio_settle_purchase_points(9017,shop,ord,'99021702',token,true,false,now(),array['90171']);
 if exists(select from hommio_purchase_intent where id=token and order_id is not null) then raise exception 'identity guard'; end if;
 for i in 1..2 loop
 perform hommio_settle_purchase_points(9017,shop,ord,shopper,token,true,false,now(),array['90171']);
 end loop;
 select * into strict fact from hommio_purchase_intent where id=token;
 select count(*),coalesce(sum(points),0) into entries,total from hommio_point_ledger where operation_id=token;
 if fact.order_id is distinct from ord or fact.reversed or entries<>1 or total<>3 then raise exception 'paid or replay failed, entries %, total %',entries,total;end if;
 raise notice 'order %, shopper %, paid+replay entries %, net %',fact.order_id,fact.shopper,entries,total;
 perform hommio_settle_purchase_points(9017,shop,ord,shopper,token,false,true,now()+interval '1 second',array['90171']);
 select count(*),coalesce(sum(points),0) into entries,total from hommio_point_ledger where operation_id=token;
 if entries<>2 or total<>0 or not exists(select from hommio_purchase_intent where id=token and reversed) then raise exception 'refund failed';end if;
 raise notice 'refund entries %, net %',entries,total;
end $$;
rollback;
select 'fixture orders after rollback',count(*) from hommio_purchase_intent where customer_id=9017 and order_id='74001701';
