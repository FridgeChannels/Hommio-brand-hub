create table public.hommio_toki_tier_observation (
  customer_id bigint not null references public.customer(id) on delete cascade,
  shop_domain text not null,
  shopper text not null,
  tier_id text not null,
  connection_checked_at timestamptz,
  observed_at timestamptz not null,
  primary key (customer_id, shop_domain, shopper)
);

alter table public.hommio_toki_tier_observation enable row level security;
revoke all on public.hommio_toki_tier_observation from public, anon, authenticated;
grant select, insert, update on public.hommio_toki_tier_observation to service_role;

create function public.hommio_save_toki_tier_observation(
  p_customer bigint, p_sn text, p_hash text, p_shop text, p_shopper text, p_secret_ref text,
  p_started_at timestamptz, p_tier text
)
returns void language sql volatile set search_path = '' as $$
  insert into public.hommio_toki_tier_observation as observation (
    customer_id, shop_domain, shopper, tier_id, connection_checked_at, observed_at
  )
  select i.customer_id, i.toki_shop_domain, p_shopper, t.tier_id, i.checked_at, p_started_at
  from public.hommio_integration i
  join public.hommio_toki_membership t on (t.customer_id, t.shop_domain) = (i.customer_id, i.toki_shop_domain)
    and t.tier_id = p_tier and t.is_active
  cross join lateral (select public.hommio_toki_identity(p_customer, p_sn, p_hash) as data) identity
  where i.customer_id = p_customer and i.provider = 'toki' and i.status = 'ready'
    and not coalesce(i.toki_reauthorization_required, false)
    and (identity.data->>'shop', identity.data->>'shopper', identity.data->>'secretRef') = (p_shop, p_shopper, p_secret_ref)
    and (i.toki_shop_domain, i.secret_ref) = (p_shop, p_secret_ref)
    and p_started_at between now() - interval '5 minutes' and clock_timestamp()
    and (i.checked_at is null or p_started_at >= i.checked_at)
  on conflict (customer_id, shop_domain, shopper) do update
    set tier_id = excluded.tier_id, connection_checked_at = excluded.connection_checked_at,
        observed_at = excluded.observed_at
    where excluded.observed_at >= observation.observed_at
      and (observation.tier_id is distinct from excluded.tier_id
        or observation.connection_checked_at is distinct from excluded.connection_checked_at
        or observation.observed_at < excluded.observed_at - interval '5 minutes');
$$;

-- These facts are used by the Banner estimates only. A shared card with conflicting
-- current identities cannot combine one shopper's tier with another's segments.
create function public.hommio_banner_personal_facts(p_customer bigint, p_channel text)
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
  ), segments as (
    select s.sn, jsonb_agg(distinct a.id) as value
    from shoppers s
    join public.customer_klaviyo_config k on k.customer_id = p_customer and lower(k.segment_shop_domain) = s.shop
    join public.hommio_klaviyo_member_cache m
      on (m.customer_id, m.shop_domain, m.account_id, m.token_ref, m.shopper, m.email_hash)
        = (p_customer, k.segment_shop_domain, k.segment_account_id, k.oauth_token_ref, s.shopper, s.email_hash)
    join available a on a.key = 'klaviyo_segment' and a.id = any(m.segments)
    where m.fetched_at > now() - interval '5 minutes'
      and k.segment_synced_at > now() - interval '16 minutes'
    group by s.sn
  )
  select coalesce(t.sn, k.sn),
    jsonb_strip_nulls(jsonb_build_object('toki_tier', t.value, 'klaviyo_segment', k.value))
  from tiers t full join segments k using (sn)
$$;

revoke all on function public.hommio_save_toki_tier_observation(bigint,text,text,text,text,text,timestamptz,text),
  public.hommio_banner_personal_facts(bigint,text) from public, anon, authenticated;
grant execute on function public.hommio_save_toki_tier_observation(bigint,text,text,text,text,text,timestamptz,text)
  to service_role;

alter table public.hommio_banner_audience_snapshot add column personal_ready boolean not null default false;

