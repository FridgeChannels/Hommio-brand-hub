\set ON_ERROR_STOP on
begin isolation level repeatable read;
set local statement_timeout='15s';
create temp view card_periods as
 select c.customer_id,c.channel,c.sn,public.hommio_sn_facts(c.customer_id,c.channel,c.sn) as single_tags,b.tags as bulk_tags
 from public.hommio_sn_registered c left join lateral
 public.hommio_bulk_audience_cards(c.customer_id,c.channel,true) b on b.sn=c.sn;
create temp table before_read as select * from card_periods;
select jsonb_build_object('stage','original','cards',count(*),'missingBulk',count(*) filter(where bulk_tags is null),
 'different',count(*) filter(where single_tags->'active_time' is distinct from bulk_tags->'active_time')) from before_read;
-- Only public daypart formatting, original contract and source filters preserved. Roll back both routine definitions.
create or replace function public.hommio_open_period_et(p_at timestamptz)
returns text language sql immutable strict parallel safe set search_path='' as $$
 select case when h between 5 and 11 then 'Morning' when h between 12 and 16 then 'Afternoon'
  when h between 17 and 21 then 'Evening' else 'Night' end from (select extract(hour from p_at at time zone 'America/New_York') as h) t
$$;
revoke all on function public.hommio_open_period_et(timestamptz) from public,anon,authenticated;
grant execute on function public.hommio_open_period_et(timestamptz) to service_role;
do $$ declare routine regprocedure; ddl text; updated text; col text; zone text; pattern text;
begin
 foreach routine in array array['public.hommio_household_facts(bigint,text,text)'::regprocedure,
  'public.hommio_bulk_audience_cards(bigint,text,boolean)'::regprocedure] loop
  ddl:=pg_get_functiondef(routine);
  col:=case when routine='public.hommio_household_facts(bigint,text,text)'::regprocedure then 'occurred_at' else 'e.occurred_at' end;
  zone:=case when col='occurred_at' then 'UTC' else 'America/New_York' end;
  pattern:=format('case when extract(hour from %s at time zone %L) between 5 and 11 then ''Morning'' when extract(hour from %s at time zone %L) between 12 and 16 then ''Afternoon'' when extract(hour from %s at time zone %L) between 17 and 21 then ''Evening'' else ''Night'' end',col,zone,col,zone,col,zone);
  pattern:=replace(replace(replace(replace(pattern,'.','\.'),'(','\('),')','\)'),' ','[[:space:]]+');
  if regexp_count(ddl,pattern)<>1 then raise exception 'review changed source for %',routine;end if;
  updated:=regexp_replace(ddl,pattern,format('public.hommio_open_period_et(%s)',col));
  execute updated;
 end loop;
end $$;
create temp table after_read as select * from card_periods;
do $$ begin
 if exists(select from after_read where bulk_tags is null or single_tags->'active_time' is distinct from bulk_tags->'active_time')
 or exists(select from before_read b full join after_read a using(customer_id,channel,sn)
  where b.sn is null or a.sn is null or (b.single_tags-'active_time') is distinct from (a.single_tags-'active_time')
  or b.bulk_tags is distinct from a.bulk_tags)
 then raise exception 'observed paths, populations, or unrelated audience tags differ';end if;
end $$;
select jsonb_build_object('stage','candidate','cards',count(*),'different',count(*) filter(where single_tags->'active_time' is distinct from bulk_tags->'active_time'),
 'otherSingleTagsAndAllBulkTagsPreserved',true) from after_read;
create temp table clocks(instant timestamptz,day date,period text);
insert into clocks values
 ('2026-03-08 04:59:59Z','2026-03-07','Night'),('2026-03-08 05:00Z','2026-03-08','Night'),
 ('2026-03-08 06:59:59Z','2026-03-08','Night'),('2026-03-08 07:00Z','2026-03-08','Night'),
 ('2026-03-08 08:59:59Z','2026-03-08','Night'),('2026-03-08 09:00Z','2026-03-08','Morning'),
 ('2026-11-01 05:30Z','2026-11-01','Night'),('2026-11-01 06:30Z','2026-11-01','Night'),
 ('2026-11-01 09:59:59Z','2026-11-01','Night'),('2026-11-01 10:00Z','2026-11-01','Morning'),
 ('2026-11-01 16:59:59Z','2026-11-01','Morning'),('2026-11-01 17:00Z','2026-11-01','Afternoon'),
 ('2026-11-01 21:59:59Z','2026-11-01','Afternoon'),('2026-11-01 22:00Z','2026-11-01','Evening'),
 ('2026-11-02 02:59:59Z','2026-11-01','Evening'),('2026-11-02 03:00Z','2026-11-01','Night');
set local timezone='Asia/Shanghai';
do $$ begin
 if exists(select from clocks where (instant at time zone 'America/New_York')::date<>day or public.hommio_open_period_et(instant)<>period)
 then raise exception 'wrong local date or period';end if;
end $$;
select jsonb_build_object('stage','clock-boundaries','passed',count(*),'zone','America/New_York','sessionZone',current_setting('TimeZone')) from clocks;
rollback;
