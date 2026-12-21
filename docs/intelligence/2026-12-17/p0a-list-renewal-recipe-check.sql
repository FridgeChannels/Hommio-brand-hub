-- Retained dedicated card from the failed browser run. A complete checkpoint
-- was taken after the recipe batch. The food is still on this card's list.
begin;
do $$ declare n int;
begin
 select count(*) into n from jsonb_array_elements(public.hommio_demo_recipe_list_report(9017,'dtc','DEMO-P0A-PURPOSE-MXU0PB0W')->'items') x
 join public.hommio_list_item i on i.id=(x->>'itemId')::uuid and i.customer_id=9017 and i.sn='DEMO-P0A-PURPOSE-MXU0PB0W'
 where x->'currentPending'=to_jsonb(not i.purchased);
 if n<>2 then raise exception 'Checkpoint hid recipe batch proof: % of 2 items verified',n;end if;
end $$;
rollback;
