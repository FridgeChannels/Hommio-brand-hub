with f as (
select p.proname name,md5(pg_get_functiondef(p.oid)) digest, left(pg_get_function_identity_arguments(p.oid),180) args,p.prosecdef elevated,
 array(select distinct m[1] from regexp_matches(lower(p.prosrc),'\m((?:hommio|klaviyo|fc)_[a-z0-9_]+)\M','g') m where m[1] ~ 'dimension|_event$|_cache|profile|segment|user_identity|audience_rule|membership|metric_def') hits
from pg_proc p join pg_namespace n on n.oid=p.pronamespace and n.nspname='public'
where p.prokind='f' and (p.proname ~ '^hommio_(sn_|household|edit_list|banner_|survey|card_|record_)' or p.prosrc ~* '(hommio_(dimension|sn_dimension|klaviyo_member_cache|metric_def|audience_rule)|klaviyo_profile|fc_segment_member|fc_user_identity)')),
t as (select c.relname as n,c.relrowsecurity as r,has_table_privilege('anon',c.oid,'SELECT') as a,has_table_privilege('authenticated',c.oid,'SELECT') as u,
(select string_agg(attname,',' order by attnum) from pg_attribute where attrelid=c.oid and attnum>0 and not attisdropped) fields,
(select string_agg(pg_get_constraintdef(oid),' | ') from pg_constraint where conrelid=c.oid and contype in ('p','u')) keys
from pg_class c join pg_namespace n on n.oid=c.relnamespace and n.nspname='public'
where c.relkind in ('r','v','p') and c.relname ~ '(^fc_(segment|user)|^klaviyo_|^(game_session|magnet_player_profile|shop_event|customer_collect_form|shop_order_tracking_event|shop_profile|features|channel_events|hommio_metric_def|hommio_audience_rule|hommio_dimension_def|hommio_dimension_value|hommio_event|hommio_sn_dimension|hommio_klaviyo_member_cache)$)')
select now() at time zone 'utc' as checked_utc,(select jsonb_agg(to_jsonb(f) order by name,args) from f) funcs,(select jsonb_agg(to_jsonb(t) order by n) from t) extras;
