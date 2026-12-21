-- Local Brand Hub card analytics. Only the service RPC can access these tables.
begin;
create table hi.card_group_version (
 customer_id bigint not null,channel text not null check(channel='dtc'),scope_id uuid not null,group_id uuid not null,
 version integer not null check(version>0),label text not null,rule jsonb not null,created_at timestamptz not null default statement_timestamp(),
 primary key(customer_id,channel,scope_id,group_id,version),
 foreign key(customer_id,channel,scope_id) references hi.scope
);
create table hi.card_group_observation (
 customer_id bigint not null,channel text not null,scope_id uuid not null,group_id uuid not null,version integer not null,
 subject_id uuid not null,state text not null check(state in ('included','excluded','unknown')),reason text not null,
 observed_at timestamptz not null default statement_timestamp(),
 primary key(customer_id,channel,scope_id,group_id,version,subject_id,observed_at),
 foreign key(customer_id,channel,scope_id,group_id,version) references hi.card_group_version,
 foreign key(customer_id,channel,scope_id,subject_id) references hi.subject
);
alter table hi.card_group_version enable row level security;
alter table hi.card_group_observation enable row level security;
revoke all on hi.card_group_version,hi.card_group_observation from public,anon,authenticated,service_role;

-- Verified commercial event counts are lower bounds. Missing events cannot prove exclusion.
create or replace function hi.card_group_condition(clause jsonb,metrics jsonb) returns boolean
language sql immutable set search_path='' as $$
 select case when n is null then null when n >= (clause->>'min')::integer then true
             when clause->>'metric' in ('pending','external_member') then false end
 from (select (metrics->>clause::text)::numeric n) x
$$;

