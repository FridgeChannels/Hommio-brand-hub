\set ON_ERROR_STOP on
begin;
-- For the dedicated fixture DB; inputs match the public columns that the migration uses.
do $$ begin if current_database() <> 'hommio_klaviyo_20261205' then raise exception 'Use the isolated Klaviyo database'; end if; end $$;
insert into public.customer_klaviyo_config(customer_id,oauth_token_ref) values (1,'test-1'),(2,'test-2');
insert into public.customer_shopify_config(customer_id,shop_domain,status,access_token_ref)
values (1,'a.myshopify.com','active','fixture-shopify-a'),(2,'b.myshopify.com','active','fixture-shopify-b');
insert into public.klaviyo_segment(customer_id,segment_id,name,is_active) values (1,'fc:all','All',true);
do $$
declare
 job record; old_run uuid; identity jsonb;
begin
 select * into strict job from public.hommio_claim_klaviyo_segments(1);
 old_run := job.run_id;
 if exists(select from public.hommio_claim_klaviyo_segments(1)) then raise exception 'overlapping lease'; end if;
 if public.hommio_finish_klaviyo_segments(1,old_run,'b.myshopify.com','ac','[]',null,0) then raise exception 'cross-shop import'; end if;
 perform public.hommio_finish_klaviyo_segments(1,old_run,job.shop_domain,'ac',
  '[{"segment_id":"vip","name":"Club","is_active":true,"is_processing":false},{"segment_id":"other","name":"Processing","is_active":true,"is_processing":true}]',null,0);
 if (select count(*) from public.hommio_klaviyo_audience_catalog(1)) <> 1
    or exists(select from public.hommio_klaviyo_audience_catalog(2)) then raise exception 'catalog eligibility';end if;
 -- Legacy FC may refresh the mirrored rows on a different schedule. Only the last
 -- complete provider snapshot represents the new audience catalog.
 update public.klaviyo_segment set name='Other source' where customer_id=1 and segment_id='vip';
 if (select name from public.hommio_klaviyo_audience_catalog(1) where segment_id='vip') is distinct from 'Club'
    then raise exception 'Klaviyo Audience was derived from the legacy FC mirror'; end if;
 if not (select relrowsecurity from pg_class where oid='public.customer_klaviyo_config'::regclass)
    or has_table_privilege('anon','public.customer_klaviyo_config','select')
    or has_table_privilege('authenticated','public.customer_klaviyo_config','update')
    or has_table_privilege('anon','public.hommio_klaviyo_directory_snapshot','update') then raise exception 'Public access to Klaviyo grant'; end if;
 update public.customer_klaviyo_config set segment_next_at=now() where customer_id=1;
 select * into strict job from public.hommio_claim_klaviyo_segments(1);
 perform public.hommio_finish_klaviyo_segments(1,job.run_id,job.shop_domain,null,null,'retry',70);
 if not exists(select from public.klaviyo_segment where segment_id='vip' and is_active) then raise exception 'partial removed directory'; end if;
 update public.customer_klaviyo_config set segment_next_at=now() where customer_id=1;
 select * into strict job from public.hommio_claim_klaviyo_segments(1);
 perform public.hommio_finish_klaviyo_segments(1,job.run_id,job.shop_domain,'ac',
  '[{"segment_id":"new","name":"New","is_active":true,"is_processing":false}]',null,0);
 if exists(select from public.klaviyo_segment where segment_id='vip' and is_active) or
    not exists(select from public.klaviyo_segment where segment_id='fc:all' and is_active) then raise exception 'removal/synthetic';end if;
 insert into public.hommio_device_session(token_hash,customer_id,sn,shop_domain,shopify_customer_id,email,expires_at)
 values ('token1',1,'sn','a.myshopify.com','11','a@example.test',now()+interval '1 hour'),
        ('token2',1,'sn','a.myshopify.com','22','b@example.test',now()+interval '1 hour');
 identity := public.hommio_klaviyo_card_identity(1,'sn','token1');
 if identity->>'shopper' is distinct from '11' then raise exception 'missing session';end if;
 if not public.hommio_save_klaviyo_membership(1,'sn','token1','test-1','ac','a.myshopify.com','P',array['new'],now()-interval '1 minute') then raise exception 'first snapshot';end if;
 if (public.hommio_klaviyo_card_identity(1,'sn','token1')->>'expiresAt')::bigint is distinct from
   floor(extract(epoch from now()+interval '4 minutes')*1000)::bigint then raise exception 'existing snapshot expiry was extended';end if;
 if public.hommio_klaviyo_card_identity(1,'sn','token1')->'segments' is distinct from '["new"]'::jsonb or
    public.hommio_klaviyo_card_identity(1,'sn','token2')->>'segments' is not null then raise exception 'same SN leaked identity';end if;
 perform public.hommio_save_klaviyo_membership(1,'sn','token1','test-1','ac','a.myshopify.com','P','{}',now());
 perform public.hommio_save_klaviyo_membership(1,'sn','token1','test-1','ac','a.myshopify.com','P',array['new'],now()-interval '1 minute');
 if public.hommio_klaviyo_card_identity(1,'sn','token1')->'segments' is distinct from '[]'::jsonb then raise exception 'removal overwritten';end if;
 update public.hommio_klaviyo_member_cache set fetched_at=now()-interval '6 minutes';
 if public.hommio_klaviyo_card_identity(1,'sn','token1')->>'segments' is not null then raise exception 'expired result';end if;
 update public.customer_shopify_config set shop_domain='new.myshopify.com' where customer_id=1;
 if public.hommio_klaviyo_card_identity(1,'sn','token1') is not null or exists(select from public.hommio_klaviyo_audience_catalog(1)) then raise exception 'shop rebind'; end if;
 update public.customer_klaviyo_config set oauth_token_ref='new-token' where customer_id=1;
 if exists(select from public.customer_klaviyo_config where customer_id=1 and segment_synced_at is not null) then raise exception 'old account snapshot';end if;
 if has_function_privilege('anon','public.hommio_klaviyo_card_identity(bigint,text,text)','execute') then raise exception 'public identity';end if;
 raise notice 'PASS catalog fencing, atomic snapshots, card isolation, stale/empty semantics, revocation and permissions';
end $$;
rollback;
