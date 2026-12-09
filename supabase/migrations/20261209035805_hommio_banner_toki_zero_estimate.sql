create index hommio_device_session_customer_expiry_idx
  on public.hommio_device_session (customer_id, expires_at) include (sn);

alter function public.hommio_banner_audience_estimate(bigint, text, jsonb, integer)
  rename to hommio_banner_audience_snapshot_estimate;

create function public.hommio_banner_audience_estimate(
  p_customer bigint, p_channel text, p_groups jsonb, p_snapshot integer default null
)
returns jsonb language plpgsql volatile set search_path = '' as $$
declare
  report jsonb;
  entries jsonb;
  remaining jsonb;
begin
  report := public.hommio_banner_audience_snapshot_estimate(p_customer, p_channel, p_groups, p_snapshot);
  if report->'unique' is distinct from 'null'::jsonb then return report; end if;

  with eligible_for_zero as (
    select g, result, ord,
      result->>'requiresLogin' = 'true'
      and jsonb_array_length(g->'filters') > 0
      and not exists (
        select from jsonb_array_elements(g->'filters') clause
        where not exists (
          select from jsonb_array_elements(clause) rule
          where rule->>'filter' = 'toki_tier'
        )
      )
      and not exists (
        select from public.hommio_device_session s
        join public.hommio_sn_registered c on (c.customer_id, c.sn) = (s.customer_id, s.sn)
        where s.customer_id = p_customer and c.channel = p_channel and s.expires_at > now()
          and (coalesce(g->>'cardScope', 'all') = 'all' or (g->'batchIds') ? c.box_id::text)
      ) as zero
    from jsonb_array_elements(p_groups) with ordinality groups(g, ord)
    join jsonb_array_elements(report->'groups') with ordinality results(result, ord) using (ord)
  )
  select
    jsonb_agg(case when zero then (result - 'requiresLogin') || '{"matching":0,"final":0}'::jsonb
      else result end order by ord),
    coalesce(jsonb_agg(g order by ord) filter (where zero is not true), '[]'::jsonb)
  into entries, remaining
  from eligible_for_zero;

  if jsonb_array_length(remaining) = jsonb_array_length(p_groups) then return report; end if;
  if remaining = '[]'::jsonb then
    report := report || '{"matching":0,"unique":0,"overlapping":0}'::jsonb;
  elsif not exists (select from jsonb_array_elements(entries) entry where entry->>'requiresLogin' = 'true') then
    -- Restore the combined deduplicated count of the other groups, against the same snapshot.
    report := public.hommio_banner_audience_snapshot_estimate(
      p_customer, p_channel, remaining, (report->>'snapshotId')::integer
    );
  end if;
  return report || jsonb_build_object('groups', entries);
end
$$;

revoke all on function public.hommio_banner_audience_estimate(bigint, text, jsonb, integer)
  from public, anon, authenticated;
grant execute on function public.hommio_banner_audience_estimate(bigint, text, jsonb, integer)
  to service_role;
