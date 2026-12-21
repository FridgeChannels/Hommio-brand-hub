-- Integration check in the local engineering shop. Leaves all fixture approvals rolled back.
begin;
do $$
declare
 p hi.active_catalog_object%rowtype;
 doc uuid;

begin
 select a.* into strict p from hi.active_catalog_object a join hi.object_revision r
 on (a.customer_id,a.channel,a.scope_id,a.id,a.revision)=(r.customer_id,r.channel,r.scope_id,r.object_id,r.revision)
 where (a.customer_id,a.channel,a.product_id,a.scope_id,a.kind)=(9017,'dtc','90170000-0000-4000-8000-000000000001','81196562-ac21-40b1-a328-ab0d48025405','product')
 and r.published_fields->>'title'='Vanilla Oat Bites';
 insert into hi.document(customer_id,channel,scope_id,object_id,object_revision,language,builder,clean_text,reviewed_by,published_at)
 values(p.customer_id,p.channel,p.scope_id,p.id,p.revision,'en','product-title/v1','Vanilla Oat Bites','local-fixture',clock_timestamp())
 on conflict(customer_id,channel,scope_id,object_id,object_revision,language,builder,chunk)
 do update set clean_text=excluded.clean_text, published_at=excluded.published_at returning id into doc;
 -- statement_timestamp predates the fixture in this DO block; use a prior approved instant.
 update hi.document set published_at=statement_timestamp() where id=doc;
 if (select count(*) from hi.shadow_product_document where id=doc)<>1 then raise exception 'approved title missing'; end if;
 if exists(select from hi.shadow_product_document where id=doc and scope_id<>p.scope_id) then raise exception 'wrong store'; end if;
 update hi.document set clean_text='Vanilla unreviewed extra field' where id=doc;
 if exists(select from hi.shadow_product_document where id=doc) then raise exception 'stale or expanded text'; end if;
 update hi.document set clean_text='Vanilla Oat Bites',withdrawn_at=clock_timestamp() where id=doc;
 if exists(select from hi.shadow_product_document where id=doc) then raise exception 'revoked review visible'; end if;
 update hi.document set withdrawn_at=null where id=doc;
 update hi.object set withdrawn_at=clock_timestamp() where id=p.id and scope_id=p.scope_id;
 if exists(select from hi.shadow_product_document where id=doc) then raise exception 'withdrawn product'; end if;
 if has_table_privilege('authenticated','hi.document','SELECT') or has_table_privilege('service_role','hi.shadow_product_document','SELECT') then raise exception 'unexpected reader'; end if;
end $$;
rollback;
