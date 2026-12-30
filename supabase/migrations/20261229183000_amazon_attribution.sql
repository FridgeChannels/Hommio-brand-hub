create table public.hommio_amazon_ads_source (
  id uuid primary key default gen_random_uuid(),
  customer_id bigint not null references public.customer(id),
  market text not null,
  campaign text not null,
  profile text,
  secret_ref text,
  next_poll timestamptz,
  last_success timestamptz,
  last_error text,
  unique(customer_id,market,campaign)
);
create index hommio_ads_due on public.hommio_amazon_ads_source(next_poll) where next_poll is not null;

create table public.hommio_amazon_attribution_daily (
  customer_id bigint not null references public.customer(id),
  market text not null,
  campaign text not null,
  day date not null,
  ad_group text not null,
  currency text not null check(currency ~ '^[A-Z]{3}$'),
  sales numeric(14,2) not null check(sales>=0),
  purchases integer not null check(purchases>=0),
  origin text not null check(origin in ('csv','xlsx','api')),
  started_at timestamptz not null,
  primary key(customer_id, market, campaign, day, ad_group)
);
create index hommio_ads_daily_rollup on public.hommio_amazon_attribution_daily(customer_id,day);
alter table public.hommio_amazon_attribution_daily enable row level security;
alter table public.hommio_amazon_ads_source enable row level security;
revoke all on public.hommio_amazon_attribution_daily, public.hommio_amazon_ads_source from public, anon, authenticated;
grant select,insert,update,delete on public.hommio_amazon_attribution_daily, public.hommio_amazon_ads_source to service_role;

create function public.hommio_import_amazon_attribution(p_customer bigint, p_market text, p_campaign text,
  p_currency text, p_origin text, p_started timestamptz, p_rows jsonb, p_ref text default null)
returns integer language plpgsql security invoker set search_path='' as $$
declare days date[];
begin
  perform 1 from public.customer where id=p_customer for update;
  if p_ref is not null then
    perform 1 from public.hommio_amazon_ads_source
      where customer_id=p_customer and market=p_market and campaign=p_campaign and secret_ref=p_ref for update;
    if not found then raise exception 'Source changed'; end if;
  end if;
  select array_agg(distinct (r->>'day')::date) into days from jsonb_array_elements(p_rows) r;
  if days is null then raise exception 'No daily rows'; end if;
  if exists(select 1 from public.hommio_attribution_report a join unnest(days) d on d between a.period_start and a.period_end
    where a.customer_id=p_customer and a.channel='amazon' and
      (a.period_start<>a.period_end or a.sample or not exists(
        select 1 from public.hommio_amazon_attribution_daily x where x.customer_id=p_customer and x.day=d))) then
    raise exception 'Existing report overlaps these dates';
  end if;
  if exists(select 1 from public.hommio_amazon_attribution_daily where customer_id=p_customer
    and market=p_market and campaign=p_campaign and day=any(days) and started_at>p_started) then
    raise exception 'Newer report already saved';
  end if;
  delete from public.hommio_amazon_attribution_daily where customer_id=p_customer and market=p_market
    and campaign=p_campaign and day=any(days);
  insert into public.hommio_amazon_attribution_daily
    select p_customer,p_market,p_campaign,r.day,r.ad_group,p_currency,r.sales,r.purchases,p_origin,p_started
    from jsonb_to_recordset(p_rows) r(day date,ad_group text,sales numeric,purchases integer);
  if exists(select day from public.hommio_amazon_attribution_daily where customer_id=p_customer and day=any(days)
    group by day having count(distinct currency)>1) then raise exception 'Multiple currencies for this day'; end if;
  insert into public.hommio_attribution_report(customer_id,channel,source,period_start,period_end,currency,
    attributed_revenue,attributed_orders,sample)
    select p_customer,'amazon','amazon_attribution',day,day,min(currency),sum(sales),sum(purchases),false
    from public.hommio_amazon_attribution_daily where customer_id=p_customer and day=any(days) group by day
    on conflict(customer_id,channel,source,period_start,period_end) do update set
      currency=excluded.currency,attributed_revenue=excluded.attributed_revenue,
      attributed_orders=excluded.attributed_orders,imported_at=now();
  return cardinality(days);
end
$$;
revoke all on function public.hommio_import_amazon_attribution(bigint,text,text,text,text,timestamptz,jsonb,text) from public,anon,authenticated;
grant execute on function public.hommio_import_amazon_attribution(bigint,text,text,text,text,timestamptz,jsonb,text) to service_role;
