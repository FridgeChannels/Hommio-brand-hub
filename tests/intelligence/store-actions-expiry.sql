-- Only inside a rollback transaction in the isolated database.
do $test$
declare
  old_id uuid; keep_id uuid; test_scope uuid; test_card text; event_ts timestamptz:=statement_timestamp();
  v jsonb:=jsonb_build_object('visit',gen_random_uuid(),'surface','quikr');
  control hi.control;
begin
  select * into strict control from hi.control where customer_id=9017 and feature='p0a' and mode='observe' and limits->>'environment'='live'
    order by revision desc limit 1;
  insert into hi.control(customer_id,channel,scope_id,placement,feature,mode,revision,limits,approved_by,effective_at)
    values(9017,'dtc',control.scope_id,'registered_card','p0a','observe',control.revision+2,control.limits,control.approved_by,event_ts);
  select s.scope_id,s.sn into strict test_scope,test_card from hi.subject s join hi.permission p on p.subject_id=s.id
   where s.customer_id=9017 and p.basis_ref=control.id and p.revoked_at is null;
  old_id:=(public.hommio_p0a_observe(9017,test_card,null,'live',gen_random_uuid(),'surface_open',event_ts,v)->>'receiptId')::uuid;
  keep_id:=(public.hommio_p0a_observe(9017,test_card,null,'live',gen_random_uuid(),'surface_open',event_ts,v)->>'receiptId')::uuid;
  if old_id is null or keep_id is null then raise exception 'missing expiry fixture';end if;
  -- The receipt expiry must be later than ingestion. Let a short test TTL pass between statements.
  update hi.receipt set expires_at=received_at+interval '10 milliseconds' where id=old_id;
  perform set_config('test.expire_id',old_id::text,true);
  perform set_config('test.keep_id',keep_id::text,true);
  perform set_config('test.scope_id',test_scope::text,true);
end $test$;
select pg_sleep(0.05);
do $test$
declare
  old_id uuid:=current_setting('test.expire_id')::uuid;
  keep_id uuid:=current_setting('test.keep_id')::uuid;
  test_scope uuid:=current_setting('test.scope_id')::uuid;
begin
  if exists(select from hi.p0a_readable_action where action_id in(select action_id from hi.fact where receipt_id=old_id))
    then raise exception 'expired row readable';end if;
  -- Check changes in a fresh statement snapshot after each invocation.
  if hi.expire_store_actions(9017,test_scope)<>1 then raise exception 'Expected one expired action';end if;
  if hi.expire_store_actions(9017,test_scope)<>0 then raise exception 'Cleanup was not idempotent';end if;
  if exists(select from hi.fact where receipt_id=old_id) or not exists(select from hi.fact where receipt_id=keep_id)
    then raise exception 'expired details not removed precisely';end if;
  raise notice 'PASS expiry and repeat cleanup';
end $test$;
