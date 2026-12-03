-- Publish existing DTC Shopify thresholds without mutating coupon inventory or availability.
create function public.hommio_publish_point_thresholds(p_customer bigint,p_changes jsonb)
returns integer language plpgsql set search_path = '' as $$
declare
  change record;
  stored_points integer;
  affected integer := 0;
begin
  if jsonb_typeof(p_changes) is distinct from 'array' then
    raise exception 'Choose at least one coupon threshold.' using errcode='22023';
  end if;
  if jsonb_array_length(p_changes) not between 1 and 100
    or exists (
      select from jsonb_to_recordset(p_changes) x(id uuid,expected integer,points integer)
      where x.id is null or x.expected is null or x.points is null or x.expected<0 or x.points<0
    )
    or exists (select from jsonb_to_recordset(p_changes) x(id uuid) group by x.id having count(*)>1)
  then raise exception 'Check the coupon thresholds and try again.' using errcode='22023'; end if;

  if exists(select from public.hommio_integration where customer_id=p_customer and provider='toki' and status='ready') then
    raise exception 'Points are managed by the connected loyalty provider.' using errcode='55000';
  end if;

  for change in select * from jsonb_to_recordset(p_changes) x(id uuid,expected integer,points integer) order by id loop
    select u.points into stored_points
    from public.hommio_coupon c join public.hommio_coupon_unlock u on u.coupon_id=c.id
    where (c.id,c.customer_id,c.channel,c.source)=(change.id,p_customer,'dtc','shopify')
      and c.enabled and c.external_id<>'shopify-welcome'
      and (u.condition_key,u.audience,u.writable)=('points','everyone',true)
    for update of c,u;
    if not found or (stored_points<>change.expected and stored_points<>change.points) then
      raise exception 'A coupon threshold changed or is no longer editable. Refresh and try again.' using errcode='55000';
    end if;
    if stored_points<>change.points then
      update public.hommio_coupon_unlock set points=change.points
      where (coupon_id,condition_key,audience)=(change.id,'points','everyone');
    end if;
    affected := affected+1;
  end loop;
  return affected;
end;
$$;
revoke all on function public.hommio_publish_point_thresholds(bigint,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_publish_point_thresholds(bigint,jsonb) to service_role;
