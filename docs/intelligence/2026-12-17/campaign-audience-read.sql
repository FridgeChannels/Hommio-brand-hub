-- H02-S, design only. Both statements take one trusted, server-built JSON parameter.
-- Q1: classify one observation at seal time. A null basis means no personal row.
with observation as (
  select * from jsonb_to_record($1::jsonb) as o(
    coverage text, mode text, signal text, attributable boolean, applies boolean, requested_pair boolean,
    item_verified boolean, explicit_negative_supported boolean, terminal_page boolean, absence_proven boolean,
    consistency text, source_as_of timestamptz, validation_ref text)
), classified as (
  select case
    when attributable is not true or applies is not true or coverage is null
      or coverage not in ('complete','partial','failed') then null
    when coverage in ('complete','partial') and item_verified is true and nullif(trim(validation_ref),'') is not null
      and signal='listed' then 'listed'
    when coverage in ('complete','partial') and item_verified is true and nullif(trim(validation_ref),'') is not null
      and signal='negative_statement' and explicit_negative_supported is true then 'explicit_nonmember'
    when signal='not_listed' and requested_pair is true and coverage='complete' and mode in ('baseline','reconcile')
      and terminal_page is true and absence_proven is true and consistency in ('confirmed_scope','stable_snapshot')
      and source_as_of is not null and nullif(trim(validation_ref),'') is not null then 'absent_in_scope'
    when requested_pair is true then 'unresolved'
    else null end as basis
  from observation
)
select basis, case when basis='listed' then 'yes' when basis in ('explicit_nonmember','absent_in_scope') then 'no'
                   when basis='unresolved' then 'unknown' end as result
from classified;

-- Q2: one externally sourced audience version, at a single serving time.
-- Keep all source slots; loss of a local resolution or observation yields unknown.
with input as (
  select $1::jsonb as p
), req as (
  select p, p->'audiences' as audience, p->'context' as ctx from input
), lists as (
  select r.*,s.role,r.audience->s.key as ids from req r
  cross join (values ('include','included'),('exclude','excluded')) s(role,key)
), slots as (
  select l.role,g.n-1 as ordinal,g.id from lists l cross join lateral jsonb_array_elements(
    case when jsonb_typeof(l.ids)='array' then l.ids else '[]'::jsonb end
  ) with ordinality as g(id,n)
), resolutions as (
  select t.* from req r cross join lateral jsonb_to_recordset(
    case when jsonb_typeof(r.p->'references')='array' then r.p->'references' else '[]'::jsonb end
  ) as t(brand text,channel text,store text,account text,audience_version text,
    role text, ordinal bigint, remote_id text, kind text, group_id text, group_version text)
  where (t.brand,t.channel,t.store,t.account,t.audience_version)=
    (r.ctx->>'brand',r.ctx->>'channel',r.ctx->>'store',r.ctx->>'account',r.ctx->>'audience_version')
), observations as (
  select m.* from req r cross join lateral jsonb_to_recordset(
    case when jsonb_typeof(r.p->'members')='array' then r.p->'members' else '[]'::jsonb end
  ) as m(
    brand text,channel text,store text,account text,subject text,purpose text,kind text,group_id text,group_version text,
    current_result text,usable_until timestamptz)
  where (m.brand,m.channel,m.store,m.account,m.subject,m.purpose)=
    (r.ctx->>'brand',r.ctx->>'channel',r.ctx->>'store',r.ctx->>'account',r.ctx->>'subject',r.ctx->>'purpose')
    and m.usable_until>(r.ctx->>'at')::timestamptz
), terms as (
  select s.role,s.ordinal,
    case when count(v.group_id)=1 and count(m.group_id)=1 then min(m.current_result) else 'unknown' end as result
  from slots s left join resolutions v on v.role=s.role and v.ordinal=s.ordinal and to_jsonb(v.remote_id)=s.id
    and v.kind in ('segment','list') and v.group_version is not null
  left join observations m on (m.kind,m.group_id,m.group_version)=(v.kind,v.group_id,v.group_version)
  group by s.role,s.ordinal
)
select case
  when (p->>'context_ok')::boolean is not true or (p->>'local_publishable')::boolean is not true then 'unavailable'
  when (p->>'audience_current_complete')::boolean is not true or ctx->>'audience_version' is null
    or jsonb_typeof(audience->'included') is distinct from 'array'
    or jsonb_typeof(audience->'excluded') is distinct from 'array' then 'audience_unknown'
  when exists(select from terms where role='exclude' and result='yes') then 'excluded'
  when not exists(select from terms where role='include') then 'no_inclusion'
  when not exists(select from terms where role='include' and result is distinct from 'no') then 'not_included'
  when exists(select from terms where role='exclude' and result is distinct from 'no') then 'exclusion_unknown'
  when not exists(select from terms where role='include' and result='yes') then 'inclusion_unknown'
  else 'eligible' end as decision
from req;
