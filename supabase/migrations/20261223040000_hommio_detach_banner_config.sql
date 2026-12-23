-- Ignore stale clients and old drafts without bulk rewriting live campaigns.
-- Only the audience experience is affected. Survey reward blocks are independent.
create or replace function public.hommio_banner_without_coupons(p_data jsonb)
returns jsonb language sql immutable set search_path='' as $$
  select jsonb_set(p_data,'{audienceGroups}',coalesce(jsonb_agg(
    g #- '{experience,couponId}' #- '{experience,couponTitle}' #- '{experience,couponCaption}'
    order by pos), '[]'::jsonb))
  from jsonb_array_elements(p_data->'audienceGroups') with ordinality items(g,pos)
$$;
revoke all on function public.hommio_banner_without_coupons(jsonb) from public,anon,authenticated;
grant execute on function public.hommio_banner_without_coupons(jsonb) to service_role;

-- Keep the name-validation wrappers installed by 20261209155600.
create or replace function public.hommio_change_sn_campaign_configuration(p_customer bigint,p_channel text,p_action text,p_id uuid,p_revision integer,p_data jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare groups jsonb:=p_data->'audienceGroups'; exp jsonb; outcome jsonb; target uuid; summary jsonb; prior public.hommio_campaign;
begin
 if p_data->>'audienceMode' is distinct from 'groups' or p_action not in ('draft','publish')
   or jsonb_typeof(groups) is distinct from 'array' or jsonb_array_length(groups)>20 then
   raise exception 'Invalid grouped campaign.' using errcode='22023'; end if;
 p_data:=public.hommio_banner_without_coupons(p_data);
 groups:=p_data->'audienceGroups';
 if p_action='draft' then return public.hommio_change_campaign(p_customer,p_channel,p_action,p_id,p_revision,p_data); end if;
 perform pg_advisory_xact_lock(hashtextextended('hommio_campaign:'||p_customer::text,0));
 if p_id is null then
   select * into prior from public.hommio_campaign where (customer_id,channel,creation_key)=(p_customer,p_channel,(p_data->>'creationKey')::uuid);
   if found then return jsonb_build_object('id',prior.id,'status',prior.status,'revision',prior.revision);end if;
 end if;
 perform public.hommio_sn_validate_groups(groups);
 for exp in select g->'experience' from jsonb_array_elements(groups) g loop
   if coalesce(exp->>'destinationType','') not in ('product','activity') or
     (exp->>'destinationType'='activity' and coalesce(exp->>'url','') !~* '^https://[^/?#[:space:]@]+([/?#]|$)') or
     (exp->>'destinationType'='product' and not exists(select from public.hommio_product p where
       (p.customer_id,p.channel,p.id::text)=(p_customer,p_channel,exp->>'productId') and (p_channel='dtc' or p.url ~* '^https://[^/?#[:space:]@]+([/?#]|$)')
       and p.status is distinct from 'draft' and p.status is distinct from 'archived')) or length(exp->>'title')>100 or length(exp->>'detail')>120 then
     raise exception 'Choose a valid experience for each audience.' using errcode='22023';end if;
 end loop;
 summary:=public.hommio_sn_preview(p_customer,p_channel,groups);
 exp:=groups->0->'experience';
 outcome:=public.hommio_change_campaign(p_customer,p_channel,'publish',p_id,p_revision,p_data||jsonb_build_object(
   'audienceMode','all','audience','[]'::jsonb,'surveyReward',null,'banner',public.hommio_sn_banner(p_data->'banner',exp,p_data->>'name')));
 target:=(outcome->>'id')::uuid;
 insert into public.hommio_audience_rule(customer_id,owner_type,owner_id,kind,dimension_key,operator,value)
   values(p_customer,'campaign',target,'dimension','sn_group_gate','eq','groups');
 update public.hommio_campaign set sn_groups=groups,sn_publish_summary=summary where id=target returning revision into p_revision;
 return outcome||jsonb_build_object('revision',p_revision);
end $$;

create or replace function public.hommio_sn_banner(p_base jsonb,p_experience jsonb,p_name text)
returns jsonb language sql immutable set search_path='' as $$
  select p_base || jsonb_build_object(
    'destinationType',p_experience->>'destinationType',
    'productId',case when p_experience->>'destinationType'='product' then p_experience->>'productId' end,
    'url',case when p_experience->>'destinationType'='activity' then p_experience->>'url' end,
    'title',coalesce(nullif(btrim(p_experience->>'title'),''),p_name),
    'detail',nullif(btrim(p_experience->>'detail'),''),
    'detailCaption',null)
$$;

-- Some installations have only the registered-card writer.
do $legacy$
begin
  if to_regprocedure('public.hommio_change_group_campaign_configuration(bigint,text,text,uuid,integer,jsonb)') is null then
    return;
  end if;
create or replace function public.hommio_audience_review(p_customer bigint,p_channel text,p_data jsonb,p_include_members boolean)
returns jsonb language plpgsql stable set search_path='' as $$
declare evaluated jsonb; row jsonb; exp jsonb; report jsonb; faults text[]:='{}'; name text;
begin
  evaluated:=public.hommio_audience_evaluate(p_customer,p_channel,p_data->'audienceGroups',p_include_members);
  report:=evaluated->'summary';
  if jsonb_array_length(report->'groups')=0 then faults:=array_append(faults,'Confirm at least one audience group.'); end if;
  for row in select value from jsonb_array_elements(p_data->'audienceGroups') loop
    name:=row->>'name';
    if exists(select from jsonb_array_elements(report->'groups') g where g->>'id'=row->>'id'
      and ((g->>'error') is not null or (g->>'final')::integer<(report->>'minimumPublish')::integer)) then
      faults:=array_append(faults,name||' needs at least '||(report->>'minimumPublish')||' eligible households after exclusions and priority.');
    end if;
    exp:=row->'experience';
    if jsonb_typeof(exp) is distinct from 'object' or coalesce(exp->>'destinationType','') not in ('activity','product')
      or coalesce(length(btrim(exp->>'title')),0)>100 or coalesce(length(exp->>'detail'),0)>120
      or (exp->>'destinationType'='activity' and coalesce(exp->>'url','') !~* '^https://[^/?#[:space:]@]+([/?#]|$)')
      or (exp->>'destinationType'='product' and not exists (
        select from public.hommio_product p where (p.id::text,p.customer_id,p.channel)=(exp->>'productId',p_customer,p_channel)
          and p.status is distinct from 'draft' and p.status is distinct from 'archived'
          and (p_channel='dtc' or p.url ~* '^https://[^/?#[:space:]@]+([/?#]|$)'))) then
      faults:=array_append(faults,name||' needs an available experience destination.');
    end if;
  end loop;
  return evaluated||jsonb_build_object('issues',to_jsonb(faults));
end
$$;

create or replace function public.hommio_change_group_campaign_configuration(p_customer bigint,p_channel text,p_action text,p_id uuid,p_revision integer,p_data jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare changed jsonb; evaluated jsonb; target uuid; prior public.hommio_campaign; groups jsonb; first_experience jsonb;
begin
  if p_action not in ('draft','publish') or p_data->>'audienceMode' is distinct from 'groups'
    or jsonb_typeof(p_data->'audienceGroups') is distinct from 'array' or jsonb_array_length(p_data->'audienceGroups')>20 then
    raise exception 'Check the audience group configuration.' using errcode='22023';
  end if;
  p_data:=public.hommio_banner_without_coupons(p_data);
  if p_action='draft' then
    return public.hommio_change_campaign(p_customer,p_channel,p_action,p_id,p_revision,p_data);
  end if;

  perform pg_advisory_xact_lock(hashtextextended('hommio_campaign:'||p_customer::text,0));
  if p_id is null then
    select * into prior from public.hommio_campaign
    where (customer_id,channel,creation_key)=(p_customer,p_channel,(p_data->>'creationKey')::uuid);
    if found then return jsonb_build_object('id',prior.id,'status',prior.status,'revision',prior.revision); end if;
  end if;

  evaluated:=public.hommio_audience_review(p_customer,p_channel,p_data,true);
  if jsonb_array_length(evaluated->'issues')>0 then
    raise exception '%', (select string_agg(value,' ') from jsonb_array_elements_text(evaluated->'issues')) using errcode='22023';
  end if;
  select jsonb_agg(item||jsonb_build_object('experience',(item->'experience')||jsonb_build_object(
    'productTitle',p.title)) order by position)
  into groups
  from jsonb_array_elements(p_data->'audienceGroups') with ordinality input(item,position)
  left join public.hommio_product p on (p.id::text,p.customer_id,p.channel)=(item->'experience'->>'productId',p_customer,p_channel);
  first_experience:=groups->0->'experience';
  changed:=public.hommio_change_campaign(p_customer,p_channel,p_action,p_id,p_revision,
    p_data||jsonb_build_object('audienceMode','all','audience','[]'::jsonb,'surveyReward',null,
      'banner',public.hommio_audience_banner(p_data->'banner',first_experience,p_data->>'name')));
  target:=(changed->>'id')::uuid;
  delete from public.hommio_audience_assignment where campaign_id=target;
  insert into public.hommio_audience_assignment(campaign_id,household_id,customer_id,channel,group_id)
  select target,household_id,p_customer,p_channel,id
  from jsonb_to_recordset(evaluated->'members') m(household_id uuid,id uuid);
  update public.hommio_campaign set audience_groups=groups,audience_summary=evaluated->'summary' where id=target
  returning revision into p_revision;
  return changed||jsonb_build_object('revision',p_revision);
end
$$;

create or replace function public.hommio_audience_memberships(p_customer bigint,p_channel text,p_sn text)
returns table(campaign_id uuid,group_id uuid,experience jsonb)
language sql stable set search_path='' as $$
  select k.id,a.group_id,(g->'experience') - 'couponId' - 'couponTitle' - 'couponCaption'
  from public.hommio_audience_household h
  join public.hommio_audience_assignment a using(household_id,customer_id,channel)
  join public.hommio_campaign k on (k.id,k.customer_id,k.channel)=(a.campaign_id,a.customer_id,a.channel)
  cross join lateral jsonb_array_elements(k.audience_groups) g
  where (h.customer_id,h.channel,h.sn)=(p_customer,p_channel,p_sn) and h.environment='production'
    and h.revoked_at is null and h.eligible_since<=(k.audience_summary->>'previewedAt')::timestamptz
    and k.status='published' and now() between k.starts_at and k.ends_at and (g->>'id')::uuid=a.group_id
$$;

create or replace function public.hommio_audience_banner(p_base jsonb,p_experience jsonb,p_name text)
returns jsonb language sql immutable set search_path='' as $$
  select p_base || jsonb_build_object(
    'destinationType',p_experience->>'destinationType',
    'productId',case when p_experience->>'destinationType'='product' then p_experience->>'productId' end,
    'url',case when p_experience->>'destinationType'='activity' then p_experience->>'url' end,
    'title',coalesce(nullif(btrim(p_experience->>'title'),''),p_name),
    'detail',nullif(btrim(p_experience->>'detail'),''),
    'detailCaption',null)
$$;

end $legacy$;

drop function if exists public.hommio_sn_coupons(bigint,text,timestamptz);
drop function if exists public.hommio_audience_coupons(bigint,text,timestamptz);
