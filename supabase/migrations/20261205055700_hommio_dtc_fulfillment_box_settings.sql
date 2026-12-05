alter table public.hommio_brand_setting enable row level security;
revoke all on table public.hommio_brand_setting from public, anon, authenticated;
grant select, insert, update, delete on table public.hommio_brand_setting to service_role;

create function public.hommio_set_dtc_default_box_capacity(p_customer bigint, p_capacity integer)
returns integer language plpgsql set search_path = '' as $$
begin
  if p_capacity is null or p_capacity <= 0 then
    raise exception 'Box capacity must be positive' using errcode = '22023';
  end if;
  perform 1 from public.customer
  where id = p_customer and product_line in ('dtc', 'both') and status = 1
  for share;
  if not found then
    raise exception 'DTC workspace not found' using errcode = 'P0002';
  end if;

  insert into public.hommio_brand_setting (customer_id, default_box_capacity)
  values (p_customer, p_capacity)
  on conflict (customer_id) do update set default_box_capacity = excluded.default_box_capacity;
  return p_capacity;
end
$$;

create function public.hommio_create_dtc_box(p_customer bigint, p_order bigint, p_code text)
returns public.hommio_box language plpgsql set search_path = '' as $$
declare
  box public.hommio_box;
  code text := btrim(p_code);
begin
  if code is null or char_length(code) not between 1 and 80 then
    raise exception 'Enter a box code of 1 to 80 characters' using errcode = '22023';
  end if;
  perform 1 from public.hommio_order_channel
  where customer_id = p_customer and order_id = p_order and channel = 'dtc'
  for share;
  if not found then
    raise exception 'DTC order not found' using errcode = 'P0002';
  end if;

  insert into public.hommio_box (customer_id, order_id, box_code, capacity)
  values (p_customer, p_order, code, coalesce(
    (select default_box_capacity from public.hommio_brand_setting where customer_id = p_customer),
    1000
  ))
  on conflict (customer_id, box_code) do nothing
  returning * into box;

  if not found then
    select * into box from public.hommio_box b
    where b.customer_id = p_customer and b.order_id = p_order and b.box_code = code;
    if not found then
      raise exception 'Box code unavailable for this order' using errcode = '23505';
    end if;
  end if;
  return box;
end
$$;

create function public.hommio_set_dtc_box_capacity(p_customer bigint, p_box uuid, p_capacity integer)
returns integer language plpgsql set search_path = '' as $$
begin
  if p_capacity is null or p_capacity <= 0 then
    raise exception 'Box capacity must be positive' using errcode = '22023';
  end if;
  -- Use the same box lock as manifest confirmation so capacity and card count agree.
  perform 1 from public.hommio_box b
  join public.hommio_order_channel lane on lane.customer_id = b.customer_id and lane.order_id = b.order_id
  where b.id = p_box and b.customer_id = p_customer and lane.channel = 'dtc'
  for update of b for share of lane;
  if not found then
    raise exception 'DTC box not found' using errcode = 'P0002';
  end if;
  if (select count(*) from public.hommio_card where customer_id = p_customer and box_id = p_box) > p_capacity then
    raise exception 'Capacity is below the number of registered cards' using errcode = '23514';
  end if;

  update public.hommio_box set capacity = p_capacity where id = p_box and customer_id = p_customer;
  return p_capacity;
end
$$;

revoke all on function public.hommio_set_dtc_default_box_capacity(bigint, integer),
  public.hommio_create_dtc_box(bigint, bigint, text),
  public.hommio_set_dtc_box_capacity(bigint, uuid, integer),
  public.hommio_register_box(bigint, uuid, text, text[], boolean) from public, anon, authenticated;
grant execute on function public.hommio_set_dtc_default_box_capacity(bigint, integer),
  public.hommio_create_dtc_box(bigint, bigint, text),
  public.hommio_set_dtc_box_capacity(bigint, uuid, integer),
  public.hommio_register_box(bigint, uuid, text, text[], boolean) to service_role;
notify pgrst, 'reload schema';
