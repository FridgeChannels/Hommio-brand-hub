-- Run after the B02 fixture, inside the local rollback transaction.
do $$
declare
 v uuid:=gen_random_uuid(); item uuid:=gen_random_uuid();
 h jsonb:=jsonb_build_object('visit',v,'surface','home');
 p jsonb:=jsonb_build_object('visit',v,'surface','product','ref',item);
 invalid jsonb;
begin
 perform sim_access.validate_observation('product_loaded',h||jsonb_build_object('ref',item,'placement','product_list','packSize',6,'price','$14.99'));
 perform sim_access.validate_observation('product_offer',p||'{"variant":"123","amount":"14.99","currency":"USD","available":true,"notForSale":true}');
 perform sim_access.validate_observation('product_details_visible',p||'{"durationMs":2045}');
 perform sim_access.validate_observation('product_issue',p||'{"reason":"script_error"}');
 perform sim_access.validate_observation('quikr_result_click',p||jsonb_build_object('surface','quikr','turn',v));
 for invalid in select * from jsonb_array_elements('[{"reason":"raw stack"},{"reason":"timeout","email":"private"},{"reason":"timeout","ref":null},{"reason":"timeout","surface":"home"}]') loop
   begin
    perform sim_access.validate_observation('product_issue',p||invalid);
    raise exception 'unexpected acceptance %',invalid;
   exception when invalid_parameter_value then null; end;
 end loop;
end $$;
