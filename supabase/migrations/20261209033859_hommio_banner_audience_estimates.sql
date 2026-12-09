create table public.hommio_banner_audience_request (
  customer_id bigint not null,
  channel text not null check (channel in ('dtc', 'amazon')),
  requested_at timestamptz not null,
  primary key (customer_id, channel)
);

create table public.hommio_banner_audience_snapshot (
  id integer generated always as identity primary key,
  customer_id bigint not null,
  channel text not null check (channel in ('dtc', 'amazon')),
  as_of timestamptz not null,
  card_count bigint not null default 0,
  observed_values jsonb not null default '[]'
);
create index hommio_banner_audience_snapshot_scope_idx
  on public.hommio_banner_audience_snapshot (customer_id, channel, id desc);

create table public.hommio_banner_audience_set (
  snapshot_id integer not null references public.hommio_banner_audience_snapshot(id) on delete cascade,
  dimension text not null,
  value text not null,
  chunk integer not null,
  members bit(1024) not null,
  primary key (snapshot_id, dimension, value, chunk)
);

alter table public.hommio_banner_audience_request enable row level security;
alter table public.hommio_banner_audience_snapshot enable row level security;
alter table public.hommio_banner_audience_set enable row level security;
revoke all on public.hommio_banner_audience_request, public.hommio_banner_audience_snapshot,
  public.hommio_banner_audience_set from public, anon, authenticated;
grant select, insert, update on public.hommio_banner_audience_request to service_role;
grant select on public.hommio_banner_audience_snapshot, public.hommio_banner_audience_set to service_role;

create function public.hommio_sn_audience_batches(p_customer bigint, p_channel text)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'label', b.box_code) order by b.box_code, b.id), '[]')
  from public.hommio_box b join public.hommio_order_channel o using (customer_id, order_id)
  where (b.customer_id, o.channel) = (p_customer, p_channel)
$$;

create function public.hommio_request_banner_audience_snapshot(p_customer bigint, p_channel text)
returns void language sql volatile set search_path = '' as $$
  insert into public.hommio_banner_audience_request as pending(customer_id, channel, requested_at)
  select p_customer, p_channel, now()
  where not exists (
    select from public.hommio_banner_audience_request
    where (customer_id, channel) = (p_customer, p_channel) and requested_at >= now() - interval '1 minute'
  )
  on conflict (customer_id, channel) do update set requested_at = excluded.requested_at
  where pending.requested_at < excluded.requested_at - interval '1 minute';
$$;

create function public.hommio_refresh_banner_audience_snapshot(p_customer bigint, p_channel text)
returns integer language plpgsql volatile set search_path = '' as $$
declare snapshot integer;
begin
  if not pg_try_advisory_xact_lock(hashtextextended('banner-audience:' || p_customer || ':' || p_channel, 0)) then
    return null;
  end if;

  insert into public.hommio_banner_audience_snapshot(customer_id, channel, as_of)
  values (p_customer, p_channel, now()) returning id into snapshot;

  -- Sort by batch so selecting a small batch reads few chunks. Ordinals only identify cards inside this snapshot.
  with numbered as materialized (
    select c.box_id, c.tags, (row_number() over (order by c.box_id, c.sn) - 1)::integer as ordinal
    from public.hommio_bulk_audience_cards(p_customer, p_channel, true) c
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
      where snapshot_id = snapshot and dimension not in ('@all', '@batch') and value <> ''
        and (dimension <> 'shopping_list_interest' or value not like 'item:%')
    ) values_seen
  ) where id = snapshot;

  delete from public.hommio_banner_audience_snapshot
  where (customer_id, channel) = (p_customer, p_channel)
    and id <> snapshot and as_of < now() - interval '15 minutes';
  return snapshot;
end
$$;

