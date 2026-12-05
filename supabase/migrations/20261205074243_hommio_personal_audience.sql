-- Each provider directory is scoped to the active, authorized Shopify store. Only opaque IDs are saved in rules.
insert into public.hommio_dimension_def(key,label,channels,grain,filterable)
values ('toki_tier','TOKI membership tier',array['dtc'],'customer',true),
       ('klaviyo_segment','Klaviyo segment',array['dtc'],'customer',true);
insert into public.hommio_sn_dimension(key,position,choices,multiple,source)
values ('toki_tier',14,null,false,'Current Shopify customer · TOKI primary membership'),
       ('klaviyo_segment',15,null,true,'Current Shopify customer · Klaviyo segment membership');

create function public.hommio_personal_options(p_customer bigint,p_channel text)
returns table(key text,id text,label text) language sql stable set search_path='' as $$
 select 'toki_tier',t.tier_id,t.name from public.hommio_toki_membership t
 join public.hommio_integration i on i.customer_id=t.customer_id and i.provider='toki' and i.status='ready'
 join public.customer_shopify_config s on s.customer_id=t.customer_id and s.status='active'
 where p_channel='dtc' and t.customer_id=p_customer and t.is_active
   and lower(s.shop_domain)=lower(t.shop_domain) and lower(i.toki_shop_domain)=lower(t.shop_domain)
 union all select 'klaviyo_segment',k.segment_id,k.name from public.hommio_klaviyo_audience_catalog(p_customer) k where p_channel='dtc'
$$;

alter function public.hommio_sn_catalog(bigint,text) rename to hommio_card_dimension_catalog;
create function public.hommio_sn_catalog(p_customer bigint,p_channel text) returns jsonb language sql stable set search_path='' as $$
 with available as materialized (select * from public.hommio_personal_options(p_customer,p_channel))
 select coalesce(jsonb_agg(case when row->>'key' in ('toki_tier','klaviyo_segment')
   then row||jsonb_build_object('options',(select jsonb_agg(jsonb_build_object('label',v.label,'value',v.id) order by v.label,v.id)
     from available v where v.key=row->>'key'),'covered',null,'personal',true)
   else row end order by ord),'[]'::jsonb)
 from jsonb_array_elements(public.hommio_card_dimension_catalog(p_customer,p_channel)) with ordinality r(row,ord)
 where row->>'key' not in ('toki_tier','klaviyo_segment') or exists(select from available v where v.key=row->>'key')
$$;

create function public.hommio_personal_filters(p_groups jsonb) returns table(key text, ids jsonb)
language sql immutable set search_path='' as $$
 select r->>'filter',r->'values' from jsonb_array_elements(p_groups) g
 cross join lateral jsonb_array_elements(coalesce(g->'filters','[]')||coalesce(g->'exclusions','[]')) clause
 cross join lateral jsonb_array_elements(clause) r where r->>'filter' in ('toki_tier','klaviyo_segment')
$$;

alter function public.hommio_sn_validate_scope(bigint,text,jsonb,boolean) rename to hommio_validate_batch_scope;
create function public.hommio_sn_validate_scope(p_customer bigint,p_channel text,p_groups jsonb,p_draft boolean)
returns void language plpgsql stable set search_path='' as $$
begin
 perform public.hommio_validate_batch_scope(p_customer,p_channel,p_groups,p_draft);
 if exists(select from public.hommio_personal_filters(p_groups)) and exists(
   with available as materialized (select * from public.hommio_personal_options(p_customer,p_channel))
   select from public.hommio_personal_filters(p_groups) r cross join lateral jsonb_array_elements_text(r.ids) v(id)
   where not exists(select from available a where (a.key,a.id)=(r.key,v.id))) then
   raise exception 'Choose active membership tiers and segments in this store.' using errcode='22023';
 end if;
end $$;

