create function public.hommio_validate_banner_audience_names(
  p_customer bigint, p_channel text, p_id uuid, p_data jsonb
) returns void language plpgsql set search_path='' as $$
declare
  groups jsonb:=p_data->'audienceGroups';
  prior_groups jsonb;
  conflicting_group jsonb;
begin
  if jsonb_typeof(groups) is distinct from 'array' then return; end if;
  if jsonb_array_length(groups)=0 then return; end if;

  -- Hold the campaign lifecycle lock across validation and the following write.
  perform pg_advisory_xact_lock(hashtextextended('hommio_campaign:'||p_customer::text,0));
  if p_id is null and exists (
    select from public.hommio_campaign c where (c.customer_id,c.channel)=(p_customer,p_channel)
      and c.creation_key::text=lower(p_data->>'creationKey')
  ) then return; end if;

  select coalesce(c.sn_groups,to_jsonb(c)->'audience_groups') into prior_groups
  from public.hommio_campaign c where (c.customer_id,c.channel,c.id)=(p_customer,p_channel,p_id)
    and c.status in ('published','paused');

  with incoming as (
    select item, position, lower(regexp_replace(item->>'name','^\s+|\s+$','','g')) as key
    from jsonb_array_elements(groups) with ordinality as input(item,position)
  ), occupied as (
    select lower(regexp_replace(item->>'name','^\s+|\s+$','','g')) as key
    from public.hommio_campaign c
    cross join lateral (values (c.draft_payload->'audienceGroups'), (c.sn_groups), (to_jsonb(c)->'audience_groups')) configurations(config)
    cross join lateral jsonb_array_elements(case when jsonb_typeof(config)='array' then config else '[]'::jsonb end) as audiences(item)
    where (c.customer_id,c.channel)=(p_customer,p_channel) and c.id is distinct from p_id
  ), published as (
    select item->>'id' as id, lower(regexp_replace(item->>'name','^\s+|\s+$','','g')) as key
    from jsonb_array_elements(case when jsonb_typeof(prior_groups)='array' then prior_groups else '[]'::jsonb end) as audiences(item)
  )
  select i.item into conflicting_group from incoming i
  where i.key<>'' and (
    exists (select from incoming earlier where earlier.key=i.key and earlier.position<i.position)
    or (exists (select from occupied o where o.key=i.key) and not exists (
      select from published p where p.id=nullif(i.item->>'id','') and p.key=i.key
    ))
  ) order by i.position limit 1;

  if found then
    raise exception 'This audience name is already in use. Enter a different name.'
      using errcode='23505', constraint='hommio_banner_audience_name_unique',
        hint='banner_audience_name_taken', detail=coalesce(conflicting_group->>'id','');
  end if;
end $$;

revoke all on function public.hommio_validate_banner_audience_names(bigint,text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_validate_banner_audience_names(bigint,text,uuid,jsonb) to service_role;

-- The pre-write wrapper sees the old published rules before the lifecycle replaces them.
do $$
declare entry text;
declare signature constant text := '(bigint,text,text,uuid,integer,jsonb)';
begin
  foreach entry in array array['hommio_change_sn_campaign','hommio_change_group_campaign'] loop
    if to_regprocedure('public.'||entry||signature) is null then continue; end if;
    execute format('alter function public.%I%s rename to %I',entry,signature,entry||'_configuration');
    execute format($wrapper$
      create function public.%I(p_customer bigint,p_channel text,p_action text,p_id uuid,p_revision integer,p_data jsonb)
      returns jsonb language plpgsql set search_path='' as $body$
      begin
        if p_action in ('draft','publish') then
          perform public.hommio_validate_banner_audience_names(p_customer,p_channel,p_id,p_data);
        end if;
        return public.%I(p_customer,p_channel,p_action,p_id,p_revision,p_data);
      end $body$
    $wrapper$,entry,entry||'_configuration');
    execute format('revoke all on function public.%I%s from public,anon,authenticated',entry,signature);
    execute format('revoke all on function public.%I%s from public,anon,authenticated',entry||'_configuration',signature);
    execute format('grant execute on function public.%I%s to service_role',entry,signature);
    execute format('grant execute on function public.%I%s to service_role',entry||'_configuration',signature);
  end loop;
end $$;
