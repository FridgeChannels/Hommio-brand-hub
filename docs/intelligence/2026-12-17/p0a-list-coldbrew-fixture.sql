-- Dedicated display fixture. It writes no consumer actions and touches no existing recipe.
begin;
do $$
declare fixture uuid:='90170000-0000-4000-8000-000000000071';
begin
 if not exists(select from hi.scope where customer_id=9017 and channel='dtc' and store_ref='hommio-p0a-demo.myshopify.com') then
  raise exception 'isolated demo store required'; end if;
 if exists(select from public.hommio_recipe where id=fixture) then
  if not exists(select from public.hommio_recipe r join public.hommio_recipe_channel rc on rc.recipe_id=r.id
    join public.hommio_recipe_ingredient i on i.recipe_id=r.id where r.id=fixture and r.customer_id=9017 and r.title='Demo cold brew'
    and rc.customer_id=9017 and rc.channel='dtc' and rc.enabled and i.name='Cold Brew') then raise exception 'existing fixture mismatch'; end if;
  return;
 end if;
 insert into public.hommio_recipe(id,customer_id,owner,title,body) values(fixture,9017,'brand','Demo cold brew','Serve over ice.');
 insert into public.hommio_recipe_channel(customer_id,channel,recipe_id,enabled) values(9017,'dtc',fixture,true);
 insert into public.hommio_recipe_ingredient(recipe_id,name,position) values(fixture,'Cold Brew',1);
end $$;
commit;
