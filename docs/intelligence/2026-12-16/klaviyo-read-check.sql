-- Current directory and membership coverage. Counts only, no shopper identities or secrets.
with accounts as (
 select k.customer_id,k.segment_sync_status,k.api_revision,k.scopes,k.segment_synced_at,
 k.oauth_token_ref,k.segment_account_id,k.segment_shop_domain,
 snap.entries, s.shop_domain is not null shop_active
 from public.customer_klaviyo_config k
 left join public.customer_shopify_config s on s.customer_id=k.customer_id and s.status='active' and s.shop_domain=k.segment_shop_domain
 left join public.hommio_klaviyo_directory_snapshot snap on
 (k.customer_id,k.oauth_token_ref,k.segment_account_id,k.segment_shop_domain,k.segment_synced_at)=
 (snap.customer_id,snap.token_ref,snap.account_id,snap.shop_domain,snap.synced_at)
 where k.oauth_token_ref is not null and exists(select from public.hommio_card c where c.customer_id=k.customer_id)
), facts as (
 select a.customer_id,a.segment_sync_status,a.api_revision,a.scopes,a.shop_active,
 a.segment_synced_at,(a.segment_synced_at>now()-interval '16 minutes') as recent_directory,
 jsonb_array_length(a.entries) as directory_rows,
 (select count(*) from jsonb_to_recordset(a.entries) as d(segment_id text,is_active boolean,is_processing boolean) where a.shop_active and d.segment_id<>'fc:all' and d.is_active and not d.is_processing) as selectable,
 (select count(*) from public.klaviyo_segment x where x.customer_id=a.customer_id and x.segment_id<>'fc:all' and x.definition is not null) mirror_defs,
 (select count(*) from public.hommio_klaviyo_member_cache c where (c.customer_id,c.token_ref,c.account_id,c.shop_domain)=(a.customer_id,a.oauth_token_ref,a.segment_account_id,a.segment_shop_domain)) cache_rows,
 (select count(*) from public.hommio_klaviyo_member_cache c where (c.customer_id,c.token_ref,c.account_id,c.shop_domain)=(a.customer_id,a.oauth_token_ref,a.segment_account_id,a.segment_shop_domain) and c.fetched_at>now()-interval '5 minutes') as within_5m
 from accounts a)
select now() as observed_at,to_regnamespace('hi') is not null as hi_present,
 (select jsonb_agg(to_jsonb(f) order by customer_id) from facts f) as connected_card_brands;
