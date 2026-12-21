-- Run inside a transaction on the local schema fixture with its registered cards.
do $$
declare card public.hommio_card; request_id uuid:=gen_random_uuid(); visit jsonb; action_id uuid:=gen_random_uuid();
  at_time timestamptz:='2026-03-15T08:30:00-04:00';
begin
 select * into strict card from public.hommio_card limit 1;
 update sim_access.control set enabled=false;
 if public.hommio_sim_enter(card.sn,'mobile-a',at_time,request_id) is not null then raise exception 'closed'; end if;
 update sim_access.control set enabled=true;
 visit:=public.hommio_sim_enter(card.sn,'mobile-a',at_time,request_id);
 if visit is null or public.hommio_sim_enter(card.sn,'mobile-a',at_time,request_id) is distinct from visit then raise exception 'visit replay'; end if;
 if public.hommio_sim_enter(card.sn,'mobile-b',at_time,gen_random_uuid()) = visit then raise exception 'device'; end if;
 if public.hommio_sim_enter('NO-SUCH-CARD','mobile-a',at_time,gen_random_uuid()) is not null then raise exception 'unknown'; end if;
 if public.hommio_sim_observe(card.sn,(visit->>'token')::uuid,action_id,0,'banner_click','{}') is distinct from at_time then raise exception 'action clock'; end if;
 perform public.hommio_sim_observe(card.sn,(visit->>'token')::uuid,action_id,0,'banner_click','{}');
 if (select count(*) from sim_access.action where id=action_id)<>1 then raise exception 'action replay'; end if;
 update sim_access.control set enabled=false;
 if public.hommio_sim_observe(card.sn,(visit->>'token')::uuid,gen_random_uuid(),0,'click','{}') is not null then raise exception 'old tab still active'; end if;
 update sim_access.control set enabled=true;
 if public.hommio_sim_observe(card.sn,(visit->>'token')::uuid,gen_random_uuid(),0,'click','{}') is not null then raise exception 'stale tab after re-enable'; end if;
end $$;
do $$
declare card public.hommio_card; token_a uuid; token_b uuid; op uuid:=gen_random_uuid(); item uuid:=gen_random_uuid();
 edit jsonb:=jsonb_build_object('action','batch','expected','{}'::jsonb,'changes',jsonb_build_array(jsonb_build_object('id',item,'action','add','label','sim test')));
 old_count bigint; result jsonb;
begin
 select * into strict card from public.hommio_card limit 1;
 select count(*) into old_count from public.hommio_list_item where sn=card.sn;
 token_a:=(public.hommio_sim_enter(card.sn,'mobile-a',now(),gen_random_uuid())->>'token')::uuid;
 token_b:=(public.hommio_sim_enter(card.sn,'mobile-b',now(),gen_random_uuid())->>'token')::uuid;
 perform public.hommio_sim_shopping(card.sn,token_a,op,0,edit);
 perform public.hommio_sim_shopping(card.sn,token_a,op,0,edit);
 result:=public.hommio_sim_shopping(card.sn,token_b,null,0,null);
 if jsonb_array_length(result->'items') is distinct from 1 or result#>>'{items,0,label}' is distinct from 'sim test' then raise exception 'shared list readback';end if;
 if (select count(*) from public.hommio_list_item where sn=card.sn)<>old_count then raise exception 'live list changed';end if;
 if has_function_privilege('anon','public.hommio_sim_enter(text,text,timestamptz,uuid)','execute') then raise exception 'browser role can call RPC';end if;
end $$;
