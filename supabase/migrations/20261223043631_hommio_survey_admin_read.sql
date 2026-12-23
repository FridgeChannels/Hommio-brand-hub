-- The list reads only saved header fields, counts and audience labels. Answer
-- content and per-question statistics are read separately for the selected survey.
create function public.hommio_admin_survey_headers(p_customer bigint, p_channel text, p_id uuid default null)
returns jsonb language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',s.id,'channel',s.channel,'title',s.title,'startsAt',s.starts_at,'endsAt',s.ends_at,
    'points',s.points,'maxPoints',s.max_points,'repeatDays',s.repeat_days,'lifecycleState',s.lifecycle_state,
    'revision',s.revision,'updatedAt',s.updated_at,'purpose',s.purpose,'audienceGroups',s.sn_groups,
    'questionCount',q.total,'questions','[]'::jsonb,'audience',a.rules,
    'hasHistory',responses.total>0 or exists(select from public.hommio_campaign_survey_completion c
      where (c.survey_id,c.customer_id,c.channel)=(s.id,s.customer_id,s.channel)),
    'summary',jsonb_build_object('filled',responses.filled,'questions','[]'::jsonb)
  ) order by s.starts_at desc nulls last,s.id),'[]'::jsonb)
  from public.hommio_survey s
  cross join lateral (select count(*) total from public.hommio_survey_question q where q.survey_id=s.id) q
  cross join lateral (select count(*) total,
    count(*) filter (where left(r.sn,7)='sample-') samples,
    count(distinct r.sn) filter (where left(r.sn,7)<>'sample-' and r.created_at>=s.starts_at
      and (s.ends_at is null or r.created_at<=s.ends_at)) filled
    from public.hommio_survey_response r where r.survey_id=s.id) responses
  cross join lateral (select coalesce(jsonb_agg(case when r.kind='batch' then
    jsonb_build_object('kind','batch','boxId',r.box_id) else
    jsonb_strip_nulls(jsonb_build_object('kind','dimension','dimensionKey',r.dimension_key,'value',coalesce(r.value,''),'snFilter',r.sn_filter)) end
    order by r.id),'[]'::jsonb) rules from public.hommio_audience_rule r
    where r.customer_id=s.customer_id and r.owner_type='survey' and r.owner_id=s.id
      and ((r.kind='batch' and r.box_id is not null) or (r.kind='dimension' and r.dimension_key is not null))) a
  where s.customer_id=p_customer and s.channel=p_channel and p_channel in ('dtc','amazon')
    and (p_id is null or s.id=p_id)
    and not (s.title='Sample survey' and s.starts_at is null and s.ends_at is null and responses.samples>0 and responses.samples=responses.total);
$$;
revoke all on function public.hommio_admin_survey_headers(bigint,text,uuid) from public,anon,authenticated;
grant execute on function public.hommio_admin_survey_headers(bigint,text,uuid) to service_role;

-- A ready synchronization may have confirmed an inactive Toki activity.
create or replace function public.hommio_points_survey_rewards(p_customer bigint)
returns jsonb language sql stable set search_path='' as $$
  with shop as (
    select i.toki_shop_domain from public.hommio_integration i
    join public.customer_shopify_config c on (c.customer_id,c.shop_domain,c.status)=(i.customer_id,i.toki_shop_domain,'active')
    where i.customer_id=p_customer and i.provider='toki' and i.status='ready'
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',s.id,'title',s.title,'revision',s.revision,'phase',state.phase,'editable',state.editable,
    'points',s.points,'maxPoints',s.max_points,
    'tokiSync',case when toki.sync_status='ready' and toki.version is distinct from toki.synced_version then 'unknown' else toki.sync_status end,
    'tokiEnabled',(toki.desired->>'enabled')::boolean,'tokiMapped',toki.external_id is not null
  ) order by state.editable desc, coalesce(s.updated_at,s.starts_at) desc nulls last, s.id),'[]'::jsonb)
  from public.hommio_survey s
  cross join lateral public.hommio_survey_reward_state(s,statement_timestamp()) state
  left join public.hommio_toki_activity_rule toki on toki.customer_id=s.customer_id
    and toki.rule_key='survey:'||s.id and toki.shop_domain=(select toki_shop_domain from shop)
  where s.customer_id=p_customer and s.channel='dtc';
$$;
