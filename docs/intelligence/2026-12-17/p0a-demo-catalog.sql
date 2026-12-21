-- One-time display data only. Explicit opt-in plus original local sentinel.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path=public,pg_catalog;
DO $$ BEGIN
 IF current_setting('hommio.local_p0a_fixture',true) IS DISTINCT FROM 'h02t-handson'
 OR NOT EXISTS(SELECT FROM hommio_card WHERE customer_id=1 AND sn='SHARED-LOCAL')
 OR EXISTS(SELECT FROM customer WHERE id=9017)
 OR NOT EXISTS(SELECT FROM auth.users WHERE id='f0940000-0000-4000-8000-000000009017' AND email='demo-pantry-local@example.invalid')
 THEN RAISE EXCEPTION 'Requires fresh dedicated brand on local h02t-handson'; END IF;
END $$;
INSERT INTO customer(id,nickname,status,auth_user_id) VALUES(9017,'Demo Pantry',1,'f0940000-0000-4000-8000-000000009017');
INSERT INTO hommio_brand_setting(customer_id,brand_name) VALUES(9017,'Demo Pantry');
INSERT INTO "order"(id,order_no,customer_id) VALUES(9017,'DEMO-P0A-REGISTRATION',9017);
INSERT INTO hommio_box(customer_id,order_id,box_code,capacity) VALUES(9017,9017,'DEMO-P0A',10);
INSERT INTO hommio_order_channel(order_id,customer_id,channel) VALUES(9017,9017,'dtc');
INSERT INTO magnet(id,sn,customer_id,magnet_config_cta_id) VALUES(99017,'DEMO-P0A-QA',9017,1),(99018,'DEMO-P0A-TRY',9017,1);
INSERT INTO hommio_card(customer_id,sn,magnet_id,box_id) SELECT 9017,m.sn,m.id,b.id FROM magnet m CROSS JOIN hommio_box b WHERE m.customer_id=9017 AND b.customer_id=9017;
INSERT INTO hommio_card_import(customer_id,box_id,source_ref,serials) SELECT 9017,id,'demo-stock',array['DEMO-P0A-QA','DEMO-P0A-TRY'] FROM hommio_box WHERE customer_id=9017;
INSERT INTO customer_shopify_config(customer_id,shop_domain,access_token_ref,status) VALUES(9017,'hommio-p0a-demo.myshopify.com','local-fixture-only','active');
INSERT INTO hommio_channel_content(customer_id,channel,storefront_origin,storefront_shop_domain) VALUES(9017,'dtc','https://hommio-p0a-demo.myshopify.com','hommio-p0a-demo.myshopify.com');
INSERT INTO hommio_product(id,customer_id,channel,external_id,title,status,handle,price,quikr_source,url)
 SELECT ('90170000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,9017,'dtc','gid://shopify/Product/'||(90170+i),t,'active',h,p,'https://hommio-p0a-demo.myshopify.com/products/'||h,'https://hommio-p0a-demo.myshopify.com/products/'||h
 FROM (VALUES(1,'Vanilla Oat Bites','vanilla-oat-bites','12.50'),(2,'Cocoa Oat Bites','cocoa-oat-bites','11.00')) v(i,t,h,p);
INSERT INTO hommio_dtc_collection_settings(customer_id,shop_domain,enabled,groups) VALUES(9017,'hommio-p0a-demo.myshopify.com',true,'[{"id":"gid://shopify/Collection/9017","title":"Pantry picks","enabled":true,"productIds":["gid://shopify/Product/90171","gid://shopify/Product/90172"]}]');
INSERT INTO hommio_campaign(id,customer_id,channel,name,starts_at,ends_at,status,priority) VALUES('90170000-0000-4000-8000-000000000011',9017,'dtc','Vanilla launch',now()-interval '1 day',now()+interval '90 days','published',1);
INSERT INTO hommio_content_block(customer_id,owner_type,owner_id,block_type,payload) VALUES(9017,'campaign','90170000-0000-4000-8000-000000000011','hero','{"title":"Vanilla launch","imageUrl":"/api/consumer/banner-media/default-banner.webp","destinationType":"product","productId":"90170000-0000-4000-8000-000000000001","cta":"Explore vanilla"}');
INSERT INTO hommio_recipe(id,customer_id,owner,title,body) VALUES('90170000-0000-4000-8000-000000000021',9017,'brand','Vanilla overnight oats','Mix oats with milk and chill overnight.');
INSERT INTO hommio_recipe_channel(customer_id,channel,recipe_id,enabled) VALUES(9017,'dtc','90170000-0000-4000-8000-000000000021',true);
INSERT INTO hommio_recipe_ingredient(recipe_id,name,position) VALUES('90170000-0000-4000-8000-000000000021','Rolled oats',1),('90170000-0000-4000-8000-000000000021','Vanilla',2);
INSERT INTO hommio_community_setting(customer_id,channel,enabled) VALUES(9017,'dtc',true);
INSERT INTO hommio_community_post(id,customer_id,channel,origin,author,title,body,source,source_url,posted_at,product_id,topics) VALUES('90170000-0000-4000-8000-000000000031',9017,'dtc','official','Demo Pantry','Pantry vanilla tips','How we serve vanilla oats.','instagram','https://www.instagram.com/p/localdemopantry/',now(),'90170000-0000-4000-8000-000000000001',array['Recipes']);
INSERT INTO hommio_survey(id,customer_id,channel,title,starts_at,ends_at,lifecycle_state,points) VALUES('90170000-0000-4000-8000-000000000041',9017,'dtc','Pick a pantry flavor',now()-interval '1 day',now()+interval '90 days','scheduled',4);
INSERT INTO hommio_survey_question(id,survey_id,prompt,required,position,question_type,options) VALUES('90170000-0000-4000-8000-000000000042','90170000-0000-4000-8000-000000000041','Which flavor?',true,1,'single_choice',array['Vanilla','Cocoa']);
INSERT INTO fc_coupon_campaign(campaign_id,customer_id,name,campaign_key,discount_type,value,shopify_discount_node_id,status) VALUES('90170000-0000-4000-8000-000000000051',9017,'Pantry demo','pantry-demo','percentage',10,'gid://shopify/DiscountCodeNode/9017','active');
INSERT INTO fc_coupon_code(customer_id,campaign_id,code,status,usage_mode) SELECT 9017,'90170000-0000-4000-8000-000000000051','LOCAL-DEMO-'||n,'available','unique' FROM generate_series(1,8) n;
INSERT INTO hommio_coupon(id,customer_id,channel,source,external_id,title,status,enabled,campaign_id) VALUES('90170000-0000-4000-8000-000000000052',9017,'dtc','shopify','fixture-9017','Pantry 10% voucher','active',true,'90170000-0000-4000-8000-000000000051');
INSERT INTO hommio_coupon_unlock(coupon_id,condition_key,audience,points) VALUES('90170000-0000-4000-8000-000000000052','points','everyone',4);
COMMIT;
