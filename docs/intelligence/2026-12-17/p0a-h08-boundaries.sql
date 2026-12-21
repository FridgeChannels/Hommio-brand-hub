begin;
do $$
declare
 sc constant uuid:='81196562-ac21-40b1-a328-ab0d48025405'; second_store uuid:=gen_random_uuid();
 d hi.document%rowtype; e hi.embedding%rowtype; m hi.model%rowtype; o hi.object%rowtype; c hi.concept%rowtype;
begin
 select * into strict d from hi.document where scope_id=sc and builder='category-label/v1' and reviewed_by='local-engineering-title-v1';
 select * into strict e from hi.embedding where scope_id=sc and document_id=d.id;
 select * into strict m from hi.model where scope_id=sc and id=e.model_id;
 select * into strict o from hi.object where scope_id=sc and id=d.object_id;
 select * into strict c from hi.concept where scope_id=sc and id=o.concept_id;
 insert into hi.scope(customer_id,channel,scope_id,provider,account_ref,store_ref,scope_kind,state)
 values(9017,'dtc',second_store,'engineering','h08-comparison','h08-other-store','store','active');
 -- Same title, document, object and model identifiers in a second actual SQL scope.
 c.scope_id:=second_store; insert into hi.concept select c.*;
 o.scope_id:=second_store; insert into hi.object select o.*;
 insert into hi.object_revision(customer_id,channel,scope_id,object_id,revision,source_digest,published_fields,available_at)
 select customer_id,channel,second_store,object_id,revision,source_digest,published_fields,available_at
 from hi.object_revision where scope_id=sc and object_id=o.id and revision=o.revision;
 insert into hi.document(customer_id,channel,scope_id,id,object_id,object_revision,language,builder,clean_text,reviewed_by,published_at)
 values(9017,'dtc',second_store,d.id,d.object_id,d.object_revision,'en',d.builder,d.clean_text,d.reviewed_by,d.published_at);
 begin
   insert into hi.embedding(customer_id,channel,scope_id,document_id,model_id,dimensions,vec,content_hash)
   values(9017,'dtc',second_store,d.id,e.model_id,e.dimensions,e.vec,e.content_hash);
   raise exception 'Other shop model accepted';
 exception when foreign_key_violation then null; end;
 m.scope_id:=second_store; insert into hi.model select m.*;
 e.scope_id:=second_store; insert into hi.embedding select e.*;
 if (select count(*) from hi.shadow_embedding where object_id=o.id and customer_id=9017 and channel='dtc' and scope_id in (sc,second_store))<>2 then raise exception 'Second shop fixture missing'; end if;
 update hi.model set state='retired' where scope_id=second_store;
 if exists(select from hi.shadow_embedding where scope_id=second_store) or not exists(select from hi.shadow_embedding where scope_id=sc and id=d.id) then raise exception 'Scope/model retirement'; end if;
 update hi.embedding set content_hash=extensions.digest('stale','sha256') where scope_id=sc and document_id=d.id;
 if exists(select from hi.shadow_embedding where scope_id=sc and id=d.id) then raise exception 'Stale vector reused'; end if;
 update hi.document set expires_at=statement_timestamp()-interval '1 second',published_at=statement_timestamp()-interval '1 day' where scope_id=sc and id=d.id;
 if exists(select from hi.shadow_document where scope_id=sc and id=d.id) then raise exception 'Expired review'; end if;
 update public.hommio_recipe set body=body||' Changed.' where (customer_id,id)=(9017,'90170000-0000-4000-8000-000000000021');
 if exists(select from hi.shadow_document where scope_id=sc and builder='recipe-title/v1') then raise exception 'Stale recipe revision'; end if;
end $$;
rollback;
