-- Validate new writes without changing existing names or interrupting live banners.
create function public.hommio_check_banner_audience_names()
returns trigger language plpgsql set search_path='' as $$
declare
  saved_groups jsonb;
  conflicting_group jsonb;
begin
  foreach saved_groups in array array[
    case when tg_op='INSERT' or new.draft_payload is distinct from old.draft_payload then new.draft_payload->'audienceGroups' end,
    case when tg_op='INSERT' or new.sn_groups is distinct from old.sn_groups then new.sn_groups end,
    case when tg_op='INSERT' or new.audience_groups is distinct from old.audience_groups then new.audience_groups end
  ] loop
    if jsonb_typeof(saved_groups) is distinct from 'array' then continue; end if;
    if jsonb_array_length(saved_groups)=0 then continue; end if;

    -- Match the write lock used by the campaign lifecycle functions.
    perform pg_advisory_xact_lock(hashtextextended('hommio_campaign:'||new.customer_id::text,0));
    with incoming as (
      select item, position, lower(regexp_replace(item->>'name','^\s+|\s+$','','g')) as key
      from jsonb_array_elements(saved_groups) with ordinality as input(item,position)
    ), occupied as (
      select lower(regexp_replace(item->>'name','^\s+|\s+$','','g')) as key
      from public.hommio_campaign c
      cross join lateral (values (c.draft_payload->'audienceGroups'), (c.sn_groups), (c.audience_groups)) configurations(groups)
      cross join lateral jsonb_array_elements(case when jsonb_typeof(groups)='array' then groups else '[]'::jsonb end) as groups(item)
      where (c.customer_id,c.channel)=(new.customer_id,new.channel) and c.id<>new.id
    )
    select i.item into conflicting_group from incoming i
    where i.key<>'' and (exists (select from occupied o where o.key=i.key)
      or exists (select from incoming earlier where earlier.key=i.key and earlier.position<i.position))
    order by i.position limit 1;

    if found then
      raise exception 'This audience name is already in use. Enter a different name.'
        using errcode='23505', constraint='hommio_banner_audience_name_unique',
          hint='banner_audience_name_taken', detail=coalesce(conflicting_group->>'id','');
    end if;
  end loop;
  return new;
end $$;

revoke all on function public.hommio_check_banner_audience_names() from public;

create trigger hommio_banner_audience_name_check
before insert or update of draft_payload, sn_groups, audience_groups on public.hommio_campaign
for each row execute function public.hommio_check_banner_audience_names();