-- Carry the rich personal context through existing atomic list/submit queries only within this RPC transaction.
alter function public.hommio_sn_facts(bigint,text,text) rename to hommio_household_facts;
create function public.hommio_sn_facts(p_customer bigint,p_channel text,p_sn text) returns jsonb language sql stable set search_path='' as $$
 select public.hommio_household_facts(p_customer,p_channel,p_sn) || case when p_channel='dtc'
   and ctx->>'sn'=p_sn and ctx->>'owner'=p_customer::text then ctx->'facts' else '{}'::jsonb end
 from (select nullif(current_setting('hommio.audience_context',true),'')::jsonb ctx) c
$$;

create function public.hommio_personal_known(p_customer bigint,p_channel text,p_facts jsonb)
returns jsonb language sql stable set search_path='' as $$
 select p_facts||coalesce(jsonb_object_agg('_available_'||key,ids),'{}'::jsonb)
 from (select key,jsonb_agg(id) ids from public.hommio_personal_options(p_customer,p_channel)
 where p_facts ? key group by key) grouped
$$;

create function public.hommio_card_audience_needs(p_customer bigint,p_channel text,p_area text)
returns jsonb language sql stable set search_path='' as $$
 with groups as (
   select k.sn_groups from public.hommio_campaign k where p_channel='dtc' and p_area in ('home','reward')
     and (k.customer_id,k.channel)=(p_customer,p_channel) and k.status='published' and now() between k.starts_at and k.ends_at
   union all select s.sn_groups from public.hommio_survey s where p_channel='dtc' and p_area in ('survey','reward')
     and (s.customer_id,s.channel)=(p_customer,p_channel) and coalesce(s.lifecycle_state,'scheduled')='scheduled' and now() between s.starts_at and s.ends_at
 ) select coalesce(jsonb_object_agg(key,true),'{}'::jsonb) from groups cross join lateral public.hommio_personal_filters(sn_groups)
$$;

create function public.hommio_card_target_context(p_sn text,p_area text) returns jsonb language sql stable set search_path='' as $$
 select to_jsonb(c)||jsonb_build_object('needs',public.hommio_card_audience_needs(c.customer_id,c.channel,p_area))
 from public.hommio_card_program_context(p_sn) c
$$;

create function public.hommio_card_personal_action(p_action text,p_sn text,p_hash text,p_facts jsonb,p_tier text default null,
 p_shopper text default null,p_id uuid default null,p_operation uuid default null,p_answers jsonb default null,p_ids uuid[] default null,p_reward jsonb default null)
