begin;
create table if not exists hi.edge (
 customer_id bigint not null,channel text not null,scope_id uuid not null,id uuid not null default gen_random_uuid(),
 left_id uuid not null,left_revision bigint not null,right_id uuid not null,right_revision bigint not null,
 relation text not null,source_ref text not null check(btrim(source_ref)<>''),revision bigint not null check(revision>0),
 reviewed_by text not null check(btrim(reviewed_by)<>''),verified_at timestamptz not null,valid_until timestamptz,revoked_at timestamptz,
 primary key(customer_id,channel,scope_id,id),check(left_id<>right_id),check(valid_until is null or valid_until>verified_at),
 unique(customer_id,channel,scope_id,left_id,right_id,relation,source_ref,revision),
 foreign key(customer_id,channel,scope_id,left_id,left_revision) references hi.object_revision(customer_id,channel,scope_id,object_id,revision),
 foreign key(customer_id,channel,scope_id,right_id,right_revision) references hi.object_revision(customer_id,channel,scope_id,object_id,revision)
);
alter table hi.edge enable row level security;
alter table hi.edge force row level security;
create or replace view hi.shadow_guidance with(security_invoker=true) as
select e.customer_id,e.channel,e.scope_id,e.id,e.left_id product_object,e.right_id content_object,p.language
from hi.edge e join hi.shadow_product_document p on (p.customer_id,p.channel,p.scope_id,p.object_id,p.object_revision)=
 (e.customer_id,e.channel,e.scope_id,e.left_id,e.left_revision)
join hi.shadow_document d on (d.customer_id,d.channel,d.scope_id,d.object_id,d.object_revision,d.language)=
 (e.customer_id,e.channel,e.scope_id,e.right_id,e.right_revision,p.language)
where e.relation='usage_guidance' and d.builder='recipe-title/v1' and e.verified_at<=statement_timestamp() and e.revoked_at is null
 and (e.valid_until is null or e.valid_until>statement_timestamp()) and not exists(select from hi.edge n
 where (n.customer_id,n.channel,n.scope_id,n.left_id,n.right_id,n.relation,n.source_ref)=
 (e.customer_id,e.channel,e.scope_id,e.left_id,e.right_id,e.relation,e.source_ref)
 and n.revision>e.revision and n.verified_at<=statement_timestamp());
revoke all on hi.edge,hi.shadow_guidance from public,anon,authenticated,service_role;
-- Snapshot already verified both source documents. Check revision-pinned attestations separately
-- to keep the planner from expanding both catalog trees again for every candidate chunk.
create or replace function hi.has_shadow_guidance(k bigint,ch text,sc uuid,product uuid,content uuid,lang text) returns boolean
language sql stable set search_path='' set join_collapse_limit=1 set from_collapse_limit=1 as $$
 select exists(select from hi.edge e join hi.object p on (p.customer_id,p.channel,p.scope_id,p.id,p.revision)=(k,ch,sc,product,e.left_revision)
 join hi.object c on (c.customer_id,c.channel,c.scope_id,c.id,c.revision)=(k,ch,sc,content,e.right_revision)
 where (e.customer_id,e.channel,e.scope_id,e.left_id,e.right_id,e.relation)=(k,ch,sc,product,content,'usage_guidance')
 and lang='en' and e.verified_at<=statement_timestamp() and e.revoked_at is null
 and (e.valid_until is null or e.valid_until>statement_timestamp()) and not exists(select from hi.edge n where
 (n.customer_id,n.channel,n.scope_id,n.left_id,n.right_id,n.relation,n.source_ref)=(k,ch,sc,product,content,e.relation,e.source_ref)
 and n.revision>e.revision and n.verified_at<=statement_timestamp()))
$$;
revoke all on function hi.has_shadow_guidance(bigint,text,uuid,uuid,uuid,text) from public,anon,authenticated,service_role;
commit;
