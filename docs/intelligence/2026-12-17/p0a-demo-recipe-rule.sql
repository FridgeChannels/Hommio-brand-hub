-- Read-only diagnostic. This local stack lacks the global action definition
-- required by the per-brand rule. The attempted fixture insert rolled back.
BEGIN READ ONLY;
SELECT EXISTS(SELECT FROM public.hommio_action_def WHERE key='complete_recipe') AS has_global_definition,
       EXISTS(SELECT FROM public.hommio_brand_action WHERE customer_id=9017 AND action_key='complete_recipe' AND enabled AND earning_points_published_at IS NOT NULL) AS demo_published;
ROLLBACK;
