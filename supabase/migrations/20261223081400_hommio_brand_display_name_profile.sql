-- Use the configured name when calculating both published and projected scenes.
create or replace function public.hommio_profile_preview(p_customer bigint,p_channel text,p_box uuid,p_facts jsonb,
 p_at timestamptz,p_draft jsonb) returns jsonb language plpgsql stable set search_path='' as $$
declare brand text; published jsonb; projected jsonb; d jsonb; issue text; source_id uuid; stable_id uuid;
 dim record; legacy_tier text; at_time timestamptz:=coalesce(p_at,now());
begin
 select public.hommio_brand_display_name(id) into strict brand from public.customer where id=p_customer;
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
