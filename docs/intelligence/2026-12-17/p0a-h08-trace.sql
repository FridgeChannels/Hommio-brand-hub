begin;
create table if not exists hi.retrieval (
 customer_id bigint not null,channel text not null,scope_id uuid not null,id uuid not null default gen_random_uuid(),
 interpretation_id uuid not null,receipt_id uuid not null,model_id uuid not null,strategy_version text not null,
 snapshot_hash bytea not null check(octet_length(snapshot_hash)=32),candidate_count int not null check(candidate_count between 0 and 64),
 rankings jsonb not null check(jsonb_typeof(rankings)='object' and rankings ?& array['exact','keyword','hybrid']
 and rankings-array['exact','keyword','hybrid']='{}'::jsonb),
 elapsed_ms numeric not null check(elapsed_ms>=0),created_at timestamptz not null default statement_timestamp(),valid_until timestamptz not null,
 primary key(customer_id,channel,scope_id,id),
 unique(customer_id,channel,scope_id,interpretation_id,model_id,strategy_version,snapshot_hash),
 foreign key(customer_id,channel,scope_id,interpretation_id,receipt_id) references hi.interpretation(customer_id,channel,scope_id,id,receipt_id),
 foreign key(customer_id,channel,scope_id,model_id) references hi.model(customer_id,channel,scope_id,id)
);
alter table hi.retrieval add column if not exists applicable_content_ids uuid[];
alter table hi.retrieval enable row level security;
alter table hi.retrieval force row level security;
revoke all on hi.retrieval from public,anon,authenticated,service_role;
-- Private operational snapshot. Local pilot; hard limit avoids shipping a large index to the worker.
create or replace function hi.shadow_need_snapshot(k bigint,ch text,sc uuid,card text,session_ref uuid)
returns jsonb language sql stable set search_path='' set join_collapse_limit=1 set from_collapse_limit=1 set jit=off as $$
with live as materialized (
 select i.id,i.receipt_id,i.payload->>'intent' task,d.clean_text entity,d.object_id entity_id,(x->>'validUntil')::timestamptz valid_until
 from jsonb_array_elements(public.hommio_quikr_sessions_by_sn(k,ch,card)->'sessions') x
 join hi.interpretation i on i.id=(x->>'interpretationId')::uuid and (i.customer_id,i.channel,i.scope_id)=(k,ch,sc)
 join hi.shadow_document d on (d.customer_id,d.channel,d.scope_id,d.object_id,d.object_revision)=
  (k,ch,sc,(i.payload->>'objectId')::uuid,(i.payload->>'objectRevision')::bigint)
 where x->>'sessionRef'=session_ref::text and x->>'state'='open' and x->>'needState'='resolved'
 and d.builder='product-title/v1' and d.language='en' and i.payload->>'intent' in ('ready_to_reorder','needs_guidance')
), corpus as materialized (
 select s.object_id,s.object_revision,s.builder,s.id document_id,s.clean_text,title.clean_text title,case when live.task='needs_guidance' then hi.has_shadow_guidance(k,ch,sc,live.entity_id,s.object_id,s.language)
 else false end applicable,s.vec::text vec,encode(m.probe_digest,'hex') fingerprint,m.model_version,m.id model
 from live join hi.shadow_embedding s on (live.task='ready_to_reorder' and s.builder='product-title/v1')
 or (live.task='needs_guidance' and s.builder in ('recipe-title/v1','recipe-step/v1'))
 join hi.shadow_title_document title on (title.customer_id,title.channel,title.scope_id,title.object_id,title.object_revision,title.language)=
 (s.customer_id,s.channel,s.scope_id,s.object_id,s.object_revision,s.language)
 join hi.model m on (s.customer_id,s.channel,s.scope_id,s.model_id)=(m.customer_id,m.channel,m.scope_id,m.id)
 where (s.customer_id,s.channel,s.scope_id,s.language)=(k,ch,sc,'en')
 and (m.provider,m.model_name,m.processor_version)=('Apple NaturalLanguage','en-word','ascii-mean-l2/v1')
 order by m.id,s.object_id,s.id limit 65
), data as (select jsonb_build_object('need',(select to_jsonb(live) from live),'docs',
 coalesce((select jsonb_agg(to_jsonb(corpus) order by model,object_id,document_id) from corpus),'[]')) body)
select body||jsonb_build_object('token',encode(extensions.digest(body::text,'sha256'),'hex')) from data
$$;
revoke all on function hi.shadow_need_snapshot(bigint,text,uuid,text,uuid) from public,anon,authenticated,service_role;
create or replace function hi.record_shadow_retrieval(k bigint,ch text,sc uuid,card text,session_ref uuid,
 snapshot_token text,model_ref uuid,ranks jsonb,duration_ms numeric) returns uuid language plpgsql set search_path='' as $$
declare
 snap jsonb:=hi.shadow_need_snapshot(k,ch,sc,card,session_ref); items jsonb; expected uuid[]; ranked uuid[];
 strategy text; result_id uuid; observed uuid:=(snap->'need'->>'id')::uuid;
begin
 if observed is null or snapshot_token is distinct from snap->>'token' or jsonb_array_length(snap->'docs')>64 then return null; end if;
 select array_agg(distinct (d->>'object_id')::uuid order by (d->>'object_id')::uuid) into expected
 from jsonb_array_elements(snap->'docs') d where (d->>'model')::uuid=model_ref;
 if expected is null then return null; end if;
 foreach strategy in array array['exact','keyword','hybrid'] loop
  items:=ranks->strategy;
  if jsonb_typeof(items) is distinct from 'array' then raise exception 'Missing rank array'; end if;
  select coalesce(array_agg(v::uuid order by v::uuid),'{}') into ranked from jsonb_array_elements_text(items) v;
  if not ranked<@expected or cardinality(ranked)<>(select count(distinct a) from unnest(ranked) a)
     or (strategy<>'keyword' and ranked<>expected) then raise exception 'Rank scope mismatch'; end if;
 end loop;
 insert into hi.retrieval(customer_id,channel,scope_id,interpretation_id,receipt_id,model_id,strategy_version,snapshot_hash,candidate_count,rankings,elapsed_ms,valid_until,applicable_content_ids)
 values(k,ch,sc,observed,(snap->'need'->>'receipt_id')::uuid,model_ref,'fragment-rrf/v1',decode(snapshot_token,'hex'),cardinality(expected),ranks,duration_ms,
 (snap->'need'->>'valid_until')::timestamptz,array(select distinct (doc->>'object_id')::uuid from jsonb_array_elements(snap->'docs') doc
 where (doc->>'model')::uuid=model_ref and (doc->>'applicable')::boolean order by (doc->>'object_id')::uuid)) on conflict do nothing returning id into result_id;
 if result_id is null then
  select id into result_id from hi.retrieval where (customer_id,channel,scope_id,interpretation_id,model_id,strategy_version,snapshot_hash)=
   (k,ch,sc,observed,model_ref,'fragment-rrf/v1',decode(snapshot_token,'hex'));
 end if;
 return result_id;
end $$;
revoke all on function hi.record_shadow_retrieval(bigint,text,uuid,text,uuid,text,uuid,jsonb,numeric) from public,anon,authenticated,service_role;
commit;