create function public.hommio_refresh_due_banner_audiences()
returns integer language plpgsql volatile set search_path = '' as $$
declare due record;
begin
  -- One scope per run bounds the work and gives failed refreshes another chance on the next run.
  select r.customer_id, r.channel into due
  from public.hommio_banner_audience_request r
  left join lateral (
    select s.as_of from public.hommio_banner_audience_snapshot s
    where (s.customer_id, s.channel) = (r.customer_id, r.channel) order by s.id desc limit 1
  ) previous on true
  where r.requested_at >= now() - interval '30 minutes'
    and (previous.as_of is null or previous.as_of < now() - interval '2 minutes')
  order by previous.as_of nulls first, r.requested_at desc
  limit 1;
  if not found then return null; end if;
  return public.hommio_refresh_banner_audience_snapshot(due.customer_id, due.channel);
end
$$;

create function public.hommio_banner_audience_options(p_customer bigint, p_channel text)
returns jsonb language plpgsql volatile set search_path = '' as $$
declare observed_values jsonb;
begin
  perform public.hommio_request_banner_audience_snapshot(p_customer, p_channel);
  select s.observed_values into observed_values from public.hommio_banner_audience_snapshot s
    where (customer_id, channel) = (p_customer, p_channel) order by id desc limit 1;

  return (
    with observed as (
      select dimension, value from jsonb_to_recordset(coalesce(observed_values, '[]')) r(dimension text, value text)
    ), available as materialized (
      select * from public.hommio_personal_options(p_customer, p_channel)
    ), choices as (
      select key, unnest(choices) as value from public.hommio_sn_dimension
      where key not in ('toki_tier','klaviyo_segment')
      union select dimension, value from observed
      union select key, id from available
      union select 'shopping_list_interest', 'item:' || lower(btrim(i.name))
        from public.hommio_recipe_channel rc join public.hommio_recipe_ingredient i using (recipe_id)
        where (rc.customer_id, rc.channel) = (p_customer, p_channel) and rc.enabled
      union select 'shopping_list_interest', 'product:' || p.id
        from public.hommio_product p where (p.customer_id, p.channel) = (p_customer, p_channel)
          and coalesce(p.status, '') not in ('archived', 'draft')
      union select 'shopping_list_interest', 'category:' || lower(btrim(t))
        from public.hommio_product p cross join lateral unnest(array_append(p.product_types, p.product_type)) t
        where (p.customer_id, p.channel) = (p_customer, p_channel)
          and coalesce(p.status, '') not in ('archived', 'draft') and btrim(t) <> ''
    ), options as (
      select c.key, jsonb_agg(jsonb_build_object('value', c.value, 'label', case
        when c.key = 'shopping_list_interest' and c.value like 'product:%' then 'Product · ' || coalesce(p.title, c.value)
        when c.key = 'shopping_list_interest' and c.value like 'category:%' then 'Category · ' || substr(c.value, 10)
        when c.key = 'shopping_list_interest' and c.value like 'item:%' then 'List item · ' || substr(c.value, 6)
        else coalesce(a.label, c.value) end)
        order by coalesce(array_position(d.choices, c.value), 0), coalesce(a.label, c.value)) as values
      from choices c join public.hommio_sn_dimension d using (key)
      left join available a on (a.key, a.id) = (c.key, c.value)
      left join public.hommio_product p on c.key = 'shopping_list_interest' and c.value = 'product:' || p.id
        and (p.customer_id, p.channel) = (p_customer, p_channel)
      group by c.key
    )
    select jsonb_build_object('filters', coalesce(jsonb_agg(jsonb_build_object(
      'key', d.key, 'label', f.label, 'source', d.source, 'multiple', d.multiple,
      'options', coalesce(o.values, '[]'::jsonb)) order by d.position), '[]'::jsonb))
    from public.hommio_sn_dimension d join public.hommio_dimension_def f using (key)
    left join options o using (key)
    where d.key not in ('toki_tier', 'klaviyo_segment') or o.values is not null
  );
end
$$;

create function public.hommio_banner_audience_estimate(
  p_customer bigint, p_channel text, p_groups jsonb, p_snapshot integer default null
)
returns jsonb language plpgsql volatile set search_path = '' as $$
declare
  snapshot public.hommio_banner_audience_snapshot;
  empty_mask constant bit(1024) := 0::bit(1024);
