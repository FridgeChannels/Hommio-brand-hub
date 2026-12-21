-- Four independent observer queries. Q1-Q3 each take one JSON object as $1; Q4 takes none.
-- Use only the isolated test card and trusted test manifest described in list-drill.md.
-- Q1 public business evidence
with args as (
  select * from jsonb_to_record($1::jsonb) as p(customer_id bigint, sn text, parent_id uuid,
    item_id uuid, channel text, scope_id uuid, environment text, submission_id uuid,
    owner_ref text, frozen_digest text, fingerprint_version text, frozen_request jsonb, expected_label text)
), card_ops as (
  select o.* from public.hommio_list_operation o join args a using (customer_id,sn)
), parent_op as (
  select o.request from card_ops o join args a on o.operation_id=a.parent_id
), children as (
  select m.child, m.n, p.request->'changes'->(m.n::int-1) as change
  from parent_op p cross join lateral jsonb_array_elements(
    case when jsonb_typeof(p.request#>'{proof,children}')='array' then p.request#>'{proof,children}' else '[]'::jsonb end
  ) with ordinality as m(child,n)
), checked_children as (
  select c.child->>'operation_id' as child_id, c.n,
    (c.child->'ordinal'=to_jsonb(c.n-1)
     and c.child->>'item_id'=c.change->>'id' and c.child->>'action'=c.change->>'action'
     and c.child->>'item_id'=o.request->>0 and c.child->>'action'=o.request->>1
     and jsonb_typeof(o.request)='array') is true as ok
  from children c left join card_ops o on o.operation_id::text=c.child->>'operation_id'
), target_item as (
  select i.* from public.hommio_list_item i join args a using (customer_id,sn) where i.id=a.item_id
)
select (select count(*) from parent_op) as parent_rows,
  exists(select from parent_op p, args a where p.request->'proof'->>'protocol'='manual-v2'
    and p.request->'proof'->>'owner'=a.owner_ref and p.request->'proof'->>'digest'=a.frozen_digest
    and p.request->'proof'->>'fingerprint_version'=a.fingerprint_version
    and p.request->'proof'->>'scope_id'=a.scope_id::text and p.request->'proof'->>'channel'=a.channel
    and p.request->'proof'->>'environment'=a.environment and p.request->'proof'->>'submission_id'=a.submission_id::text
    and p.request-'proof'=a.frozen_request) as binding_matches,
  (select count(*) from checked_children) as mapped_children,
  (select count(distinct child_id) from checked_children where ok) as verified_children,
  (select count(*) from card_ops where jsonb_typeof(request)='array') as card_child_ops,
  (select count(*) from card_ops where jsonb_typeof(request)='object') as card_parent_ops,
  (select count(*) from target_item) as item_rows,
  (select revision from target_item) as item_revision, (select purchased from target_item) as item_purchased,
  (select i.label=btrim(a.expected_label) from target_item i,args a) as item_label_matches,
  (select count(*) from public.hommio_dimension_value d join args a using(customer_id,sn)
    where d.dimension_key='shopping_ingredient' and lower(btrim(d.value))=lower(btrim(a.expected_label))) as label_dimension_rows,
  (select count(*) from public.hommio_event e join args a using(customer_id,sn,channel)
    where e.name='add_shopping_item') as card_add_events,
  (select count(*) from public.hommio_point_ledger l join args a using(customer_id,sn)
    where l.action_key='add_shopping_item') as card_reward_rows,
  (select coalesce(sum(l.points),0) from public.hommio_point_ledger l join args a using(customer_id,sn)
    where l.action_key='add_shopping_item') as card_points,
  (select count(*) from public.hommio_event e join args a using(customer_id,sn,channel)
    join checked_children c on c.ok and c.child_id=e.properties->>'operation_id'
    where e.name='add_shopping_item') as mapped_add_events,
  (select count(*) from public.hommio_point_ledger l join args a using(customer_id,sn)
    join checked_children c on c.ok and c.child_id=l.operation_id::text
    where l.action_key='add_shopping_item') as mapped_reward_rows;

-- Q2 private evidence for one manual submission
with args as (
  select * from jsonb_to_record($1::jsonb) as p(customer_id bigint, channel text, scope_id uuid,
    environment text, source_key text, source_revision bigint, subject_id uuid, session_id uuid, actor_epoch bigint,
    slot text, byte_count bigint, raw_digest_hex text, sn text, parent_id uuid, item_id uuid,
    child_id uuid, ordinal integer, action text, job_type text, dedupe_key text, processor_version text, input_rev bigint)
), r as (
  select t.* from hi.receipt t join args a using(customer_id,channel,scope_id,environment,source_key,source_revision,session_id,actor_epoch)
  where t.source_kind='list_manual_submit' and t.primary_subject=a.subject_id
), uses as (
  select u.* from hi.receipt_use u join r using(customer_id,channel,scope_id)
  where u.receipt_id=r.id and u.source_subject_id=r.primary_subject
), sources as (
  select s.* from hi.utterance_source s join r using(customer_id,channel,scope_id)
  join args a using(customer_id,channel,scope_id)
  where s.receipt_id=r.id and s.slot=a.slot and s.kind='text'
), facts as (
  select f.* from r join hi.fact f using(customer_id,channel,scope_id,received_at) where f.receipt_id=r.id
), deltas as (
  select d.* from hi.list_delta d join r using(customer_id,channel,scope_id) where d.receipt_id=r.id
)
select (select count(*) from r) as receipts,
  (select count(*) from uses where purpose='archive') as archive_uses,
  (select count(*) from uses where purpose='analysis') as analysis_uses,
  (select count(*) from sources) as text_slots,
  exists(select from sources s, args a where s.state='ready' and s.verified_at is not null
    and s.byte_count=a.byte_count and encode(s.digest,'hex')=a.raw_digest_hex
    and exists(select from uses u where u.purpose='archive' and u.id=s.archive_use_id)) as archived_digest_matches,
  (select count(*) from facts) as facts,
  (select f.properties->>'result' from facts f where f.event_name='list_submission_result') as service_result,
  (select count(*) from deltas) as captured_changes,
  (select count(*) from hi.job j join r using(customer_id,channel,scope_id) where j.receipt_id=r.id) as direct_jobs,
  (select count(*) from hi.job j join args a using(customer_id,channel,scope_id,job_type,dedupe_key,processor_version,input_rev)) as jobs_at_input,
  exists(select from deltas d,args a where d.sn=a.sn and d.batch_id=a.parent_id and d.item_id=a.item_id
    and d.operation_id=a.child_id and d.child_ordinal=a.ordinal and d.action=a.action and d.card_subject=a.subject_id
    and exists(select from uses u where u.purpose='analysis' and u.id=d.receipt_use_id and u.permission_id=d.permission_id)
  ) as captured_child_matches;

-- Q3 effective privileges of one installed routine / relation / runtime role
with target as (
  select p.role_name, to_regprocedure(p.routine_signature) as routine, to_regclass(p.relation_name) as relation
  from jsonb_to_record($1::jsonb) as p(role_name text, routine_signature text, relation_name text)
)
select r.oid is not null as role_present, f.oid is not null as routine_present, t.oid is not null as table_present,
  r.rolsuper as role_super, r.rolbypassrls as role_bypassrls,
  has_function_privilege(r.oid,f.oid,'execute') as can_execute, f.prosecdef as definer,
  pg_get_userbyid(f.proowner) as function_owner, o.rolbypassrls as owner_bypassrls, o.rolsuper as owner_super,
  pg_has_role(r.oid,f.proowner,'SET') as can_assume_function_owner,
  has_schema_privilege(r.oid,f.pronamespace,'usage') as function_schema_usage,
  has_schema_privilege(r.oid,t.relnamespace,'usage') as table_schema_usage,
  t.relrowsecurity as rls, t.relforcerowsecurity as force_rls,
  has_any_column_privilege(r.oid,t.oid,'select') as any_column_select,
  has_any_column_privilege(r.oid,t.oid,'insert') as any_column_insert,
  has_any_column_privilege(r.oid,t.oid,'update') as any_column_update,
  has_table_privilege(r.oid,t.oid,'delete') as can_delete,
  has_table_privilege(r.oid,t.oid,'truncate') as can_truncate
from target x left join pg_roles r on r.rolname=x.role_name left join pg_proc f on f.oid=x.routine
left join pg_roles o on o.oid=f.proowner left join pg_class t on t.oid=x.relation;

-- Q4 resolve the three physical constraint names by the actual ordered key pairs
with required(label,src,src_columns,dst,dst_columns) as (values
  ('initial_use','hi.receipt','customer_id,channel,scope_id,id,primary_subject,purpose,permission_id',
    'hi.receipt_use','customer_id,channel,scope_id,receipt_id,source_subject_id,purpose,permission_id'),
  ('child','hi.list_delta','customer_id,sn,operation_id','public.hommio_list_operation','customer_id,sn,operation_id'),
  ('parent','hi.list_delta','customer_id,sn,batch_id','public.hommio_list_operation','customer_id,sn,operation_id')
), found as (
  select x.label,c.conname,c.connamespace,c.condeferrable,c.condeferred,c.convalidated
  from required x join pg_constraint c on c.contype='f'
    and c.conrelid=to_regclass(x.src) and c.confrelid=to_regclass(x.dst)
  where x.src_columns=(select string_agg(a.attname,',' order by k.n) from unnest(c.conkey) with ordinality k(att,n)
    join pg_attribute a on a.attrelid=c.conrelid and a.attnum=k.att)
    and x.dst_columns=(select string_agg(a.attname,',' order by k.n) from unnest(c.confkey) with ordinality k(att,n)
    join pg_attribute a on a.attrelid=c.confrelid and a.attnum=k.att)
)
select x.label, count(f.conname) as matches, min(f.conname::text) as installed_name,
  coalesce(bool_and(f.condeferrable and f.condeferred and f.convalidated and
    (select count(*) from pg_constraint c where c.connamespace=f.connamespace and c.conname=f.conname)=1),false)
    and count(f.conname)=1 as usable
from required x left join found f using(label) group by x.label order by x.label;
