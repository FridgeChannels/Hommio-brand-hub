-- H05. Apply after the original product-store foreign key. All changes in one short transaction.
begin;
set local lock_timeout='2s';
alter table hi.object add column live_product_id uuid, add column product_detached_at timestamptz;
update hi.object set live_product_id=product_id where product_id is not null;
alter table hi.object
 add constraint object_live_product_ref foreign key(live_product_id,customer_id,channel,product_store_id)
 references public.hommio_product(id,customer_id,channel,source_scope_id) on delete set null (live_product_id),
 add constraint object_product_lifetime check (
   (product_id is null and live_product_id is null and product_detached_at is null)
   or (product_id is not null and live_product_id is not null and live_product_id=product_id and product_detached_at is null)
   or (product_id is not null and live_product_id is null and product_detached_at is not null and withdrawn_at is not null)
 );
-- Includes archived items and nonproduct objects; only actual deletions free the source key for reuse.
create unique index object_attached_origin on hi.object(customer_id,channel,scope_id,kind,origin_ref) where product_detached_at is null;
create index object_live_source on hi.object(live_product_id,customer_id,channel,product_store_id) where live_product_id is not null;
create unique index object_one_product_per_scope on hi.object(customer_id,channel,scope_id,live_product_id)
 where kind='product' and live_product_id is not null;
drop index hi.one_product_projection;
alter table hi.object drop constraint object_customer_id_channel_scope_id_kind_origin_ref_key,
 drop constraint object_product_id_customer_id_channel_product_store_id_fkey;

create function hi.protect_product_lifetime() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='INSERT' then
  if new.product_id is not null then
   if new.product_detached_at is not null or (new.live_product_id is not null and new.live_product_id<>new.product_id) then
    raise check_violation using message='A new catalog object requires its own live product';
   end if;
   new.live_product_id:=new.product_id;
   if new.kind='variant' and not exists(select from hi.object parent where
    (parent.customer_id,parent.channel,parent.scope_id,parent.id,parent.kind,parent.live_product_id,parent.product_store_id)=
    (new.customer_id,new.channel,new.scope_id,new.parent_id,'product',new.product_id,new.product_store_id)) then
    raise check_violation using message='A variant requires its live product incarnation';
   end if;
  end if;
 elsif old.product_id is not null or new.product_id is not null then
  if row(new.id,new.customer_id,new.channel,new.scope_id,new.kind,new.product_id,new.product_store_id,new.origin_ref,new.parent_id,new.product_route_id)
   is distinct from row(old.id,old.customer_id,old.channel,old.scope_id,old.kind,old.product_id,old.product_store_id,old.origin_ref,old.parent_id,old.product_route_id) then
   raise check_violation using message='Catalog object identity is immutable';
  end if;
  if old.product_detached_at is not null then
   if new is distinct from old then raise check_violation using message='A removed catalog incarnation is immutable'; end if;
  elsif old.live_product_id is not null and new.live_product_id is null then
   if exists(select from public.hommio_product where (id,customer_id,channel,source_scope_id)=
    (old.live_product_id,old.customer_id,old.channel,old.product_store_id)) then
    raise check_violation using message='Catalog source still exists';
   end if;
   new.product_detached_at:=clock_timestamp();
   new.withdrawn_at:=coalesce(old.withdrawn_at,new.product_detached_at);
   new.approved_at:=null;
  elsif new.live_product_id is distinct from old.live_product_id or new.product_detached_at is distinct from old.product_detached_at then
   raise check_violation using message='Invalid catalog incarnation change';
  end if;
 end if;
 return new;
end $$;
revoke all on function hi.protect_product_lifetime() from public,anon,authenticated,service_role;
create trigger protect_product_lifetime before insert or update on hi.object for each row execute function hi.protect_product_lifetime();
commit;
