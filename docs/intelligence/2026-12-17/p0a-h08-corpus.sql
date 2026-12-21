begin;
-- Source checks are repeated on reads so a stale index cannot hide a recipe or taxonomy edit.
create or replace view hi.shadow_editorial_source with(security_invoker=true) as
select o.customer_id,o.channel,o.scope_id,o.id object_id,o.revision,'recipe-title/v1'::text builder,r.title clean_text,
 extensions.digest(jsonb_build_array(r.title,r.body,r.image_url)::text,'sha256') source_digest
from hi.object o join public.hommio_recipe_channel rc on (rc.customer_id,rc.channel)=(o.customer_id,o.channel)
join public.hommio_recipe r on r.id=rc.recipe_id and r.customer_id=rc.customer_id
where o.kind='recipe' and o.origin_ref='recipe/'||r.id::text and rc.enabled and r.owner='brand'
union all
select o.customer_id,o.channel,o.scope_id,o.id,o.revision,'category-label/v1',c.label,
 extensions.digest(jsonb_build_array(c.namespace,c.code,c.revision,c.language,c.label,c.aliases,c.parent_id)::text,'sha256')
from hi.object o join hi.concept c on (c.customer_id,c.channel,c.scope_id,c.id)=(o.customer_id,o.channel,o.scope_id,o.concept_id)
where o.kind='category' and c.valid_from<=statement_timestamp() and c.retired_at is null and c.replaced_by is null;
create or replace view hi.shadow_title_document with(security_invoker=true) as
select p.*, 'product-title/v1'::text builder from hi.shadow_product_document p
union all
select d.customer_id,d.channel,d.scope_id,d.id,d.object_id,d.object_revision,d.language,d.clean_text,d.terms,d.content_hash,d.builder
from hi.shadow_editorial_source s join hi.document d
 on (d.customer_id,d.channel,d.scope_id,d.object_id,d.object_revision,d.builder,d.clean_text)
 =(s.customer_id,s.channel,s.scope_id,s.object_id,s.revision,s.builder,s.clean_text)
join hi.object o on (o.customer_id,o.channel,o.scope_id,o.id)=(s.customer_id,s.channel,s.scope_id,s.object_id)
join hi.scope loc on (loc.customer_id,loc.channel,loc.scope_id,loc.scope_kind,loc.state)=(o.customer_id,o.channel,o.scope_id,'store','active')
join hi.object_revision r on (r.customer_id,r.channel,r.scope_id,r.object_id,r.revision)
 =(s.customer_id,s.channel,s.scope_id,s.object_id,s.revision)
where r.source_digest=s.source_digest and o.source_digest=s.source_digest and r.published_fields->>'language'=d.language
 and r.published_fields->>'title'=d.clean_text and d.chunk=0 and d.withdrawn_at is null and o.withdrawn_at is null
 and r.withdrawn_at is null and r.available_at<=statement_timestamp() and o.approved_at<=statement_timestamp()
 and (o.valid_until is null or o.valid_until>statement_timestamp())
 and d.published_at<=statement_timestamp() and (d.expires_at is null or d.expires_at>statement_timestamp());
create or replace view hi.shadow_document with(security_invoker=true) as
select * from hi.shadow_title_document
union all
select d.customer_id,d.channel,d.scope_id,d.id,d.object_id,d.object_revision,d.language,d.clean_text,d.terms,d.content_hash,d.builder
from hi.shadow_title_document title join hi.document d on (d.customer_id,d.channel,d.scope_id,d.object_id,d.object_revision,d.language)=
 (title.customer_id,title.channel,title.scope_id,title.object_id,title.object_revision,title.language)
join hi.object o on (o.customer_id,o.channel,o.scope_id,o.id)=(d.customer_id,d.channel,d.scope_id,d.object_id)
join public.hommio_recipe r on (r.customer_id,'recipe/'||r.id::text)=(o.customer_id,o.origin_ref)
cross join lateral regexp_split_to_table(r.body,'[[:cntrl:]]+') with ordinality as part(line,position)
where title.builder='recipe-title/v1' and d.builder='recipe-step/v1' and d.chunk=part.position
 and d.clean_text=btrim(part.line) and length(d.clean_text) between 1 and 1200
 and d.clean_text !~ '[<>@]' and d.clean_text !~* '(https?://|www[.])'
 and d.published_at<=statement_timestamp() and d.withdrawn_at is null
 and (d.expires_at is null or d.expires_at>statement_timestamp());
revoke all on hi.shadow_title_document from public,anon,authenticated,service_role;
create table if not exists hi.model (
 customer_id bigint not null,channel text not null,scope_id uuid not null,id uuid not null default gen_random_uuid(),
 provider text not null,model_name text not null,model_version text not null,dimensions int not null check(dimensions>0),
 metric text not null check(metric='cosine'),processor_version text not null,probe_digest bytea not null check(octet_length(probe_digest)=32),
 state text not null check(state in ('shadow','retired')),created_at timestamptz not null default statement_timestamp(),
 primary key(customer_id,channel,scope_id,id),
 unique(customer_id,channel,scope_id,provider,model_name,model_version,processor_version,probe_digest),
 unique(customer_id,channel,scope_id,id,dimensions),
 foreign key(customer_id,channel,scope_id) references hi.scope(customer_id,channel,scope_id)
);
create table if not exists hi.embedding (
 customer_id bigint not null,channel text not null,scope_id uuid not null,document_id uuid not null,model_id uuid not null,
 dimensions int not null,vec public.vector not null,content_hash bytea not null,
 verified_at timestamptz not null default statement_timestamp(),
 primary key(customer_id,channel,scope_id,document_id,model_id,content_hash),
 check(public.vector_dims(vec)=dimensions and public.vector_norm(vec)>0),
 foreign key(customer_id,channel,scope_id,document_id) references hi.document(customer_id,channel,scope_id,id),
 foreign key(customer_id,channel,scope_id,model_id,dimensions) references hi.model(customer_id,channel,scope_id,id,dimensions)
);
create or replace view hi.shadow_embedding with(security_invoker=true) as
select d.*,e.model_id,e.vec from hi.shadow_document d join hi.embedding e
 on (d.customer_id,d.channel,d.scope_id,d.id,d.content_hash)=(e.customer_id,e.channel,e.scope_id,e.document_id,e.content_hash)
 join hi.model m on (m.customer_id,m.channel,m.scope_id,m.id)=(e.customer_id,e.channel,e.scope_id,e.model_id)
 where m.state='shadow' and e.verified_at<=statement_timestamp();
alter table hi.model enable row level security;
alter table hi.model force row level security;
alter table hi.embedding enable row level security;
alter table hi.embedding force row level security;
revoke all on hi.shadow_document,hi.shadow_editorial_source,hi.model,hi.embedding,hi.shadow_embedding
 from public,anon,authenticated,service_role;
commit;
