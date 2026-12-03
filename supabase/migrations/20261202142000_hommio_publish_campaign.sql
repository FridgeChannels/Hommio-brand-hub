-- A publication becomes visible with its rules and blocks in one transaction.
create function public.hommio_publish_campaign(p_customer bigint,p_id uuid,p_channel text,p_name text,
 p_start timestamptz,p_end timestamptz,p_priority integer,p_rules jsonb,p_blocks jsonb) returns uuid
language plpgsql set search_path='' as $$
declare cid uuid; rule jsonb; block jsonb; position integer:=0;
begin
 if p_start>p_end or jsonb_array_length(p_rules)=0 then raise exception 'Invalid publication';end if;
 if p_id is null then
   insert into public.hommio_campaign(customer_id,channel,name,starts_at,ends_at,status,priority)
     values(p_customer,p_channel,p_name,p_start,p_end,'published',p_priority) returning id into cid;
 else
   update public.hommio_campaign set name=p_name,starts_at=p_start,ends_at=p_end,status='published',priority=p_priority
   where (id,customer_id,channel)=(p_id,p_customer,p_channel) returning id into cid;
   if cid is null then raise exception 'Unknown campaign';end if;
 end if;
 delete from public.hommio_audience_rule where (customer_id,owner_type,owner_id)=(p_customer,'campaign',cid);
 delete from public.hommio_content_block where (customer_id,owner_type,owner_id)=(p_customer,'campaign',cid);
 for rule in select value from jsonb_array_elements(p_rules) loop
   if rule->>'kind'='batch' and not exists(select from public.hommio_box b join public.hommio_order_channel k using(customer_id,order_id)
     where b.id=(rule->>'boxId')::uuid and b.customer_id=p_customer and k.channel=p_channel) then raise exception 'Box outside selected channel';end if;
   insert into public.hommio_audience_rule(customer_id,owner_type,owner_id,kind,box_id,dimension_key,value)
     values(p_customer,'campaign',cid,rule->>'kind',(rule->>'boxId')::uuid,rule->>'dimensionKey',rule->>'value');
 end loop;
 for block in select value from jsonb_array_elements(p_blocks) loop
   insert into public.hommio_content_block(customer_id,owner_type,owner_id,block_type,payload,sort)
     values(p_customer,'campaign',cid,block->>'block_type',block->'payload',position);
   position:=position+1;
 end loop;
 return cid;
end $$;
revoke all on function public.hommio_publish_campaign(bigint,uuid,text,text,timestamptz,timestamptz,integer,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.hommio_publish_campaign(bigint,uuid,text,text,timestamptz,timestamptz,integer,jsonb,jsonb) to service_role;
