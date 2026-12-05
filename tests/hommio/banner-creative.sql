-- Verify the existing publication contract in the registered QA brand. No test campaign survives.
begin;
do $test$
declare
  brand constant bigint := 824;
  destination constant text := 'https://moshlife.com/pages/banner-creative-qa';
  registered_image text;
  banner jsonb;
  groups jsonb;
  config jsonb;
  outcome jsonb;
  campaign uuid;
  detail jsonb;
  delivery jsonb;
begin
  select image_url into strict registered_image from public.hommio_campaign_banner_asset
    where customer_id=brand and channel='dtc' limit 1;
  update public.hommio_campaign_banner_asset set editor_thumbnail='data:image/webp;base64,UUE='
    where customer_id=brand and channel='dtc' and image_url=registered_image;
  banner:=jsonb_build_object('destinationType','activity','url',destination,'productId',null,
    'imageUrl',registered_image,'alt','QA activity cover');
  groups:=jsonb_build_array(jsonb_build_object('id',gen_random_uuid(),'name','QA registered cards',
    'type','custom','cardScope','all','batchIds','[]'::jsonb,'filters','[]'::jsonb,'exclusions','[]'::jsonb,
    'experience',jsonb_build_object('destinationType','activity','url',destination)));
  config:=jsonb_build_object('creationKey',gen_random_uuid(),'name','QA Banner creative rollback','priority',5,
    'startsAt',now()-interval '1 hour','endsAt',now()+interval '1 hour','audienceVersion','sn-v1',
    'audienceMode','groups','audienceGroups',groups,'audience','[]'::jsonb,'banner',banner);
  outcome:=public.hommio_change_sn_campaign(brand,'dtc','draft',null,null,config);
  campaign:=(outcome->>'id')::uuid;
  detail:=public.hommio_campaign_editor_rows(brand,'dtc',campaign)->0;
  assert detail->>'status'='draft' and detail->'draft'->'banner'=banner, 'draft cover and destination';
  assert detail->'draft'->'audienceGroups'=groups, 'draft audience destinations';
  assert detail->'bannerThumbnails'->>registered_image='data:image/webp;base64,UUE=', 'scoped draft thumbnail';
  assert (public.hommio_banner_editor_first_read((select auth_user_id from public.customer where id=brand),'dtc',campaign)->'campaigns'->0)=detail, 'authenticated first read matches draft detail';
  assert public.hommio_banner_editor_first_read((select auth_user_id from public.customer where id=brand),'amazon',campaign)->'campaigns'='[]', 'first read channel isolation';
  assert public.hommio_banner_editor_first_read(gen_random_uuid(),'dtc',campaign) is null, 'unknown subject cannot read draft';
  assert not has_function_privilege('anon','public.hommio_banner_editor_first_read(uuid,text,uuid)','EXECUTE'), 'anonymous first read denied';
  outcome:=public.hommio_change_sn_campaign(brand,'dtc','publish',campaign,(outcome->>'revision')::int,detail->'draft');
  detail:=public.hommio_campaign_editor_rows(brand,'dtc',campaign)->0;
  assert detail->>'status'='published' and detail->'audienceGroups'=groups, 'published audiences';
  assert exists(select from jsonb_array_elements(detail->'blocks') b
    where b->>'block_type'='hero' and b->'payload' @> (banner-'productId')), 'published cover and destination';
  assert detail->'bannerThumbnails'->>registered_image='data:image/webp;base64,UUE=', 'published editor thumbnail';
  assert not (public.hommio_campaign_v11_list(brand,'dtc')::text like '%data:image/webp;base64,UUE=%'), 'editor thumbnail excluded from list';
  assert public.hommio_campaign_editor_rows(brand,'amazon',campaign)='[]', 'channel isolation';
  assert public.hommio_campaign_editor_rows(-1,'dtc',campaign)='[]', 'brand isolation';
  delivery:=public.hommio_home('MOSH-QA-2125139D866E6555');
  assert not (delivery::text like '%data:image/webp;base64,UUE=%'), 'consumer does not fetch editor thumbnail';
  assert exists(select from jsonb_array_elements(delivery->'banners') b
    where b->>'imageUrl'=registered_image and b->>'url'=destination and b->>'destinationType'='activity'), 'consumer delivery';
end
$test$;
rollback;
