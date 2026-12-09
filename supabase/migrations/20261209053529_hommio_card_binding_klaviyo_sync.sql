create table public.hommio_klaviyo_card_binding (
  customer_id bigint not null,
  sn text not null,
  shop_domain text not null,
  shopper_hash text not null,
  email_hash text not null,
  session_expires_at timestamptz not null,
  primary key (customer_id, sn),
  foreign key (customer_id, sn) references public.hommio_card(customer_id, sn) on delete cascade
);
alter table public.hommio_klaviyo_card_binding enable row level security;
revoke all on public.hommio_klaviyo_card_binding from public, anon, authenticated;
grant select, insert, update, delete on public.hommio_klaviyo_card_binding to service_role;

create function public.hommio_capture_klaviyo_card_binding(p_customer bigint, p_sn text, p_hash text)
returns boolean language plpgsql volatile set search_path = '' as $$
declare session public.hommio_device_session;
begin
  select s.* into session from public.hommio_device_session s
  join public.customer_shopify_config shop on (shop.customer_id, shop.shop_domain) = (s.customer_id, s.shop_domain)
    and shop.status = 'active'
  join public.customer_klaviyo_config k on k.customer_id = s.customer_id and k.segment_shop_domain = s.shop_domain
    and k.oauth_token_ref is not null and k.segment_account_id is not null
  where (s.customer_id, s.sn, s.token_hash) = (p_customer, p_sn, p_hash)
    and s.expires_at > now() and nullif(btrim(s.email), '') is not null
  for key share of s;
  if not found then return false; end if;

  insert into public.hommio_klaviyo_card_binding as binding (
    customer_id, sn, shop_domain, shopper_hash, email_hash, session_expires_at
  ) values (p_customer, p_sn, session.shop_domain,
    encode(sha256(convert_to(session.shopify_customer_id, 'UTF8')), 'hex'),
    encode(sha256(convert_to(lower(btrim(session.email)), 'UTF8')), 'hex'), session.expires_at)
  on conflict (customer_id, sn) do update set
    shop_domain = excluded.shop_domain, shopper_hash = excluded.shopper_hash,
    email_hash = excluded.email_hash, session_expires_at = excluded.session_expires_at
  where binding.session_expires_at <= excluded.session_expires_at;
  return found;
end
$$;

-- This is an explicit browser disconnect. Expiry cleanup and OAuth rotation use their
-- existing paths, so neither implicitly revokes the estimate's standing binding.
create function public.hommio_disconnect_card_session(p_customer bigint, p_sn text, p_hash text)
returns void language plpgsql volatile set search_path = '' as $$
declare session public.hommio_device_session;
begin
  delete from public.hommio_device_session s
  where (s.customer_id, s.sn, s.token_hash) = (p_customer, p_sn, p_hash)
  returning s.* into session;
  if not found then return; end if;

  delete from public.hommio_klaviyo_card_binding b
  where (b.customer_id, b.sn, b.shop_domain, b.shopper_hash) = (p_customer, p_sn, session.shop_domain,
    encode(sha256(convert_to(session.shopify_customer_id, 'UTF8')), 'hex'))
    and not exists (
      select from public.hommio_device_session s
      where (s.customer_id, s.sn, s.shop_domain, s.shopify_customer_id)
        = (p_customer, p_sn, session.shop_domain, session.shopify_customer_id)
        and s.expires_at > now()
    );
end
$$;

revoke all on function public.hommio_capture_klaviyo_card_binding(bigint,text,text),
  public.hommio_disconnect_card_session(bigint,text,text) from public, anon, authenticated;
grant execute on function public.hommio_capture_klaviyo_card_binding(bigint,text,text),
  public.hommio_disconnect_card_session(bigint,text,text) to service_role;

-- Carry forward unambiguous, currently verified associations. Historical expired
-- sessions are not enough to establish a binding that was never recorded.
insert into public.hommio_klaviyo_card_binding (
  customer_id, sn, shop_domain, shopper_hash, email_hash, session_expires_at
)
select s.customer_id, s.sn, s.shop_domain,
  encode(sha256(convert_to(min(s.shopify_customer_id), 'UTF8')), 'hex'),
  encode(sha256(convert_to(min(lower(btrim(s.email))), 'UTF8')), 'hex'), max(s.expires_at)
