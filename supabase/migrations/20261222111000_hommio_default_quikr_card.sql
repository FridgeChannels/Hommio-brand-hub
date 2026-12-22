-- Test cards have a channel of their own and do not occupy fulfillment inventory.
alter table public.hommio_card alter column box_id drop not null,
 add column preview_channel text,
 add constraint hommio_card_registration_kind check (
   (preview_channel is null and box_id is not null) or
   (preview_channel is not null and preview_channel in ('dtc','amazon') and box_id is null and magnet_id is null)
 );
create unique index hommio_card_default_preview on public.hommio_card(customer_id,preview_channel)
 where preview_channel is not null;

create function public.hommio_default_quikr_card(p_customer bigint,p_channel text)
returns text language plpgsql set search_path='' as $$
declare result text;
begin
 if p_channel is null or p_channel not in ('dtc','amazon') or not exists(select from public.customer where id=p_customer)
 then raise exception 'Invalid preview scope'; end if;
 insert into public.hommio_card(customer_id,sn,preview_channel)
 values(p_customer,'QTEST-'||upper(gen_random_uuid()::text),p_channel)
 on conflict(customer_id,preview_channel) where preview_channel is not null do nothing
 returning sn into result;
 if result is null then
   select sn into strict result from public.hommio_card where customer_id=p_customer and preview_channel=p_channel;
 end if;
 return result;
end $$;
revoke all on function public.hommio_default_quikr_card(bigint,text) from public,anon,authenticated;
grant execute on function public.hommio_default_quikr_card(bigint,text) to service_role;

create or replace function public.hommio_card_context(p_sn text)
returns table(customer_id bigint,sn text,box_id uuid,channel text,brand text)
language sql stable set search_path='' as $$
  select c.customer_id,c.sn,c.box_id,k.channel,coalesce(nullif(btrim(t.nickname),''),'Hommio')
  from public.hommio_card c
  join public.hommio_box b on (b.id,b.customer_id)=(c.box_id,c.customer_id)
  join public.hommio_order_channel k on (k.order_id,k.customer_id)=(b.order_id,b.customer_id)
  join public.customer t on t.id=c.customer_id
  where c.sn=p_sn and exists(select from public.magnet m where m.sn=c.sn and m.customer_id=c.customer_id)
  union all
  select c.customer_id,c.sn,c.box_id,c.preview_channel,coalesce(nullif(btrim(t.nickname),''),'Hommio')
  from public.hommio_card c join public.customer t on t.id=c.customer_id
  where c.sn=p_sn and c.preview_channel is not null
$$;
notify pgrst,'reload schema';
