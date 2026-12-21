-- ids is the comma-separated set from p0a-commerce-browser.json.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
WITH cards AS (SELECT sn FROM public.hommio_card WHERE customer_id=9017 AND sn IN ('DEMO-P0A-QA','DEMO-P0A-TRY')),
events AS (SELECT e.* FROM public.hommio_event e JOIN cards USING(sn)
 WHERE customer_id=9017 AND channel='dtc' AND properties->>'product_id'='90170000-0000-4000-8000-000000000001'
 AND occurred_at BETWEEN now()-interval '30 days' AND now()),
cohorts AS (SELECT c.sn,
 EXISTS(SELECT FROM events e WHERE e.sn=c.sn AND e.name='product_impression' AND properties->>'placement'='banner') AS saw_banner,
 EXISTS(SELECT FROM events e WHERE e.sn=c.sn AND e.name='product_impression' AND properties->>'placement'='product_list') AS saw_list,
 (SELECT count(DISTINCT a.properties->>'placement') FROM events a JOIN events b
 ON a.sn=b.sn AND a.properties->>'view_id'=b.properties->>'view_id' AND a.properties->>'placement'=b.properties->>'placement'
 AND a.properties->>'content_version'=b.properties->>'content_version'
 WHERE a.sn=c.sn AND a.name='product_impression' AND b.name='recommendation_click' AND a.occurred_at<=b.occurred_at) AS seen_then_clicked_placements,
 EXISTS(SELECT FROM events WHERE sn=c.sn AND name='cart_add') AS added,
 EXISTS(SELECT FROM events WHERE sn=c.sn AND name='cart_quantity_change') AS adjusted,
 EXISTS(SELECT FROM events WHERE sn=c.sn AND name='cart_remove') AS removed,
 EXISTS(SELECT FROM (SELECT DISTINCT ON(properties->>'cart_id',properties->>'variant_id') name FROM events
 WHERE sn=c.sn AND name IN ('cart_add','cart_quantity_change','cart_remove') ORDER BY properties->>'cart_id',properties->>'variant_id',(properties->>'sequence')::bigint DESC) last_state WHERE name='cart_remove') AS has_cart_last_seen_removed
 FROM cards c)
SELECT jsonb_pretty(jsonb_build_object('at',now(),'brand',9017,'channel','dtc','days',30,
 'rows',(SELECT jsonb_agg(to_jsonb(e) ORDER BY occurred_at,id) FROM events e WHERE e.sn='DEMO-P0A-QA' AND id=ANY(string_to_array(:'ids',',')::uuid[])),
 'cohorts',(SELECT jsonb_agg(to_jsonb(c) ORDER BY sn) FROM cohorts c),
 'brand_totals',(SELECT jsonb_object_agg(name,n) FROM (SELECT name,count(*) n FROM public.hommio_event WHERE customer_id=9017 AND channel='dtc'
 AND occurred_at>=date_trunc('month',now() AT TIME ZONE 'America/New_York') AT TIME ZONE 'America/New_York' GROUP BY name) t),
 'hi_facts',(SELECT count(*) FROM hi.fact WHERE customer_id=9017 AND channel='dtc')));
ROLLBACK;
