-- This fixture comparison covers only the two named engineering cards.
begin read only;
with cards as (select sn,public.hommio_demo_recipe_list_report(9017,'dtc',sn) report from
 (values('DEMO-P0A-INGREDIENT'),('DEMO-P0A-INGREDIENT-V2')) v(sn)), matched as (
 select c.sn,x->>'ingredientName' ingredient,x->'currentPending' pending from cards c cross join lateral jsonb_array_elements(c.report->'items') x
 where x->>'recipeId'='90170000-0000-4000-8000-000000000021' and x->>'ingredientId' is not null
)
select jsonb_pretty(jsonb_build_object('at',statement_timestamp(),'cardsCompared',2,'ingredients',(select jsonb_agg(to_jsonb(s) order by ingredient) from
 (select ingredient,count(distinct sn) ever_added,count(distinct sn) filter(where pending='true') pending_cards,
 count(distinct sn) filter(where pending='false' and not exists(select from matched m2 where m2.sn=m.sn and m2.ingredient=m.ingredient and (m2.pending='true' or m2.pending='null'))) recorded_closed_cards
 from matched m group by ingredient)s)));
rollback;