returns jsonb language plpgsql set search_path='' as $$
declare c record; facts jsonb:='{}'; model jsonb;
begin
 select * into c from public.hommio_card_program_context(p_sn);
 if not found or c.channel<>'dtc' then return null; end if;
 if exists(select from public.hommio_device_session s join public.customer_shopify_config store
   on store.customer_id=s.customer_id and lower(store.shop_domain)=lower(s.shop_domain) and store.status='active'
   where (s.customer_id,s.sn,s.token_hash)=(c.customer_id,p_sn,p_hash) and s.expires_at>now()) then
   facts:=jsonb_strip_nulls(jsonb_build_object('toki_tier',case when c.toki then p_facts->'toki_tier' end,
     'klaviyo_segment',p_facts->'klaviyo_segment'));
   if facts<>'{}' then facts:=public.hommio_personal_known(c.customer_id,c.channel,facts); end if;
 end if;
 perform set_config('hommio.audience_context',jsonb_build_object('owner',c.customer_id,'sn',p_sn,'facts',facts)::text,true);
 case p_action
 when 'home' then model:=case when c.toki then public.hommio_toki_storefront_home(p_sn,p_hash,p_tier) else public.hommio_storefront_home(p_sn) end;
 when 'offers' then
   if c.toki then model:='[]';
   else select coalesce(jsonb_agg(to_jsonb(o)-'ordinality' order by ordinality),'[]') into model
     from public.hommio_card_coupon_offers(c.customer_id,p_sn) with ordinality as o; end if;
 when 'claim' then model:=to_jsonb(case when c.toki then 'unavailable' else public.hommio_claim_card_coupon(c.customer_id,p_sn,p_id) end);
 when 'list' then model:=case when c.toki then public.hommio_toki_earn_surveys(p_sn,p_id,p_hash,p_tier) else public.hommio_earn_surveys(p_sn,p_id) end;
 when 'submit' then
   if c.toki then
     perform set_config('hommio.toki_activity_delivery','native',true);
     model:=public.hommio_submit_toki_survey(p_sn,p_id,p_operation,p_answers,p_hash,p_shopper,p_tier);
   else model:=public.hommio_submit_earn_survey(p_sn,p_id,p_operation,p_answers); end if;
 when 'reward_submit' then
   if not exists(select from public.fc_user_identity fc join public.hommio_device_session d
     on d.customer_id=fc.customer_id and lower(d.shop_domain)=lower(fc.shop_domain)
     and regexp_replace(d.shopify_customer_id,'^gid://shopify/Customer/','')=regexp_replace(fc.shopify_customer_id,'^gid://shopify/Customer/','')
     where fc.customer_id=c.customer_id and fc.fc_user_id=p_reward->>'actor' and d.sn=p_sn and d.token_hash=p_hash and d.expires_at>now()) then
     perform set_config('hommio.audience_context','',true);
   end if;
   model:=public.hommio_submit_campaign_survey(c.customer_id,c.channel,p_sn,p_id,(p_reward->>'campaign')::uuid,
     (p_reward->>'coupon')::uuid,p_reward->>'actor',(p_reward->>'magnet')::bigint,p_answers);
 when 'reward_options' then
   select jsonb_build_object('surveys',coalesce(jsonb_agg(id),'[]'),'campaigns',coalesce(public.hommio_home(p_sn)->'campaignIds','[]')) into model
   from public.hommio_sn_reward_surveys(c.customer_id,c.channel,p_sn,p_ids) r(id);
 else raise exception 'Invalid audience action' using errcode='22023'; end case;
 perform set_config('hommio.audience_context','',true);
 return model;
end $$;

-- Coverage for a household cannot establish which signed-in customer will tap that card.
alter function public.hommio_sn_count_groups(bigint,text,jsonb) rename to hommio_count_household_groups;
create function public.hommio_sn_count_groups(p_customer bigint,p_channel text,p_groups jsonb)
returns jsonb language plpgsql stable set search_path='' as $$
declare report jsonb; uncertain jsonb;
begin
 report:=public.hommio_count_household_groups(p_customer,p_channel,p_groups);
 select jsonb_agg(g->>'id') into uncertain from jsonb_array_elements(p_groups) g
 where exists(select from public.hommio_personal_filters(jsonb_build_array(g)));
 if uncertain is null then return report; end if;
 return report||jsonb_build_object('matching',null,'unique',null,'overlapping',null,'groups',(
   select jsonb_agg(case when uncertain ? (r->>'id') then r||'{"matching":null,"final":null,"requiresLogin":true}'::jsonb else r end order by ord)
   from jsonb_array_elements(report->'groups') with ordinality x(r,ord)));
end $$;

-- Unknown provider evidence or a retired filter value cannot match a negative condition or an exclusion.
alter function public.hommio_sn_matches(jsonb,jsonb) rename to hommio_fact_matches;
create function public.hommio_sn_matches(p_facts jsonb,p_rule jsonb) returns boolean language sql immutable set search_path='' as $$
 select public.hommio_fact_matches(p_facts,p_rule) and case when p_rule->>'filter' in ('toki_tier','klaviyo_segment')
   then coalesce((p_facts->('_available_'||(p_rule->>'filter'))) @> (p_rule->'values'),false) else true end
$$;

alter function public.hommio_sn_group_match(jsonb,jsonb,uuid) rename to hommio_household_group_match;
create function public.hommio_sn_group_match(p_facts jsonb,p_group jsonb,p_box uuid) returns boolean
language sql immutable set search_path='' as $$
 select public.hommio_household_group_match(p_facts,p_group,p_box) and not exists(
   select from public.hommio_personal_filters(jsonb_build_array(p_group||jsonb_build_object('filters','[]'::jsonb))) r
   where not coalesce(p_facts ? r.key and (p_facts->('_available_'||r.key)) @> r.ids,false))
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
     if jsonb_typeof(clause) is distinct from 'array' or jsonb_array_length(clause) not between 1 and (case when g ? 'cardScope' then 15 else 12 end) then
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