create or replace function public.hommio_card_groups(k bigint,sc uuid,op text,g uuid,expected integer,title text,expression jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare latest hi.card_group_version; answer jsonb; clause jsonb;
begin
 if op='stores' then
   return (select coalesce(jsonb_agg(jsonb_build_object('id',scope_id,'name',store_ref) order by store_ref,scope_id),'[]')
     from hi.scope where customer_id=k and channel='dtc' and scope_kind='store' and state='active');
 end if;
 if not exists(select from hi.scope where (customer_id,channel,scope_id,scope_kind,state)=(k,'dtc',sc,'store','active')) then return null; end if;
 if op='list' then
   return (select coalesce(jsonb_agg(jsonb_build_object('id',group_id,'version',version,'name',label,'rule',rule)
     order by label,group_id),'[]') from (select distinct on(group_id) * from hi.card_group_version
     where (customer_id,channel,scope_id)=(k,'dtc',sc) order by group_id,version desc) q);
 end if;
 if g is null or op not in ('save','refresh','preview','versions','history') then raise invalid_parameter_value; end if;
 if op in ('save','refresh') then perform pg_advisory_xact_lock(hashtextextended(k::text||sc::text||g::text,0)); end if;
 select * into latest from hi.card_group_version where (customer_id,channel,scope_id,group_id)=(k,'dtc',sc,g) order by version desc limit 1;
 if op='versions' then return (select coalesce(jsonb_agg(jsonb_build_object('version',version,'name',label,'rule',rule,'savedAt',created_at) order by version desc),'[]')
   from hi.card_group_version where (customer_id,channel,scope_id,group_id)=(k,'dtc',sc,g)); end if;
 if op='history' then
   return (select coalesce(jsonb_agg(to_jsonb(h) order by observed_at desc,version desc),'[]') from (
     select max(observed_at) observed_at,version,reason,count(*) observations from hi.card_group_observation
     where (customer_id,channel,scope_id,group_id)=(k,'dtc',sc,g)
     group by version,reason,date_trunc('minute',observed_at) order by max(observed_at) desc,version desc limit 100) h);
 end if;
 if op='save' then
   if title is null or length(btrim(title)) not between 1 and 100 or jsonb_typeof(expression) is distinct from 'object'
      or expression-array['unit','include','exclude']<>'{}'::jsonb or jsonb_typeof(expression->'include') is distinct from 'array'
      or coalesce(expression->>'unit','card') not in ('card','person') or jsonb_typeof(expression->'exclude') is distinct from 'array' then raise invalid_parameter_value; end if;
   if jsonb_array_length(expression->'include') not between 1 and 8 or jsonb_array_length(expression->'exclude')>8 then raise invalid_parameter_value; end if;
   for clause in select value from jsonb_array_elements((expression->'include')||(expression->'exclude')) loop
     if jsonb_typeof(clause) is distinct from 'object' or clause-array['metric','min','days','placement','product','group']<>'{}'::jsonb or
       coalesce(clause->>'metric','') not in ('pending','product_impression','recommendation_click','cart_add','cart_remove','purchase_cta_click','paid_orders','external_member')
       or ((clause->>'metric' in ('paid_orders','external_member')) is distinct from (coalesce(expression->>'unit','card')='person'))
       or (clause->>'metric'='external_member' and (coalesce(clause->>'group','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' or clause->>'min'<>'1' or clause ? 'days'))
       or (clause->>'metric'<>'external_member' and clause ? 'group') or (coalesce(expression->>'unit','card')='person' and clause ?|array['product','placement'])
       or (clause ? 'days' and coalesce(clause->>'days','') not in ('1','7','30','90'))
       or (clause ? 'placement' and coalesce(clause->>'placement','') not in ('banner','product_list'))
       or (clause ? 'product' and coalesce(clause->>'product','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
       or (clause->>'metric'='pending' and clause ?| array['days','placement','product'])
       or jsonb_typeof(clause->'min') is distinct from 'number' or clause->>'min' !~ '^[1-9][0-9]{0,4}$' then raise invalid_parameter_value; end if;
   end loop;
   if (latest.version,latest.label,latest.rule) is not distinct from (expected+1,btrim(title),expression) then return jsonb_build_object('version',latest.version); end if;
   if latest.version is not null and coalesce(latest.rule->>'unit','card')<>coalesce(expression->>'unit','card') then raise invalid_parameter_value;end if;
   if coalesce(latest.version,0) is distinct from expected then raise serialization_failure; end if;
   insert into hi.card_group_version values(k,'dtc',sc,g,expected+1,btrim(title),expression,statement_timestamp());
   return jsonb_build_object('version',expected+1);
 end if;
 if latest.version is null then return null; end if;
 if latest.version is distinct from expected then raise serialization_failure; end if;
 with cards as materialized (
   select c.id,case when c.kind='person' then c.id::text else c.sn end sn from hi.subject c
   where (c.customer_id,c.channel,c.scope_id,c.kind)=(k,'dtc',sc,coalesce(latest.rule->>'unit','card'))
    and c.started_at<=statement_timestamp() and c.revoked_at is null and (c.expires_at is null or c.expires_at>statement_timestamp())
    and (c.kind='person' or exists(select from public.hommio_card_context(c.sn) x where (x.customer_id,x.channel)=(k,'dtc')))
 ), activity as materialized (
   select f.card_subject,f.event_name,f.placement,f.properties->>'product_id' product,f.source_at
   from hi.usable_commerce_fact f join cards c on c.id=f.card_subject where (f.customer_id,f.channel,f.scope_id)=(k,'dtc',sc)
   and f.source_at>statement_timestamp()-interval '2160 hours' and f.source_at<=statement_timestamp()
 ), clauses as (
   select distinct value item from jsonb_array_elements((latest.rule->'include')||(latest.rule->'exclude'))
 ), inputs as materialized (
   select c.id,c.sn, jsonb_object_agg(cl.item::text,case when latest.rule->>'unit'='person' then hi.group_person_number(k,sc,c.id,cl.item)
       when cl.item->>'metric'='pending' then
     (public.hommio_list_evidence(k,'dtc',c.id,null)->>'result')::numeric else nullif((
       select count(*) from activity a where a.card_subject=c.id and a.event_name=cl.item->>'metric'
       and a.source_at>statement_timestamp()-coalesce((cl.item->>'days')::int,30)*interval '24 hours'
       and (not cl.item ? 'product' or a.product=cl.item->>'product')
       and (not cl.item ? 'placement' or a.placement=cl.item->>'placement')),0) end) metrics,
     case when latest.rule->>'unit'='person' then hi.group_person_number(k,sc,c.id,'{"metric":"paid_orders","days":30}')>0 else
      exists(select from activity a where a.card_subject=c.id and a.event_name='cart_add' and a.source_at>statement_timestamp()-interval '720 hours') end added
   from cards c cross join clauses cl group by c.id,c.sn
 ), classified as materialized (
   select id,sn,added,metrics,case when true=any(exc) or false=any(inc) then 'excluded'
      when array_position(inc,null) is not null or array_position(exc,null) is not null then 'unknown'
      else 'included' end state
   from inputs cross join lateral (select array(select hi.card_group_condition(value,metrics) from jsonb_array_elements(latest.rule->'include')) inc,
     array(select hi.card_group_condition(value,metrics) from jsonb_array_elements(latest.rule->'exclude')) exc) predicates
 ), changes as (
   select c.id,c.state,case when prev.version is null then 'first_observation' when prev.version<>latest.version then 'rule_changed'
     when c.state='unknown' then 'coverage_lost' when c.state='included' then 'entered'
     when prev.state='included' then 'exited' else 'confirmed_exclusion' end reason from classified c
   left join lateral (select o.state,o.version from hi.card_group_observation o where
     (o.customer_id,o.channel,o.scope_id,o.group_id,o.subject_id)=(k,'dtc',sc,g,c.id) order by version desc,observed_at desc limit 1) prev on true
   where (prev.version,prev.state) is distinct from (latest.version,c.state)
 ), written as (
   insert into hi.card_group_observation select k,'dtc',sc,g,latest.version,id,state,reason,clock_timestamp() from changes where op='refresh' returning reason
 ), rates as (
   select state,count(*) cards,count(*) filter(where added) observed_cart_add from classified group by state
 )
 select jsonb_build_object('version',latest.version,'unit',coalesce(latest.rule->>'unit','card'),'included',count(*) filter(where state='included'),'excluded',count(*) filter(where state='excluded'),
   'unknown',count(*) filter(where state='unknown'),'total',count(*),'changes',(select count(*) from written),
   'transitions',(select coalesce(jsonb_object_agg(reason,n),'{}') from (select reason,count(*) n from written group by reason) t),
   'members',(select coalesce(jsonb_agg(jsonb_build_object('sn',x.sn,'state',x.state,'conditions',
     (select jsonb_agg(jsonb_build_object('condition',cl.item,'observed',x.metrics->(cl.item::text),'matches',hi.card_group_condition(cl.item,x.metrics)) order by cl.item::text)
      from clauses cl)) order by x.sn),'[]') from (select * from classified order by sn limit 100) x),
   'comparison',(select coalesce(jsonb_agg(to_jsonb(rates) order by state),'[]') from rates)) into answer from classified;
 return answer;
end $$;
revoke all on function hi.card_group_condition(jsonb,jsonb),public.hommio_card_groups(bigint,uuid,text,uuid,integer,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.hommio_card_groups(bigint,uuid,text,uuid,integer,text,jsonb) to service_role;
notify pgrst,'reload schema';
commit;
