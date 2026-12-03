create function public.hommio_publish_home_config(p_customer bigint,p_channel text,p_products uuid[],p_banner jsonb) returns void
language plpgsql set search_path='' as $$
declare owner uuid;
begin
 perform public.hommio_publish_products(p_customer,p_channel,p_products);
 insert into public.hommio_channel_content(customer_id,channel) values(p_customer,p_channel)
 on conflict(customer_id,channel) do update set channel=excluded.channel returning id into owner;
 delete from public.hommio_content_block where customer_id=p_customer and owner_type='default' and owner_id=owner and block_type='hero';
 if p_banner is not null and nullif(btrim(p_banner->>'title'),'') is not null then
 insert into public.hommio_content_block(customer_id,owner_type,owner_id,block_type,payload)
 values(p_customer,'default',owner,'hero',p_banner);
 end if;
end $$;
revoke all on function public.hommio_publish_home_config(bigint,text,uuid[],jsonb) from public,anon,authenticated;
grant execute on function public.hommio_publish_home_config(bigint,text,uuid[],jsonb) to service_role;
