-- Existing rows remain readable; verified manifest imports attach stable physical IDs.
alter table public.magnet add constraint hommio_magnet_owner_sn_unique unique(id,customer_id,sn);
alter table public.hommio_card add column magnet_id bigint unique,
 add constraint hommio_card_physical_owner_fk foreign key(magnet_id,customer_id,sn) references public.magnet(id,customer_id,sn);
create table public.hommio_card_import(
 id uuid primary key default gen_random_uuid(), customer_id bigint not null,
 box_id uuid not null, source_ref text not null, serials text[] not null, created_at timestamptz not null default now(),
 foreign key(box_id,customer_id) references public.hommio_box(id,customer_id),unique(customer_id,box_id,source_ref)
);
alter table public.hommio_card_import enable row level security;
revoke all on public.hommio_card_import from public,anon,authenticated;
grant select,insert on public.hommio_card_import to service_role;

create function public.hommio_register_box(p_customer bigint,p_box uuid,p_source text,p_sns text[],p_confirm boolean default false)
returns jsonb language plpgsql set search_path='' as $$
declare b public.hommio_box; clean text[]; problems text[]:='{}'; new_count int; booked int; purchased int; existing text[];
begin
 if p_source is null or length(btrim(p_source)) not between 1 and 240 or p_sns is null or cardinality(p_sns) not between 1 and 20000
 then raise exception 'Invalid manifest';end if;
 select * into strict b from public.hommio_box where id=p_box and customer_id=p_customer;
 select quantity into strict purchased from public."order" where id=b.order_id and customer_id=p_customer for update;
 select * into strict b from public.hommio_box where id=p_box and customer_id=p_customer for update;
 select array_agg(upper(btrim(s)) order by upper(btrim(s))) into clean from unnest(p_sns) s;
 if exists(select from unnest(clean) s group by s having count(*)>1) then problems:=array_append(problems,'duplicate_sn_in_manifest');end if;
 if exists(select from unnest(clean) s where s is null or s !~ '^[A-Z0-9-]{4,80}$') then problems:=array_append(problems,'invalid_sn');end if;
 if not exists(select from public.hommio_order_channel k where (k.order_id,k.customer_id)=(b.order_id,p_customer))
 then problems:=array_append(problems,'missing_order_channel');end if;
 if exists(select from unnest(clean) s where (select count(*) from public.magnet m where m.sn=s and m.customer_id=p_customer)<>1)
 then problems:=array_append(problems,'missing_or_ambiguous_physical_magnet');end if;
 if exists(select from public.hommio_card c where c.sn=any(clean) and (c.customer_id,c.box_id)<>(p_customer,p_box))
 then problems:=array_append(problems,'already_registered_elsewhere');end if;
 select count(*) into new_count from unnest(clean) s where not exists(select from public.hommio_card c where c.sn=s);
 select count(*) into booked from public.hommio_card c where c.box_id=p_box;
 if booked+new_count>b.capacity then problems:=array_append(problems,'box_capacity_exceeded');end if;
 select count(*) into booked from public.hommio_card c join public.hommio_box bx on bx.id=c.box_id where bx.order_id=b.order_id and bx.customer_id=p_customer;
 if purchased is null or booked+new_count>purchased then problems:=array_append(problems,'order_quantity_exceeded');end if;
 select serials into existing from public.hommio_card_import where (customer_id,box_id,source_ref)=(p_customer,p_box,btrim(p_source));
 if existing is not null and existing<>clean then problems:=array_append(problems,'source_ref_conflict');end if;
 if p_confirm and cardinality(problems)=0 then
   insert into public.hommio_card(customer_id,sn,box_id,magnet_id)
    select p_customer,m.sn,p_box,m.id from public.magnet m where m.sn=any(clean) and m.customer_id=p_customer
    on conflict(sn) do update set magnet_id=excluded.magnet_id
    where public.hommio_card.box_id=p_box and public.hommio_card.customer_id=p_customer;
   if (select count(*) from public.hommio_card c where c.sn=any(clean) and c.box_id=p_box and c.customer_id=p_customer)<>cardinality(clean)
   then raise exception 'Concurrent registration conflict';end if;
   insert into public.hommio_card_import(customer_id,box_id,source_ref,serials) values(p_customer,p_box,btrim(p_source),clean)
    on conflict(customer_id,box_id,source_ref) do nothing;
 end if;
 return jsonb_build_object('confirmed',coalesce(p_confirm,false) and cardinality(problems)=0,'newCards',new_count,'issues',problems);
end $$;
revoke all on function public.hommio_register_box(bigint,uuid,text,text[],boolean) from public,anon,authenticated;
grant execute on function public.hommio_register_box(bigint,uuid,text,text[],boolean) to service_role;
