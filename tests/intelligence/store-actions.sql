-- Run inside the local rollback transaction after loading observations.sql.
do $test$
declare
  store hi.control; names text[]; card text; capability jsonb; result jsonb; sub uuid;
  ts timestamptz:=statement_timestamp(); action uuid:=gen_random_uuid();
  props jsonb:=jsonb_build_object('surface','quikr','visit',gen_random_uuid(),'browser',gen_random_uuid());
begin
  select * into strict store from hi.control where customer_id=9017 and feature='p0a' and placement='registered_card'
    order by revision desc limit 1;
  select array_agg(x.sn order by x.sn) into names from (
    select c.sn from public.hommio_card c join lateral public.hommio_card_context(c.sn) ctx on ctx.customer_id=c.customer_id
    where c.customer_id=9017 and ctx.channel='dtc' and not exists(select from hi.subject s where s.sn=c.sn and s.kind='card')
      and not exists(select from hi.route where sn=c.sn and slot='p0a.collect') limit 2
  ) x;
  if coalesce(array_length(names,1),0)<>2 then raise exception 'Need two unused local cards';end if;
  card:=names[1];
  if public.hommio_p0a_observe(9017,card,null,'live',null,null,null,null)<>'{"enabled":false}' then raise exception 'No opt in';end if;
  insert into hi.control(customer_id,channel,scope_id,placement,feature,mode,revision,limits,approved_by,effective_at)
  values(9017,'dtc',store.scope_id,'registered_card','p0a','observe',store.revision+1,
    '{"environment":"live","enrollment":"registered_store_v1","action_days":365}',store.approved_by,ts-interval '1 minute');
  if public.hommio_p0a_observe(9017,card,null,'demo',null,null,null,null)<>'{"enabled":false}'
  or public.hommio_p0a_observe(9017,'NOT-REGISTERED',null,'live',null,null,null,null)<>'{"enabled":false}'
  or public.hommio_p0a_observe(9017,card,gen_random_uuid(),'live',null,null,null,null)<>'{"enabled":false}'
  or public.hommio_p0a_observe(9018,card,null,'live',null,null,null,null)<>'{"enabled":false}'
  then raise exception 'scope or environment leak';end if;
  capability:=public.hommio_p0a_observe(9017,card,null,'live',null,null,null,null);
  if capability->>'enabled' is distinct from 'true' then raise exception 'Registered card not enabled';end if;
  sub:=split_part(capability->>'browserScope','.',1)::uuid;
  if capability is distinct from public.hommio_p0a_observe(9017,card,null,'live',null,null,null,null)
    or (select count(*) from hi.permission where subject_id=sub)<>1
    or not exists(select from hi.permission where subject_id=sub and purpose='analysis' and policy_version='p0a-actions-analysis-v1')
    then raise exception 'Duplicate enrollment or unexpected grant';end if;
  if public.hommio_p0a_observe(9017,card,null,'live',action,'surface_open',ts-interval '2 minutes',props)<>'{"enabled":false}'
    then raise exception 'Pre-activation backfill';end if;
  result:=public.hommio_p0a_observe(9017,card,null,'live',action,'surface_open',ts,props);
  if result->>'eventId' is distinct from action::text or result is distinct from public.hommio_p0a_observe(9017,card,null,'live',action,'surface_open',ts,props)
    or (select count(*) from hi.p0a_readable_action where action_id=action)<>1
    or not exists(select from hi.receipt where id=(result->>'receiptId')::uuid and expires_at-occurred_at=interval '365 days')
    then raise exception 'Incorrect retention, retry or readback';end if;
  if public.hommio_p0a_observe(9017,names[2],null,'live',gen_random_uuid(),'surface_open',ts,props)->>'enabled' is distinct from 'true'
    then raise exception 'Second card first action lost';end if;
  update hi.permission set revoked_at=ts where subject_id=sub and purpose='analysis';
  if public.hommio_p0a_observe(9017,card,null,'live',null,null,null,null)<>'{"enabled":false}'
    or exists(select from hi.p0a_readable_action where action_id=action) then raise exception 'Revocation overridden';end if;
  insert into hi.control(customer_id,channel,scope_id,placement,feature,mode,revision,limits,approved_by,effective_at)
    values(9017,'dtc',store.scope_id,'registered_card','p0a','off',store.revision+2,'{"environment":"live"}',store.approved_by,ts);
  if public.hommio_p0a_observe(9017,names[2],null,'live',null,null,null,null)<>'{"enabled":false}' then raise exception 'Off ignored';end if;
  raise notice 'PASS store registration, identity, scopes, first event, replay, retention, revocation, rollback';
end $test$;
