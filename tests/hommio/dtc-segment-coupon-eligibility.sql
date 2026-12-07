-- Run only against the dedicated QA database. All fixture data rolls back.
begin;
set local plpgsql.check_asserts = on;
set local lock_timeout = '3s';
set local statement_timeout = '24s';

do $dtc_segment_coupon$
declare
  brand constant bigint := 953824010;
  matching_card constant bigint := brand + 1;
  other_member constant bigint := brand + 2;
  anonymous_card constant bigint := brand + 3;
  box_id uuid := gen_random_uuid();
  tier uuid := gen_random_uuid();
  restricted uuid := gen_random_uuid();
  generic uuid := gen_random_uuid();
  default_offer uuid := gen_random_uuid();
  restricted_code uuid := gen_random_uuid();
  result jsonb;
begin
  assert exists(select 1 from public.customer where id=824 and nickname='MOSH QA'),
    'isolated MOSH QA project required';
  insert into public.customer(id,email,nickname,status,product_line)
  values (brand,'dtc-segment-fixture@example.test','DTC segment acceptance fixture',1,'dtc');
  insert into public.packages(id,name,code,tier_rank,year_1_price,year_2_price)
  values(tier,'QA segment fixture','PKG-DTC-SEGMENT-ACCEPTANCE',1,0,0);
  insert into public.customer_packages(customer_id,package_id) values(brand,tier);
  insert into public."order"(id,customer_id,order_no,quantity,amount,total_amount,status)
  values(brand,brand,'DTC-SEGMENT-FIXTURE',3,3,3,1);
  insert into public.hommio_order_channel(order_id,customer_id,channel) values(brand,brand,'dtc');
  insert into public.hommio_box(id,customer_id,order_id,box_code,capacity)
  values(box_id,brand,brand,'DTC-SEGMENT-FIXTURE',3);
  insert into public.magnet_config(id,customer_id,team_name) values(brand,brand,'QA DTC segments');
  insert into public.magnet_config_cta(id,magnet_config_id,allocated_count) values(brand,brand,3);
  insert into public.magnet(id,customer_id,magnet_config_id,magnet_config_cta_id,sn)
    values(matching_card,brand,brand,brand,'DTC-QA-SEGMENT-MATCH'),
      (other_member,brand,brand,brand,'DTC-QA-SEGMENT-OTHER'),
      (anonymous_card,brand,brand,brand,'DTC-QA-SEGMENT-GUEST');
  insert into public.hommio_card(customer_id,sn,box_id,magnet_id)
    select brand,m.sn,box_id,m.id from public.magnet m where m.customer_id=brand;
  insert into public.fc_user_identity(fc_user_id,customer_id,magnet_id,email)
    values('dtc-segment-qa-match',brand,matching_card,'segment-qa-match@example.test'),
      ('dtc-segment-qa-other',brand,other_member,'segment-qa-other@example.test');
  insert into public.klaviyo_segment(customer_id,segment_id,name,is_active,is_processing)
    values(brand,'qa-segment-vip','QA VIP',true,false),
      (brand,'qa-segment-other','QA other audience',true,false),
      (brand,'qa-segment-default','QA default audience',true,false);
  insert into public.klaviyo_profile_segment(fc_user_id,customer_id,segment_id)
    values('dtc-segment-qa-match',brand,'qa-segment-vip'),('dtc-segment-qa-other',brand,'qa-segment-other');
  insert into public.fc_segment_coupon_config(customer_id,segment_id,discount_type,min_discount_ratio,max_discount_ratio,is_active,is_default)
    values(brand,'qa-segment-other','percentage',0,0.30,true,false),
      (brand,'qa-segment-default','percentage',0,0.30,true,true);
  insert into public.fc_coupon_campaign(campaign_id,customer_id,name,campaign_key,discount_type,value,shopify_discount_node_id,status)
    values(restricted,brand,'QA bound segment discount','qa-bound','percentage',15,'gid://shopify/DiscountCodeNode/953824011','active'),
      (generic,brand,'QA generic discount','qa-generic','percentage',10,'gid://shopify/DiscountCodeNode/953824012','active'),
      (default_offer,brand,'QA explicit default discount','qa-default','percentage',5,'gid://shopify/DiscountCodeNode/953824013','active');
  insert into public.fc_coupon_code(coupon_code_id,customer_id,campaign_id,code,status,usage_mode)
    values(restricted_code,brand,restricted,'DTC-QA-SEG-RESTRICTED','available','unique'),
      (gen_random_uuid(),brand,generic,'DTC-QA-SEG-GENERIC','available','unique');
  insert into public.fc_coupon_campaign_segments(customer_id,campaign_id,klaviyo_segment_id,status)
    values(brand,restricted,'qa-segment-vip','active');

  result:=public.fc_list_available_coupon_campaigns(matching_card);
  assert result->'campaigns' @> jsonb_build_array(jsonb_build_object('campaignId',restricted::text)),
    'matched DTC card should see the explicitly bound coupon';
  result:=public.fc_list_available_coupon_campaigns(other_member);
  assert not (result->'campaigns' @> jsonb_build_array(jsonb_build_object('campaignId',restricted::text))),
    'a different DTC segment must not get the VIP coupon through its ratio';
  assert result->'campaigns' @> jsonb_build_array(jsonb_build_object('campaignId',generic::text)),
    'the range fallback continues to offer unbound coupons';
  result:=public.fc_list_available_coupon_campaigns(anonymous_card);
  assert not (result->'campaigns' @> jsonb_build_array(jsonb_build_object('campaignId',restricted::text))),
    'the DTC default ratio must not offer a coupon explicitly bound to VIP';
  assert result->'campaigns' @> jsonb_build_array(jsonb_build_object('campaignId',generic::text)),
    'a guest keeps the default range fallback for an unbound coupon';

  insert into public.fc_coupon_code(customer_id,campaign_id,code,status,usage_mode)
    values(brand,default_offer,'DTC-QA-SEG-DEFAULT','available','unique');
  insert into public.fc_coupon_campaign_segments(customer_id,campaign_id,klaviyo_segment_id,status)
    values(brand,default_offer,'qa-segment-default','active');
  result:=public.fc_list_available_coupon_campaigns(anonymous_card);
  assert result->'campaigns' @> jsonb_build_array(jsonb_build_object('campaignId',default_offer::text)),
    'a coupon explicitly linked to the default segment is still offered';

  begin
    perform public.fc_issue_realtime_single_coupons(other_member,array[restricted::text]);
    raise exception 'DTC segment-specific issuance to non-member must fail';
  exception when sqlstate 'PFC01' then
    assert sqlerrm like '%not in the available campaign list%', 'expected segment eligibility rejection';
  end;
  assert (select status from public.fc_coupon_code where coupon_code_id=restricted_code)='available',
    'ineligible request did not consume inventory';

  result:=public.fc_issue_realtime_single_coupons(matching_card,array[restricted::text]);
  assert jsonb_array_length(result->'coupons')=1,'matched DTC card receives exactly one coupon';
  assert (select status from public.fc_coupon_code where coupon_code_id=restricted_code)='assigned',
    'eligible issuance consumes the code';
  begin
    perform public.fc_issue_realtime_single_coupons(matching_card,array[restricted::text]);
    raise exception 'DTC segment-specific issuance must prevent duplicate allocation';
  exception when sqlstate 'PFC01' then
    assert sqlerrm like '%already been claimed%', 'expected duplicate claim rejection';
  end;
  assert (select count(*) from public.fc_coupon_assignment where customer_id=brand and campaign_id=restricted)=1,
    'only one assignment exists for the coupon';
end
$dtc_segment_coupon$;
rollback;
