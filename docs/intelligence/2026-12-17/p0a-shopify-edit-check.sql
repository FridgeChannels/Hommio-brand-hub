-- Commits exercise independent drawer versions; the enclosing runner disposes of this database.
begin;
do $$ begin if current_database() !~ '^p0a_catalog_[0-9a-f]{12}$' then raise exception 'restoration only'; end if; end $$;
alter table public.hommio_product drop constraint hommio_product_customer_id_channel_external_id_key;
update public.customer_shopify_config set updated_at=clock_timestamp() where customer_id=9017;
insert into hi.scope(customer_id,channel,provider,account_ref,store_ref,scope_kind,state)
values(9017,'dtc','shopify','other','other.myshopify.com','store','active');
insert into public.hommio_product(customer_id,channel,source_scope_id,external_id,title,status)
select 9017,'dtc',scope_id,'gid://shopify/Product/999991','Original '||account_ref,'active' from hi.scope
where customer_id=9017 and channel='dtc' and scope_kind='store' and provider='shopify';
update public.hommio_product p set quikr_source='https://'||s.store_ref||'/products/edit'
from hi.scope s where p.source_scope_id=s.scope_id and p.external_id='gid://shopify/Product/999991';
create temp table drawer as select id,external_id,edit_version,edit_shop,edit_binding from public.hommio_dtc_catalog_editor
 where customer_id=9017 and external_id='gid://shopify/Product/999991';
do $$ begin if (select count(*) from drawer)<>1 then raise exception 'directory did not select one store'; end if; end $$;
commit;
begin;
select public.hommio_edit_dtc_catalog_product(9017,external_id,id,edit_version,edit_shop,edit_binding,'Accepted edit',array['A'],null) from drawer;
commit;
do $$
declare d drawer%rowtype;
begin
 select * into strict d from drawer;
 if not exists(select from public.hommio_product where id=d.id and title='Accepted edit' and tags=array['A'])
 or not exists(select from public.hommio_product where id<>d.id and external_id=d.external_id and title='Original other') then raise exception 'cross-store edit'; end if;
 begin
  perform public.hommio_edit_dtc_catalog_product(9017,d.external_id,d.id,d.edit_version,d.edit_shop,d.edit_binding,'Stale',array['X'],null);
  raise exception 'replayed edit accepted';
 exception when no_data_found then null; end;
end $$;
begin;
truncate drawer;
insert into drawer select id,external_id,edit_version,edit_shop,edit_binding from public.hommio_dtc_catalog_editor where external_id='gid://shopify/Product/999991';
update public.customer_shopify_config set shop_domain='other.myshopify.com',updated_at=clock_timestamp() where customer_id=9017;
commit;
do $$
declare d drawer%rowtype;
begin
 select * into strict d from drawer;
 begin
  perform public.hommio_edit_dtc_catalog_product(9017,d.external_id,d.id,d.edit_version,d.edit_shop,d.edit_binding,'Wrong shop',array['X'],null);
  raise exception 'changed binding accepted';
 exception when no_data_found then null; end;
 if not exists(select from public.hommio_dtc_catalog_editor where external_id=d.external_id and id<>d.id and title='Original other')
 then raise exception 'new store not preserved'; end if;
end $$;
begin;
truncate drawer;
insert into drawer select id,external_id,edit_version,edit_shop,edit_binding from public.hommio_dtc_catalog_editor where external_id='gid://shopify/Product/999991';
delete from public.hommio_product p using drawer d where p.id=d.id;
insert into public.hommio_product(id,customer_id,channel,source_scope_id,external_id,title,status,quikr_source)
select d.id,9017,'dtc',s.scope_id,d.external_id,'New incarnation','active','https://other.myshopify.com/products/edit'
from drawer d join hi.scope s on s.store_ref=d.edit_shop and s.customer_id=9017 and s.scope_kind='store';
commit;
do $$
declare d drawer%rowtype;
begin
 select * into strict d from drawer;
 begin
  perform public.hommio_edit_dtc_catalog_product(9017,d.external_id,d.id,d.edit_version,d.edit_shop,d.edit_binding,'Wrong incarnation',array['X'],null);
  raise exception 'recreated row accepted stale save';
 exception when no_data_found then null; end;
 if not exists(select from public.hommio_product where id=d.id and title='New incarnation') then raise exception 'new incarnation changed'; end if;
 raise notice 'PASS scoped edit, old-tab replay, new binding, recreated UUID, second store isolated';
end $$;
begin;
create function pg_temp.refuse_featured_write() returns trigger language plpgsql as $$
begin raise exception 'synthetic publication failure' using errcode='23514'; end $$;
create trigger edit_rehearsal_publication_failure before insert or update on public.hommio_product_list
for each row execute function pg_temp.refuse_featured_write();
do $$
declare d public.hommio_dtc_catalog_editor%rowtype;
begin
 select * into strict d from public.hommio_dtc_catalog_editor where customer_id=9017 and external_id='gid://shopify/Product/999991';
 begin
  perform public.hommio_edit_dtc_catalog_product(9017,d.external_id,d.id,d.edit_version,d.edit_shop,d.edit_binding,'Must roll back',array['X'],null);
  raise exception 'publication failure ignored';
 exception when check_violation then if sqlerrm<>'synthetic publication failure' then raise; end if; end;
 if not exists(select from public.hommio_dtc_catalog_editor where id=d.id and title=d.title and edit_version=d.edit_version)
 then raise exception 'partial product edit'; end if;
 if has_table_privilege('anon','public.hommio_dtc_catalog_editor','SELECT')
 or has_table_privilege('authenticated','public.hommio_dtc_catalog_editor','SELECT')
 or has_function_privilege('authenticated','public.hommio_edit_dtc_catalog_product(bigint,text,uuid,text,text,timestamptz,text,text[],text)','execute')
 then raise exception 'unexpected editor grants'; end if;
 raise notice 'PASS failed publication rolled back product row, direct client roles denied';
end $$;
rollback;
