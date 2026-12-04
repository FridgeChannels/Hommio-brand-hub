create or replace view public.hommio_sn_registered with (security_invoker=true) as
  select c.customer_id,o.channel,c.sn,c.created_at,c.box_id
  from public.hommio_card c join public.hommio_box b on (b.customer_id,b.id)=(c.customer_id,c.box_id)
  join public.hommio_order_channel o on (o.customer_id,o.order_id)=(b.customer_id,b.order_id)
  where c.magnet_id is not null and exists(select from public.hommio_card_import i
    where (i.customer_id,i.box_id)=(c.customer_id,c.box_id) and c.sn=any(i.serials));

create function public.hommio_sn_group_editor(p_customer bigint,p_channel text)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object('filters',public.hommio_sn_catalog(p_customer,p_channel),'batches',
   coalesce((select jsonb_agg(jsonb_build_object('id',b.id,'label',b.box_code) order by b.box_code,b.id)
     from public.hommio_box b join public.hommio_order_channel o using(customer_id,order_id)
     where (b.customer_id,o.channel)=(p_customer,p_channel)), '[]'::jsonb))
$$;

-- Incomplete batch selections may be saved as drafts. Foreign or stale boxes never qualify.
create function public.hommio_sn_validate_scope(p_customer bigint,p_channel text,p_groups jsonb,p_draft boolean)
returns void language plpgsql stable set search_path='' as $$
declare g jsonb;
begin
 for g in select value from jsonb_array_elements(p_groups) loop
   if not (g ? 'cardScope' or g ? 'batchIds') then continue; end if;
   if coalesce(g->>'cardScope','') not in ('all','batches') or jsonb_typeof(g->'batchIds') is distinct from 'array' then
     raise exception 'Choose a valid card range.' using errcode='22023';
   end if;
   if (g->>'cardScope'='all' and jsonb_array_length(g->'batchIds')<>0)
     or (not p_draft and g->>'cardScope'='batches' and jsonb_array_length(g->'batchIds')=0) then
     raise exception 'Choose at least one batch for a selected batch range.' using errcode='22023';
   end if;
   if exists(select from jsonb_array_elements_text(g->'batchIds') ids(id)
       left join (select b.id::text as id from public.hommio_box b join public.hommio_order_channel o using(customer_id,order_id)
         where (b.customer_id,o.channel)=(p_customer,p_channel)) allowed using(id)
       group by ids.id having count(*)<>1 or count(allowed.id)<>1) then
     raise exception 'Choose batches from the current channel.' using errcode='22023';
   end if;
 end loop;
end $$;

create function public.hommio_sn_check_draft_scope() returns trigger language plpgsql set search_path='' as $$
begin
 perform public.hommio_sn_validate_scope(new.customer_id,new.channel,new.draft_payload->'audienceGroups',true);
 return new;
end $$;

create trigger hommio_sn_check_draft_scope before insert or update of draft_payload on public.hommio_campaign
for each row when (new.draft_payload->>'audienceVersion'='sn-v1' and new.draft_payload->>'audienceMode'='groups')
execute function public.hommio_sn_check_draft_scope();

create function public.hommio_sn_group_match(p_facts jsonb,p_group jsonb,p_box uuid) returns boolean
language sql immutable set search_path='' as $$
 select p_group->>'type'='custom' and case coalesce(p_group->>'cardScope','all')
     when 'all' then true when 'batches' then (p_group->'batchIds') ? p_box::text else false end
   and ((p_group->>'cardScope' in ('all','batches') and p_group->'filters'='[]'::jsonb)
     or exists(select from jsonb_array_elements(p_group->'filters') c
   where jsonb_array_length(c)>0 and not exists(select from jsonb_array_elements(c) r where not public.hommio_sn_matches(p_facts,r))))
   and not exists(select from jsonb_array_elements(p_group->'exclusions') c where jsonb_array_length(c)>0
     and not exists(select from jsonb_array_elements(c) r where not public.hommio_sn_matches(p_facts,r)))
   and not exists(select from jsonb_array_elements(p_group->'exclusions') c cross join lateral jsonb_array_elements(c) r
     where not p_facts ? (r->>'filter'))
$$;

