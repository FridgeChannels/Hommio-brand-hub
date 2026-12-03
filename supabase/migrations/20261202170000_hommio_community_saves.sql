-- Community presentation fields are optional for existing imported posts.
alter table public.hommio_community_post
  add column title text,
  add column topics text[] not null default '{}',
  add constraint hommio_community_post_tenant_key unique (id, customer_id);

create table public.hommio_community_save (
  customer_id bigint not null,
  sn text not null,
  post_id uuid not null,
  saved_at timestamptz not null default now(),
  primary key (customer_id, sn, post_id),
  foreign key (customer_id, sn) references public.hommio_card(customer_id, sn) on delete cascade,
  foreign key (post_id, customer_id) references public.hommio_community_post(id, customer_id) on delete cascade
);
alter table public.hommio_community_save enable row level security;
revoke all on public.hommio_community_save from public, anon, authenticated;
grant select, insert, delete on public.hommio_community_save to service_role;

-- Shared visibility rule for both rendering and bookmarking. Turning sync off leaves the feed intact.
create view public.hommio_visible_community_post with (security_invoker = true) as
  select p.id, p.customer_id, p.channel, p.title, p.body, p.author, p.source, p.source_url, p.image_url,
         p.posted_at, p.rating, case when cardinality(p.topics) > 0 then p.topics else item.tags end as topics,
         item.id as product_id, item.title as product_title, item.url as product_url,
         item.image_url as product_image, item.price as product_price
  from public.hommio_community_post p
  join public.hommio_community_setting s on (s.customer_id,s.channel) = (p.customer_id,p.channel) and s.enabled
  join public.hommio_product item on (item.id,item.customer_id,item.channel) = (p.product_id,p.customer_id,p.channel)
  where nullif(btrim(p.body),'') is not null
    and (p.kind <> 'review' or p.rating in (4,5))
    and ((p.channel = 'dtc' and p.source in ('instagram','x','product_review'))
       or (p.channel = 'amazon' and p.source = 'amazon_review'));
revoke all on public.hommio_visible_community_post from public, anon, authenticated;
grant select on public.hommio_visible_community_post to service_role;

create function public.hommio_set_community_save(p_sn text, p_post uuid, p_saved boolean)
returns boolean language plpgsql set search_path = '' as $$
declare owner_id bigint;
begin
  select c.customer_id into owner_id
    from public.hommio_card_context(p_sn) c
    join public.hommio_visible_community_post p
      on p.id = p_post and (p.customer_id,p.channel) = (c.customer_id,c.channel);
  if owner_id is null or p_saved is null then return null; end if;
  if p_saved then
    insert into public.hommio_community_save (customer_id,sn,post_id) values(owner_id,p_sn,p_post)
      on conflict (customer_id,sn,post_id) do nothing;
  else
    delete from public.hommio_community_save where customer_id=owner_id and sn=p_sn and post_id=p_post;
  end if;
  return p_saved;
end $$;
revoke all on function public.hommio_set_community_save(text,uuid,boolean) from public, anon, authenticated;
grant execute on function public.hommio_set_community_save(text,uuid,boolean) to service_role;

-- Keep bookmarked older posts reachable after they roll out of the current feed.
create function public.hommio_card_community(p_sn text)
returns jsonb language sql stable set search_path = '' as $$
  with card as (select * from public.hommio_card_context(p_sn)),
  visible as not materialized (
    select p.* from public.hommio_visible_community_post p join card c
      on (p.customer_id,p.channel)=(c.customer_id,c.channel)
  ),
  saved as (
    select s.post_id from public.hommio_community_save s join card c
      on (s.customer_id,s.sn)=(c.customer_id,c.sn)
  ),
  recent as (
    select id from visible order by posted_at desc nulls last,id limit 100
  )
  select jsonb_build_object(
    'tracking', (select t.tag from public.hommio_tracking t join card c
                 on (t.customer_id,t.channel)=(c.customer_id,c.channel)),
    'posts', coalesce((select jsonb_agg(to_jsonb(p) || jsonb_build_object('saved', s.post_id is not null)
                                         order by p.posted_at desc nulls last,p.id)
                       from visible p left join saved s on s.post_id=p.id
                       where p.id in (select id from recent) or s.post_id is not null), '[]'::jsonb)
  ) from card
$$;
revoke all on function public.hommio_card_community(text) from public, anon, authenticated;
grant execute on function public.hommio_card_community(text) to service_role;
