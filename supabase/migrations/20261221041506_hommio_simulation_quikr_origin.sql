create or replace function sim_access.record_action(p_sn text,p_token uuid,p_id uuid,p_ms bigint,p_name text,p_data jsonb,p_executed timestamptz)
returns jsonb language plpgsql set search_path='' as $$
declare v sim_access.visit; instant timestamptz; origin_id uuid; result jsonb; required_id text;
begin
 v:=sim_access.active_visit(p_sn,p_token);
 if v.id is null then return null;end if;
 if p_name like 'observation.%' then
  perform sim_access.validate_observation(substr(p_name,13),p_data);
  p_data:=p_data||jsonb_build_object('visit',v.id,'browser',v.device_id);
 elsif p_name not like 'events.%' and p_name<>'operation.recipe_attempt' then
  raise invalid_parameter_value;
 end if;
 -- Match the registered-card result check, scoped to this synthetic household and device.
 if p_name='events.quikr_open' and p_data ?| array['search_id','parent_search_id'] then
  if p_data ?& array['search_id','parent_search_id'] then raise invalid_parameter_value; end if;
  origin_id:=coalesce(p_data->>'search_id',p_data->>'parent_search_id')::uuid;
  select a.attributes into result from sim_access.visit source_visit
   join sim_access.action a on a.visit_id=source_visit.id
   where source_visit.customer_id=v.customer_id and source_visit.sn=v.sn
     and source_visit.device_id=v.device_id and source_visit.generation=v.generation
     and a.id=origin_id and a.name='events.quikr_search';
  required_id:=case when p_data ? 'parent_search_id' then 'shortcut:products' else p_data->>'candidate_id' end;
  if not coalesce(jsonb_typeof(result->'result_ids')='array' and (result->'result_ids') ? required_id,false) then
    raise invalid_parameter_value using message='Choose a result from this card search';
  end if;
  if p_data ? 'search_id' and jsonb_typeof(result->'query')='string' then
    p_data:=p_data||jsonb_build_object('query',result->>'query');
  end if;
 end if;
 instant:=public.hommio_sim_observe(p_sn,p_token,p_id,p_ms,p_name,p_data,p_executed);
 if instant is null then return null;end if;
 return jsonb_build_object('eventId',p_id,'recorded',true,'enabled',true,'simulated_at',instant);
end $$;
