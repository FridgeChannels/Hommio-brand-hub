create or replace function hi.ensure_first_store_partitions() returns integer
language plpgsql set search_path='' set lock_timeout='3s' as $partition$
declare
 first_month date:=date_trunc('month',statement_timestamp() at time zone 'UTC')::date;
 month_start date; month_end date; partition_name text; added integer:=0;
begin
 perform pg_advisory_xact_lock(hashtextextended('hommio.hi.fact.partitions',0));
 for offset_months in 0..1 loop
  month_start:=(first_month+make_interval(months=>offset_months))::date;
  month_end:=(month_start+interval '1 month')::date;
  partition_name:='fact_'||to_char(month_start,'YYYYMM');
  if exists(select from pg_inherits where inhparent='hi.fact'::regclass and inhrelid=to_regclass('hi.'||partition_name)) then continue;end if;
  added:=added+1;
  execute format('create table hi.%I partition of hi.fact for values from (%L) to (%L)',
    partition_name,month_start::text||' 00:00:00+00',month_end::text||' 00:00:00+00');
  execute format('alter table hi.%I enable row level security',partition_name);
  execute format('alter table hi.%I force row level security',partition_name);
  execute format('revoke all on hi.%I from public,anon,authenticated,service_role',partition_name);
 end loop;
 return added;
end $partition$;
revoke all on function hi.ensure_first_store_partitions() from public,anon,authenticated,service_role;
