-- Keep the installed refresh function's locking, mode selection and assignment
-- protections. Only shared codes use the discount-wide exhaustion check.
do $migration$
declare
  definition text := pg_get_functiondef('public.hommio_refresh_shopify_coupons(bigint,jsonb)'::regprocedure);
  prior text := 'v_exhausted or (not v_shared and r."asyncUsageCount">0) as spent';
  corrected text := 'case when v_shared then v_exhausted else r."asyncUsageCount">0 end as spent';
begin
  if array_length(string_to_array(definition, prior), 1) is distinct from 2 then
    raise exception 'Unexpected Shopify coupon refresh definition';
  end if;
  execute replace(definition, prior, corrected);
end
$migration$;
