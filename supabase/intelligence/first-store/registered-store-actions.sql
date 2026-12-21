-- One-time upgrade of an approved store's existing time-limited ordinary-action rollout.
-- Run in a transaction with hommio.release_customer and hommio.release_shop set locally.
-- No new consumer consent, recordings, original text, external delivery or historical backfill.
do $activate$
declare
 k bigint:=current_setting('hommio.release_customer')::bigint;
 shop text:=current_setting('hommio.release_shop');
 sc uuid; previous hi.control; next_id uuid; ts timestamptz:=statement_timestamp();
 current_card record; eligible integer:=0;
begin
 perform pg_advisory_xact_lock(hashtextextended('hi.store-actions:'||k,0));
 select s.scope_id into strict sc from hi.scope s join public.customer_shopify_config cfg
   on cfg.customer_id=s.customer_id and cfg.shop_domain=s.store_ref and cfg.status='active'
 where (s.customer_id,s.channel,s.store_ref,s.scope_kind,s.provider,s.state)=(k,'dtc',shop,'store','shopify','active');
 if (select count(*) from hi.scope where customer_id=k and channel='dtc' and scope_kind='store' and state='active')<>1
 or not exists(select from hi.definition d where (d.customer_id,d.channel,d.scope_id,d.domain,d.namespace,d.code,d.version)=(k,'dtc',sc,'event','p0a','consumer_action',1)
   and d.retired_at is null and d.valid_from<=ts)
 then raise exception 'Store mapping or action definition not ready';end if;
 select * into strict previous from hi.control where (customer_id,channel,scope_id,placement,feature)=(k,'dtc',sc,'registered_card','p0a')
 order by revision desc limit 1 for update;
 if previous.limits @> '{"enrollment":"registered_store_v1"}' then raise exception 'Already enabled';end if;
 if not hi.p0a_store_on(k,sc,'live') or previous.end_at is null or previous.end_at<=ts or previous.effective_at>ts
   or previous.mode<>'observe' or previous.limits<>'{"environment":"live"}'::jsonb then raise exception 'Unexpected starting state';end if;
 insert into hi.control(customer_id,channel,scope_id,placement,feature,mode,revision,limits,approved_by,effective_at)
 values(k,'dtc',sc,'registered_card','p0a','observe',previous.revision+1,
   '{"environment":"live","enrollment":"registered_store_v1","action_days":365,"change":"H06b-store-actions-20261221"}',
   previous.approved_by,ts) returning id into next_id;
 -- Preserve identity and every previous receipt. Only transition existing, unrevoked
 -- ordinary analytics entries whose route and permission end with the old rollout.
 for current_card in
  select s.id as sub,p.id as pid,p.revision,r.id as rid from hi.subject s
    join hi.route r using(customer_id,channel,scope_id,sn)
    join hi.permission p on (p.customer_id,p.channel,p.scope_id,p.subject_id)=(k,'dtc',sc,s.id)
    where (s.customer_id,s.channel,s.scope_id,s.kind,r.slot,p.purpose)=(k,'dtc',sc,'card','p0a.collect','analysis')
    and s.revoked_at is null and s.expires_at is null and r.ends_at=previous.end_at and r.starts_at<=ts
    and p.policy_version='p0a-actions-analysis-v1' and p.state='allow' and p.revoked_at is null and p.expires_at=previous.end_at
    and p.history_from is null and p.history_until is null
    and not exists(select from hi.permission z where (z.customer_id,z.channel,z.scope_id,z.subject_id,z.purpose)=(k,'dtc',sc,s.id,'analysis') and z.revision>p.revision)
    and exists(select from hi.commerce_permission_at(k,sc,s.id,'analysis','p0a-actions-analysis-v1',ts) cp where cp.id=p.id)
    and exists(select from public.hommio_card_context(s.sn) x where (x.customer_id,x.channel)=(k,'dtc'))
    for update of p,r,s
 loop
  update hi.route set ends_at=null where (customer_id,channel,scope_id,id)=(k,'dtc',sc,current_card.rid);
  insert into hi.permission(customer_id,channel,scope_id,subject_id,purpose,policy_version,basis_ref,revision,state,effective_at,available_at,expires_at,supersedes)
  values(k,'dtc',sc,current_card.sub,'analysis','p0a-actions-analysis-v1',next_id,current_card.revision+1,'allow',ts,ts,'infinity',current_card.pid);
  eligible:=eligible+1;
 end loop;
 if eligible=0 then raise exception 'Expected prior active authorization';end if;
 if not exists(select from cron.job where jobname='hi-first-store-partitions') then
   perform cron.schedule('hi-first-store-partitions','15 2 * * *','select hi.ensure_first_store_partitions()');
 end if;
 if exists(select from cron.job where jobname='hi-expire-actions-'||sc) then raise exception 'Conflicting maintenance job';end if;
 perform cron.schedule('hi-expire-actions-'||sc,'*/15 * * * *',format('select hi.expire_store_actions(%s,%L::uuid)',k,sc));
end $activate$;
