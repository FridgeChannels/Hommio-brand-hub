-- Community 内容行。书面授权只从邮件读取，不建授权表。

alter table public.hommio_community_post
  add column if not exists source text,
  add column if not exists kind text not null default 'post',
  add column if not exists rating smallint,
  add column if not exists product_id uuid references public.hommio_product (id),
  add column if not exists posted_at timestamptz;

alter table public.hommio_community_post
  drop constraint if exists hommio_community_post_source_check;
alter table public.hommio_community_post
  add constraint hommio_community_post_source_check
  check (source is null or source in ('instagram', 'x', 'product_review', 'amazon_review'));

alter table public.hommio_community_post
  drop constraint if exists hommio_community_post_kind_check;
alter table public.hommio_community_post
  add constraint hommio_community_post_kind_check
  check (kind in ('post', 'review'));

alter table public.hommio_community_post
  drop constraint if exists hommio_community_post_rating_check;
alter table public.hommio_community_post
  add constraint hommio_community_post_rating_check
  check (
    (kind = 'post' and rating is null)
    or (kind = 'review' and rating between 4 and 5)
  );

create index if not exists hommio_community_post_product_idx
  on public.hommio_community_post (product_id);

create unique index if not exists hommio_community_post_source_url_uidx
  on public.hommio_community_post (customer_id, channel, source_url)
  where source_url is not null;
