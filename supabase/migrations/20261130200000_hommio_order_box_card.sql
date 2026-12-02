-- 订单 → 箱子 → 卡。订单沿用 public."order"。
-- 一张卡的 SN 全局唯一。一个箱子里的卡通过 box_id 关联，因此用箱子能列出全部 SN。

create table if not exists public.hommio_box (
  id uuid primary key default gen_random_uuid(),
  customer_id bigint not null,
  order_id bigint not null,
  box_code text not null,
  capacity integer not null,
  created_at timestamptz not null default now(),
  constraint hommio_box_capacity_check check (capacity in (500, 1000)),
  constraint hommio_box_code_check check (char_length(btrim(box_code)) between 1 and 80),
  constraint hommio_box_order_fkey
    foreign key (order_id, customer_id)
    references public."order" (id, customer_id),
  unique (customer_id, box_code),
  unique (id, customer_id)
);

create table if not exists public.hommio_card (
  customer_id bigint not null,
  sn text not null,
  box_id uuid not null,
  created_at timestamptz not null default now(),
  constraint hommio_card_sn_check check (sn ~ '^[A-Z0-9-]{4,80}$'),
  constraint hommio_card_box_fkey
    foreign key (box_id, customer_id)
    references public.hommio_box (id, customer_id),
  primary key (customer_id, sn),
  unique (sn)
);

create index if not exists hommio_card_box_idx on public.hommio_card (box_id);

comment on table public.hommio_box is '一个订单下的一个箱子。box_code 是箱子固定编号。';
comment on table public.hommio_card is '箱子里的一张卡。sn 全局唯一，并通过 box_id 属于一个箱子。';

-- 品牌稍后放入的 Toki / Recharge 凭证只存引用，不存明文。
create table if not exists public.hommio_integration (
  customer_id bigint not null,
  provider text not null,
  status text not null default 'missing_secret',
  secret_ref text,
  checked_at timestamptz,
  primary key (customer_id, provider),
  constraint hommio_integration_provider_check check (provider in ('toki', 'recharge')),
  constraint hommio_integration_status_check
    check (status in ('missing_secret', 'ready', 'rejected'))
);
