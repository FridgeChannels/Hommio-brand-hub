-- R1 单独候选。只用于确认四个对象均缺、两个 sn 校验函数及现有 campaign 列齐备的分支。
-- 非发布脚本。由 DBA 预检同名重载和权限后将以下内容纳入同一事务，存在部分对象则停止重定增量。
-- 源自 20261203130000 的单个表、索引和 20261214000200 的三个函数。补模板函数权限。
create table public.hommio_saved_audience (
  id uuid primary key default gen_random_uuid(),
  customer_id bigint not null references public.customer(id),
  channel text not null check (channel in ('dtc','amazon')),
  name text not null check (length(btrim(name)) between 1 and 100),
  description text not null default '' check (length(description)<=500),
  rules jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.hommio_saved_audience(customer_id,channel,updated_at desc);

alter table public.hommio_saved_audience enable row level security;
revoke all on public.hommio_saved_audience from public,anon,authenticated,service_role;
grant select, insert on public.hommio_saved_audience to service_role;
create function public.hommio_banner_saved_audiences(p_customer bigint, p_channel text)
returns jsonb language sql stable set search_path = '' as $$
  with banner_groups as (
    select b.id, case when g.is_draft then coalesce(b.draft_payload->>'name',b.name) else b.name end as name,
      b.updated_at, g.rules, g.is_draft
    from public.hommio_campaign b
    cross join lateral (
      select value as rules, true as is_draft from jsonb_array_elements(
        case when jsonb_typeof(b.draft_payload->'audienceGroups') = 'array'
          and b.draft_payload->>'audienceVersion' = 'sn-v1' then b.draft_payload->'audienceGroups' else '[]'::jsonb end)
      union all
      select value, false from jsonb_array_elements(
        case when jsonb_typeof(b.sn_groups) = 'array' then b.sn_groups else '[]'::jsonb end)
    ) g
    where (b.customer_id, b.channel) = (p_customer, p_channel)
  ), history as (
    select distinct on (b.id,b.rules->>'id') b.id::text || '/' || (b.rules->>'id') as id,
      b.rules->>'name' as name,
      jsonb_build_object('cardScope', b.rules->'cardScope', 'batchIds', b.rules->'batchIds',
        'filters', b.rules->'filters', 'exclusions', b.rules->'exclusions') as rules,
      b.updated_at, 'banner'::text as source, b.id as banner_id, b.name as banner_name
    from banner_groups b
    where b.rules->>'type' = 'custom' and b.rules->>'id' <> '' and btrim(b.rules->>'name') <> ''
      and b.rules->>'cardScope' in ('all', 'batches')
      and jsonb_typeof(b.rules->'batchIds') = 'array'
      and (b.rules->>'cardScope' = 'all' or b.rules->'batchIds' <> '[]'::jsonb)
      and jsonb_typeof(b.rules->'filters') = 'array' and jsonb_typeof(b.rules->'exclusions') = 'array'
      and not jsonb_path_exists(b.rules, '$.filters[*][*] ? (@.filter == "" || @.operator == "" || !exists(@.values[0]))')
      and not jsonb_path_exists(b.rules, '$.exclusions[*][*] ? (@.filter == "" || @.operator == "" || !exists(@.values[0]))')
    order by b.id,b.rules->>'id',b.is_draft desc
  ), choices as (
    select s.id::text as id, s.name, s.rules, s.updated_at,
      'saved'::text as source, null::uuid as banner_id, null::text as banner_name
    from public.hommio_saved_audience s where (s.customer_id, s.channel) = (p_customer, p_channel)
    union all select * from history
  )
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'rules',rules,
    'updatedAt',updated_at,'source',source,'bannerId',banner_id,'bannerName',banner_name)
    order by updated_at desc nulls last,id), '[]'::jsonb) from choices
$$;

create function public.hommio_banner_save_audience(p_customer bigint, p_channel text, p_template jsonb)
returns jsonb language plpgsql set search_path = '' as $$
declare template_id uuid := (p_template->>'id')::uuid;
  label text := btrim(p_template->>'name');
  template_rules jsonb := jsonb_build_object('cardScope',p_template->'cardScope','batchIds',p_template->'batchIds',
    'filters',p_template->'filters','exclusions',p_template->'exclusions');
  groups jsonb;
  saved public.hommio_saved_audience;
begin
  if template_id is null or jsonb_typeof(p_template->'name') is distinct from 'string'
    or length(label) not between 1 and 100 then
    raise exception 'Enter an audience name.' using errcode = '22023';
  end if;
  groups := jsonb_build_array(template_rules || jsonb_build_object('id',template_id,'name',label,'type','custom'));
  perform public.hommio_sn_validate_groups(groups);
  perform public.hommio_sn_validate_scope(p_customer,p_channel,groups,false);
  insert into public.hommio_saved_audience (id,customer_id,channel,name,rules)
    values (template_id,p_customer,p_channel,label,template_rules)
    on conflict (id) do nothing returning * into saved;
  if not found then
    select * into saved from public.hommio_saved_audience s
      where (s.id,s.customer_id,s.channel) = (template_id,p_customer,p_channel)
        and s.name = label and s.rules = template_rules;
    if not found then raise exception 'Could not confirm this saved audience. Try again.' using errcode = '55000'; end if;
  end if;
  return jsonb_build_object('id',saved.id,'name',saved.name,'rules',saved.rules,'updatedAt',saved.updated_at,'source','saved');
end;
$$;

create function public.hommio_audience_templates(p_customer bigint, p_channel text)
returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(s)-'customer_id'-'channel' order by s.updated_at desc,s.id),'[]')
  from public.hommio_saved_audience s where (s.customer_id,s.channel)=(p_customer,p_channel)
    and not (s.rules ? 'cardScope')
$$;

revoke all on function public.hommio_banner_saved_audiences(bigint,text),
  public.hommio_banner_save_audience(bigint,text,jsonb) from public, anon, authenticated;
grant execute on function public.hommio_banner_saved_audiences(bigint,text),
  public.hommio_banner_save_audience(bigint,text,jsonb) to service_role;

revoke all on function public.hommio_audience_templates(bigint,text) from public,anon,authenticated;
grant execute on function public.hommio_audience_templates(bigint,text) to service_role;