create function public.hommio_profile_surveys(p_customer bigint,p_box uuid,p_facts jsonb,p_at timestamptz)
returns jsonb language sql stable set search_path='' as $$
 with candidates as (
   select s.id,s.title,s.repeat_days,s.ends_at,case
     when s.lifecycle_state='draft' then 'Draft'
     when s.lifecycle_state='paused' then 'Paused'
     when s.starts_at is null or s.ends_at is null then 'Unscheduled'
     when s.starts_at>p_at then 'Not started'
     when s.ends_at<=p_at then 'Ended'
     when s.sn_groups is not null and not exists(select from jsonb_array_elements(s.sn_groups) g where public.hommio_sn_group_match(p_facts,g,p_box))
       then 'Audience conditions do not match'
     when exists(select from public.hommio_audience_rule r where (r.customer_id,r.owner_type,r.owner_id)=(p_customer,'survey',s.id)
       and not coalesce(case when r.kind='batch' then r.box_id=p_box
         when r.dimension_key='membership_tier' then exists(select from public.hommio_personal_options(p_customer,'dtc') o
           where o.key='toki_tier' and p_facts->'toki_tier' ? o.id and lower(o.label)=lower(r.value))
         when r.kind='dimension' then public.hommio_sn_matches(p_facts,coalesce(r.sn_filter,
           jsonb_build_object('filter',r.dimension_key,'operator','is','values',jsonb_build_array(r.value)))) else false end,false))
       then 'Audience conditions do not match'
     when exists(select from public.hommio_content_block b join public.hommio_campaign k on (k.id,k.customer_id,k.channel)=(b.owner_id,p_customer,'dtc')
       where b.owner_type='campaign' and b.customer_id=p_customer and b.block_type='survey_coupon_reward' and b.payload->>'surveyId'=s.id::text
       and k.status='published' and p_at between k.starts_at and k.ends_at) then 'Shown with the associated campaign'
     when not exists(select from public.hommio_survey_question q where q.survey_id=s.id) then 'Missing questions'
   end reason from public.hommio_survey s where (s.customer_id,s.channel)=(p_customer,'dtc')
 ) select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title,'reason',reason,'repeatDays',repeat_days) order by ends_at,id),'[]') from candidates
$$;

create or replace function public.hommio_profile_preview(p_customer bigint,p_channel text,p_box uuid,p_facts jsonb,
 p_at timestamptz,p_draft jsonb) returns jsonb language plpgsql stable set search_path='' as $$
declare brand text; published jsonb; projected jsonb; d jsonb; issue text; source_id uuid; stable_id uuid;
 dim record; legacy_tier text; at_time timestamptz:=coalesce(p_at,now());
