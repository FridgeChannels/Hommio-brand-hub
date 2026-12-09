alter table public.hommio_toki_activity_event
  add column reward_amount numeric check (
    reward_amount >= 0 and reward_amount < 'Infinity'::numeric
  );

-- Confirmed historical actions never return to the sending queue.
create function public.hommio_claim_toki_reward_backfill()
returns table(
  id uuid, customer_id bigint, shop_domain text, rule_key text, operation_id uuid,
  shopper text, subject text, occurred_at timestamptz, activity_id text,
  lease uuid, verify_only boolean, receipt text, secret_ref text
)
language sql set search_path = '' as $$
  with candidate as (
    select e.id, r.customer_id, r.shop_domain, r.rule_key, i.secret_ref
    from public.hommio_toki_activity_event e
    join public.hommio_toki_activity_rule r on r.id = e.rule_id
    join public.hommio_integration i on i.customer_id = r.customer_id
      and i.provider = 'toki' and i.status = 'ready' and i.toki_shop_domain = r.shop_domain
      and not coalesce(i.toki_reauthorization_required, false)
    join public.customer_shopify_config s on s.customer_id = r.customer_id
      and s.status = 'active' and s.shop_domain = r.shop_domain
    where e.state = 'confirmed' and e.reward_amount is null
      and e.receipt is not null and e.activity_id is not null and e.next_at <= now()
    order by e.next_at, e.id limit 1
    for update of e skip locked
  )
  update public.hommio_toki_activity_event e
  set lease = gen_random_uuid(), next_at = now() + interval '2 minutes'
  from candidate c where c.id = e.id
  returning e.id, c.customer_id, c.shop_domain, c.rule_key, e.operation_id,
    e.shopper, e.subject, e.occurred_at, e.activity_id, e.lease, true, e.receipt, c.secret_ref
$$;

-- Keep the four-argument signature available to deployments already running.
create function public.hommio_finish_toki_event(
  p_id uuid, p_lease uuid, p_state text, p_receipt text, p_reward_amount numeric
)
returns void language sql set search_path = '' as $$
  update public.hommio_toki_activity_event e
  set state = p_state,
      receipt = coalesce(p_receipt, e.receipt),
      reward_amount = case
        when p_state = 'confirmed' and p_receipt is not null then coalesce(e.reward_amount, p_reward_amount)
        else e.reward_amount
      end,
      lease = null,
      next_at = now() + case
        when e.state = 'confirmed' then interval '1 day'
        when p_state in ('verify', 'pending_provider') then interval '15 minutes'
        else interval '2 minutes'
      end
  where e.id = p_id and e.lease = p_lease
    and (e.state <> 'confirmed' or (p_state = 'confirmed' and p_receipt = e.receipt))
$$;

revoke all on function public.hommio_claim_toki_reward_backfill(),
  public.hommio_finish_toki_event(uuid, uuid, text, text, numeric) from public, anon, authenticated;
grant execute on function public.hommio_claim_toki_reward_backfill(),
  public.hommio_finish_toki_event(uuid, uuid, text, text, numeric) to service_role;
notify pgrst, 'reload schema';
