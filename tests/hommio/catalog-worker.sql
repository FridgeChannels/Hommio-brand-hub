-- Disposable database only. Run in an isolated transaction after catalog profile migrations.
do $$
declare cfg record; job record;
begin
 select c.customer_id,lower(c.shop_domain) shop into strict cfg from public.customer_shopify_config c
 join hi.scope s on s.customer_id=c.customer_id and s.store_ref=lower(c.shop_domain)
 where s.channel='dtc' and s.provider='shopify' and s.state='active' and s.scope_kind='store' and c.status='active' limit 1;
 update public.customer_shopify_config set access_token_ref='' where customer_id<>cfg.customer_id;
 update public.customer_shopify_config set access_token_ref='local-only' where customer_id=cfg.customer_id;
 delete from public.hommio_shopify_catalog_sync where customer_id=cfg.customer_id;
 if has_function_privilege('authenticated','public.hommio_claim_profile_catalog_sync()','execute') then raise exception 'role';end if;
 select * into job from public.hommio_claim_profile_catalog_sync();
 if job.customer_id is distinct from cfg.customer_id then raise exception 'missing new lease'; end if;
 if exists(select from public.hommio_claim_shopify_catalog_sync()) or exists(select from public.hommio_claim_profile_catalog_sync()) then raise exception 'duplicate';end if;
 delete from public.hommio_shopify_catalog_sync where customer_id=cfg.customer_id;
 if exists(select from public.hommio_claim_shopify_catalog_sync()) then raise exception 'legacy took profile job';end if;
 update hi.catalog_worker set last_seen=now()-interval '13 minutes';
 select * into job from public.hommio_claim_shopify_catalog_sync();
 if job.customer_id is distinct from cfg.customer_id then raise exception 'fallback';end if;
end $$;