create or replace function public.hommio_refresh_banner_audience_snapshot(p_customer bigint, p_channel text)
returns integer language plpgsql volatile set search_path = '' as $$
declare snapshot integer;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('banner-audience:' || p_customer || ':' || p_channel, 0)) then
    return null;
  end if;

  insert into public.hommio_banner_audience_snapshot(customer_id, channel, as_of, personal_ready)
  values (p_customer, p_channel, now(), true) returning id into snapshot;

  -- Sort by batch so selecting a small batch reads few chunks. Ordinals only identify cards inside this snapshot.
  with numbered as materialized (
    select c.box_id, c.tags || coalesce(p.tags, '{}'::jsonb) as tags, (row_number() over (order by c.box_id, c.sn) - 1)::integer as ordinal
    from public.hommio_bulk_audience_cards(p_customer, p_channel, true) c
    left join public.hommio_banner_personal_facts(p_customer, p_channel) p using (sn)
  ), cards as materialized (
    select box_id, tags, ordinal / 1024 as chunk, ordinal % 1024 as position from numbered
  ), evidence as (
    select '@all' as dimension, '' as value, chunk, position from cards
    union all select '@batch', box_id::text, chunk, position from cards
    union all select d.key, '', c.chunk, c.position
    from cards c cross join lateral jsonb_each(c.tags) d
    where jsonb_array_length(d.value) > 0
    union all select distinct d.key, v.value, c.chunk, c.position
    from cards c cross join lateral jsonb_each(c.tags) d
    cross join lateral jsonb_array_elements_text(d.value) v(value)
    where v.value <> ''
  ), positions as (
    select *, lag(position, 1, -1) over (partition by dimension, value, chunk order by position) as previous
    from evidence
  )
  insert into public.hommio_banner_audience_set(snapshot_id, dimension, value, chunk, members)
  select snapshot, dimension, value, chunk,
    rpad(string_agg(repeat('0', position - previous - 1) || '1', '' order by position), 1024, '0')::bit(1024)
  from positions group by dimension, value, chunk;

  update public.hommio_banner_audience_snapshot set card_count = (
    select coalesce(sum(bit_count(members)), 0) from public.hommio_banner_audience_set
    where snapshot_id = snapshot and dimension = '@all' and value = ''
  ), observed_values = (
    select coalesce(jsonb_agg(to_jsonb(values_seen)), '[]')
    from (
      select distinct dimension, value from public.hommio_banner_audience_set
      where snapshot_id = snapshot and dimension not in ('@all', '@batch', 'toki_tier', 'klaviyo_segment') and value <> ''
        and (dimension <> 'shopping_list_interest' or value not like 'item:%')
    ) values_seen
  ) where id = snapshot;

  delete from public.hommio_banner_audience_snapshot
  where (customer_id, channel) = (p_customer, p_channel)
    and id <> snapshot and as_of < now() - interval '15 minutes';
  return snapshot;
end
$$;

-- The estimator uses verified local evidence for personal and card attributes alike.
create or replace function public.hommio_banner_audience_estimate(
  p_customer bigint, p_channel text, p_groups jsonb, p_snapshot integer default null
)
returns jsonb language plpgsql volatile set search_path = '' as $$
declare
  snapshot public.hommio_banner_audience_snapshot;
  personal boolean;
  empty_mask constant bit(1024) := 0::bit(1024);
