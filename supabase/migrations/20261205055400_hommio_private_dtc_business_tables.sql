-- Brand Hub and registered-card APIs authorize requests before reading these tables.
alter table public.customer enable row level security;
alter table public."order" enable row level security;
alter table public.order_item enable row level security;
alter table public.hommio_order_channel enable row level security;
alter table public.hommio_box enable row level security;
alter table public.hommio_card enable row level security;
alter table public.hommio_list_item enable row level security;
alter table public.hommio_coupon enable row level security;

revoke all on table public.customer, public."order", public.order_item, public.hommio_order_channel,
  public.hommio_box, public.hommio_card, public.hommio_list_item, public.hommio_coupon
  from public, anon, authenticated;

grant select, insert, update, delete on table public.customer, public."order", public.order_item,
  public.hommio_order_channel, public.hommio_box, public.hommio_card, public.hommio_list_item, public.hommio_coupon
  to service_role;

notify pgrst, 'reload schema';
