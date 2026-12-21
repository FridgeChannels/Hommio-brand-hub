begin;
-- Same-person, same-store sources. An order/profile purpose does not grant secondary group analysis.
create or replace function hi.group_person_number(k bigint,sc uuid,person uuid,cl jsonb)
returns numeric language plpgsql stable set search_path='' as $$
declare shop text; answer numeric;
begin
 select store_ref into strict shop from hi.scope where (customer_id,channel,scope_id,state,scope_kind)=(k,'dtc',sc,'active','store');
 if cl->>'metric'='paid_orders' then
   select nullif(count(*),0) into answer from hi.person_order_evidence(k,shop,person,statement_timestamp()) e
   join hi.receipt r on (r.customer_id,r.channel,r.scope_id,r.id)=(k,'dtc',sc,e.receipt_id)
   where e.state='paid' and not e.cancelled and r.occurred_at>statement_timestamp()-coalesce((cl->>'days')::int,30)*interval '24 hours'
   and exists(select from hi.commerce_permission_at(k,sc,person,'analysis','local-order-group-analysis-v1',r.occurred_at));
 elsif cl->>'metric'='external_member' then
   with latest as materialized (
     select m.*,dense_rank() over(order by m.effective_at desc,m.available_at desc) pos from hi.membership m
     where (m.customer_id,m.channel,m.scope_id,m.subject_id,m.platform,m.group_id,m.purpose)=(k,'dtc',sc,person,'klaviyo',(cl->>'group')::uuid,'analysis')
     and m.effective_at<=statement_timestamp() and m.available_at<=statement_timestamp()
   ), checked as (
     select m.result,(m.expires_at>statement_timestamp() and m.result<>'unknown' and b.sealed_at<=statement_timestamp()
       and b.coverage='complete' and i.valid_from<=m.effective_at and i.verified_at<=m.observed_at and i.available_at<=statement_timestamp()
       and i.revoked_at is null and (i.valid_to is null or i.valid_to>statement_timestamp()) and con.valid_from<=m.effective_at
       and con.revoked_at is null and (con.expires_at is null or con.expires_at>statement_timestamp())
       and exists(select from hi.continuous_source_permission(k,'dtc',sc,person,'analysis',m.permission_id,m.effective_at,'local-klaviyo-group-analysis-v1'))
       and not exists(select from hi.tombstone t where (t.customer_id,t.channel,t.scope_id,t.purpose)=(k,'dtc',sc,'analysis') and t.cut_at<=statement_timestamp()
         and t.target_digest in (extensions.digest(m.id::text,'sha256'),extensions.digest(i.id::text,'sha256'),extensions.digest(m.group_id::text,'sha256')))
       and m.group_version_id=(select seg.id from hi.segment seg where (seg.customer_id,seg.channel,seg.scope_id,seg.group_id)=(k,'dtc',sc,m.group_id)
         and seg.available_at<=statement_timestamp() order by seg.revision desc limit 1)
       and exists(select from hi.segment seg where (seg.customer_id,seg.channel,seg.scope_id,seg.id,seg.state)=(k,'dtc',sc,m.group_version_id,'observed'))) ok
     from latest m join hi.membership_batch b on (b.customer_id,b.channel,b.scope_id,b.id)=(k,'dtc',sc,m.batch_id)
     join hi.external_identity i on (i.customer_id,i.channel,i.scope_id,i.id,i.person_id)=(k,'dtc',sc,m.identity_id,person)
     join hi.connection con on (con.customer_id,con.channel,con.scope_id,con.id)=(k,'dtc',sc,i.connection_id) where m.pos=1
   ) select case when bool_and(ok is true) and count(distinct result)=1 then min(case result when 'yes' then 1 when 'no' then 0 end) end into answer from checked;
 end if;
 return answer;
end $$;
revoke all on function hi.group_person_number(bigint,uuid,uuid,jsonb) from public,anon,authenticated,service_role;
commit;
