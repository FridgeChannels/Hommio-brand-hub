-- Operators confirm a program after offline agreement. Ended programs retain their history.
create table public.hommio_affiliate_partnership (
 id uuid primary key default gen_random_uuid(),
 customer_id bigint not null references public.customer(id),
 market text not null check(market ~ '^[A-Z]{2}$'),
 platform text not null check(length(trim(platform)) between 1 and 60),
 status text not null default 'pending' check(status in ('pending','active','paused','ended')),
 partner_id text, dashboard_url text, link_host text,
 created_at timestamptz not null default now(), verified_at timestamptz,
 check(status <> 'active' or (dashboard_url is not null and dashboard_url ~ '^https://' and
       link_host is not null and partner_id is not null and verified_at is not null))
);
create unique index hommio_partner_current on public.hommio_affiliate_partnership(customer_id,market) where status <> 'ended';
create table public.hommio_affiliate_link (
 partnership_id uuid not null references public.hommio_affiliate_partnership(id),
 product_id uuid not null references public.hommio_product(id) on delete cascade,
 affiliate_url text not null check(affiliate_url ~ '^https://' and length(affiliate_url)<=4096),
 verified_at timestamptz not null default now(),
 primary key(partnership_id,product_id)
);
alter table public.hommio_affiliate_partnership enable row level security;
alter table public.hommio_affiliate_link enable row level security;
revoke all on public.hommio_affiliate_partnership,public.hommio_affiliate_link from public,anon,authenticated;
grant select,insert,update on public.hommio_affiliate_partnership to service_role;
grant select,insert,update,delete on public.hommio_affiliate_link to service_role;

-- Replace one seller's complete reviewed file atomically. Reject partial matches.
create function public.hommio_affiliate_publish(p_customer bigint,p_market text,p_platform text,p_seller text,
 p_dashboard text,p_host text,p_partner text,p_rows jsonb) returns integer
 language plpgsql security invoker set search_path='' as $$
declare program public.hommio_affiliate_partnership; imported integer;
begin
 select * into strict program from public.hommio_affiliate_partnership
 where customer_id=p_customer and market=p_market and platform=p_platform and status<>'ended' for update;
 if p_rows is null or jsonb_array_length(p_rows)=0 or p_host !~ '^[a-z0-9.-]+$' or
    (program.link_host is not null and (program.link_host<>p_host or program.partner_id<>p_partner)) then
   raise exception 'Check program and upload'; end if;
 delete from public.hommio_affiliate_link l using public.hommio_product p
 where l.partnership_id=program.id and l.product_id=p.id and p.amazon_seller_id=p_seller;
 insert into public.hommio_affiliate_link(partnership_id,product_id,affiliate_url)
 select program.id,p.id,r.url from jsonb_to_recordset(p_rows) as r(asin text,url text)
 join public.hommio_product p on p.customer_id=p_customer and p.channel='amazon' and p.status='active'
 and p.amazon_marketplace=p_market and p.amazon_seller_id=p_seller and p.asin=r.asin
 where split_part(r.url,'/',3)=p_host;
 get diagnostics imported=row_count;
 if imported<>jsonb_array_length(p_rows) then raise exception 'Check ASIN, market, seller and domain'; end if;
 update public.hommio_affiliate_partnership set status='active',verified_at=now(),partner_id=p_partner,
 dashboard_url=p_dashboard,link_host=p_host where id=program.id;
 return imported;
end $$;
create function public.hommio_affiliate_links(p_customer bigint) returns jsonb
 language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_object_agg(p.url,l.affiliate_url),'{}'::jsonb)
 from public.hommio_affiliate_partnership a
 join public.hommio_affiliate_link l on a.id=l.partnership_id
 join public.hommio_product p on p.id=l.product_id and p.customer_id=a.customer_id and p.amazon_marketplace=a.market
 where a.customer_id=p_customer and a.status='active' and p.channel='amazon' and p.status='active'
 and p.url is not null and split_part(l.affiliate_url,'/',3)=a.link_host
$$;
revoke all on function public.hommio_affiliate_publish(bigint,text,text,text,text,text,text,jsonb),
 public.hommio_affiliate_links(bigint) from public,anon,authenticated;
grant execute on function public.hommio_affiliate_publish(bigint,text,text,text,text,text,text,jsonb),
 public.hommio_affiliate_links(bigint) to service_role;
