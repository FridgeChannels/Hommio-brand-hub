-- Keep this predicate in sync with hommio_p0a_observe (P0-A). No change to grants or history.
create or replace function sim_access.validate_observation(event_name text,props jsonb) returns void
language plpgsql immutable set search_path='' as $$
begin
 if event_name is null
 or event_name not in ('product_visible_time','product_loaded','product_offer','product_details_open','product_details_close','product_details_visible','product_issue','surface_scroll','surface_exit','quikr_result_click',
 'coupon_list_open','coupon_visible','product_rail_scroll','surface_open','banner_click','banner_visible','product_detail','variant_select','survey_start','survey_exit','coupon_copy','coupon_open',
 'recipe_read_start','recipe_read_qualified','survey_submitted','coupon_claim_acknowledged','bookmark_save','bookmark_remove','recipe_servings','community_post_open','list_edit','quikr_input','quikr_reply','product_impression','recommendation_click','purchase_cta_click','cart_add','cart_quantity_change','cart_remove','checkout_started')
 or jsonb_typeof(props) is distinct from 'object' or props-array['surface','ref','visit','variant','placement','quantity','turn','branch','intent','campaign','operation','handler','intentDetail','browser','cartSession','recipe','servings','price','packSize','amount','currency','available','notForSale','reason','durationMs','inputMode','resultCount','answerState','viewId']<>'{}'
 or coalesce(props->>'surface','') not in ('home','shopping','quikr','community','coupons','store','recipe','survey','cart','product')
 or coalesce(props->>'visit','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
 or (props ? 'browser' and coalesce(props->>'browser','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
 or (props ? 'cartSession' and (event_name not in ('cart_add','cart_quantity_change','cart_remove','checkout_started') or coalesce(props->>'cartSession','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'))
 or (event_name in ('coupon_list_open','coupon_visible') and props->>'surface' is distinct from 'coupons')
 or (event_name='coupon_visible' and not props ? 'ref')
 or (event_name='product_rail_scroll' and (props->>'surface' is distinct from 'home' or props->>'placement' is distinct from 'product_list'))
 or (props ?| array['recipe','servings'] and (event_name<>'list_edit' or coalesce(props->>'recipe','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or coalesce(props->>'servings','') !~ '^[1-9][0-9]{0,4}$'))
 or (props ? 'turn' and coalesce(props->>'turn','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
 or (props ? 'campaign' and coalesce(props->>'campaign','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
 or (props ? 'ref' and coalesce(props->>'ref','') !~* '^([0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}|[0-9]{1,20})$')
 or (props ? 'variant' and coalesce(props->>'variant','') !~ '^[0-9]{1,20}$')
 or (props ? 'quantity' and coalesce(props->>'quantity','') !~ '^[0-9]{1,7}$')
 or (props ? 'operation' and (event_name<>'list_edit' or coalesce(props->>'operation','') not in ('add','edit','remove','batch')))
 or (props ? 'handler' and (event_name not in ('quikr_input','quikr_reply') or coalesce(props->>'handler','') not in ('product_context','hommio_guide')))
 or (props ? 'intentDetail' and (event_name not in ('quikr_input','quikr_reply') or coalesce(props->>'intentDetail','') not in ('back','home','shopping','purchased','recipes','community','saved','history','earn','points','wallet','offers','connect','account','tasks','surveys','campaigns','website','products','savedProducts','preferences','directory','task','recipe','item','post','survey','campaign','product','coupon','comment','platform','search','choice','expiring','ingredients','listAdd','listCheck','listRemove','saveProduct','savePost','productOffers','productReviews','productRecipes','productAlternatives','subscription','tracking','support','capabilities','recommendProducts','guide','clarify','none','fallback','coupons','ambiguous')))
 or (props ? 'intent' and coalesce(props->>'intent','') not in ('products','coupons','subscription','tracking','support','ambiguous'))
 or (props ? 'branch' and coalesce(props->>'branch','') not in ('language_gate','language_notice','intent_pending','client_shortcut','client_clarify','server_search','server_answer','catalog','empty_catalog','offer_destination','destination_unavailable','clarify','cancelled','request_failed','timed_out','open_coupons','explicit_button'))
 or (props ?| array['price','packSize'] and event_name<>'product_loaded')
 or (props ? 'price' and (jsonb_typeof(props->'price')<>'string' or coalesce(props->>'price','') !~ '^([$€£¥]|[A-Z]{3} ?)?[0-9]{1,9}([.,][0-9]{1,4})?$'))
 or (props ? 'packSize' and (jsonb_typeof(props->'packSize')<>'number' or coalesce(props->>'packSize','') !~ '^[1-9][0-9]{0,5}$'))
 or (event_name in ('product_loaded','product_visible_time') and (props->>'surface'<>'home' or not props ? 'ref' or not props ? 'placement'))
 or (event_name in ('product_details_open','product_details_close','product_details_visible','product_offer','product_issue')
     and (props->>'surface'<>'product' or not props ? 'ref'))
 or (props ?| array['available','amount','currency','notForSale'] and event_name<>'product_offer')
 or (event_name='product_offer' and (not props ? 'variant' or jsonb_typeof(props->'available') is distinct from 'boolean'
     or (props ? 'notForSale' and jsonb_typeof(props->'notForSale') is distinct from 'boolean')
     or (props ? 'amount')<>(props ? 'currency')
     or (props ? 'amount' and (coalesce(props->>'amount','') !~ '^[0-9]{1,9}([.][0-9]{1,6})?$' or coalesce(props->>'currency','') !~ '^[A-Z]{3}$'))))
 or ((props ? 'durationMs')<>(event_name in ('surface_exit','product_details_visible','product_visible_time')))
 or (props ? 'durationMs' and (jsonb_typeof(props->'durationMs')<>'number' or coalesce(props->>'durationMs','') !~ '^[0-9]{1,9}$'))
 or (event_name='product_visible_time' and coalesce(props->>'durationMs','') !~ '^[1-9][0-9]{3,8}$')
 or (props ? 'viewId' and (event_name not in ('product_loaded','product_visible_time','product_impression','banner_visible')
   or coalesce(props->>'viewId','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'))
 or ((props ? 'reason')<>(event_name in ('surface_exit','product_issue')))
 or (event_name='product_issue' and coalesce(props->>'reason','') not in ('script_error','timeout','missing_controls','overlap','catalog_error','selection_incomplete'))
 or (event_name='surface_exit' and coalesce(props->>'reason','') not in ('hidden','pagehide','route'))
 or (event_name='quikr_result_click' and (props->>'surface'<>'quikr' or not props ?& array['turn','ref']))
 or (props ? 'inputMode' and (event_name<>'quikr_input' or coalesce(props->>'inputMode','') not in ('voice','text','button')))
 or (props ? 'resultCount' and (event_name<>'quikr_reply' or jsonb_typeof(props->'resultCount')<>'number' or coalesce(props->>'resultCount','') !~ '^[0-9]{1,5}$'))
 or (props ? 'answerState' and (event_name<>'quikr_reply' or coalesce(props->>'answerState','') not in ('not_listed','partial','listed')))
 or (props ? 'placement' and coalesce(props->>'placement','') not in ('banner','product_list'))
 then raise invalid_parameter_value;end if;
end $$;
