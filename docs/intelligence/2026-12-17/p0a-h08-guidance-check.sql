begin;
do $$
declare
 sc constant uuid:='81196562-ac21-40b1-a328-ab0d48025405'; product hi.document; recipe hi.document; edge_id uuid;
begin
 select * into strict product from hi.document where scope_id=sc and builder='product-title/v1' and clean_text='Vanilla Oat Bites';
 select * into strict recipe from hi.document where scope_id=sc and builder='recipe-title/v1' and clean_text='Vanilla overnight oats';
 if exists(select from hi.shadow_guidance where scope_id=sc and product_object=product.object_id and content_object=recipe.object_id) then raise exception 'No existing guidance attestation expected'; end if;
 insert into hi.edge(customer_id,channel,scope_id,left_id,left_revision,right_id,right_revision,relation,source_ref,revision,reviewed_by,verified_at)
 values(9017,'dtc',sc,product.object_id,product.object_revision,recipe.object_id,recipe.object_revision,'usage_guidance','transaction-test',1,'h08-fixture',statement_timestamp()) returning id into edge_id;
 if (select count(*) from hi.shadow_guidance where scope_id=sc and id=edge_id)<>1 then raise exception 'Explicit review missing'; end if;
 update hi.edge set revoked_at=statement_timestamp() where scope_id=sc and id=edge_id;
 if exists(select from hi.shadow_guidance where scope_id=sc and id=edge_id) then raise exception 'Revoked guidance'; end if;
 update hi.edge set revoked_at=null where scope_id=sc and id=edge_id;
 update public.hommio_recipe set body=body||' changed' where id='90170000-0000-4000-8000-000000000021';
 if exists(select from hi.shadow_guidance where scope_id=sc and id=edge_id) then raise exception 'Old guidance survived source edit'; end if;
end $$;
rollback;
