-- h02t-handson only. Same snapshot, test brand 1, DTC, registered card SHARED-LOCAL.
-- No credentials, coupon codes, responses or shopper identifiers are exported.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'Asia/Shanghai';
WITH card AS (SELECT * FROM public.hommio_card WHERE customer_id=1 AND sn='SHARED-LOCAL'),
post AS (SELECT * FROM public.hommio_community_post WHERE customer_id=1 AND channel='dtc'),
survey AS (SELECT * FROM public.hommio_survey WHERE customer_id=1 AND channel='dtc'),
ev AS (SELECT * FROM public.hommio_event WHERE (customer_id,channel,sn)=(1,'dtc','SHARED-LOCAL')),
recipes AS (
 SELECT r.id,r.title,r.owner,r.customer_id AS recipe_brand,c.customer_id AS channel_brand,c.enabled,
 (r.owner='brand' AND r.customer_id IS NOT DISTINCT FROM c.customer_id OR r.owner='hommio' AND r.customer_id IS NULL) AS passes_owner_join,
 (SELECT count(*) FROM public.hommio_recipe_ingredient i WHERE i.recipe_id=r.id) AS ingredients
 FROM public.hommio_recipe_channel c JOIN public.hommio_recipe r ON r.id=c.recipe_id WHERE c.customer_id=1 AND c.channel='dtc'
), shop AS (SELECT shop_domain FROM public.customer_shopify_config WHERE customer_id=1 AND status='active'),
products AS (SELECT p.id,p.title,p.status,p.external_id LIKE 'gid://shopify/Product/%' AS shopify_gid,
 p.quikr_source IS NOT NULL AS has_quikr_source,EXISTS(SELECT FROM shop s WHERE starts_with(p.quikr_source,'https://'||lower(s.shop_domain)||'/')) AS matches_catalog_source,
 p.url IS NOT NULL AS has_url,p.image_url IS NOT NULL AS has_image FROM public.hommio_product p WHERE p.customer_id=1 AND p.channel='dtc'),
assign AS (SELECT a.* FROM public.fc_coupon_assignment a JOIN card c ON c.customer_id=a.customer_id AND c.magnet_id=a.magnet_id WHERE a.channel='magnet' AND EXISTS(SELECT FROM public.hommio_coupon h WHERE h.customer_id=a.customer_id AND h.campaign_id=a.campaign_id AND h.channel='dtc'))
SELECT jsonb_pretty(jsonb_build_object(
 'observed_at',now(),'project','h02t-handson','card','SHARED-LOCAL','customer_id',1,'channel','dtc',
 'products',(SELECT jsonb_agg(to_jsonb(p) ORDER BY title) FROM products p),
 'featured',jsonb_build_object('collection_settings',(SELECT count(*) FROM public.hommio_dtc_collection_settings WHERE customer_id=1),
 'effective_groups',coalesce(public.hommio_read_for_you_collection_groups(1),'[]'::jsonb),
 'list_rows',(SELECT count(*) FROM public.hommio_product_list WHERE customer_id=1 AND channel='dtc'),
 'list_items',(SELECT count(*) FROM public.hommio_product_list_item WHERE customer_id=1 AND channel='dtc'),
 'campaigns',(SELECT count(*) FROM public.hommio_campaign WHERE customer_id=1 AND channel='dtc')),
 'recipes',(SELECT jsonb_agg(to_jsonb(r)) FROM recipes r),
 'recipe_rpc',jsonb_build_object('brand',jsonb_array_length(public.hommio_recipe_library(1,'dtc',true)),
 'consumer',jsonb_array_length(public.hommio_recipe_library(1,'dtc',false)),
 'card_read_attempts',(SELECT count(*) FROM public.hommio_recipe_read_attempt WHERE customer_id=1 AND sn='SHARED-LOCAL')),
 'community',jsonb_build_object('published_view',(SELECT count(*) FROM public.hommio_visible_community_post WHERE customer_id=1 AND channel='dtc'),
 'saved',(SELECT coalesce(jsonb_agg(jsonb_build_object('post_id',p.id,'title',p.title,'saved_at',s.saved_at)),'[]'::jsonb)
 FROM public.hommio_community_save s JOIN post p ON p.id=s.post_id AND p.customer_id=s.customer_id WHERE s.sn='SHARED-LOCAL')),
 'surveys',jsonb_build_object('brand_catalog',(SELECT count(*) FROM survey),'answers_on_card',(SELECT count(*) FROM public.hommio_survey_response a JOIN survey s ON a.survey_id=s.id WHERE a.sn='SHARED-LOCAL'),
 'campaign_completions',(SELECT count(*) FROM public.hommio_campaign_survey_completion WHERE (customer_id,channel,sn)=(1,'dtc','SHARED-LOCAL'))),
 'rewards',jsonb_build_object('catalog',(SELECT count(*) FROM public.hommio_coupon WHERE customer_id=1 AND channel='dtc'),
 'assignments_on_card',(SELECT count(*) FROM assign),'redemptions_on_card_assignments',(SELECT count(*) FROM public.fc_coupon_redemption r JOIN assign a ON (a.customer_id,a.assignment_id)=(r.customer_id,r.assignment_id)),
 'ledger',(SELECT jsonb_agg(jsonb_build_object('action',l.action_key,'points',l.points,'id',l.id)) FROM public.hommio_point_ledger l WHERE l.customer_id=1 AND l.sn='SHARED-LOCAL')),
 'current_card_sessions',(SELECT count(*) FROM public.hommio_device_session WHERE customer_id=1 AND sn='SHARED-LOCAL' AND expires_at>now()),
 'purchase_intents',(SELECT count(*) FROM public.hommio_purchase_intent WHERE customer_id=1 AND sn='SHARED-LOCAL'),
 'new_scope_card_events', (SELECT jsonb_object_agg(k,(SELECT count(*) FROM ev WHERE name=k)) FROM unnest(ARRAY[
 'product_impression','recommendation_click','purchase_cta_click','outbound_jump','community_product_click','complete_survey','claim_coupon','complete_recipe']) k),
 'all_card_event_names',(SELECT jsonb_object_agg(name,n) FROM (SELECT name,count(*) n FROM ev GROUP BY name) e),
 'brand_hi_facts',(SELECT count(*) FROM hi.fact WHERE customer_id=1 AND channel='dtc')
));
ROLLBACK;
