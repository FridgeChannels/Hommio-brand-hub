\set ON_ERROR_STOP on
begin;
do $$
declare a jsonb;b jsonb;op uuid:=gen_random_uuid();visit uuid;rid uuid:=gen_random_uuid();link uuid;row sim.timeline;
begin
 a:=public.sim_visit_open('qa','SIM-HOME-0001','移动-1','2026-03-15 08:30:00-04',rid);
 if a is null or a<>public.sim_visit_open('qa','SIM-HOME-0001','移动-1','2026-03-15 08:30:00-04',rid) then raise exception 'visit idempotence';end if;
 b:=public.sim_visit_open('qa','SIM-HOME-0001','mobile-B','2026-03-16 08:30:00-04',gen_random_uuid());
 if b->>'visit'=a->>'visit' then raise exception 'device collision';end if;
 update sim.visit set received_at=received_at-interval '1 minute' where id=(a->>'visit')::uuid;
 visit:=public.sim_action_start('qa','SIM-HOME-0001',(a->>'token')::uuid,op,'events','recommendation_click',12000,op);
 link:=public.sim_action_start('qa','SIM-HOME-0001',(a->>'token')::uuid,op,'events','recommendation_click',13000,op);
 if visit is null or link<>visit or public.sim_action_start('qa','SIM-HOME-0002',(a->>'token')::uuid,op,'events','recommendation_click',12000,op) is not null then raise exception 'visit scope';end if;
 perform public.sim_action_finish(visit,op,'events',200,null,null);
 select * into strict row from public.sim_report('qa','2026-03-15',0);
 if row.attempts<>2 or row.simulated_at<>'2026-03-15 12:30:12+00' or row.verified_source is not null then raise exception 'time or proof';end if;
 perform public.sim_action_claim('qa','SIM-HOME-0001',(a->>'token')::uuid,op,'events','recommendation_click',12500,op,repeat('a',64),now());
 begin
  perform public.sim_action_claim('qa','SIM-HOME-0001',(a->>'token')::uuid,op,'events','recommendation_click',12500,op,repeat('b',64),now());
  raise exception 'Payload conflict accepted';
 exception when invalid_parameter_value then null;end;
 begin
  perform public.sim_action_claim('qa','SIM-HOME-0001',(b->>'token')::uuid,op,'events','recommendation_click',0,op,repeat('a',64),now());
  raise exception 'Reattributed original event';
 exception when invalid_parameter_value then null;end;
end $$;
rollback;