begin
 select coalesce(nullif(btrim(nickname),''),'Hommio') into strict brand from public.customer where id=p_customer;
 if p_channel not in ('dtc','amazon') or (p_box is not null and not exists(select from public.hommio_box b
   join public.hommio_order_channel o using(customer_id,order_id) where (b.customer_id,o.channel,b.id)=(p_customer,p_channel,p_box))) then
   raise exception 'Choose a batch in this channel.' using errcode='22023'; end if;
 if jsonb_typeof(p_facts) is distinct from 'object' then raise exception 'Invalid profile.' using errcode='22023'; end if;
 if p_facts<>'{}'::jsonb then
   for dim in select a.key,a.value,d.item from jsonb_each(p_facts) a left join
     jsonb_array_elements(public.hommio_sn_catalog(p_customer,p_channel)) d(item) on d.item->>'key'=a.key loop
     if dim.item is null or jsonb_typeof(dim.value)<>'array' or (jsonb_array_length(dim.value)=0 and dim.key<>'klaviyo_segment')
       or (not (dim.item->>'multiple')::boolean and jsonb_array_length(dim.value)<>1)
       or exists(select from jsonb_array_elements(dim.value) v where not exists(
         select from jsonb_array_elements(dim.item->'options') o where o->'value'=v))
       then raise exception 'Choose available profile values for this channel.' using errcode='22023'; end if;
   end loop;
 end if;
 if p_facts ?| array['toki_tier','klaviyo_segment'] then p_facts:=public.hommio_personal_known(p_customer,p_channel,p_facts); end if;
 if p_facts ? 'toki_tier' then select label into legacy_tier from public.hommio_personal_options(p_customer,p_channel)
    where key='toki_tier' and (p_facts->'toki_tier') ? id limit 1; end if;
 published:=public.hommio_for_you_scene(p_customer,p_channel,brand,null,p_box,legacy_tier,p_facts,at_time,null);
 if p_draft is not null then
   source_id:=(p_draft->>'id')::uuid;
   if source_id is not null then
     select draft_payload into d from public.hommio_campaign where (id,customer_id,channel)=(source_id,p_customer,p_channel);
     if not found then raise exception 'Draft unavailable in this channel.' using errcode='22023'; end if;
   end if;
   d:=coalesce(p_draft->'snapshot',d);
   begin
     if d is null or d='null'::jsonb then raise exception 'This campaign has no saved draft.' using errcode='22023'; end if;
     stable_id:=coalesce(source_id,(d->>'creationKey')::uuid);
     if stable_id is null or (source_id is null and exists(select from public.hommio_campaign where id=stable_id)) then
       raise exception 'Save this Campaign draft to preview it.' using errcode='22023'; end if;
     if coalesce(d->>'name','')='' or (d->>'priority')::integer is null or (d->>'priority')::integer not between 1 and 5
       or coalesce(d->>'startsAt','')='' or coalesce(d->>'endsAt','')='' or (d->>'endsAt')::timestamptz<=(d->>'startsAt')::timestamptz then
       raise exception 'Complete the draft name, priority and schedule.' using errcode='22023'; end if;
     if d->>'audienceMode'='groups' and d->>'audienceVersion'='sn-v1' then
       perform public.hommio_sn_validate_groups(d->'audienceGroups');
       perform public.hommio_sn_validate_scope(p_customer,p_channel,d->'audienceGroups',false);
     elsif d->>'audienceMode'='conditions' then
       if jsonb_typeof(d->'audience') is distinct from 'array' or jsonb_array_length(d->'audience')=0
         or exists(select from jsonb_array_elements(d->'audience') r where coalesce(r->>'kind','') not in ('batch','dimension')) then
         raise exception 'Complete the saved audience conditions.' using errcode='22023'; end if;
     elsif d->>'audienceMode' is distinct from 'all' then
       raise exception 'Choose a registered card audience for this draft.' using errcode='22023';
     end if;
     if coalesce(d->'banner'->>'imageUrl','')='' then raise exception 'Choose a Banner image for this draft.' using errcode='22023'; end if;
     d:=d||jsonb_build_object('id',stable_id,'banner',(d->'banner')||jsonb_build_object('title',d->>'name'));
     if d->>'audienceMode'='all' then d:=d||jsonb_build_object('audience','[]'::jsonb); end if;
     projected:=public.hommio_for_you_scene(p_customer,p_channel,brand,null,p_box,legacy_tier,p_facts,at_time,d);
   exception when data_exception then issue:=sqlerrm; end;
 end if;
 return jsonb_build_object('published',published,'projected',projected,'draftIssue',issue,'at',at_time,'surveys',case when p_channel='dtc' then public.hommio_profile_surveys(p_customer,p_box,p_facts,at_time) end);
end $$;

