-- Keep the installed reward/session logic and the existing ON CONFLICT idempotency.
-- Only enrich new recommendation clicks, in the original INSERT transaction.
do $migration$
declare
  original text := pg_get_functiondef('public.hommio_toki_card_action(text,text,text,text,jsonb)'::regprocedure);
  old_expr text := $old$jsonb_build_object('product_id',p_data->'product_id','toki_shopper',shopper)$old$;
  new_expr text := $new$jsonb_build_object('product_id',p_data->'product_id','toki_shopper',shopper,
          'quick_click',case when p_data->>'name'='recommendation_click' and jsonb_typeof(p_data->'quick_click')='boolean'
                             then p_data->'quick_click' end)$new$;
begin
  if strpos(original,new_expr)>0 then return; end if;
  if array_length(string_to_array(original,old_expr),1) is distinct from 2 then
    raise exception 'Unexpected Toki event writer. Review the installed definition before migrating.';
  end if;
  execute replace(original,old_expr,new_expr);
end
$migration$;
