-- Scoped local demonstration. No insert into a membership or fact table.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'Asia/Shanghai';
WITH cards AS (
 SELECT c.customer_id,c.sn,c.magnet_id FROM public.hommio_card c JOIN LATERAL public.hommio_card_context(c.sn) x ON x.customer_id=c.customer_id AND x.channel='dtc'
 WHERE c.customer_id=9017 AND c.sn IN ('DEMO-P0A-QA','DEMO-P0A-TRY')
), ev AS (
 SELECT e.* FROM public.hommio_event e JOIN cards c USING(customer_id,sn)
 WHERE e.channel='dtc' AND e.occurred_at BETWEEN now()-interval '30 days' AND now()
), list AS (
 SELECT i.* FROM public.hommio_list_item i JOIN cards c USING(customer_id,sn)
 WHERE EXISTS(SELECT FROM jsonb_array_elements(i.kitchen->'sources') s WHERE s->>'recipe'='90170000-0000-4000-8000-000000000021')
), submissions AS (
 SELECT a.* FROM public.hommio_survey_response a JOIN public.hommio_survey s ON s.id=a.survey_id
 JOIN public.hommio_survey_question q ON q.survey_id=s.id AND q.id=a.question_id
 JOIN cards c ON (s.customer_id,a.sn)=(c.customer_id,c.sn)
 WHERE s.channel='dtc' AND s.id='90170000-0000-4000-8000-000000000041' AND q.id='90170000-0000-4000-8000-000000000042'
 AND a.created_at BETWEEN now()-interval '30 days' AND now()
), assigned AS (
 SELECT a.*,c.sn FROM public.fc_coupon_assignment a JOIN cards c USING(customer_id,magnet_id)
 WHERE a.channel='magnet' AND EXISTS(SELECT FROM public.hommio_coupon h WHERE h.customer_id=a.customer_id AND h.channel='dtc' AND h.campaign_id=a.campaign_id) AND a.campaign_id='90170000-0000-4000-8000-000000000051'
), saved AS (
 SELECT s.* FROM public.hommio_community_save s JOIN cards c USING(customer_id,sn)
 JOIN public.hommio_community_post p ON (p.id,p.customer_id)=(s.post_id,s.customer_id)
 WHERE p.channel='dtc' AND p.id='90170000-0000-4000-8000-000000000031'
), card_counts AS (
 SELECT c.sn,
 (SELECT count(*) FROM ev WHERE sn=c.sn AND name='recommendation_click' AND properties->>'product_id'='90170000-0000-4000-8000-000000000001') AS vanilla_product_clicks_30d,
 (SELECT count(*) FROM ev WHERE sn=c.sn AND name='community_product_click' AND properties->>'post_id'='90170000-0000-4000-8000-000000000031') AS linked_post_clicks_30d,
 (SELECT count(*) FROM saved WHERE sn=c.sn) AS post_currently_saved,
 (SELECT count(*) FROM list WHERE sn=c.sn AND NOT purchased) AS current_pending_recipe_ingredients,
 (SELECT count(DISTINCT submission_id) FROM submissions WHERE sn=c.sn AND answer='Vanilla') AS declared_vanilla_submissions_30d,
 (SELECT count(*) FROM assigned WHERE sn=c.sn) AS issued_vouchers,
 (SELECT count(*) FROM public.fc_coupon_redemption r JOIN assigned a USING(customer_id,assignment_id) WHERE a.sn=c.sn) AS local_redemptions,
 (SELECT count(*) FROM public.hommio_device_session s WHERE s.customer_id=9017 AND s.sn=c.sn AND s.expires_at>now()) AS unexpired_sessions
 FROM cards c
)
SELECT jsonb_pretty(jsonb_build_object(
 'time',now(),'brand',9017,'channel','dtc','window_days',30,
 'counts_per_card',(SELECT jsonb_agg(to_jsonb(cc) ORDER BY sn) FROM card_counts cc),
 'events',(SELECT jsonb_agg(jsonb_build_object('id',id,'time',occurred_at,'sn',sn,'name',name,'properties',properties) ORDER BY occurred_at,id) FROM ev),
 'list_items',(SELECT jsonb_agg(jsonb_build_object('id',id,'label',label,'sources',kitchen->'sources')) FROM list),
 'list_operations',(SELECT jsonb_agg(jsonb_build_object('id',o.operation_id,'time',o.created_at,'request_kind',jsonb_typeof(o.request)) ORDER BY o.created_at) FROM public.hommio_list_operation o JOIN cards c USING(customer_id,sn)),
 'submissions',(SELECT jsonb_agg(jsonb_build_object('response',id,'submission',submission_id,'answered',answer,'sn',sn)) FROM submissions),
 'assignments',(SELECT jsonb_agg(jsonb_build_object('id',assignment_id,'magnet',magnet_id,'sn',sn,'has_shopper',shopify_customer_id IS NOT NULL,'has_external_profile',klaviyo_profile_id IS NOT NULL)) FROM assigned),
 'intents',(SELECT jsonb_agg(jsonb_build_object('id',i.id,'has_order',i.order_id IS NOT NULL,'has_shopper',i.shopper IS NOT NULL)) FROM public.hommio_purchase_intent i JOIN cards USING(customer_id,sn)),
 'hi_facts',(SELECT count(*) FROM hi.fact WHERE customer_id=9017 AND channel='dtc'),
 'brand_card_saved',(SELECT count(*) FROM saved),'brand_global_recipe_action_present',EXISTS(SELECT FROM public.hommio_action_def WHERE key='complete_recipe')
));
ROLLBACK;