from public.hommio_device_session s
join public.customer_shopify_config shop on (shop.customer_id, shop.shop_domain) = (s.customer_id, s.shop_domain)
  and shop.status = 'active'
join public.customer_klaviyo_config k on k.customer_id = s.customer_id and k.segment_shop_domain = s.shop_domain
  and k.oauth_token_ref is not null and k.segment_account_id is not null
where s.expires_at > now() and nullif(btrim(s.email), '') is not null
group by s.customer_id, s.sn, s.shop_domain
having count(distinct (s.shopify_customer_id, lower(btrim(s.email)))) = 1
on conflict (customer_id, sn) do nothing;

create or replace function public.hommio_banner_personal_facts(p_customer bigint, p_channel text)
returns table(sn text, tags jsonb) language sql stable set search_path = '' as $$
  with sessions as (
    select s.sn, lower(s.shop_domain) as shop, s.shopify_customer_id as shopper,
      case when nullif(btrim(s.email), '') is not null
        then encode(sha256(convert_to(lower(btrim(s.email)), 'UTF8')), 'hex') end as email_hash
    from public.hommio_device_session s
    join public.customer_shopify_config shop on shop.customer_id = s.customer_id and shop.status = 'active'
      and lower(shop.shop_domain) = lower(s.shop_domain)
    where p_channel = 'dtc' and s.customer_id = p_customer and s.expires_at > now()
      and nullif(s.shopify_customer_id, '') is not null
  ), shoppers as (
    select s.sn, min(s.shop) as shop, min(s.shopper) as shopper,
      case when count(distinct s.email_hash) = 1 then min(s.email_hash) end as email_hash
    from sessions s group by s.sn
    having count(distinct (s.shop, s.shopper)) = 1
  ), available as materialized (
    select * from public.hommio_personal_options(p_customer, p_channel)
  ), tiers as (
    select distinct s.sn, jsonb_build_array(o.tier_id) as value
    from shoppers s join public.hommio_toki_tier_observation o
      on (o.customer_id, o.shop_domain, o.shopper) = (p_customer, s.shop, s.shopper)
    join public.hommio_integration i on (i.customer_id, i.provider, i.toki_shop_domain) = (p_customer, 'toki', s.shop)
      and i.status = 'ready' and not coalesce(i.toki_reauthorization_required, false)
      and i.checked_at is not distinct from o.connection_checked_at
    join available a on (a.key, a.id) = ('toki_tier', o.tier_id)
    where o.observed_at > now() - interval '1 day'
  ), segment_cache as materialized (
    select m.shop_domain, m.email_hash, m.segments,
      encode(sha256(convert_to(m.shopper, 'UTF8')), 'hex') as shopper_hash
    from public.customer_klaviyo_config k
    join public.customer_shopify_config shop on shop.customer_id = k.customer_id and shop.status = 'active'
      and shop.shop_domain = k.segment_shop_domain
    join public.hommio_klaviyo_member_cache m
      on (m.customer_id, m.shop_domain, m.account_id, m.token_ref)
        = (k.customer_id, k.segment_shop_domain, k.segment_account_id, k.oauth_token_ref)
    where p_channel = 'dtc' and k.customer_id = p_customer
      and m.fetched_at > now() - interval '1 day'
      and k.segment_synced_at > now() - interval '16 minutes'
  ), segments as (
    select b.sn, jsonb_agg(distinct a.id) as value
    from segment_cache m join public.hommio_klaviyo_card_binding b
      on b.customer_id = p_customer
        and (b.shop_domain, b.shopper_hash, b.email_hash) = (m.shop_domain, m.shopper_hash, m.email_hash)
    join available a on a.key = 'klaviyo_segment' and a.id = any(m.segments)
    group by b.sn
  )
  select coalesce(t.sn, k.sn),
    jsonb_strip_nulls(jsonb_build_object('toki_tier', t.value, 'klaviyo_segment', k.value))
  from tiers t full join segments k using (sn)
$$;
