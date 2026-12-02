-- Community 开关。邮件不入库。
-- enabled 是品牌级开关，两个渠道行写成同一个值。Hommio 打开之后，品牌才能改同步、模式、渠道和标签。

create table if not exists public.hommio_community_setting (
  customer_id bigint not null references public.customer (id),
  channel text not null,
  enabled boolean not null default false,
  sync_enabled boolean not null default false,
  mode text not null default 'default',
  sources text[] not null default '{}',
  tags text[] not null default '{}',
  primary key (customer_id, channel),
  constraint hommio_community_setting_channel_check check (channel in ('dtc', 'amazon')),
  constraint hommio_community_setting_mode_check check (mode in ('default', 'custom'))
);
