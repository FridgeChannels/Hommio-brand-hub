-- Run after the migration inside a rollback transaction on the local SHARED-LOCAL fixture.
-- The schema-only lab restore lacks these original catalog rows. Production has this dimension.
insert into public.hommio_dimension_def(key,label,channels,grain,filterable)
values ('klaviyo_segment','Klaviyo segment',array['dtc'],'customer',true),('sn_group_gate','Registered card audience',array['dtc','amazon'],'sn',false) on conflict(key) do nothing;
insert into public.hommio_sn_dimension(key,position,choices,multiple,source)
values ('klaviyo_segment',15,null,true,'Current Shopify customer · Klaviyo segment membership') on conflict(key) do nothing;
insert into public.customer_klaviyo_config(customer_id,segment_shop_domain,segment_account_id)
select 1,lower(shop_domain),'pilot-test' from public.customer_shopify_config where customer_id=1
on conflict(customer_id) do update set segment_shop_domain=excluded.segment_shop_domain,segment_account_id=excluded.segment_account_id;
update public.customer_klaviyo_config set oauth_token_ref='test-only' where customer_id=1;
update public.customer_klaviyo_config set segment_account_id='pilot-test',segment_shop_domain=(select lower(shop_domain) from public.customer_shopify_config where customer_id=1),segment_synced_at=now(),segment_sync_status='ready' where customer_id=1;
insert into public.hommio_klaviyo_directory_snapshot(customer_id,token_ref,account_id,shop_domain,synced_at,entries)
select customer_id,oauth_token_ref,segment_account_id,segment_shop_domain,segment_synced_at,
 '[{"segment_id":"routine","name":"Routine","is_active":true,"is_processing":false},{"segment_id":"cozy","name":"Cozy","is_active":true,"is_processing":false}]'
from public.customer_klaviyo_config where customer_id=1 on conflict(customer_id) do update set
 token_ref=excluded.token_ref,account_id=excluded.account_id,shop_domain=excluded.shop_domain,synced_at=excluded.synced_at,entries=excluded.entries;
do $$
declare source jsonb; first_id uuid; second_id uuid; group_b jsonb; facts jsonb; shop text; publish_data jsonb; rev integer; version_id uuid; a_id uuid; group_a jsonb;
begin
 select segment_shop_domain into strict shop from public.customer_klaviyo_config where customer_id=1;
 source:=jsonb_build_object('shop',shop,'account','pilot-test','campaignId','activityB','sn','SHARED-LOCAL',
   'name','Pilot B','title','Cozy Home picks','detail','For your next gathering','ctaLabel','Explore','url','https://shop.example/',
   'included',jsonb_build_array('routine'),'excluded',jsonb_build_array('cozy'));
 first_id:=(public.hommio_import_klaviyo_banner(1,source)->>'id')::uuid;
 second_id:=(public.hommio_import_klaviyo_banner(1,source)->>'id')::uuid;
 if first_id is distinct from second_id or first_id is null then raise exception 'Import not idempotent'; end if;
 select draft_payload->'audienceGroups'->0 into strict group_b from public.hommio_campaign where id=first_id and status='draft';
 perform set_config('hommio.audience_context','{"sn":"SHARED-LOCAL"}',true);
 facts:='{"klaviyo_segment":["cozy","routine"],"_available_klaviyo_segment":["cozy","routine"]}';
 if public.hommio_sn_group_match(facts,group_b,null) then raise exception 'Excluded shopper received B'; end if;
 facts:=jsonb_set(facts,'{klaviyo_segment}','["routine"]');
 if not coalesce(public.hommio_sn_group_match(facts,group_b,null),false) then raise exception 'Eligible shopper lost B'; end if;
 perform set_config('hommio.audience_context','{"sn":"ANOTHER-CARD"}',true);
 if public.hommio_sn_group_match(facts,group_b,null) then raise exception 'Different card received B'; end if;
 source:=source||'{"campaignId":"activityA","name":"Pilot A","included":["cozy"],"excluded":[]}'::jsonb;
 a_id:=(public.hommio_import_klaviyo_banner(1,source)->>'id')::uuid;
 select draft_payload->'audienceGroups'->0 into strict group_a from public.hommio_campaign where id=a_id;
 perform set_config('hommio.audience_context','{"sn":"SHARED-LOCAL"}',true);
 if public.hommio_sn_group_match(facts,group_a,null) then raise exception 'Routine only received A'; end if;
 if not coalesce(public.hommio_sn_group_match(jsonb_set(facts,'{klaviyo_segment}','["cozy","routine"]'),group_a,null),false)
 then raise exception 'Dual member lost A'; end if;
 if public.hommio_sn_group_match('{}',group_b,null) then raise exception 'Unknown membership received B'; end if;
 select draft_payload,revision into strict publish_data,rev from public.hommio_campaign where id=first_id;
 insert into public.hommio_campaign_banner_asset(customer_id,channel,image_url,product_ids,alt)
 values(1,'dtc','https://shop.example/qa.png','{}','QA');
 publish_data:=jsonb_set(publish_data,'{banner,imageUrl}','"https://shop.example/qa.png"');
 perform public.hommio_change_sn_campaign(1,'dtc','publish',first_id,rev,publish_data);
 set constraints hommio_imported_banner_audience immediate;
 select id into strict version_id from public.hommio_klaviyo_banner_version where campaign_id=first_id;
 if (select payload->>'sourceVersion' from public.hommio_content_block where owner_id=first_id and block_type='hero') is distinct from version_id::text
 then raise exception 'Published creative missing version'; end if;
 if not exists(select from public.hommio_klaviyo_banner_results(1,'demo') r where r.banner_id=first_id and clicks=0 and impressions=0)
 then raise exception 'A publication or an eligibility check counted as exposure'; end if;
 begin
   update public.hommio_campaign set sn_groups=null where id=first_id;
   raise exception 'Imported Banner allowed removal of audience';
 exception when invalid_parameter_value then null;
 end;
 select revision into rev from public.hommio_campaign where id=first_id;
 perform public.hommio_change_campaign(1,'dtc','end',first_id,rev,'{}');
 if not exists(select from public.hommio_campaign where id=first_id and status='ended') then raise exception 'Withdrawal failed'; end if;
 perform set_config('hommio.audience_context','',true);
 if public.hommio_sn_group_match(facts,group_b,null) then raise exception 'No session received B'; end if;
end $$;
