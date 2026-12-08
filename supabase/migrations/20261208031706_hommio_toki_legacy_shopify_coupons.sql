-- The verified Toki bind RPCs already call this inside their store and credential transaction.
-- Preserve the Hommio ledger and allow a committed switch in one direction.
create or replace function public.hommio_select_points_provider(p_customer bigint, p_provider text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended('hommio-points:' || p_customer, 0));
  insert into public.hommio_points_provider as current_program(customer_id, provider)
    values (p_customer, p_provider)
  on conflict (customer_id) do update set provider = excluded.provider
    where current_program.provider = 'hommio' and excluded.provider = 'toki';

  if not exists (select from public.hommio_points_provider where customer_id = p_customer and provider = p_provider) then
    raise exception 'This brand has already activated another points provider.' using errcode = '55000';
  end if;
end $$;

-- Serialize a new legacy assignment with the provider switch. Existing assignments
-- and their original campaign, code and order redemptions never go through this trigger.
create function public.hommio_prevent_toki_shopify_assignment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (
    select 1 from public.fc_coupon_campaign f
    join public.hommio_coupon c on c.customer_id = f.customer_id
      and (c.campaign_id = f.campaign_id or (c.campaign_id is null and c.external_id = f.shopify_discount_node_id))
    where f.customer_id = new.customer_id and f.campaign_id = new.campaign_id
      and c.channel = 'dtc' and c.source = 'shopify'
  ) then
    perform pg_advisory_xact_lock_shared(hashtextextended('hommio-points:' || new.customer_id, 0));
    if exists (select from public.hommio_integration
      where customer_id = new.customer_id and provider = 'toki' and status = 'ready') then
      raise exception 'Toki manages new rewards for this brand.' using errcode = '55000';
    end if;
  end if;
  return new;
end $$;

create trigger hommio_prevent_toki_shopify_assignment before insert on public.fc_coupon_assignment
  for each row execute function public.hommio_prevent_toki_shopify_assignment();

-- Absent or ambiguous campaign matches have no trustworthy usage count.
create function public.hommio_shopify_coupon_usage(p_customer bigint)
returns table (coupon_id uuid, issued bigint, used bigint)
language sql stable set search_path = '' as $$
  with linked as (
    select c.id, (array_agg(f.campaign_id))[1] as campaign_id
    from public.hommio_coupon c
    join public.fc_coupon_campaign f on f.customer_id = c.customer_id
      and (f.campaign_id = c.campaign_id or (c.campaign_id is null and f.shopify_discount_node_id = c.external_id))
    where c.customer_id = p_customer and c.channel = 'dtc' and c.source = 'shopify'
    group by c.id
    having count(*) = 1
  ), campaigns as (
    select distinct campaign_id from linked
  ), redeemed as (
    select distinct assignment_id from public.fc_coupon_redemption
    where customer_id = p_customer and assignment_id is not null
  ), assignment_counts as (
    select campaigns.campaign_id, count(a.assignment_id) as issued, count(redeemed.assignment_id) as used
    from campaigns
    left join public.fc_coupon_assignment a on a.customer_id = p_customer and a.campaign_id = campaigns.campaign_id
    left join redeemed on redeemed.assignment_id = a.assignment_id
    group by campaigns.campaign_id
  )
  select l.id, a.issued, a.used from linked l join assignment_counts a using (campaign_id)
$$;

revoke all on function public.hommio_select_points_provider(bigint,text), public.hommio_prevent_toki_shopify_assignment(), public.hommio_shopify_coupon_usage(bigint)
  from public, anon, authenticated;
grant execute on function public.hommio_select_points_provider(bigint,text), public.hommio_shopify_coupon_usage(bigint) to service_role;
