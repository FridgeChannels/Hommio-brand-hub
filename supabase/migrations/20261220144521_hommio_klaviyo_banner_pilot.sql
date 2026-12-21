-- Pilot sources share the existing Banner editor, lifecycle, artwork and audience evaluator.
create table public.hommio_klaviyo_banner_source (
  campaign_id uuid primary key references public.hommio_campaign(id) on delete cascade,
  customer_id bigint not null references public.customer(id),
  channel text not null check (channel='dtc'),
  shop_domain text not null, account_id text not null, source_campaign_id text not null,
  test_sn text not null, source_snapshot jsonb not null,
  unique(customer_id, channel, shop_domain, account_id, source_campaign_id)
);
alter table public.hommio_klaviyo_banner_source enable row level security;
revoke all on public.hommio_klaviyo_banner_source from public, anon, authenticated;
grant select,insert on public.hommio_klaviyo_banner_source to service_role;

create function public.hommio_import_klaviyo_banner(p_customer bigint, p_source jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare saved jsonb; existing uuid; group_id uuid:=gen_random_uuid(); group_rules jsonb; experience jsonb;
begin
  perform pg_advisory_xact_lock(hashtextextended('klaviyo banner:'||p_customer||':'||(p_source->>'campaignId'),0));
  if not exists(select from public.hommio_sn_registered c where c.customer_id=p_customer and c.channel='dtc' and c.sn=p_source->>'sn')
    or not exists(select from public.customer_klaviyo_config k join public.customer_shopify_config s using(customer_id)
      where k.customer_id=p_customer and k.segment_account_id=p_source->>'account' and k.segment_shop_domain=p_source->>'shop'
      and s.status='active' and lower(s.shop_domain)=lower(k.segment_shop_domain))
    then raise exception 'Verify this store, Klaviyo connection and registered test card first.' using errcode='22023'; end if;
  select campaign_id into existing from public.hommio_klaviyo_banner_source where customer_id=p_customer and channel='dtc'
    and shop_domain=p_source->>'shop' and account_id=p_source->>'account' and source_campaign_id=p_source->>'campaignId';
  if found then return jsonb_build_object('id',existing,'created',false); end if;
  if jsonb_typeof(p_source->'included') is distinct from 'array' or jsonb_array_length(p_source->'included')=0
    or jsonb_typeof(p_source->'excluded') is distinct from 'array' then raise exception 'Incomplete source audience.' using errcode='22023'; end if;
  experience:=jsonb_build_object('destinationType','activity','url',p_source->>'url','title',p_source->>'title','detail',p_source->>'detail');
  group_rules:=jsonb_build_object('id',group_id,'type','custom','cardScope','all','batchIds','[]'::jsonb,
    'name',left(p_source->>'name',85)||' · '||left(group_id::text,8),'pilotSn',p_source->>'sn',
    'filters',jsonb_build_array(jsonb_build_array(jsonb_build_object('filter','klaviyo_segment','operator','any','values',p_source->'included'))),
    'exclusions',case when jsonb_array_length(p_source->'excluded')>0 then jsonb_build_array(jsonb_build_array(
      jsonb_build_object('filter','klaviyo_segment','operator','any','values',p_source->'excluded'))) else '[]'::jsonb end,
    'experience',experience);
  saved:=public.hommio_change_sn_campaign(p_customer,'dtc','draft',null,null,jsonb_build_object(
    'creationKey',gen_random_uuid(),'name',p_source->>'name','priority',3,'description',p_source->>'detail',
    'startsAt',now(),'endsAt',now()+interval '7 days','audienceMode','groups','audienceVersion','sn-v1',
    'audience','[]'::jsonb,'audienceGroups',jsonb_build_array(group_rules),'banner',
    experience||jsonb_build_object('ctaLabel',p_source->>'ctaLabel','alt',p_source->>'title','imageUrl','')));
  insert into public.hommio_klaviyo_banner_source values((saved->>'id')::uuid,p_customer,'dtc',p_source->>'shop',
    p_source->>'account',p_source->>'campaignId',p_source->>'sn',p_source||jsonb_build_object('requiredGroup',group_rules-'experience'-'name'));
  return saved||'{"created":true}'::jsonb;
end $$;
revoke all on function public.hommio_import_klaviyo_banner(bigint,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_import_klaviyo_banner(bigint,jsonb) to service_role;

-- The authoritative card is provided by the personal-read transaction. Missing context cannot qualify.
alter function public.hommio_sn_group_match(jsonb,jsonb,uuid) rename to hommio_sn_group_match_before_klaviyo_pilot;
create function public.hommio_sn_group_match(p_facts jsonb,p_group jsonb,p_box uuid) returns boolean
language sql stable set search_path='' as $$
  select public.hommio_sn_group_match_before_klaviyo_pilot(p_facts,p_group,p_box)
    and (not (p_group ? 'pilotSn') or coalesce(p_group->>'pilotSn'=
       (nullif(current_setting('hommio.audience_context',true),'')::jsonb->>'sn'),false))
$$;
revoke all on function public.hommio_sn_group_match(jsonb,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.hommio_sn_group_match(jsonb,jsonb,uuid) to service_role;

-- The existing editor can update several rows during publication. Check its final stored audience.
create function public.hommio_require_imported_banner_audience() returns trigger language plpgsql set search_path='' as $$
declare required jsonb; groups jsonb;
begin
  select s.source_snapshot->'requiredGroup',c.sn_groups into required,groups
    from public.hommio_klaviyo_banner_source s join public.hommio_campaign c on c.id=s.campaign_id
    where c.id=new.id and c.status='published';
  if found and (jsonb_typeof(groups) is distinct from 'array' or jsonb_array_length(groups)<>1
    or ((groups->0)-array['name','experience','sourceAudience']) is distinct from required)
    then raise exception 'Keep the imported campaign audience and pilot card when publishing.' using errcode='22023'; end if;
  return null;
end $$;
create constraint trigger hommio_imported_banner_audience after insert or update on public.hommio_campaign
  deferrable initially deferred for each row execute function public.hommio_require_imported_banner_audience();

create table public.hommio_klaviyo_banner_version (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.hommio_klaviyo_banner_source(campaign_id) on delete cascade,
  created_at timestamptz not null default now()
);
create index on public.hommio_klaviyo_banner_version(campaign_id,created_at);
alter table public.hommio_klaviyo_banner_version enable row level security;
revoke all on public.hommio_klaviyo_banner_version from public, anon, authenticated;
grant select,insert on public.hommio_klaviyo_banner_version to service_role;

create function public.hommio_stamp_klaviyo_banner() returns trigger language plpgsql set search_path='' as $$
declare version_id uuid;
begin
  if exists(select from public.hommio_klaviyo_banner_source s where (s.campaign_id,s.customer_id)=(new.owner_id,new.customer_id)) then
    insert into public.hommio_klaviyo_banner_version(campaign_id) values(new.owner_id) returning id into version_id;
    new.payload:=new.payload||jsonb_build_object('sourceVersion',version_id);
  end if;
  return new;
end $$;
create trigger hommio_stamp_klaviyo_banner before insert or update of payload on public.hommio_content_block
for each row when(new.owner_type='campaign' and new.block_type='hero') execute function public.hommio_stamp_klaviyo_banner();

create function public.hommio_klaviyo_banner_results(p_customer bigint,p_env text)
returns table(source_id text,banner_id uuid,version_id uuid,created_at timestamptz,impressions bigint,clicks bigint)
language sql stable security definer set search_path='' as $$
 select s.source_campaign_id,s.campaign_id,v.id,v.created_at,count(distinct f.action_id) filter(where f.event_name='banner_visible'),
 count(distinct f.action_id) filter(where f.event_name='banner_click')
 from public.hommio_klaviyo_banner_source s join public.hommio_klaviyo_banner_version v on v.campaign_id=s.campaign_id
 left join (select a.*,sub.sn from hi.p0a_readable_action a join hi.subject sub
   on (sub.customer_id,sub.channel,sub.scope_id,sub.id)=(a.customer_id,a.channel,a.scope_id,a.primary_subject)
   where a.customer_id=p_customer and a.channel='dtc' and a.environment=p_env and a.event_name in ('banner_visible','banner_click')) f
 on f.sn=s.test_sn and f.properties->>'campaign'=s.campaign_id::text and f.properties->>'ref'=v.id::text
 where s.customer_id=p_customer and s.channel='dtc'
 group by s.source_campaign_id,s.campaign_id,v.id,v.created_at order by v.created_at desc
$$;
revoke all on function public.hommio_klaviyo_banner_results(bigint,text) from public,anon,authenticated;
grant execute on function public.hommio_klaviyo_banner_results(bigint,text) to service_role;
