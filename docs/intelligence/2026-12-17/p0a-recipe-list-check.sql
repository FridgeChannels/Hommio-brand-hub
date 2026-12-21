begin;
do $$ declare result jsonb;
begin
 result:=public.hommio_demo_recipe_list_report(9017,'dtc','DEMO-P0A-INGREDIENT');
 if result->>'subject' is distinct from 'card' then raise exception 'missing card report';end if;
 if public.hommio_demo_recipe_list_report(1,'dtc','DEMO-P0A-INGREDIENT') is not null then raise exception 'cross-brand visibility';end if;
 if has_function_privilege('anon','public.hommio_demo_recipe_list_report(bigint,text,text)','execute') or
 has_function_privilege('authenticated','public.hommio_demo_recipe_list_report(bigint,text,text)','execute') then raise exception 'report exposed';end if;
end $$;
rollback;
