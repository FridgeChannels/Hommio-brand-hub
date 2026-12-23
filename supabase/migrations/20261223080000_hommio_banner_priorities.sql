-- One operation edits drafts OR delivery weights, never both.
create function public.hommio_set_banner_priorities(p_customer bigint,p_channel text,p_changes jsonb)
returns jsonb language plpgsql set search_path='' as $$
declare
  change record;
  current_row public.hommio_campaign;
  current_status text;
  draft_batch boolean;
  changed integer:=0;
begin
  if jsonb_typeof(p_changes) is distinct from 'array' or jsonb_array_length(p_changes) not between 1 and 500
    or (select count(distinct (v->>'id')::uuid) from jsonb_array_elements(p_changes) v)<>jsonb_array_length(p_changes)
  then raise exception 'Select distinct banners.' using errcode='22023'; end if;
  draft_batch:=p_changes->0->>'status'='Draft';
  perform pg_advisory_xact_lock(hashtextextended('hommio_campaign:'||p_customer::text,0));
  for change in select * from jsonb_to_recordset(p_changes) as item(id uuid,revision integer,status text,priority integer) order by id loop
    if change.priority is null or change.priority not between 1 and 5 or change.status is null
      or change.status not in ('Draft','Paused','Scheduled','Active') or (change.status='Draft') is distinct from draft_batch
    then raise exception 'Set draft and live priorities separately, from 1 to 5.' using errcode='22023'; end if;
    select * into current_row from public.hommio_campaign
      where (customer_id,channel,id)=(p_customer,p_channel,change.id) for update;
    current_status:=case
      when current_row.status='draft' and jsonb_typeof(current_row.draft_payload)='object' then 'Draft'
      when current_row.ends_at<=now() or current_row.draft_payload is not null then null
      when current_row.status='paused' then 'Paused'
      when current_row.status='published' then case when current_row.starts_at>now() then 'Scheduled' else 'Active' end
    end;
    if current_row.revision is distinct from change.revision or current_status is distinct from change.status then
      raise exception 'A banner changed. Refresh and review the priorities again.' using errcode='55000';
    end if;
    -- hommio_touch_campaign maintains revision and updated_at.
    if draft_batch then
      update public.hommio_campaign set draft_payload=jsonb_set(draft_payload,'{priority}',to_jsonb(change.priority)) where id=current_row.id;
    else
      update public.hommio_campaign set priority=change.priority where id=current_row.id;
    end if;
    changed:=changed+1;
  end loop;
  return jsonb_build_object('updated',changed);
end $$;
revoke all on function public.hommio_set_banner_priorities(bigint,text,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_set_banner_priorities(bigint,text,jsonb) to service_role;
