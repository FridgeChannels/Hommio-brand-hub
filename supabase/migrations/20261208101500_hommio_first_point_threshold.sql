-- A first threshold releases an imported coupon for redemption without changing its terms or stock.
create or replace function public.hommio_publish_point_thresholds(p_customer bigint,p_changes jsonb)
returns integer language plpgsql set search_path = '' as $$
declare
  change record;
  coupon_enabled boolean;
  saved public.hommio_coupon_unlock%rowtype;
  affected integer := 0;
begin
  if jsonb_typeof(p_changes) is distinct from 'array' then
    raise exception 'Choose at least one coupon threshold.' using errcode='22023';
  end if;
  if jsonb_array_length(p_changes) not between 1 and 100
    or exists (
      select from jsonb_array_elements(p_changes) x(value)
      where coalesce(jsonb_typeof(value->'expected'),'missing') not in ('number','null')
    )
    or exists (
      select from jsonb_to_recordset(p_changes) x(id uuid,expected integer,points integer)
      where x.id is null or x.points is null or x.expected<0 or x.points<0
    )
    or exists (select from jsonb_to_recordset(p_changes) x(id uuid) group by x.id having count(*)>1)
  then raise exception 'Check the coupon thresholds and try again.' using errcode='22023'; end if;

  perform pg_advisory_xact_lock(hashtextextended('hommio-points:' || p_customer::text,0));
  if public.hommio_toki_program(p_customer,'dtc') or exists(
    select from public.hommio_integration where customer_id=p_customer and provider='toki' and status='ready'
  ) then
    raise exception 'Points are managed by the connected loyalty provider.' using errcode='55000';
  end if;

  for change in select * from jsonb_to_recordset(p_changes) x(id uuid,expected integer,points integer) order by id loop
    select c.enabled into coupon_enabled from public.hommio_coupon c
    where (c.id,c.customer_id,c.channel,c.source)=(change.id,p_customer,'dtc','shopify')
      and c.external_id<>'shopify-welcome'
    for update;
    if not found then
      raise exception 'A coupon is no longer editable. Refresh and try again.' using errcode='55000';
    end if;

    select * into saved from public.hommio_coupon_unlock
    where (coupon_id,condition_key,audience)=(change.id,'points','everyone') for update;
    if found then
      if coupon_enabled is distinct from true or not saved.writable
        or (saved.points is distinct from change.expected and saved.points<>change.points) then
        raise exception 'A coupon threshold changed or is no longer editable. Refresh and try again.' using errcode='55000';
      end if;
      if saved.points<>change.points then
        update public.hommio_coupon_unlock set points=change.points
        where (coupon_id,condition_key,audience)=(change.id,'points','everyone');
      end if;
    elsif change.expected is null then
      insert into public.hommio_coupon_unlock(coupon_id,condition_key,audience,points,writable)
      values(change.id,'points','everyone',change.points,true);
      if coupon_enabled is distinct from true then
        update public.hommio_coupon set enabled=true where id=change.id and customer_id=p_customer;
      end if;
    else
      raise exception 'A coupon threshold changed or is no longer editable. Refresh and try again.' using errcode='55000';
    end if;
    affected := affected+1;
  end loop;
  return affected;
end;
$$;
revoke all on function public.hommio_publish_point_thresholds(bigint,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_publish_point_thresholds(bigint,jsonb) to service_role;
