-- Exercise the independent, subject-wide cutoff even while the stored grant still says allow.
begin;
insert into hi.tombstone(customer_id,channel,scope_id,target_digest,purpose,epoch,cut_at,hold_until,reason,request_ref)
select customer_id,channel,scope_id,extensions.digest(id::text,'sha256'),'analysis',epoch,clock_timestamp(),clock_timestamp()+interval '30 days','local purpose boundary',gen_random_uuid()
from hi.subject where customer_id=9017 and channel='dtc' and sn='DEMO-P0A-INGREDIENT-V2' and kind='card';
do $$ declare sn_ref constant text:='DEMO-P0A-INGREDIENT-V2'; session_ref text:=encode(extensions.gen_random_bytes(32),'hex'); op uuid:=gen_random_uuid(); item uuid:=gen_random_uuid(); snapshot jsonb; outcome jsonb;
begin
 perform public.hommio_manual_list_submit(9017,sn_ref,session_ref,'open',null,null,null);
 select coalesce(jsonb_object_agg(id,revision),'{}') into snapshot from public.hommio_list_item where (customer_id,sn)=(9017,sn_ref);
 outcome:=public.hommio_manual_list_submit(9017,sn_ref,session_ref,'batch',op,null,jsonb_build_object('expected',snapshot,'changes',jsonb_build_array(jsonb_build_object('id',item,'action','add','label','Oats','kitchen','{"manual":"","sources":[]}'::jsonb))));
 if outcome->>'state' is distinct from 'applied' or outcome->'captured' is distinct from 'false'::jsonb or exists(select from hi.list_delta where customer_id=9017 and batch_id=op) then raise exception 'Subject cutoff left analytics active or stopped service: %',outcome;end if;
 if public.hommio_demo_recipe_list_report(9017,'dtc',sn_ref)->>'coverage' is distinct from 'unknown' then raise exception 'history after subject cutoff';end if;
end $$;
rollback;