-- The preflight is a cheap indexable brand/channel read. Ordinary cards keep the existing single-request Earn path.
create or replace function public.hommio_card_earn_page(p_sn text) returns jsonb language sql stable set search_path='' as $$
 with card as materialized (select c.*,public.hommio_card_audience_needs(c.customer_id,c.channel,'survey') as needs
   from public.hommio_card_program_context(p_sn) c where c.channel='dtc')
 select case when c.toki or c.needs<>'{}' then jsonb_build_object('toki',c.toki,'customer',c.customer_id,
   'tierTargeted',c.toki and exists(select from public.hommio_audience_rule r
     where (r.customer_id,r.owner_type,r.dimension_key)=(c.customer_id,'survey','membership_tier'))) ||
     case when c.needs='{}' then '{}'::jsonb else jsonb_build_object('needs',c.needs) end
   else jsonb_build_object('surveys',public.hommio_earn_surveys(p_sn,null)) end from card c
$$;

revoke all on function public.hommio_personal_options(bigint,text), public.hommio_sn_catalog(bigint,text),
 public.hommio_personal_filters(jsonb),public.hommio_sn_validate_scope(bigint,text,jsonb,boolean),public.hommio_sn_facts(bigint,text,text),
 public.hommio_personal_known(bigint,text,jsonb),public.hommio_card_audience_needs(bigint,text,text),public.hommio_card_target_context(text,text),
 public.hommio_card_personal_action(text,text,text,jsonb,text,text,uuid,uuid,jsonb,uuid[],jsonb),public.hommio_sn_count_groups(bigint,text,jsonb),
 public.hommio_sn_group_match(jsonb,jsonb,uuid),public.hommio_profile_surveys(bigint,uuid,jsonb,timestamptz),
 public.hommio_card_earn_page(text), public.hommio_sn_matches(jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_personal_options(bigint,text), public.hommio_sn_catalog(bigint,text),
 public.hommio_personal_filters(jsonb),public.hommio_sn_validate_scope(bigint,text,jsonb,boolean),public.hommio_sn_facts(bigint,text,text),
 public.hommio_personal_known(bigint,text,jsonb),public.hommio_card_audience_needs(bigint,text,text),public.hommio_card_target_context(text,text),
 public.hommio_card_personal_action(text,text,text,jsonb,text,text,uuid,uuid,jsonb,uuid[],jsonb),public.hommio_sn_count_groups(bigint,text,jsonb),
 public.hommio_sn_group_match(jsonb,jsonb,uuid),public.hommio_profile_surveys(bigint,uuid,jsonb,timestamptz),
 public.hommio_card_earn_page(text), public.hommio_sn_matches(jsonb,jsonb) to service_role;

-- Simulated history is scoped to a survey in this brand's DTC scene and never writes a response.
create function public.hommio_profile_for_you_history(p_customer bigint,p_channel text,p_box uuid,p_facts jsonb,p_at timestamptz,p_draft jsonb,p_previous jsonb)
returns jsonb language plpgsql stable set search_path='' as $$
declare scene jsonb; survey jsonb; history_at timestamptz; evaluation timestamptz:=coalesce(p_at,now());
begin
 scene:=public.hommio_profile_for_you_read(p_customer,p_channel,p_box,p_facts,evaluation,p_draft);
 select entry into survey from jsonb_array_elements(scene->'surveys') entry where entry->>'id'=p_previous->>'surveyId';
 history_at:=(p_previous->>'at')::timestamptz;
 if p_channel<>'dtc' or survey is null or history_at is null or history_at>evaluation then
   raise exception 'Choose a previous submission in this profile.' using errcode='22023';
 end if;
 if survey->>'reason' is not null or (coalesce((survey->>'repeatDays')::int,0)>0 and history_at+make_interval(days=>(survey->>'repeatDays')::int)<=evaluation) then return scene; end if;
 return jsonb_set(scene,'{surveys}',(select jsonb_agg(case when entry->>'id'=survey->>'id'
   then entry||jsonb_build_object('reason',case when (entry->>'repeatDays')::int>0 then 'Waiting for the next submission window' else 'Already submitted on this card' end)
   else entry end order by ord) from jsonb_array_elements(scene->'surveys') with ordinality a(entry,ord)));
end $$;
revoke all on function public.hommio_profile_for_you_history(bigint,text,uuid,jsonb,timestamptz,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_profile_for_you_history(bigint,text,uuid,jsonb,timestamptz,jsonb,jsonb) to service_role;
