begin;
do $$ declare r constant text:='90170000-0000-4000-8000-000000000021'; original jsonb; found_rows jsonb; card_sn constant text:='DEMO-P0A-INGREDIENT-V2';
begin
 original:=jsonb_build_array(jsonb_build_object('recipe',r,'slot','ingredient-vanilla','value',1.25,'unit','tsp','selectedServings',3,'amountKnown',true));
 found_rows:=hi.list_recipe_additions(9017,'dtc',null,original);
 if found_rows#>>'{0,value}' is distinct from '1.25' or found_rows#>>'{0,unit}' is distinct from 'tsp' or found_rows#>>'{0,selectedServings}' is distinct from '3' then raise exception 'quantity lost';end if;
 if hi.list_recipe_additions(9017,'dtc',original,jsonb_set(original,'{0,value}','2'))<>'[]' then raise exception 'quantity edit counted as addition';end if;
 if hi.list_recipe_additions(1,'dtc',null,original)<>'[]' then raise exception 'wrong brand recipe';end if;
 if hi.list_recipe_additions(9017,'dtc',null,original||original)<>'[]' then raise exception 'duplicate slot counted';end if;
 if hi.list_recipe_additions(9017,'dtc',null,jsonb_set(original,'{0,slot}','"ingredient-unlisted"'))#>>'{0,ingredientId}' is not null then raise exception 'unverified mapping';end if;
 -- A later legacy edit must not manufacture a current state from the old authorized source.
 update public.hommio_list_item set revision=revision+1 where customer_id=9017 and sn=card_sn and label='Rolled oats';
 if (select x->'currentPending' from jsonb_array_elements(public.hommio_demo_recipe_list_report(9017,'dtc',card_sn)->'items') x where x->>'ingredientName'='Rolled oats') is distinct from 'null'::jsonb then raise exception 'unverified latest state';end if;
end $$;
rollback;
begin;
update hi.permission p set revoked_at=clock_timestamp() from hi.subject s where
(s.customer_id,s.channel,s.scope_id,s.id)=(p.customer_id,p.channel,p.scope_id,p.subject_id) and s.sn='DEMO-P0A-INGREDIENT-V2' and p.policy_version='local-list-analysis-v1';
do $$ begin
 if public.hommio_demo_recipe_list_report(9017,'dtc','DEMO-P0A-INGREDIENT-V2')->>'coverage' is distinct from 'unknown' then raise exception 'revoked analytics visible';end if;
 if (select count(*) from public.hommio_list_item where (customer_id,sn)=(9017,'DEMO-P0A-INGREDIENT-V2'))<>1 then raise exception 'list contents changed';end if;
end $$;
rollback;
