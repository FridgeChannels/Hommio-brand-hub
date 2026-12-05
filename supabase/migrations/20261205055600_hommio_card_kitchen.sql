alter table public.hommio_list_item add column kitchen jsonb;

-- An edit from an older client can replace a label without knowing its recipe quantities.
create function public.hommio_clear_kitchen_on_rename() returns trigger
language plpgsql set search_path='' as $$
begin
  if old.label is distinct from new.label and old.kitchen is not distinct from new.kitchen then
    new.kitchen := null;
  end if;
  return new;
end $$;

create trigger hommio_list_item_clear_kitchen before update of label on public.hommio_list_item
for each row execute function public.hommio_clear_kitchen_on_rename();

create or replace function public.hommio_card_shopping_list(p_sn text)
returns jsonb
language sql stable security invoker set search_path='' as $$
  select case when c.channel = 'dtc' then jsonb_build_object(
    'sn', c.sn,
    'brand', coalesce(public.hommio_for_you_presentation(c.customer_id, c.channel)->'appearance'->>'name', c.brand),
    'channel', c.channel,
    'outboundPolicy', 1,
    'detailsDeferred', true,
    'kitchenVersion', 1,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', i.id, 'label', i.label, 'purchased', i.purchased, 'revision', i.revision, 'kitchen', i.kitchen
      ) order by i.created_at, i.id)
      from public.hommio_list_item i
      where (i.customer_id, i.sn) = (c.customer_id, c.sn)
    ), '[]'::jsonb)
  ) else jsonb_build_object('channel', c.channel) end
  from public.hommio_card_context(p_sn) c
$$;

create function public.hommio_edit_kitchen_batch(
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
      awards := awards || (public.hommio_toki_card_action(p_sn,p_hash,p_shopper,'shopping',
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

revoke all on function public.hommio_edit_kitchen_batch(bigint,text,uuid,jsonb,jsonb,boolean,text,text,text) from public,anon,authenticated;
grant execute on function public.hommio_edit_kitchen_batch(bigint,text,uuid,jsonb,jsonb,boolean,text,text,text) to service_role;
notify pgrst, 'reload schema';
