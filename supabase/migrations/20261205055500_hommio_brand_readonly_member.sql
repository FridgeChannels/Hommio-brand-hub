do $$
begin
  if exists (select 1 from public.customer where status = 4) then
    raise exception 'Customer status 4 already exists; review those accounts before reserving this value';
  end if;
end;
$$;

create table public.hommio_brand_readonly_member (
  member_customer_id bigint primary key references public.customer (id) on delete cascade,
  brand_customer_id bigint not null references public.customer (id) on delete cascade,
  constraint hommio_brand_readonly_distinct_workspace check (member_customer_id <> brand_customer_id)
);

create index hommio_brand_readonly_member_brand on public.hommio_brand_readonly_member (brand_customer_id);
alter table public.hommio_brand_readonly_member enable row level security;
revoke all on table public.hommio_brand_readonly_member from public, anon, authenticated;
grant select, insert, update, delete on table public.hommio_brand_readonly_member to service_role;
notify pgrst, 'reload schema';
