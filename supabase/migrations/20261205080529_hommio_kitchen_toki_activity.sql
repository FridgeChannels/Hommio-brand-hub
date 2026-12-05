-- Record Toki activity within the same transaction as each added shopping-list item.
create or replace function public.hommio_edit_kitchen_batch(
  p_customer bigint, p_sn text, p_operation uuid, p_expected jsonb, p_changes jsonb,
  p_toki boolean, p_hash text, p_shopper text, p_tier text
) returns jsonb language plpgsql set search_path='' as $$
declare
  previous jsonb;
  payload jsonb := jsonb_build_object('expected', p_expected, 'changes', p_changes);
  current_versions jsonb;
  change jsonb;
  item_id uuid;
  item_operation uuid;
  mode text;
  awards jsonb := '[]'::jsonb;
begin
  perform 1 from public.hommio_card where customer_id=p_customer and sn=p_sn for update;
  if not found then raise exception 'unknown_card' using errcode='P0002'; end if;
  select request into previous from public.hommio_list_operation
    where customer_id=p_customer and sn=p_sn and operation_id=p_operation;
  if found then
    if previous<>payload then raise exception 'operation_conflict' using errcode='40001'; end if;
    return awards;
  end if;
  select coalesce(jsonb_object_agg(id, revision), '{}'::jsonb) into current_versions
    from public.hommio_list_item where customer_id=p_customer and sn=p_sn;
  if current_versions is distinct from p_expected then
    raise exception 'list_changed' using errcode='40001';
  end if;

  for change in select value from jsonb_array_elements(p_changes) loop
    item_id := (change->>'id')::uuid;
    item_operation := gen_random_uuid();
    mode := change->>'action';
    if mode='add' and p_toki then
      awards := awards || (public.hommio_toki_native_card_action(p_sn,p_hash,p_shopper,'shopping',
        jsonb_build_object('id',item_id,'operationId',item_operation,'label',change->>'label','memberTier',p_tier))->'awards');
    else
      perform public.hommio_edit_list(p_customer,p_sn,item_operation,item_id,mode,
        change->>'label',(change->>'purchased')::boolean,(change->>'revision')::integer);
    end if;
    if mode in ('add', 'edit') then
      update public.hommio_list_item set kitchen=change->'kitchen'
        where id=item_id and customer_id=p_customer and sn=p_sn;
    end if;
  end loop;
  insert into public.hommio_list_operation(customer_id,sn,operation_id,request)
    values(p_customer,p_sn,p_operation,payload);
  return awards;
end $$;

notify pgrst, 'reload schema';
