-- One decision per published revision. Never rewrite the brand's approved copy or its audience.
create table hi.banner_check(
 banner uuid references public.hommio_klaviyo_banner_source(campaign_id) on delete cascade,
 rev bigint not null,checked_at timestamptz not null,
 state text not null check(state in ('confirmed','changed','archived','unknown')),
 primary key(banner,rev)
);
alter table hi.banner_check enable row level security;
revoke all on hi.banner_check from public,anon,authenticated,service_role;

create function public.hommio_check_banner_sources()
returns table(banner uuid,rev bigint,customer bigint,source text,started timestamptz)
language sql security definer set search_path='' as $$
 select s.campaign_id,c.revision::bigint,s.customer_id,s.source_campaign_id,statement_timestamp()
 from public.hommio_klaviyo_banner_source s join public.hommio_campaign c on c.id=s.campaign_id and c.customer_id=s.customer_id
 join public.customer_klaviyo_config k on k.customer_id=s.customer_id and k.segment_account_id=s.account_id and k.segment_shop_domain=s.shop_domain
 left join hi.banner_check t on t.banner=s.campaign_id and t.rev=c.revision
 where c.status='published' and (c.ends_at is null or c.ends_at>now()) and k.oauth_token_ref is not null
   and (t.banner is null or (t.state in ('confirmed','unknown') and t.checked_at<now()-interval '5 minutes'))
 order by t.checked_at nulls first,s.campaign_id limit 25
$$;
revoke all on function public.hommio_check_banner_sources() from public,anon,authenticated;
grant execute on function public.hommio_check_banner_sources() to service_role;

create function public.hommio_record_banner_check(p_banner uuid,p_rev bigint,p_started timestamptz,p_source jsonb,p_archived boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare expected jsonb; verdict text;
begin
 if p_started is null or p_started>clock_timestamp() or p_started<clock_timestamp()-interval '5 minutes'
   or p_archived is null or (p_archived and p_source is not null) then return false;end if;
 select s.source_snapshot into expected from public.hommio_klaviyo_banner_source s
 join public.hommio_campaign c on c.id=s.campaign_id and c.customer_id=s.customer_id
 join public.customer_klaviyo_config k on k.customer_id=s.customer_id and k.segment_account_id=s.account_id and k.segment_shop_domain=s.shop_domain
 where c.id=p_banner and c.status='published' and c.revision=p_rev and k.oauth_token_ref is not null for share of c,k;
 if not found then return false;end if;
 verdict:=case when p_archived then 'archived' when p_source is null then 'unknown'
   when (expected-array['requiredGroup','sn','name'])=(p_source-array['requiredGroup','sn','name']) then 'confirmed'
   else 'changed' end;
 insert into hi.banner_check as t values(p_banner,p_rev,p_started,verdict)
 on conflict (banner,rev) do update set checked_at=excluded.checked_at,state=excluded.state
   where t.state not in ('changed','archived') and t.checked_at<excluded.checked_at;
 return found;
end $$;
revoke all on function public.hommio_record_banner_check(uuid,bigint,timestamptz,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.hommio_record_banner_check(uuid,bigint,timestamptz,jsonb,boolean) to service_role;

create function public.hommio_banner_source_current(p_banner uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from public.hommio_campaign c left join hi.banner_check t on c.id=t.banner and c.revision=t.rev
  where c.id=p_banner and (c.status='draft' or (c.status='published' and t.state='confirmed'
   and t.checked_at>statement_timestamp()-interval '15 minutes')))
$$;
revoke all on function public.hommio_banner_source_current(uuid) from public,anon,authenticated;
grant execute on function public.hommio_banner_source_current(uuid) to service_role;
create or replace function public.hommio_sn_group_match(p_facts jsonb,p_group jsonb,p_box uuid) returns boolean
language sql stable set search_path='' as $$
  with ctx as (select nullif(current_setting('hommio.audience_context',true),'')::jsonb value)
  select public.hommio_sn_group_match_before_klaviyo_pilot(p_facts,p_group,p_box)
    and (not (p_group ? 'pilotSn') or coalesce(p_group->>'pilotSn'=ctx.value->>'sn',false))
    and not exists (
      select from public.hommio_klaviyo_banner_source src
      where src.source_snapshot#>>'{requiredGroup,id}'=p_group->>'id'
        and not exists (
          select from public.customer_klaviyo_config k join public.customer_shopify_config s using(customer_id)
          join public.hommio_sn_registered r using(customer_id)
          where public.hommio_banner_source_current(src.campaign_id) and k.customer_id=src.customer_id and r.sn=ctx.value->>'sn' and r.channel='dtc'
            and (ctx.value->>'owner' is null or ctx.value->>'owner'=src.customer_id::text)
            and k.oauth_token_ref is not null and k.segment_account_id=src.account_id
            and k.segment_shop_domain=src.shop_domain and s.status='active' and lower(s.shop_domain)=lower(src.shop_domain)
        )
    ) from ctx
$$;
