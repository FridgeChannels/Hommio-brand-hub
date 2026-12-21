-- H05, immediately after candidate-product-lifecycle.sql. Preserve variant references on hard deletion.
begin;
set local lock_timeout='2s';
alter table hi.object add constraint object_live_variant_parent unique(customer_id,channel,scope_id,id,live_product_id);
alter table hi.variant add column live_product_id uuid;
update hi.variant v set live_product_id=o.live_product_id from hi.object o where
 (o.customer_id,o.channel,o.scope_id,o.id)=(v.customer_id,v.channel,v.scope_id,v.object_id);
alter table hi.variant add constraint variant_live_source_check check(live_product_id is null or live_product_id=product_id),
 add constraint variant_live_object_fk foreign key(customer_id,channel,scope_id,object_id,live_product_id)
 references hi.object(customer_id,channel,scope_id,id,live_product_id) on update cascade;
create unique index variant_live_external_ref on hi.variant(customer_id,channel,scope_id,variant_ref) where live_product_id is not null;
alter table hi.variant drop constraint variant_customer_id_channel_scope_id_variant_ref_key;
create function hi.protect_variant_lifetime() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='INSERT' then
  if new.live_product_id is not null and new.live_product_id<>new.product_id then raise check_violation using message='Variant source mismatch'; end if;
  new.live_product_id:=new.product_id;
 elsif old.live_product_id is null and new is distinct from old then
  raise check_violation using message='A removed variant is immutable';
 elsif row(new.customer_id,new.channel,new.scope_id,new.id,new.product_id,new.object_id,new.variant_ref)
   is distinct from row(old.customer_id,old.channel,old.scope_id,old.id,old.product_id,old.object_id,old.variant_ref) then
  raise check_violation using message='Variant identity is immutable';
 elsif old.live_product_id is not null and new.live_product_id is null and exists(select from hi.object o where
   (o.customer_id,o.channel,o.scope_id,o.id,o.live_product_id)=(old.customer_id,old.channel,old.scope_id,old.object_id,old.live_product_id)) then
  raise check_violation using message='Variant source still exists';
 end if;
 return new;
end $$;
revoke all on function hi.protect_variant_lifetime() from public,anon,authenticated,service_role;
create trigger protect_variant_lifetime before insert or update on hi.variant for each row execute function hi.protect_variant_lifetime();
commit;
