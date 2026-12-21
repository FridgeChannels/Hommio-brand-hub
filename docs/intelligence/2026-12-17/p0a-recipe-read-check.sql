begin;
do $$
declare sn constant text:='DEMO-P0A-RECIPE'; recipe constant uuid:='90170000-0000-4000-8000-000000000021'; visit uuid:=gen_random_uuid();
 opened jsonb; qualified jsonb; ticket uuid;
begin
 opened:=public.hommio_demo_recipe_observe(sn,recipe,visit,null);
 ticket:=(opened->>'eventId')::uuid;
 if exists(select from hi.receipt r where r.origin_action_ref=ticket::text and r.id=ticket) then raise exception 'event and receipt identities conflated';end if;
 if ticket is null then raise exception 'missing verified start';end if;
 if public.hommio_demo_recipe_observe(sn,recipe,visit,null) is distinct from opened then raise exception 'start replay';end if;
 if public.hommio_demo_recipe_observe(sn,recipe,visit,ticket) is not null then raise exception 'early qualification';end if;
 if public.hommio_demo_recipe_observe(sn,recipe,visit,gen_random_uuid()) is not null then raise exception 'incorrect ticket';end if;
 perform pg_sleep(5.05);
 qualified:=public.hommio_demo_recipe_observe(sn,recipe,visit,ticket);
 if qualified->>'eventId' is null or qualified=opened then raise exception 'qualification missing';end if;
 if public.hommio_demo_recipe_observe(sn,recipe,visit,ticket) is distinct from qualified then raise exception 'duplicate completion';end if;
 if (select count(*) from public.hommio_event e where e.sn='DEMO-P0A-RECIPE' and properties->>'view_id'=visit::text)<>2 then raise exception 'changed event count';end if;
end $$;
rollback;
