\set ON_ERROR_STOP on
begin;
create temp view person_report as select public.hommio_person_order_report(9017,'hommio-p0a-demo.myshopify.com',
 '90170000-0000-4000-8000-000000008801',null) as data;
do $$ begin
 if (select data->>'observedOrders' from person_report) is distinct from '1' or (select data#>>'{states,paid}' from person_report) is distinct from '1'
 or (select data#>'{states,refunded}' from person_report) is not null then raise exception 'separate account and guest orders';end if;
end $$;
create temp table ids as select x.* from hi.external_identity x where id='90170000-0000-4000-8000-000000008802';
create temp table store_before as select public.hommio_shop_order_report(9017,'hommio-p0a-demo.myshopify.com',null) as data;
savepoint before_variant;
select public.hommio_observe_shop_order(9017,'hommio-p0a-demo.myshopify.com',
 jsonb_build_object('orderId','74001705','sourceAt',clock_timestamp(),'customerId',null,'status','paid','cancelled',false,'lines',null));
do $$ begin if (select data->>'coverage' from person_report)<>'unknown' then raise exception 'latest unassigned order still belongs to former customer';end if;end $$;
rollback to before_variant;
update hi.permission set history_from=null,history_until=null where id='90170000-0000-4000-8000-000000008803';
do $$ begin if (select data->>'coverage' from person_report)<>'unknown' then raise exception 'retroactive use without history';end if;end $$;
rollback to before_variant;
update hi.permission set state='withdrawn' where id='90170000-0000-4000-8000-000000008803';
do $$ begin if (select data->>'coverage' from person_report)<>'unknown' then raise exception 'withdrawn permission';end if;end $$;
rollback to before_variant;
update hi.capability set status='revoked' where customer_id=9017 and capability='order_profile_demo';
do $$ begin if (select data->>'coverage' from person_report)<>'unknown' or
 public.hommio_shop_order_report(9017,'hommio-p0a-demo.myshopify.com',null) is distinct from (select data from store_before) then raise exception 'separate brand purposes';end if;end $$;
rollback to before_variant;
insert into hi.subject(customer_id,channel,scope_id,id,kind,opaque_ref,key_version,started_at)
select customer_id,channel,scope_id,'90170000-0000-4000-8000-000000008805','person',extensions.gen_random_bytes(32),1,statement_timestamp() from ids;
insert into hi.external_identity(customer_id,channel,scope_id,person_id,connection_id,provider,account_ref,id_namespace,key_version,
 key_digest,remote_ref_locator,proof_ref,verified_at,available_at,valid_from,revision)
select customer_id,channel,scope_id,'90170000-0000-4000-8000-000000008805',connection_id,provider,account_ref,id_namespace,2,
 extensions.gen_random_bytes(32),remote_ref_locator,gen_random_uuid(),statement_timestamp(),statement_timestamp(),statement_timestamp(),1 from ids;
do $$ begin if (select data->>'coverage' from person_report)<>'unknown' then raise exception 'two current owners';end if;end $$;
rollback to before_variant;
do $$ declare pc uuid:='90170000-0000-4000-8000-000000008801'; shop text:='hommio-p0a-demo.myshopify.com';
begin
 if public.hommio_person_order_report(999999,shop,pc,null)->>'coverage'<>'unknown'
 or public.hommio_person_order_report(9017,'other-local.myshopify.com',pc,null)->>'coverage'<>'unknown'
 or public.hommio_person_order_report(9017,shop,pc,(select received_at from hi.receipt where customer_id=9017 and origin_action_ref='74001705' limit 1))->>'coverage'<>'unknown'
 or has_function_privilege('authenticated','hi.person_order_evidence(bigint,text,uuid,timestamptz)','execute') then raise exception 'scope, historical knowledge or grants';end if;
 raise notice 'PASS same-store account only, separate brand and person purposes, history cutoff, competing ownership, cross-tenant, role restriction';
end $$;
rollback;
