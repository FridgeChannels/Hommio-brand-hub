-- Keep the existing Toki activity readiness and member lock. Reserve the daily
-- open-card reward once even when the browser submits different event IDs.
create or replace function public.hommio_toki_reserve(p_customer bigint,p_shopper text,p_key text,p_op uuid,p_subject text)
returns integer language plpgsql set search_path='' as $$
declare daily_limit integer;
begin
 if not exists(select from public.hommio_action_def where key=p_key and active) then return 0; end if;
 if current_setting('hommio.toki_activity_delivery',true) is distinct from 'native' then
   return public.hommio_toki_legacy_reserve(p_customer,p_shopper,p_key,p_op,p_subject);
 end if;
 select coalesce((r.desired->>'daily')::integer,1) into daily_limit
 from public.hommio_toki_activity_rule r
 join public.hommio_integration i on i.customer_id=r.customer_id and i.provider='toki' and i.status='ready'
   and i.toki_shop_domain=r.shop_domain and not coalesce(i.toki_reauthorization_required,false)
 join public.hommio_brand_action a on a.customer_id=r.customer_id and a.action_key=r.rule_key and a.enabled and a.points>0
 where r.customer_id=p_customer and r.rule_key=p_key and r.desired->>'enabled'='true'
   and r.sync_status='ready' and r.synced_version=r.version and r.external_id is not null
   and coalesce(a.earning_points_published_at,a.shopping_points_published_at)<=now();
 if not found then return 0; end if;
 if p_key='open_card' then daily_limit:=1; end if;
 perform pg_advisory_xact_lock(hashtextextended(concat_ws(':','toki',p_customer,p_shopper,p_key),0));
 if exists(select from public.hommio_toki_action_once where customer_id=p_customer and shopper=p_shopper and action_key=p_key
   and subject=p_subject and (p_key in ('complete_recipe','connect_shopify','first_nfc_tap','monthly_nfc_goal')
     or (p_key='add_shopping_item' and created_at>=date_trunc('day',now(),'America/New_York')))) then return 0;end if;
 if p_key in ('open_card','add_shopping_item') and (select count(*) from public.hommio_toki_action_once
   where customer_id=p_customer and shopper=p_shopper and action_key=p_key
     and created_at>=date_trunc('day',now(),'America/New_York'))>=daily_limit then return 0;end if;
 insert into public.hommio_toki_action_once(customer_id,shopper,action_key,operation_id,subject) values(p_customer,p_shopper,p_key,p_op,p_subject)
  on conflict do nothing;
 return case when found then 1 else 0 end;
end $$;