begin
  perform public.hommio_sn_validate_groups(p_groups);
  perform public.hommio_sn_validate_scope(p_customer, p_channel, p_groups, false);
  perform public.hommio_request_banner_audience_snapshot(p_customer, p_channel);
  select * into snapshot from public.hommio_banner_audience_snapshot s
  where (s.customer_id, s.channel) = (p_customer, p_channel)
  order by (s.id is not distinct from p_snapshot) desc, s.id desc limit 1;

  if not found then return jsonb_build_object('pending', true); end if;

  return (
    with groups as materialized (
      select g, ord, exists(select from public.hommio_personal_filters(jsonb_build_array(g))) as personal
      from jsonb_array_elements(p_groups) with ordinality as x(g, ord)
    ), selected_masks as (
      select g.ord, s.chunk, s.members
      from groups g join public.hommio_banner_audience_set s
        on s.snapshot_id = snapshot.id and s.dimension = '@all' and s.value = ''
      where not g.personal and coalesce(g.g->>'cardScope', 'all') = 'all'
      union all
      select g.ord, s.chunk, s.members
      from groups g cross join lateral jsonb_array_elements_text(g.g->'batchIds') b(id)
      join public.hommio_banner_audience_set s
        on s.snapshot_id = snapshot.id and s.dimension = '@batch' and s.value = b.id
      where not g.personal and g.g->>'cardScope' = 'batches'
    ), ranges as materialized (
      select ord, chunk, bit_or(members) as members from selected_masks group by ord, chunk
    ), rules as materialized (
      select g.ord, parts.exclusion, clauses.clause_no, conditions.rule_no,
        conditions.rule->>'filter' as dimension, conditions.rule->>'operator' as operator, conditions.rule->'values' as wanted
      from groups g
      cross join lateral (values (false, g.g->'filters'), (true, g.g->'exclusions')) parts(exclusion, clauses)
      cross join lateral jsonb_array_elements(parts.clauses) with ordinality clauses(clause, clause_no)
      cross join lateral jsonb_array_elements(clauses.clause) with ordinality conditions(rule, rule_no)
      where not g.personal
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
        'matching', case when g.personal then null else coalesce(c.n, 0) end,
        'final', case when g.personal then null else coalesce(c.n, 0) end)
        || case when g.personal then '{"requiresLogin":true}'::jsonb else '{}'::jsonb end as entry
      from groups g left join counts c using (ord)
    ), summary as (
      select bool_or(personal) as requires_login from groups
    )
    select jsonb_build_object(
      'estimate', true,
      'snapshotId', snapshot.id,
      'allMatches', true,
      'eligible', snapshot.card_count,
      'groups', (select jsonb_agg(entry order by ord) from result),
      'matching', case when requires_login then null else coalesce((select sum(n) from counts), 0) end,
      'unique', case when requires_login then null else coalesce((select sum(n) from dedup), 0) end,
      'overlapping', case when requires_login then null else coalesce((select sum(n) from overlapping_chunks), 0) end,
      'lastUpdated', snapshot.as_of,
      'previewedAt', now()
    )
    from summary
  );
end
$$;

revoke all on function public.hommio_sn_audience_batches(bigint, text),
  public.hommio_request_banner_audience_snapshot(bigint, text),
  public.hommio_refresh_banner_audience_snapshot(bigint, text),
  public.hommio_refresh_due_banner_audiences(),
  public.hommio_banner_audience_options(bigint, text),
  public.hommio_banner_audience_estimate(bigint, text, jsonb, integer)
  from public, anon, authenticated;
grant execute on function public.hommio_sn_audience_batches(bigint, text),
  public.hommio_request_banner_audience_snapshot(bigint, text),
  public.hommio_banner_audience_options(bigint, text),
  public.hommio_banner_audience_estimate(bigint, text, jsonb, integer) to service_role;

do $$
begin
  if exists(select from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('hommio-banner-audience-refresh', '15 seconds',
      'select public.hommio_refresh_due_banner_audiences()');
  end if;
end
$$;
