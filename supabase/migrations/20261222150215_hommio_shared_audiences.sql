-- The placement id still owns experience and ordering. audienceId identifies immutable rules.
create function public.hommio_bind_saved_groups(p_customer bigint,p_channel text,p_groups jsonb,p_prior jsonb,
  p_import boolean default false) returns jsonb language plpgsql set search_path='' as $$
declare g jsonb; prior jsonb; definition jsonb; bound uuid; saved public.hommio_saved_audience; result jsonb:='[]';
begin
  if jsonb_typeof(p_groups) is distinct from 'array' then return p_groups; end if;
  for g in select value from jsonb_array_elements(p_groups) loop
    select value into prior from jsonb_array_elements(case when jsonb_typeof(p_prior)='array' then p_prior else '[]' end) where value->>'id'=g->>'id' limit 1;
    if g ? 'duplicatePending' then raise exception 'Save or cancel the audience copy first.' using errcode='22023'; end if;
    if (g ? 'audienceId' or prior ? 'audienceId') and
      (g->>'type' is distinct from 'custom' or g ? 'pilotSn') then
      raise exception 'Choose a valid named audience.' using errcode='22023';
    end if;
    if g->>'type'='custom' and not (g ? 'pilotSn') and
      (p_import or g ? 'audienceId' or g->'libraryCandidate'='true'::jsonb or prior ? 'audienceId') then
      definition:=jsonb_build_object('cardScope',g->'cardScope','batchIds',g->'batchIds','filters',g->'filters','exclusions',g->'exclusions');
      if p_import and (prior - array['audienceId','experience','sourceAudience']) is distinct from
        (g - array['audienceId','experience','sourceAudience']) then prior:=null; end if;
      bound:=coalesce(g->>'audienceId',prior->>'audienceId')::uuid;
      if p_import and bound is null and g->'sourceAudience'->>'id' is not null then
        select id into bound from public.hommio_saved_audience
        where (customer_id,channel)=(p_customer,p_channel) and id::text=g->'sourceAudience'->>'id'
          and name=g->>'name' and hommio_saved_audience.rules=definition;
      end if;
      if bound is null then
        begin
          -- Retrying the original draft or publishing the same client snapshot keeps its identity.
          -- Historical placements can reuse a group id across unrelated owners or versions.
          bound:=case when p_import then gen_random_uuid() else (g->>'id')::uuid end;
          perform public.hommio_banner_save_audience(p_customer,p_channel,definition||jsonb_build_object('id',bound,'name',g->>'name'));
        exception when invalid_parameter_value or invalid_text_representation then
          -- Existing draft semantics allow unfinished filters and empty batch selections.
          bound:=null;
        end;
      else
        select * into saved from public.hommio_saved_audience
          where (customer_id,channel,id)=(p_customer,p_channel,bound);
        if not found or saved.rules is distinct from definition or saved.name is distinct from g->>'name' then
          raise exception 'This audience is read-only. Duplicate it to change its rules.' using errcode='22023';
        end if;
      end if;
      if bound is not null then g:=(g-'libraryCandidate')||jsonb_build_object('audienceId',bound,'name',btrim(g->>'name')); end if;
    end if;
    result:=result||jsonb_build_array(g);
  end loop;
  return result;
end $$;

create function public.hommio_store_shared_groups() returns trigger language plpgsql set search_path='' as $$
declare prior jsonb;
begin
  if tg_table_name='hommio_campaign' then
    prior:=case when tg_op='UPDATE' then old.draft_payload->'audienceGroups' end;
    if new.draft_payload->>'audienceVersion'='sn-v1' and jsonb_typeof(new.draft_payload->'audienceGroups')='array' then
      new.draft_payload:=jsonb_set(new.draft_payload,'{audienceGroups}',
        public.hommio_bind_saved_groups(new.customer_id,new.channel,new.draft_payload->'audienceGroups',prior));
    end if;
  end if;
  prior:=case when tg_op='UPDATE' then old.sn_groups end;
  if tg_table_name='hommio_campaign' and tg_op='UPDATE' and prior is null then prior:=old.draft_payload->'audienceGroups'; end if;
  new.sn_groups:=public.hommio_bind_saved_groups(new.customer_id,new.channel,new.sn_groups,prior);
  return new;
