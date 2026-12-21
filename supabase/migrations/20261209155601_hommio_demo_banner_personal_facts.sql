create table public.hommio_demo_banner_card_tag (
  customer_id bigint not null check (customer_id = 826),
  sn text not null,
  dimension text not null check (dimension in ('klaviyo_segment', 'toki_tier')),
  value text not null check (btrim(value) <> ''),
  primary key (customer_id, sn, dimension, value),
  foreign key (customer_id, sn) references public.hommio_card(customer_id, sn) on delete cascade
);

alter table public.hommio_demo_banner_card_tag enable row level security;
revoke all on public.hommio_demo_banner_card_tag from public, anon, authenticated;
grant select, insert, update, delete on public.hommio_demo_banner_card_tag to service_role;

alter function public.hommio_banner_personal_facts(bigint, text)
  rename to hommio_verified_banner_personal_facts;

create function public.hommio_banner_personal_facts(p_customer bigint, p_channel text)
returns table(sn text, tags jsonb)
language sql stable set search_path = '' as $$
  with verified as materialized (
    select * from public.hommio_verified_banner_personal_facts(p_customer, p_channel)
  ), available as materialized (
    select a.key, a.id
    from public.hommio_personal_options(p_customer, p_channel) a
    where p_customer = 826 and p_channel = 'dtc'
  ), demo_dimensions as (
    select t.sn, t.dimension, jsonb_agg(t.value order by t.value) as evidence
    from public.hommio_demo_banner_card_tag t
    join public.hommio_card c on (c.customer_id, c.sn) = (t.customer_id, t.sn)
    join public.hommio_box b on (b.customer_id, b.id) = (c.customer_id, c.box_id) and b.order_id = 156
    join public.hommio_order_channel ch on (ch.customer_id, ch.order_id) = (b.customer_id, b.order_id)
      and ch.channel = p_channel
    join available a on (a.key, a.id) = (t.dimension, t.value)
    where t.customer_id = p_customer and p_customer = 826 and p_channel = 'dtc'
  group by t.sn, t.dimension
  ), demo as (
    select d.sn, jsonb_object_agg(d.dimension, d.evidence) as tags
    from demo_dimensions d group by d.sn
  )
  select coalesce(v.sn, d.sn), coalesce(d.tags, '{}'::jsonb) || coalesce(v.tags, '{}'::jsonb)
  from verified v full join demo d on d.sn = v.sn
$$;

revoke all on function public.hommio_banner_personal_facts(bigint, text) from public, anon, authenticated;
grant execute on function public.hommio_banner_personal_facts(bigint, text),
  public.hommio_verified_banner_personal_facts(bigint, text) to service_role;
