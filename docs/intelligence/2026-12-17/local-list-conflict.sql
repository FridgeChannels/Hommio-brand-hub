-- H02-T, approved for the private native drill database only.
begin;
do $guard$
begin
  if current_database() !~ '^h02t_(stock|share)_[0-9a-f]{10}$'
     or current_setting('listen_addresses') <> ''
     or current_setting('data_directory') not like '/private/tmp/hommio-hi-pg17.%/data' then
    raise exception 'H02-T local database required';
  end if;
end
$guard$;

create or replace function public.hommio_edit_list(p_customer bigint,p_sn text,p_operation uuid,p_id uuid,p_action text,
 p_label text,p_purchased boolean,p_revision integer)
returns void language plpgsql set search_path='' as $$
declare previous jsonb; payload jsonb; row_version integer;
begin
  perform 1 from public.hommio_card where customer_id=p_customer and sn=p_sn for update;
  if not found then raise exception 'unknown_card' using errcode='P0002'; end if;
  payload:=jsonb_build_array(p_id,p_action,p_label,p_purchased,p_revision);
  select request into previous from public.hommio_list_operation where customer_id=p_customer and sn=p_sn and operation_id=p_operation;
  if found then
    if previous<>payload then raise exception 'operation_conflict' using errcode='PT409'; end if;
    return;
  end if;
  if p_action in ('add','edit') and (p_label is null or length(btrim(p_label)) not between 1 and 160) then
    raise exception 'invalid_label' using errcode='22023';
  end if;
  if p_action='add' then
    insert into public.hommio_list_item(id,customer_id,sn,label) values(p_id,p_customer,p_sn,btrim(p_label));
  else
    select revision into row_version from public.hommio_list_item where id=p_id and customer_id=p_customer and sn=p_sn;
    if row_version is null or row_version is distinct from p_revision then raise exception 'item_changed' using errcode='PT409'; end if;
    if p_action='remove' then delete from public.hommio_list_item where id=p_id;
    elsif p_action='edit' and p_purchased is not null then
      update public.hommio_list_item set label=btrim(p_label),purchased=p_purchased,revision=revision+1 where id=p_id;
    else raise exception 'invalid_action' using errcode='22023'; end if;
  end if;
  -- This dimension represents the ingredients currently on the household list.
  delete from public.hommio_dimension_value d where d.customer_id=p_customer and d.sn=p_sn and d.dimension_key='shopping_ingredient'
    and not exists(select from public.hommio_list_item i where i.customer_id=p_customer and i.sn=p_sn and not i.purchased and lower(btrim(i.label))=lower(d.value));
  insert into public.hommio_dimension_value(customer_id,sn,dimension_key,value)
    select distinct p_customer,p_sn,'shopping_ingredient',lower(btrim(i.label)) from public.hommio_list_item i
    where i.customer_id=p_customer and i.sn=p_sn and not i.purchased and not exists(
      select from public.hommio_dimension_value d where d.customer_id=p_customer and d.sn=p_sn and d.dimension_key='shopping_ingredient' and lower(d.value)=lower(btrim(i.label)));
  insert into public.hommio_list_operation(customer_id,sn,operation_id,request) values(p_customer,p_sn,p_operation,payload);
end $$;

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
    if previous<>payload then raise exception 'operation_conflict' using errcode='PT409'; end if;
    return awards;
  end if;
  select coalesce(jsonb_object_agg(id, revision), '{}'::jsonb) into current_versions
    from public.hommio_list_item where customer_id=p_customer and sn=p_sn;
  if current_versions is distinct from p_expected then
    raise exception 'list_changed' using errcode='PT409';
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

revoke all on function public.hommio_edit_kitchen_batch(bigint,text,uuid,jsonb,jsonb,boolean,text,text,text),
  public.hommio_edit_list(bigint,text,uuid,uuid,text,text,boolean,integer) from public,anon,authenticated;
grant execute on function public.hommio_edit_kitchen_batch(bigint,text,uuid,jsonb,jsonb,boolean,text,text,text),
  public.hommio_edit_list(bigint,text,uuid,uuid,text,text,boolean,integer) to service_role;
notify pgrst, 'reload schema';
commit;
