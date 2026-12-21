-- Use only with the local h02t-handson harness. All example rows roll back.
begin;
set local lock_timeout='1s';
set local statement_timeout='5s';
do $$
declare
  event_key uuid := gen_random_uuid();
  scope_key uuid := gen_random_uuid();
  receipt_key uuid := gen_random_uuid();
  blocked_by text;
begin
  if not exists(select from public.hommio_card where customer_id=9017 and sn='DEMO-P0A-QA') then
    raise exception 'Local test card missing';
  end if;
  insert into hi.scope(customer_id,channel,scope_id,provider,account_ref,store_ref,scope_kind,state)
    values(9017,'dtc',scope_key,'local',scope_key::text,scope_key::text,'store','active');
  insert into public.hommio_event(id,customer_id,channel,name,occurred_at)
    values(event_key,9017,'dtc','local_retention_probe',now());
  delete from public.hommio_event where id=event_key;
  if not found then raise exception 'Control delete failed'; end if;
  insert into public.hommio_event(id,customer_id,channel,name,occurred_at)
    values(event_key,9017,'dtc','local_retention_probe',now());
  insert into hi.receipt(customer_id,channel,scope_id,id,source_kind,source_key,source_revision,
    business_event,occurred_at,schema_version,environment,digest,actor_epoch,purpose,expires_at,producer_kind,origin_system)
    values(9017,'dtc',scope_key,receipt_key,'event',event_key::text,1,event_key,now(),1,'live',
           decode(repeat('01',32),'hex'),1,'analytics',now()+interval '1 hour','server','local-retention-test');
  begin
    delete from public.hommio_event where id=event_key;
    raise exception 'Expected referenced event delete to fail';
  exception when foreign_key_violation then
    get stacked diagnostics blocked_by=constraint_name;
    if not exists(select from pg_constraint where conname=blocked_by and conrelid='hi.receipt'::regclass and confrelid='public.hommio_event'::regclass) then raise; end if;
    raise notice 'Unreferenced event deleted. Referenced event rejected: SQLSTATE 23503, %',blocked_by;
  end;
end $$;
rollback;
