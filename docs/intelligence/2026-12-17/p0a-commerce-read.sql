begin;
create or replace function public.hommio_commerce_evidence_by_sn(p_customer bigint,p_channel text,p_sn text)
returns jsonb language sql stable security definer set search_path='' as $$
 with cards as (
   select c.id,c.scope_id from hi.subject c join hi.scope s using(customer_id,channel,scope_id)
   join hi.route r on (r.customer_id,r.channel,r.scope_id,r.sn,r.slot)=(c.customer_id,c.channel,c.scope_id,c.sn,'commerce.catalog')
   where (c.customer_id,c.channel,c.sn,c.kind)=(p_customer,p_channel,p_sn,'card') and p_channel='dtc'
    and s.state='active' and s.scope_kind='store' and c.started_at<=statement_timestamp() and c.revoked_at is null
    and (c.expires_at is null or c.expires_at>statement_timestamp()) and r.starts_at<=statement_timestamp()
    and (r.ends_at is null or r.ends_at>statement_timestamp()) and exists (
      select from public.hommio_card_context(p_sn) cc where (cc.customer_id,cc.channel)=(p_customer,p_channel))
 ), card as (
   select * from cards where (select count(*) from cards)=1
 ), observed as (
   select f.event_name,count(*) as total,max(f.source_at) as latest from card c join hi.usable_commerce_fact f on
    (f.customer_id,f.channel,f.scope_id,f.card_subject)=(p_customer,p_channel,c.scope_id,c.id)
   where f.source_at>statement_timestamp()-interval '720 hours' and f.source_at<=statement_timestamp()
   group by f.event_name
 )
 select case when not exists(select from card) then null
   when count(*)=0 then jsonb_build_object('coverage','unknown','subjectKind','card')
   else jsonb_build_object('coverage','observed','subjectKind','card','windowDays',30,'observedAt',max(latest),
     'counts',jsonb_object_agg(event_name,total)) end from observed;
$$;
revoke all on function public.hommio_commerce_evidence_by_sn(bigint,text,text) from public,anon,authenticated;
grant execute on function public.hommio_commerce_evidence_by_sn(bigint,text,text) to service_role;
notify pgrst,'reload schema';
commit;
