-- Local engineering approvals for exactly four title-only inputs. No consumer or marketing data.
begin;
do $$
declare
 sc constant uuid:='81196562-ac21-40b1-a328-ab0d48025405'; rec uuid:='90170000-0000-4000-8000-000000000021';
 cat uuid; x record; obj uuid; rev bigint; count_docs int;
begin
 if not exists(select from hi.scope where (customer_id,channel,scope_id,store_ref,state)=(9017,'dtc',sc,'hommio-p0a-demo.myshopify.com','active')) then
  raise exception 'Local fixture store missing'; end if;
 insert into hi.concept(customer_id,channel,scope_id,namespace,code,revision,language,label,aliases,valid_from)
 values(9017,'dtc',sc,'local-h08-engineering','oat-snacks',1,'en','Oat snacks',array['oat bites'],statement_timestamp()) on conflict do nothing;
 select id into strict cat from hi.concept where (customer_id,channel,scope_id,namespace,code,revision,language)=(9017,'dtc',sc,'local-h08-engineering','oat-snacks',1,'en');
 for x in select 'recipe' kind,'recipe/'||id::text origin,title,extensions.digest(jsonb_build_array(title,body,image_url)::text,'sha256') digest
 from public.hommio_recipe where (customer_id,id,owner,title)=(9017,rec,'brand','Vanilla overnight oats')
 union all select 'category','concept/'||id::text,label,extensions.digest(jsonb_build_array(namespace,code,revision,language,label,aliases,parent_id)::text,'sha256')
 from hi.concept where id=cat and label='Oat snacks'
 loop
  insert into hi.object(customer_id,channel,scope_id,kind,origin_ref,concept_id,revision,source_digest,approved_at)
  values(9017,'dtc',sc,x.kind,x.origin,case when x.kind='category' then cat end,1,x.digest,statement_timestamp()) on conflict do nothing;
  select id,revision into strict obj,rev from hi.object where (customer_id,channel,scope_id,kind,origin_ref,source_digest)=(9017,'dtc',sc,x.kind,x.origin,x.digest);
  insert into hi.object_revision(customer_id,channel,scope_id,object_id,revision,source_digest,published_fields,available_at)
  values(9017,'dtc',sc,obj,rev,x.digest,jsonb_build_object('title',x.title,'language','en'),statement_timestamp()) on conflict do nothing;
 end loop;
 insert into hi.document(customer_id,channel,scope_id,object_id,object_revision,language,builder,clean_text,reviewed_by,published_at)
 select 9017,'dtc',sc,a.id,a.revision,'en','product-title/v1',r.published_fields->>'title','local-engineering-title-v1',statement_timestamp()
 from hi.active_catalog_object a join hi.object_revision r on (a.customer_id,a.channel,a.scope_id,a.id,a.revision)=(r.customer_id,r.channel,r.scope_id,r.object_id,r.revision)
 where (a.customer_id,a.channel,a.scope_id,a.kind)=(9017,'dtc',sc,'product')
 and (a.id,r.published_fields->>'title') in (('564bbbf4-7a39-4d8a-b39a-190f64c1bdb9','Vanilla Oat Bites'),('8c4cc139-a2d2-4ea3-a3dc-453a1b6a3592','Cocoa Oat Bites'))
 union all select 9017,'dtc',sc,s.object_id,s.revision,'en',s.builder,s.clean_text,'local-engineering-title-v1',statement_timestamp()
 from hi.shadow_editorial_source s join hi.object o on (o.customer_id,o.channel,o.scope_id,o.id)=(s.customer_id,s.channel,s.scope_id,s.object_id)
 where (s.customer_id,s.channel,s.scope_id)=(9017,'dtc',sc) and o.origin_ref in ('recipe/'||rec::text,'concept/'||cat::text)
 on conflict do nothing;
 insert into hi.document(customer_id,channel,scope_id,object_id,object_revision,chunk,language,builder,clean_text,reviewed_by,published_at)
 select title.customer_id,title.channel,title.scope_id,title.object_id,title.object_revision,1,'en','recipe-step/v1',r.body,'local-engineering-step-v1',statement_timestamp()
 from hi.shadow_title_document title join public.hommio_recipe r on r.customer_id=title.customer_id and r.id=rec
 join hi.object o on (o.customer_id,o.channel,o.scope_id,o.id,o.origin_ref)=(r.customer_id,'dtc',sc,title.object_id,'recipe/'||r.id::text)
 where title.builder='recipe-title/v1' and title.scope_id=sc and r.body='Mix oats with milk and chill overnight.' on conflict do nothing;
 select count(*) into count_docs from hi.shadow_document where (customer_id,channel,scope_id)=(9017,'dtc',sc);
 if count_docs<>5 then raise exception 'Expected five approved local fragments, found %',count_docs; end if;
end $$;
commit;
