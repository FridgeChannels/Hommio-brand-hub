-- Legacy workers can still claim ordinary rules, but must leave attempted writes
-- to workers that understand the durable absence/rejection reconciliation contract.
create function public.hommio_claim_toki_rule_internal(p_customer bigint,p_reconcile boolean)
returns table(id uuid,customer_id bigint,shop_domain text,rule_key text,desired jsonb,version bigint,lease uuid,external_id text,verify_only boolean,secret_ref text)
language sql set search_path='' as $$
 with candidate as (select r.id,i.secret_ref,coalesce(r.attempted_version,backlog.rule_version,r.version) as target_version,
 coalesce(r.attempted_desired,backlog.rule_snapshot,r.desired) as target_desired from public.hommio_toki_activity_rule r
 join public.hommio_integration i on i.customer_id=r.customer_id and i.provider='toki' and i.status='ready' and i.toki_shop_domain=r.shop_domain
 join public.customer_shopify_config s on s.customer_id=r.customer_id and s.status='active' and s.shop_domain=r.shop_domain
 left join lateral (select e.rule_version,e.rule_snapshot from public.hommio_toki_activity_event e where e.rule_id=r.id and e.state='queued'
   and e.rule_version>coalesce(r.synced_version,0) order by e.rule_version limit 1) backlog on true
 where r.sync_status<>'ready' and r.next_at<=now() and (p_customer is null or r.customer_id=p_customer)
 and (p_reconcile or r.attempted_version is null) and not coalesce(i.toki_reauthorization_required,false)
 and not exists(select from public.hommio_toki_activity_event e where e.rule_id=r.id and e.rule_version=r.synced_version
   and (e.state='queued' or (e.state='verify' and e.lease is not null and e.next_at>now())))
 order by r.next_at,r.id limit 1 for update of r skip locked)
 update public.hommio_toki_activity_rule r set lease=gen_random_uuid(),next_at=now()+interval '2 minutes',sync_status='syncing' from candidate c where r.id=c.id
 returning r.id,r.customer_id,r.shop_domain,r.rule_key,c.target_desired,c.target_version,r.lease,r.external_id,
   r.attempted_version is not null,c.secret_ref
$$;

create or replace function public.hommio_claim_toki_rule(p_customer bigint default null)
returns table(id uuid,customer_id bigint,shop_domain text,rule_key text,desired jsonb,version bigint,lease uuid,external_id text,verify_only boolean,secret_ref text)
language sql set search_path='' as $$
 select * from public.hommio_claim_toki_rule_internal(p_customer,false)
$$;

create function public.hommio_claim_toki_rule_reconciled(p_customer bigint default null)
returns table(id uuid,customer_id bigint,shop_domain text,rule_key text,desired jsonb,version bigint,lease uuid,external_id text,verify_only boolean,secret_ref text)
language sql set search_path='' as $$
 select * from public.hommio_claim_toki_rule_internal(p_customer,true)
$$;

revoke all on function public.hommio_claim_toki_rule_internal(bigint,boolean),public.hommio_claim_toki_rule_reconciled(bigint) from public,anon,authenticated;
grant execute on function public.hommio_claim_toki_rule_internal(bigint,boolean),public.hommio_claim_toki_rule_reconciled(bigint) to service_role;