begin
  perform public.hommio_sn_validate_groups(p_groups);
  perform public.hommio_sn_validate_scope(p_customer, p_channel, p_groups, false);
  perform public.hommio_request_banner_audience_snapshot(p_customer, p_channel);
  personal := exists(select from public.hommio_personal_filters(p_groups));
  select * into snapshot from public.hommio_banner_audience_snapshot s
  where (s.customer_id, s.channel) = (p_customer, p_channel)
    and (not personal or s.personal_ready)
  order by (s.id is not distinct from p_snapshot) desc, s.id desc limit 1;

  if not found then return jsonb_build_object('pending', true); end if;

  return (
    with groups as materialized (
      select g, ord
      from jsonb_array_elements(p_groups) with ordinality as x(g, ord)
    ), selected_masks as (
      select g.ord, s.chunk, s.members
      from groups g join public.hommio_banner_audience_set s
        on s.snapshot_id = snapshot.id and s.dimension = '@all' and s.value = ''
      where coalesce(g.g->>'cardScope', 'all') = 'all'
      union all
      select g.ord, s.chunk, s.members
      from groups g cross join lateral jsonb_array_elements_text(g.g->'batchIds') b(id)
      join public.hommio_banner_audience_set s
        on s.snapshot_id = snapshot.id and s.dimension = '@batch' and s.value = b.id
      where g.g->>'cardScope' = 'batches'
    ), ranges as materialized (
      select ord, chunk, bit_or(members) as members from selected_masks group by ord, chunk
    ), rules as materialized (
      select g.ord, parts.exclusion, clauses.clause_no, conditions.rule_no,
        conditions.rule->>'filter' as dimension, conditions.rule->>'operator' as operator, conditions.rule->'values' as wanted
      from groups g
      cross join lateral (values (false, g.g->'filters'), (true, g.g->'exclusions')) parts(exclusion, clauses)
      cross join lateral jsonb_array_elements(parts.clauses) with ordinality clauses(clause, clause_no)
      cross join lateral jsonb_array_elements(clauses.clause) with ordinality conditions(rule, rule_no)
    ), rule_masks as (
      select r.ord, r.chunk, q.exclusion, q.clause_no, q.rule_no, coalesce(present.members, empty_mask) as known,
        case q.operator
          when 'all' then matched.all_values
          when 'is_not' then coalesce(present.members, empty_mask) & ~matched.any_value
          when 'none' then coalesce(present.members, empty_mask) & ~matched.any_value
          when 'not_contains' then coalesce(present.members, empty_mask) & ~matched.any_value
          else matched.any_value
        end as members
      from ranges r join rules q using (ord)
      left join public.hommio_banner_audience_set present
        on present.snapshot_id = snapshot.id and (present.dimension, present.value, present.chunk) = (q.dimension, '', r.chunk)
      cross join lateral (
        select bit_or(coalesce(s.members, empty_mask)) as any_value,
          bit_and(coalesce(s.members, empty_mask)) as all_values
        from jsonb_array_elements_text(q.wanted) v(value)
        left join public.hommio_banner_audience_set s
          on s.snapshot_id = snapshot.id and (s.dimension, s.value, s.chunk) = (q.dimension, v.value, r.chunk)
      ) matched
    ), clause_masks as (
      select ord, chunk, exclusion, clause_no, bit_and(members) as members, bit_and(known) as known
      from rule_masks group by ord, chunk, exclusion, clause_no
    ), group_masks as (
      select ord, chunk,
        bit_or(members) filter (where not exclusion) as included,
        bit_or(members) filter (where exclusion) as excluded,
        bit_and(known) filter (where exclusion) as known_exclusions
      from clause_masks group by ord, chunk
    ), hits as materialized (
      select r.ord, r.chunk,
        r.members & (case when g.g->'filters' = '[]'::jsonb and g.g->>'cardScope' in ('all','batches')
          then r.members else coalesce(m.included, empty_mask) end)
          & ~coalesce(m.excluded, empty_mask) & coalesce(m.known_exclusions, r.members) as members
      from ranges r join groups g using (ord) left join group_masks m using (ord, chunk)
    ), counts as (
      select ord, sum(bit_count(members)) as n from hits group by ord
    ), dedup as (
      select bit_count(bit_or(members)) as n from hits group by chunk
    ), overlapping_chunks as (
      select bit_count(bit_or(a.members & b.members)) as n
      from hits a join hits b on a.chunk = b.chunk and a.ord < b.ord group by a.chunk
    ), result as (
      select g.ord, jsonb_build_object('id', g.g->>'id', 'excluded', 0,
        'matching', coalesce(c.n, 0), 'final', coalesce(c.n, 0)) as entry
      from groups g left join counts c using (ord)
    )
    select jsonb_build_object(
      'estimate', true,
      'verifiedPersonal', personal,
      'snapshotId', snapshot.id,
      'allMatches', true,
      'eligible', snapshot.card_count,
      'groups', (select jsonb_agg(entry order by ord) from result),
      'matching', coalesce((select sum(n) from counts), 0),
      'unique', coalesce((select sum(n) from dedup), 0),
      'overlapping', coalesce((select sum(n) from overlapping_chunks), 0),
      'lastUpdated', snapshot.as_of,
      'previewedAt', now()
    )
  );
end
$$;
