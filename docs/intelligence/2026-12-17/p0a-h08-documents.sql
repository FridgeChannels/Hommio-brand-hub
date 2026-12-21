-- Private read path for reviewed shop catalog titles. No implicit import or publishing grant.
begin;
create table if not exists hi.document (
 customer_id bigint not null,
 channel text not null,
 scope_id uuid not null,
 id uuid not null default gen_random_uuid(),
 object_id uuid not null,
 object_revision bigint not null,
 chunk integer not null default 0 check(chunk>=0),
 language text not null check(length(trim(language))>0),
 builder text not null,
 clean_text text not null check(length(trim(clean_text)) between 1 and 4000),
 content_hash bytea generated always as (extensions.digest(clean_text,'sha256')) stored,
 terms tsvector generated always as (to_tsvector('pg_catalog.simple',clean_text)) stored,
 reviewed_by text not null check(length(trim(reviewed_by))>0),
 published_at timestamptz not null,
 expires_at timestamptz,
 withdrawn_at timestamptz,
 primary key(customer_id,channel,scope_id,id),
 unique(customer_id,channel,scope_id,object_id,object_revision,language,builder,chunk),
 foreign key(customer_id,channel,scope_id,object_id,object_revision)
   references hi.object_revision(customer_id,channel,scope_id,object_id,revision),
 check(expires_at is null or expires_at>published_at)
);
alter table hi.document enable row level security;
alter table hi.document force row level security;
revoke all on hi.document from public, anon, authenticated, service_role;
create index if not exists hi_document_terms on hi.document using gin(terms) where withdrawn_at is null;
-- A reviewed title is cleared only for a catalog comparison. Offers and consumer eligibility require separate checks.
create or replace view hi.shadow_product_document with (security_invoker=true) as
select d.customer_id,d.channel,d.scope_id,d.id,d.object_id,d.object_revision,d.language,d.clean_text,d.terms,d.content_hash
from hi.document d
join hi.active_catalog_object a on (a.customer_id,a.channel,a.scope_id,a.id,a.revision)
  =(d.customer_id,d.channel,d.scope_id,d.object_id,d.object_revision)
join hi.object_revision r on (r.customer_id,r.channel,r.scope_id,r.object_id,r.revision)
  =(d.customer_id,d.channel,d.scope_id,d.object_id,d.object_revision)
where a.kind='product' and d.builder='product-title/v1' and d.chunk=0
 and d.published_at<=statement_timestamp() and d.withdrawn_at is null
 and (d.expires_at is null or d.expires_at>statement_timestamp()) and r.available_at<=statement_timestamp()
 and d.clean_text=r.published_fields->>'title' and length(btrim(d.clean_text))>0;
revoke all on hi.shadow_product_document from public, anon, authenticated, service_role;
commit;
