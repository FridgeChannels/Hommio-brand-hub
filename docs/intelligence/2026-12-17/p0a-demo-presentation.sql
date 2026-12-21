-- Applies once to the isolated demo catalogue, before the first action.
\set ON_ERROR_STOP on
BEGIN;
DO $$ BEGIN IF current_setting('hommio.local_p0a_fixture',true) IS DISTINCT FROM 'h02t-handson'
 OR NOT EXISTS(SELECT FROM hommio_card WHERE customer_id=9017 AND sn='DEMO-P0A-QA')
 OR EXISTS(SELECT FROM hommio_event WHERE customer_id=9017) THEN RAISE EXCEPTION 'Fresh local demo required'; END IF; END $$;
UPDATE hommio_content_block SET payload=payload || '{"imageUrl":"https://media.demo-pantry.invalid/vanilla.webp","ctaLabel":"Explore vanilla","title":"Vanilla launch"}' WHERE customer_id=9017 AND owner_id='90170000-0000-4000-8000-000000000011' AND block_type='hero';
INSERT INTO hommio_tracking(customer_id,channel,tag) VALUES(9017,'dtc','utm_source=local_card&utm_campaign=pantry_demo');
UPDATE hommio_product SET image_url='https://media.demo-pantry.invalid/'||handle||'.webp' WHERE customer_id=9017 AND channel='dtc';
COMMIT;
