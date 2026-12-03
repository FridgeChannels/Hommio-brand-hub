-- Browser/card sessions are independent of the historical FC identity on a magnet.
create table public.hommio_device_session (
  token_hash text primary key,
  customer_id bigint not null,
  sn text not null,
  shop_domain text not null,
  shopify_customer_id text not null,
  email text,
  expires_at timestamptz not null,
  foreign key (customer_id,sn) references public.hommio_card(customer_id,sn) on delete cascade
);
create index hommio_device_session_expiry on public.hommio_device_session(expires_at);
create table public.hommio_device_oauth (
  state_hash text primary key,
  browser_hash text not null,
  customer_id bigint not null,
  sn text not null,
  shop_domain text not null,
  verifier text not null,
  expires_at timestamptz not null,
  foreign key (customer_id,sn) references public.hommio_card(customer_id,sn) on delete cascade
);
create index hommio_device_oauth_expiry on public.hommio_device_oauth(expires_at);
alter table public.hommio_device_session enable row level security;
alter table public.hommio_device_oauth enable row level security;
revoke all on public.hommio_device_session,public.hommio_device_oauth from public,anon,authenticated;
grant select,insert,delete on public.hommio_device_session,public.hommio_device_oauth to service_role;

create function public.hommio_card_context(p_sn text)
returns table(customer_id bigint,sn text,box_id uuid,channel text,brand text)
language sql stable set search_path='' as $$
  select c.customer_id,c.sn,c.box_id,k.channel,coalesce(nullif(btrim(t.nickname),''),'Hommio')
  from public.hommio_card c
  join public.hommio_box b on (b.id,b.customer_id)=(c.box_id,c.customer_id)
  join public.hommio_order_channel k on (k.order_id,k.customer_id)=(b.order_id,b.customer_id)
  join public.customer t on t.id=c.customer_id
  where c.sn=p_sn and exists(select from public.magnet m where m.sn=c.sn and m.customer_id=c.customer_id)
$$;

alter table public.hommio_list_item add column purchased boolean not null default false,
  add column revision integer not null default 1,
  add constraint hommio_list_item_card_fk foreign key(customer_id,sn)
    references public.hommio_card(customer_id,sn) not valid;
create index hommio_list_item_card_read on public.hommio_list_item(customer_id,sn,created_at,id);
-- The caller supplies an operation UUID for retry-safe edits, including deletes.
create table public.hommio_list_operation(
 customer_id bigint not null, sn text not null, operation_id uuid not null,
 request jsonb not null, created_at timestamptz not null default now(),
 primary key(customer_id,sn,operation_id),
 foreign key(customer_id,sn) references public.hommio_card(customer_id,sn) on delete cascade
);
alter table public.hommio_list_operation enable row level security;
revoke all on public.hommio_list_operation from public,anon,authenticated;
grant select,insert on public.hommio_list_operation to service_role;
create function public.hommio_edit_list(p_customer bigint,p_sn text,p_operation uuid,p_id uuid,p_action text,
 p_label text,p_purchased boolean,p_revision integer)
returns void language plpgsql set search_path='' as $$
declare previous jsonb; payload jsonb; row_version integer;
begin
  perform 1 from public.hommio_card where customer_id=p_customer and sn=p_sn for update;
  if not found then raise exception 'unknown_card' using errcode='P0002'; end if;
  payload:=jsonb_build_array(p_id,p_action,p_label,p_purchased,p_revision);
  select request into previous from public.hommio_list_operation where customer_id=p_customer and sn=p_sn and operation_id=p_operation;
  if found then
    if previous<>payload then raise exception 'operation_conflict' using errcode='40001'; end if;
    return;
  end if;
  if p_action in ('add','edit') and (p_label is null or length(btrim(p_label)) not between 1 and 160) then
    raise exception 'invalid_label' using errcode='22023';
  end if;
  if p_action='add' then
    insert into public.hommio_list_item(id,customer_id,sn,label) values(p_id,p_customer,p_sn,btrim(p_label));
  else
    select revision into row_version from public.hommio_list_item where id=p_id and customer_id=p_customer and sn=p_sn;
    if row_version is null or row_version is distinct from p_revision then raise exception 'item_changed' using errcode='40001'; end if;
    if p_action='remove' then delete from public.hommio_list_item where id=p_id;
    elsif p_action='edit' and p_purchased is not null then
      update public.hommio_list_item set label=btrim(p_label),purchased=p_purchased,revision=revision+1 where id=p_id;
    else raise exception 'invalid_action' using errcode='22023'; end if;
  end if;
  -- This dimension represents the ingredients currently on the household list.
  delete from public.hommio_dimension_value d where d.customer_id=p_customer and d.sn=p_sn and d.dimension_key='shopping_ingredient'
    and not exists(select from public.hommio_list_item i where i.customer_id=p_customer and i.sn=p_sn and not i.purchased and lower(btrim(i.label))=lower(d.value));
  insert into public.hommio_dimension_value(customer_id,sn,dimension_key,value)
    select distinct p_customer,p_sn,'shopping_ingredient',lower(btrim(i.label)) from public.hommio_list_item i
    where i.customer_id=p_customer and i.sn=p_sn and not i.purchased and not exists(
      select from public.hommio_dimension_value d where d.customer_id=p_customer and d.sn=p_sn and d.dimension_key='shopping_ingredient' and lower(d.value)=lower(btrim(i.label)));
  insert into public.hommio_list_operation(customer_id,sn,operation_id,request) values(p_customer,p_sn,p_operation,payload);
end $$;
revoke all on function public.hommio_card_context(text),public.hommio_edit_list(bigint,text,uuid,uuid,text,text,boolean,integer) from public,anon,authenticated;
grant execute on function public.hommio_card_context(text),public.hommio_edit_list(bigint,text,uuid,uuid,text,text,boolean,integer) to service_role;
