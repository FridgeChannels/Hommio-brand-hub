-- One transaction, restricted to the designated preview account. Replaying
-- never updates existing operator edits or creates another order/box/card.
do $$
declare
  tenant bigint;
  lane text;
  prefix text;
  card_count integer;
  purchase_id bigint;
  carton_id uuid;
  survey_id_value uuid;
  campaign_id_value uuid;
  box_number integer;
  first_product text;
  is_dtc boolean;
  campaign_title text;
  survey_title text;
begin
  select id into strict tenant from public.customer where id=21 and email='preview-test@fc.dev';
  perform pg_advisory_xact_lock(212602,tenant::integer);

  insert into public.hommio_product
    (customer_id,channel,external_id,title,tags,url,handle,product_type,vendor,status,price,brand,product_types,classifications)
  select tenant,channel,sku,title,array[flavor,'蛋白棒'], 'https://trailform.example/catalog/'||lower(sku),
    case when channel='dtc' then lower(sku) end, '蛋白棒', 'Trailform', 'active', price, 'Trailform',
    array['Snack bars'], array['Protein bars']
  from (values
    ('dtc','TFPB-D01','海盐黑巧蛋白棒 · 6 支装','海盐黑巧','18.00'),
    ('dtc','TFPB-D02','莓果酸奶蛋白棒 · 6 支装','莓果酸奶','18.00'),
    ('dtc','TFPB-D03','花生燕麦蛋白棒 · 6 支装','花生燕麦','16.50'),
    ('amazon','TFPB-A01','可可榛果蛋白棒 · 12 支装','可可榛果','32.00'),
    ('amazon','TFPB-A02','香草杏仁蛋白棒 · 12 支装','香草杏仁','32.00'),
    ('amazon','TFPB-A03','三种口味蛋白棒 · 12 支装','混合口味','34.00')
  ) p(channel,sku,title,flavor,price)
  on conflict (customer_id,channel,external_id) do nothing;

  foreach lane in array array['dtc','amazon'] loop
    is_dtc := lane='dtc';
    prefix := 'TFPB-'||upper(lane);
    card_count := case when is_dtc then 24 else 12 end;
    first_product := case when is_dtc then 'TFPB-D01' else 'TFPB-A01' end;
    select id into purchase_id from public."order" where customer_id=tenant and order_no=prefix||'-001';
    if purchase_id is null then
      insert into public."order" (customer_id,order_no,quantity,amount,total_amount,currency,unit_price_cents,remark)
      values (tenant,prefix||'-001',card_count,card_count*1.50,card_count*1.50,'USD',150,'Trailform 蛋白棒体验卡 · 预览账号订单')
      returning id into purchase_id;
      insert into public.order_item (order_id,item_name,item_type,unit_price,quantity,subtotal)
      values (purchase_id,'Trailform 蛋白棒包装随附磁卡','magnet',1.50,card_count,card_count*1.50);
      insert into public.hommio_order_channel (order_id,customer_id,channel) values (purchase_id,tenant,lane);
    end if;

    for box_number in 1..card_count/12 loop
      insert into public.hommio_box (customer_id,order_id,box_code,capacity)
      values (tenant,purchase_id,prefix||'-B0'||box_number,12)
      on conflict (customer_id,box_code) do nothing;
      select id into strict carton_id from public.hommio_box
        where customer_id=tenant and order_id=purchase_id and box_code=prefix||'-B0'||box_number;
      insert into public.hommio_card (customer_id,box_id,sn)
      select tenant,carton_id,prefix||'-'||lpad(((box_number-1)*12+n)::text,4,'0') from generate_series(1,12) n
      on conflict (customer_id,sn) do nothing;
    end loop;

    campaign_title := case when is_dtc then 'Trailform · 训练后补给' else 'Trailform · 组合装上新' end;
    campaign_id_value := case when is_dtc then '35bfac21-a13b-45a4-9f15-791a08000001'::uuid else '35bfac21-a13b-45a4-9f15-791a08000002'::uuid end;
    if not exists (select from public.hommio_campaign where id=campaign_id_value and customer_id=tenant and channel=lane) then
      insert into public.hommio_campaign (id,customer_id,channel,name,starts_at,ends_at,status)
      values (campaign_id_value,tenant,lane,campaign_title,'2026-12-07T00:00:00Z','2026-12-31T23:59:59Z','draft');
      insert into public.hommio_audience_rule (customer_id,owner_type,owner_id,kind,box_id)
      select tenant,'campaign',campaign_id_value,'batch',id from public.hommio_box where order_id=purchase_id and customer_id=tenant;
      insert into public.hommio_content_block (customer_id,owner_type,owner_id,block_type,payload,sort) values
        (tenant,'campaign',campaign_id_value,'hero',jsonb_build_object('title',campaign_title),0),
        (tenant,'campaign',campaign_id_value,'recommended_products',jsonb_build_object('products',
           array[(select title from public.hommio_product where customer_id=tenant and channel=lane and external_id=first_product)]),1),
        (tenant,'campaign',campaign_id_value,'offer',jsonb_build_object('kind','coupon','id',prefix||'-WELCOME'),2);
    end if;

    insert into public.hommio_coupon (customer_id,channel,source,external_id,title,status,enabled,claim_limit,starts_at,ends_at)
    values (tenant,lane,case when is_dtc then 'shopify' else 'amazon' end,prefix||'-WELCOME',
      case when is_dtc then '首盒蛋白棒尝鲜券' else '组合装尝鲜券' end,'draft',
      case when is_dtc then false end,case when is_dtc then 24 end,'2026-12-07T00:00:00Z','2026-12-31T23:59:59Z')
    on conflict (customer_id,source,external_id) do nothing;

    survey_title := case when is_dtc then 'Trailform · 训练零食偏好' else 'Trailform · 组合装口味投票' end;
    survey_id_value := case when is_dtc then 'ff9320a9-5e5c-4efd-8405-991a08000001'::uuid else 'ff9320a9-5e5c-4efd-8405-991a08000002'::uuid end;
    if not exists (select from public.hommio_survey where id=survey_id_value and customer_id=tenant and channel=lane) then
      insert into public.hommio_survey (id,customer_id,channel,title,repeat_days,starts_at,ends_at)
      values (survey_id_value,tenant,lane,survey_title,0,'2026-12-07T00:00:00Z','2026-12-31T23:59:59Z');
      insert into public.hommio_survey_question (survey_id,prompt,required,position,options) values
      (survey_id_value,case when is_dtc then '你通常在什么时候吃蛋白棒？' else '你最想在组合装里加哪一种口味？' end,true,0,
        case when is_dtc then array['训练前','训练后','通勤途中'] else array['可可榛果','香草杏仁','莓果酸奶'] end),
      (survey_id_value,'你更喜欢哪种口感？',true,1,array['柔软','酥脆','有嚼劲']);
    end if;
  end loop;
end $$;