end $$;

create trigger hommio_shared_banner_groups before insert or update of draft_payload,sn_groups,channel,customer_id on public.hommio_campaign
for each row execute function public.hommio_store_shared_groups();
create trigger hommio_shared_survey_groups before insert or update of sn_groups,channel,customer_id on public.hommio_survey
for each row execute function public.hommio_store_shared_groups();

revoke all on function public.hommio_bind_saved_groups(bigint,text,jsonb,jsonb,boolean),public.hommio_store_shared_groups()
  from public,anon,authenticated;
grant execute on function public.hommio_bind_saved_groups(bigint,text,jsonb,jsonb,boolean),public.hommio_store_shared_groups() to service_role;

-- Materialize existing reusable definitions without merging unrelated same-name groups.
-- Protected imports and surveys with additional owner-level conditions stay on their original paths.
do $$
declare c public.hommio_campaign; s public.hommio_survey; live jsonb; draft jsonb;
begin
  for c in select * from public.hommio_campaign b where
      (jsonb_typeof(b.sn_groups)='array' or b.draft_payload->>'audienceVersion'='sn-v1')
      and not exists(select from public.hommio_klaviyo_banner_source k where k.campaign_id=b.id) for update loop
    live:=public.hommio_bind_saved_groups(c.customer_id,c.channel,c.sn_groups,null,true);
    draft:=c.draft_payload;
    if draft->>'audienceVersion'='sn-v1' and jsonb_typeof(draft->'audienceGroups')='array' then
      draft:=jsonb_set(draft,'{audienceGroups}',public.hommio_bind_saved_groups(c.customer_id,c.channel,draft->'audienceGroups',live,true));
    end if;
    if (live,draft) is distinct from (c.sn_groups,c.draft_payload) then
      update public.hommio_campaign set sn_groups=live,draft_payload=draft where id=c.id;
    end if;
  end loop;
  for s in select * from public.hommio_survey q where jsonb_typeof(q.sn_groups)='array'
    and not exists(select from public.hommio_audience_rule r where r.owner_type='survey' and r.owner_id=q.id) for update loop
    live:=public.hommio_bind_saved_groups(s.customer_id,s.channel,s.sn_groups,null,true);
    if live is distinct from s.sn_groups then update public.hommio_survey set sn_groups=live where id=s.id; end if;
  end loop;
end $$;

create or replace function public.hommio_validate_banner_audience_names(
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
    and (c.status in ('published','paused') or (c.status='ended' and p_data->'editEnded'='true'::jsonb));

  with incoming as (
    select item, position, lower(regexp_replace(item->>'name','^\s+|\s+$','','g')) as key
    from jsonb_array_elements(groups) with ordinality as input(item,position)
  ), occupied as (
    select item->>'audienceId' as audience_id, lower(regexp_replace(item->>'name','^\s+|\s+$','','g')) as key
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
    or (exists (select from occupied o where o.key=i.key and (o.audience_id is null or o.audience_id is distinct from i.item->>'audienceId')) and not exists (
      select from published p where p.id=nullif(i.item->>'id','') and p.key=i.key
    ))
  ) order by i.position limit 1;

  if found then
    raise exception 'This audience name is already in use. Enter a different name.'
      using errcode='23505', constraint='hommio_banner_audience_name_unique',
        hint='banner_audience_name_taken', detail=coalesce(conflicting_group->>'id','');
  end if;
end $$;


-- A legacy template editor must not rewrite an SN definition by id.
create function public.hommio_keep_saved_audience_definition() returns trigger language plpgsql set search_path='' as $$
begin
  if old.rules ? 'cardScope' and (old.id,old.customer_id,old.channel,old.name,old.rules)
      is distinct from (new.id,new.customer_id,new.channel,new.name,new.rules) then
    raise exception 'Duplicate this audience to change its rules.' using errcode='22023';
  end if;
  return new;
end $$;
create trigger hommio_saved_audience_readonly before update on public.hommio_saved_audience
for each row execute function public.hommio_keep_saved_audience_definition();
revoke all on function public.hommio_keep_saved_audience_definition() from public,anon,authenticated;
grant execute on function public.hommio_keep_saved_audience_definition() to service_role;