create or replace function public.hommio_sn_validate_groups(p_groups jsonb) returns void
language plpgsql stable set search_path='' as $$
declare g jsonb; clause jsonb; r jsonb; d public.hommio_sn_dimension; op text;
begin
 if jsonb_typeof(p_groups) is distinct from 'array' or jsonb_array_length(p_groups) not between 1 and 20 then
   raise exception 'Choose one to twenty audiences.' using errcode='22023'; end if;
 for g in select value from jsonb_array_elements(p_groups) loop
   if g->>'type' is distinct from 'custom' or coalesce(g->>'id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
     or length(btrim(coalesce(g->>'name',''))) not between 1 and 100 or jsonb_typeof(g->'filters') is distinct from 'array'
     or (jsonb_array_length(g->'filters')>8 or (jsonb_array_length(g->'filters')=0 and coalesce(g->>'cardScope','') not in ('all','batches')))
     or jsonb_typeof(g->'exclusions') is distinct from 'array' or jsonb_array_length(g->'exclusions')>8 then
     raise exception 'Complete each named audience.' using errcode='22023'; end if;
   for clause in select value from jsonb_array_elements((g->'filters')||(g->'exclusions')) loop
     if jsonb_typeof(clause) is distinct from 'array' or jsonb_array_length(clause) not between 1 and (case when g ? 'cardScope' then 13 else 12 end) then
       raise exception 'Complete every filter.' using errcode='22023'; end if;
     for r in select value from jsonb_array_elements(clause) loop
       select * into d from public.hommio_sn_dimension where key=r->>'filter';
       op:=r->>'operator';
       if not found or op is null or (d.multiple and op not in ('any','all','none','contains','not_contains'))
         or (not d.multiple and op not in ('is','is_not'))
         or jsonb_typeof(r->'values') is distinct from 'array' or jsonb_array_length(r->'values') not between 1 and 20
         or (op in ('is','is_not','contains','not_contains') and jsonb_array_length(r->'values')<>1)
         or exists(select from jsonb_array_elements(r->'values') x where jsonb_typeof(x)<>'string'
           or length(btrim(x#>>'{}')) not between 1 and 260
           or (d.choices is not null and not (x#>>'{}')=any(d.choices))
           or (d.key='shopping_list_interest' and (x#>>'{}') !~ '^(item|product|category):.+$')) then
         raise exception 'Invalid audience dimension, operator or value.' using errcode='22023'; end if;
     end loop;
   end loop;
 end loop;
 if exists(select from jsonb_array_elements(p_groups) entry group by entry->>'id' having count(*)>1) then
   raise exception 'Each audience needs a unique ID.' using errcode='22023'; end if;
end $$;

create or replace function public.hommio_sn_count_groups(p_customer bigint,p_channel text,p_groups jsonb)
returns jsonb language sql stable set search_path='' as $$
 with groups as (select value g,ord from jsonb_array_elements(p_groups) with ordinality x(value,ord)),
 cards as materialized (select c.sn,c.box_id,public.hommio_sn_facts(p_customer,p_channel,c.sn) tags from public.hommio_sn_registered c
    where (c.customer_id,c.channel)=(p_customer,p_channel)),
 hits as materialized (select c.sn,g.ord from cards c cross join groups g where public.hommio_sn_group_match(c.tags,g.g,c.box_id)),
 report as (select g.ord,jsonb_build_object('id',g.g->>'id','matching',count(h.sn),'final',count(h.sn),'excluded',0) entry
    from groups g left join hits h using(ord) group by g.ord,g.g)
 select jsonb_build_object('allMatches',true,'groups',coalesce((select jsonb_agg(entry order by ord) from report),'[]'),
   'eligible',(select count(*) from cards),'matching',(select count(*) from hits),'unique',(select count(distinct sn) from hits),
   'overlapping',(select count(*) from (select sn from hits group by sn having count(*)>1) s),'lastUpdated',now(),'previewedAt',now())
$$;

create or replace function public.hommio_sn_preview(p_customer bigint,p_channel text,p_groups jsonb)
returns jsonb language plpgsql stable set search_path='' as $$
begin
 perform public.hommio_sn_validate_groups(p_groups);
 perform public.hommio_sn_validate_scope(p_customer,p_channel,p_groups,false);
 return public.hommio_sn_count_groups(p_customer,p_channel,p_groups);
end $$;

create or replace function public.hommio_sn_preview_card(p_customer bigint,p_channel text,p_sn text,p_groups jsonb)
returns jsonb language plpgsql stable set search_path='' as $$
begin
 perform public.hommio_sn_validate_groups(p_groups);
 perform public.hommio_sn_validate_scope(p_customer,p_channel,p_groups,false);
 return (
 with facts as materialized (select public.hommio_sn_facts(p_customer,p_channel,p_sn) as tags,c.box_id
   from public.hommio_sn_registered c where (c.customer_id,c.channel,c.sn)=(p_customer,p_channel,p_sn))
 select coalesce(jsonb_agg(jsonb_build_object('id',g->>'id','name',g->>'name','experience',g->'experience') order by ord),'[]')
 from facts cross join lateral jsonb_array_elements(p_groups) with ordinality groups(g,ord)
 where public.hommio_sn_group_match(tags,g,box_id));
end $$;

create or replace function public.hommio_sn_memberships(p_customer bigint,p_channel text,p_sn text)
returns table(campaign_id uuid,group_id uuid,experience jsonb,group_position bigint)
language sql stable set search_path='' as $$
 with campaigns as materialized (select k.id,k.sn_groups from public.hommio_campaign k
    where (k.customer_id,k.channel)=(p_customer,p_channel) and k.status='published' and k.sn_groups is not null
      and now() between k.starts_at and k.ends_at),
 facts as materialized (select public.hommio_sn_facts(p_customer,p_channel,p_sn) tags,c.box_id
    from public.hommio_sn_registered c where (c.customer_id,c.channel,c.sn)=(p_customer,p_channel,p_sn) and exists(select from campaigns))
 select k.id,(g->>'id')::uuid,g->'experience',ord
 from facts cross join campaigns k cross join lateral jsonb_array_elements(k.sn_groups) with ordinality groups(g,ord)
 where public.hommio_sn_group_match(tags,g,box_id)
$$;

revoke all on function public.hommio_sn_group_editor(bigint,text) from public,anon,authenticated;
grant execute on function public.hommio_sn_group_editor(bigint,text) to service_role;

revoke all on function public.hommio_sn_validate_scope(bigint,text,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.hommio_sn_validate_scope(bigint,text,jsonb,boolean) to service_role;

revoke all on function public.hommio_sn_check_draft_scope() from public,anon,authenticated;
grant execute on function public.hommio_sn_check_draft_scope() to service_role;

revoke all on function public.hommio_sn_group_match(jsonb,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.hommio_sn_group_match(jsonb,jsonb,uuid) to service_role;
