-- This configuration is visible only in this transaction. No trial card sees the temporary rule.
begin;
do $$ declare card_sn constant text:='DEMO-P0A-RECIPE'; recipe constant uuid:='90170000-0000-4000-8000-000000000021';
 offer jsonb; paid jsonb; again jsonb; visit uuid:=gen_random_uuid(); opened jsonb; qualified jsonb;
begin
 if public.hommio_record_recipe_read(card_sn,recipe,null) is not null then raise exception 'unexpected enabled baseline';end if;
 insert into public.hommio_action_def(key,label) values('complete_recipe','Content Completion') on conflict do nothing;
 insert into public.hommio_brand_action(customer_id,action_key,enabled,points,max_completions_per_day,earning_points_published_at)
 values(9017,'complete_recipe',true,3,1,clock_timestamp());
 offer:=public.hommio_record_recipe_read(card_sn,recipe,null);
 if offer->>'attempt' is null then raise exception 'missing reward attempt';end if;
 opened:=public.hommio_demo_recipe_observe(card_sn,recipe,visit,null);
 perform pg_sleep(5.05);
 qualified:=public.hommio_demo_recipe_observe(card_sn,recipe,visit,(opened->>'eventId')::uuid);
 paid:=public.hommio_record_recipe_read(card_sn,recipe,(offer->>'attempt')::uuid);
 again:=public.hommio_record_recipe_read(card_sn,recipe,null);
 if qualified->>'eventId' is null or paid->>'completed' is distinct from 'true' or again is not null then raise exception 'reward/read mismatch % % %',qualified,paid,again;end if;
 if (select count(*) from public.hommio_event where sn=card_sn and name='complete_recipe' and properties->>'earning_subject'=recipe::text)<>1
 or (select coalesce(sum(points),0) from public.hommio_point_ledger where sn=card_sn and action_key='complete_recipe')<>3 then raise exception 'points/event mismatch';end if;
 raise notice 'Five-second read %, one distinct reward event, 3 points, second reward refused',qualified->>'eventId';
end $$;
rollback;
