\set ON_ERROR_STOP on
begin;
do $$
declare evidence jsonb;
begin
 evidence:=public.hommio_commerce_evidence_by_sn(9017,'dtc','DEMO-P0A-COMMERCE');
 if evidence->>'coverage' is distinct from 'observed' or (evidence#>>'{counts,product_impression}')::int < 6
  or not(evidence->'counts' ?& array['cart_add','cart_remove','recommendation_click'])
  or evidence->>'subjectKind' is distinct from 'card' then raise exception 'missing observed commerce'; end if;
 if public.hommio_commerce_evidence_by_sn(9017,'dtc','DEMO-P0A-QA')->>'coverage' is distinct from 'unknown'
  or public.hommio_commerce_evidence_by_sn(1,'dtc','DEMO-P0A-COMMERCE') is not null
  or public.hommio_commerce_evidence_by_sn(9017,'fc','DEMO-P0A-COMMERCE') is not null then raise exception 'scope leak or false zero'; end if;
 if has_function_privilege('anon','public.hommio_commerce_evidence_by_sn(bigint,text,text)','execute')
 or has_function_privilege('authenticated','public.hommio_commerce_evidence_by_sn(bigint,text,text)','execute')
 then raise exception 'direct access allowed';end if;
 raise notice 'PASS observed, missing basis unknown, other brand or channel unavailable, no direct browser role';
end $$;
rollback;
